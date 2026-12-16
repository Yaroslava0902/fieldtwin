"""Каталоги обладнання для креслення поливу: насоси, емітери, матеріали труб.

Вбудовані позиції — типові значення з паспортів поширених класів обладнання (позначені як «типові», не конкретна
модель виробника). Користувач додає власні позиції з паспорта свого обладнання:

  * насос — точки кривої (Q, м³/год; H, м) → H(Q) = a + b·Q + c·Q² методом найменших квадратів;
  * емітер — точки (p, бар; q, л/год або м³/год) → q = k·pˣ лінійною регресією в логарифмах (ln q = ln k + x·ln p);
  * матеріал — коефіцієнт Гейзена–Вільямса C і ряд внутрішніх діаметрів.

Підгонка повертає і похибку (RMSE) — інтерфейс показує, наскільки крива проходить через точки паспорта.
"""

from __future__ import annotations

import numpy as np

from agrozone.errors import UserError

from .hydraulics import pump_qmax

KINDS = ("pump", "emitter", "material", "block")
# власний блок користувача: поводиться як базовий тип (гідравліка та сама), а виглядає — як намальований символ
BLOCK_BASES = ("source_tank", "source_well", "source_mains", "source_pond", "buffer_tank", "pump", "filter", "valve", "regulator",
               "junction", "drip_tape", "sprinkler", "pivot", "nozzle")

BUILTIN = {
    "pump_barrel_04": dict(
        kind="pump",
        name="Barrel pump 0.4 kW (typical)",
        data=dict(points=[[0, 18], [1, 17], [2, 14], [3, 9.5], [4, 3]], eff_max=0.35),
    ),
    "pump_well_075": dict(
        kind="pump",
        name="Submersible 0.75 kW (typical)",
        data=dict(points=[[0, 60], [1, 55], [2, 42], [2.5, 33], [3, 22]], eff_max=0.45),
    ),
    "pump_centrifugal_30": dict(
        kind="pump",
        name="Centrifugal 30 kW (typical)",
        data=dict(points=[[0, 75], [50, 71], [100, 58], [130, 44], [150, 33]], eff_max=0.72),
    ),
    "pump_well_45": dict(
        kind="pump",
        name="Deep-well 45 kW (typical)",
        data=dict(points=[[0, 95], [80, 88], [140, 72], [180, 55], [200, 45]], eff_max=0.72),
    ),
    "drip_1lh": dict(
        kind="emitter",
        name="Drip tape 1 l/h (typical)",
        data=dict(type="drip_tape", unit="l/h", points=[[0.5, 0.71], [1.0, 1.0], [1.5, 1.22]], spacing=0.3),
    ),
    "drip_pc_2lh": dict(
        kind="emitter",
        name="Pressure-compensated dripper 2 l/h (typical)",
        data=dict(type="drip_tape", unit="l/h", points=[[0.6, 1.95], [1.0, 2.0], [2.5, 2.1]], spacing=0.3),
    ),
    "rotor_08": dict(
        kind="emitter",
        name="Rotor sprinkler 0.8 m³/h (typical)",
        data=dict(type="sprinkler", unit="m3/h", points=[[2.0, 0.72], [2.5, 0.8], [3.5, 0.95]], radius=9),
    ),
    "impact_33": dict(
        kind="emitter",
        name="Impact sprinkler 3.3 m³/h (typical)",
        data=dict(type="sprinkler", unit="m3/h", points=[[3.0, 3.05], [3.5, 3.3], [4.0, 3.52]], radius=18),
    ),
    "mat_pe": dict(
        kind="material",
        name="PE",
        data=dict(c=140, diameters=[13.6, 16.6, 20.4, 26, 32.6, 40.8, 51.4, 61.4, 73.6, 90, 110, 141, 176]),
    ),
    "mat_pvc": dict(
        kind="material", name="PVC", data=dict(c=150, diameters=[21.2, 27, 34, 43.4, 54.2, 67.8, 79.2, 97, 115, 146, 184, 230])
    ),
    "mat_steel": dict(
        kind="material", name="Steel", data=dict(c=120, diameters=[15.8, 21.3, 27.2, 35.9, 41.8, 53, 68.8, 80.8, 105.3, 155.4])
    ),
    "mat_aluminium": dict(kind="material", name="Aluminium", data=dict(c=130, diameters=[73, 98, 104, 123, 148])),
    "mat_hose": dict(kind="material", name="Garden hose", data=dict(c=135, diameters=[12.5, 15, 19, 25])),
    "mat_layflat": dict(kind="material", name="Layflat", data=dict(c=140, diameters=[50, 75, 100, 150])),
}


# ------------------------------------------------------------------------------ підгонка кривих
def _points(points, need):
    try:
        pts = np.array([[float(a), float(b)] for a, b in points], float)
    except (TypeError, ValueError):
        raise UserError("catalog_points_invalid") from None
    if len(pts) < need:
        raise UserError("catalog_points_few", need=need)
    return pts


