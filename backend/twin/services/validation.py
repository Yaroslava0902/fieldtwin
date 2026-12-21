"""Перевірка чисел і записів журналу (один набір правил для форми, CSV і синтетичних даних)."""

from __future__ import annotations

import math

from agrozone.errors import UserError
from hydrobrain.databases import FERTILIZERS

from ..engine.plant import PHENO


def number(value, name: str, lo=None, hi=None, positive=False) -> float:
    try:
        x = float(value)
    except (TypeError, ValueError):
        raise UserError("number_required", field=name) from None
    if math.isnan(x) or math.isinf(x):
        raise UserError("number_required", field=name)
    if (positive and x <= 0) or (lo is not None and x < lo) or (hi is not None and x > hi):
        raise UserError("number_range", field=name, lo=lo, hi=hi)
    return x


def _given(payload, key) -> bool:
    return payload.get(key) not in (None, "")


def irrigation(p: dict, area_m2) -> dict:
    if _given(p, "amount_mm") == _given(p, "volume_m3"):
        raise UserError("irrigation_amount_or_volume")
    out = {}
    if _given(p, "volume_m3"):
        if not area_m2:
            raise UserError("area_required")
        out["volume_m3"] = number(p["volume_m3"], "volume_m3", positive=True)
        out["amount_mm"] = out["volume_m3"] * 1000.0 / float(area_m2)
    else:
        out["amount_mm"] = number(p["amount_mm"], "amount_mm", positive=True, hi=300)
    if _given(p, "recommended_mm"):
        out["recommended_mm"] = number(p["recommended_mm"], "recommended_mm", positive=True)
    if p.get("cycles") is not None:
        if not isinstance(p["cycles"], bool):
            raise UserError("bool_required", field="cycles")
        out["cycles"] = p["cycles"]
    if p.get("note"):
        out["note"] = str(p["note"])[:300]
    return out


YIELD_TOLERANCE = 0.05  # т/га і кг з ділянки можуть розходитися на 5 % (округлення); більше — помилка введення


def yield_entry(p: dict, area_m2) -> dict:
    basis = p.get("basis") or "fresh"
    if basis not in ("fresh", "dry"):
        raise UserError("yield_basis")
    t_ha = from_kg = None
    if _given(p, "t_ha"):
        t_ha = number(p["t_ha"], "t_ha", 0, 300)
    if _given(p, "kg"):
        area = p.get("area_m2") or area_m2
        if not area:
            raise UserError("area_required")
        from_kg = number(p["kg"], "kg", 0, 1e7) / float(area) * 10.0
    if t_ha is None and from_kg is None:
        raise UserError("yield_required")
    if t_ha is not None and from_kg is not None and abs(t_ha - from_kg) > YIELD_TOLERANCE * max(t_ha, from_kg, 1e-9):
        # обидва числа введено, і вони описують різні врожаї: не вгадуємо, яке правильне
        raise UserError("yield_conflict", t_ha=round(t_ha, 2), from_kg=round(from_kg, 2))
    t_ha = t_ha if t_ha is not None else from_kg
    return dict(t_ha=round(t_ha, 3), basis=basis)


# стан рослин (огляд поля) → частка нормальної транспірації, яку бере HydroBrain (параметр plant_health)
HEALTH_LEVELS = {5: 1.0, 4: 0.9, 3: 0.75, 2: 0.55, 1: 0.35}


def entry_payload(kind: str, p: dict, area_m2=None) -> dict:
    """Чистий payload запису журналу; службові ключі (з «_») відкидаються."""
    p = {k: v for k, v in (p or {}).items() if not str(k).startswith("_")}
    if kind == "sensor":
        out = dict(theta=number(p.get("theta"), "theta", 0, 100), sensor_id=str(p.get("sensor_id") or "s1"))
        if _given(p, "depth_cm"):
            out["depth_cm"] = number(p["depth_cm"], "depth_cm", 2, 150)
        return out
    if kind == "irrigation":
        return irrigation(p, area_m2)
    if kind == "fertilizer":
        fert = p.get("fert_type") or "npk_complex"
        if fert not in FERTILIZERS:
            raise UserError("fertilizer_unknown", fert=fert)
        return dict(dose_kg_ha=number(p.get("dose_kg_ha"), "dose_kg_ha", 0, 2000), fert_type=fert)
    if kind == "rain":
        return dict(mm=number(p.get("mm"), "mm", 0, 500))
    if kind == "phenology":
        if p.get("code") not in PHENO:
            raise UserError("phenology_unknown")
        return dict(code=p["code"], note=str(p.get("note") or "")[:300])
    if kind == "ndvi":
        return dict(ndvi=number(p.get("ndvi"), "ndvi", -0.2, 1.0))
    if kind == "cover":
        return dict(cover_pct=number(p.get("cover_pct"), "cover_pct", 0, 100))
    if kind == "height":
        return dict(height_cm=number(p.get("height_cm"), "height_cm", 0, 800))
    if kind == "yield":
        return yield_entry(p, area_m2)
    if kind == "frost":
        return dict(tmin_c=number(p.get("tmin_c"), "tmin_c", -45, 5), note=str(p.get("note") or "")[:300])
    if kind == "health":
        level = int(number(p.get("level"), "level", 1, 5))
        return dict(level=level, note=str(p.get("note") or "")[:300])
    if kind == "note":
        out = dict(note=str(p.get("note") or "").strip()[:500])
        event = p.get("event")
        if isinstance(event, dict) and isinstance(event.get("code"), str):  # службова подія: текст складе інтерфейс
            out["event"] = {k: v for k, v in event.items() if isinstance(v, (str, int, float, bool)) or v is None}
        return out
    raise UserError("entry_kind_unknown", kind=kind)