def fit_pump(points) -> dict:
    """H = a + b·Q + c·Q²; коефіцієнти, RMSE і найбільша витрата (де H = 0) за точками паспорта."""
    pts = _points(points, 3)
    q, h = pts[:, 0], pts[:, 1]
    if np.any(q < 0) or np.any(h < 0):
        raise UserError("catalog_points_invalid")
    A = np.column_stack([np.ones_like(q), q, q * q])
    (a, b, c), *_ = np.linalg.lstsq(A, h, rcond=None)
    if c >= 0 and b >= 0:
        raise UserError("pump_curve_not_falling")
    rmse = float(np.sqrt(np.mean((A @ np.array([a, b, c]) - h) ** 2)))
    qmax = pump_qmax(dict(a=a, b=b, c=c, qmax=float(q.max())))
    return dict(
        a=round(float(a), 5),
        b=round(float(b), 6),
        c=round(float(c), 7),
        rmse_m=round(rmse, 3),
        qmax=round(float(qmax), 3),
        h0=round(float(a), 3),
    )


def fit_emitter(points, unit="l/h") -> dict:
    """q = k·pˣ за точками (p, бар; q). Повертає x, номінальний тиск (медіана точок), витрату при ньому і RMSE."""
    pts = _points(points, 2)
    p, q = pts[:, 0], pts[:, 1]
    if np.any(p <= 0) or np.any(q <= 0):
        raise UserError("catalog_points_invalid")
    x, lnk = np.polyfit(np.log(p), np.log(q), 1)
    x = float(np.clip(x, 0.0, 1.0))
    k = float(np.exp(np.mean(np.log(q) - x * np.log(p))))
    p_nom = float(np.median(p))
    rmse = float(np.sqrt(np.mean((k * p**x - q) ** 2)))
    return dict(x=round(x, 4), h_nom_bar=round(p_nom, 3), q_nom=round(k * p_nom**x, 4), unit=unit, rmse=round(rmse, 4))


def pump_params(item_data) -> dict:
    fit = fit_pump(item_data["points"])
    return dict(a=fit["a"], b=fit["b"], c=fit["c"], h0=fit["h0"], qmax=fit["qmax"], eff=float(item_data.get("eff_max", 0.5)))


def emitter_params(item_data) -> dict:
    """Параметри групи емітерів для розв'язувача: q_nom у тих одиницях, які чекає тип (стрічка — л/год,
    дощувач — м³/год), тиск і показник x."""
    fit = fit_emitter(item_data["points"], item_data.get("unit", "l/h"))
    q = fit["q_nom"]
    if item_data.get("type") == "drip_tape" and fit["unit"] == "m3/h":
        q *= 1000.0
    if item_data.get("type") == "sprinkler" and fit["unit"] == "l/h":
        q /= 1000.0
    out = dict(q_nom=round(q, 5), h_nom_bar=fit["h_nom_bar"], x=fit["x"])
    for key in ("spacing", "radius"):
        if item_data.get(key):
            out[key] = item_data[key]
    return out


def material_params(item_data) -> dict:
    return dict(hw_c=float(item_data["c"]))


# ------------------------------------------------------------------------------ перевірка власних позицій
def validate_item(kind, data) -> dict:
    if kind not in KINDS:
        raise UserError("catalog_kind_unknown", kind=kind)
    data = dict(data or {})
    if kind == "pump":
        fit_pump(data.get("points"))
        data["eff_max"] = float(data.get("eff_max", 0.5))
        if not 0.1 <= data["eff_max"] <= 0.9:
            raise UserError("number_range", field="eff_max", lo=0.1, hi=0.9)
    elif kind == "block":
        import re

        if data.get("base") not in BLOCK_BASES:
            raise UserError("catalog_block_base", base=data.get("base"))
        glyph = str(data.get("glyph") or "").strip()
        if len(glyph) > 6000 or not re.fullmatch(r"[MLHVCQZmlhvcqz0-9 .,\-]*", glyph):
            raise UserError("catalog_block_glyph")
        params = {}
        for k, v in (data.get("params") or {}).items():
            if not re.fullmatch(r"[a-z_0-9]{1,40}", str(k)):
                continue
            if isinstance(v, bool) or v is None:
                params[k] = v
            elif isinstance(v, (int, float)):
                params[k] = float(v)
            elif isinstance(v, str):
                params[k] = v[:60]
        color = str(data.get("color") or "")
        data = dict(base=data["base"], glyph=glyph, params=params, note=str(data.get("note") or "")[:300],
                    color=color if re.fullmatch(r"#[0-9a-fA-F]{6}", color) else None)
    elif kind == "emitter":
        if data.get("type") not in ("drip_tape", "sprinkler"):
            raise UserError("catalog_emitter_type")
        if data.get("unit", "l/h") not in ("l/h", "m3/h"):
            raise UserError("catalog_unit")
        fit_emitter(data.get("points"), data.get("unit", "l/h"))
    else:
        c = float(data.get("c") or 0)
        if not 60 <= c <= 160:
            raise UserError("number_range", field="c", lo=60, hi=160)
        data["diameters"] = sorted(float(d) for d in data.get("diameters") or [] if 4 <= float(d) <= 1500)
    return data


def describe(item_id, item) -> dict:
    """Позиція каталогу + її підгонка (для таблиці й графіка в інтерфейсі)."""
    out = dict(id=item_id, kind=item["kind"], name=item["name"], data=item["data"], builtin=item_id in BUILTIN)
    if item["kind"] == "pump":
        out["fit"] = fit_pump(item["data"]["points"])
    elif item["kind"] == "emitter":
        out["fit"] = fit_emitter(item["data"]["points"], item["data"].get("unit", "l/h"))
    return out
