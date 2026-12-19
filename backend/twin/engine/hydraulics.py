"""Конструктор поливу: гідравліка деревоподібної мережі «джерело → насос → труби → клапани → емітери → зони».

Фізика (усе — стандартні інженерні формули, без підгонки):
  * втрати напору в трубі — Гейзен–Вільямс: hf = 10.67·L·Q^1.852 / (C^1.852·D^4.87)  (Q, м³/с; D, м);
    місцеві втрати (фітинги) — K·v²/2g;
  * насос — квадратична характеристика: або H(Q) = H0·(1 − (Q/Qmax)²) за двома числами, або H(Q) = a + b·Q + c·Q²,
    підібрана методом найменших квадратів за точками паспортної кривої (див. catalog.fit_pump);
    ККД — парабола з максимумом біля 55 % Qmax;
  * емітер (крапельниця, дощувач, сопло) — q = k·hˣ (x≈0.5 звичайні, ≈0.05 компенсовані; сопло — отвір);
  * лінія з багатьма виходами (крапельна стрічка, крило дощувачів, кругова машина) рахується «крок за кроком»:
    витрата в кожному відрізку = сума виходів нижче за течією, тиск на кожному виході — свій;
  * рівномірність поливу: CU (Крістіансен) і DU нижньої чверті — за витратами всіх виходів;
  * регулятор тиску обмежує тиск після себе; свердловина — динамічний рівень зростає з відбором.

Розв'язок: невідомі — витрати груп емітерів; для кожної групи «тиск на вході» залежить від усіх витрат (через
спільні труби й насос), а витрата групи — від тиску на вході. Систему розв'язує scipy.optimize.root.
Мережа — дерево (без кілець); для кільцевих мереж потрібен EPANET (окреме завдання).

Вхід розв'язувача — «дерево» {nodes: [{id, type, parent, zone?, name?, params}], zones: [{id, area_m2, ...}]};
креслення з конструктора перетворює на дерево модуль cad. Повідомлення — коди з параметрами (code, ...),
текст для людини складає інтерфейс його мовою.
"""

from __future__ import annotations

import itertools
import math

import numpy as np
from scipy.optimize import root

from agrozone.errors import UserError

G = 9.81
BAR = 10.197  # м водяного стовпа в 1 барі
HW_C = {"pe": 140, "pvc": 150, "steel": 120, "aluminium": 130, "hose": 135, "layflat": 140}

# типи елементів: роль і параметри (ключ, одиниці, типове, мін, макс); підписи — у словниках інтерфейсу
SPEC = {
    "source_tank": dict(
        role="source", params=[("z", "m", 1.0, -5, 30), ("level", "m", 0.8, 0, 10), ("volume_l", "l", 200, 1, 1e7)]
    ),
    "source_well": dict(
        role="source",
        params=[("static_m", "m", 8, 0, 300), ("drawdown_m_per_m3h", "m", 1.5, 0, 50), ("yield_m3_h", "m3/h", 3, 0.05, 1000)],
    ),
    "source_mains": dict(
        role="source",
        params=[("pressure_bar", "bar", 2.5, 0.2, 10), ("max_m3_h", "m3/h", 2.0, 0.1, 1000), ("z", "m", 0, -50, 200)],
    ),
    "source_pond": dict(role="source", params=[("z", "m", -2, -100, 50), ("yield_m3_h", "m3/h", 200, 0.1, 1e5)]),
    # ємність-накопичувач між джерелом і поливом: свердловина повільно наповнює, полив швидко бере з неї
    "buffer_tank": dict(
        role="storage", params=[("z", "m", 1.5, -5, 30), ("level", "m", 1.0, 0, 10), ("volume_l", "l", 2000, 10, 1e7)]
    ),
    "pump": dict(
        role="link",
        params=[("h0", "m", 40, 1, 400), ("qmax", "m3/h", 3.6, 0.1, 5000), ("eff", "", 0.45, 0.1, 0.9), ("z", "m", 0, -300, 100)],
        optional=("a", "b", "c"),
    ),  # коефіцієнти кривої H = a + bQ + cQ² (з точок паспорта)
    "pipe": dict(
        role="link",
        params=[
            ("length", "m", 10, 0.1, 20000),
            ("d_mm", "mm", 20, 4, 1500),
            ("material", "", "pe", None, None),
            ("k_minor", "", 2.0, 0, 200),
            ("z", "m", 0, -300, 300),
        ],
        optional=("hw_c",),
    ),  # власний коефіцієнт Гейзена–Вільямса (матеріал з каталогу)
    "valve": dict(
        role="link", params=[("open", "", True, None, None), ("dp_bar", "bar", 0.15, 0, 3), ("q_nom", "m3/h", 3, 0.01, 5000)]
    ),
    "filter": dict(
        role="link", params=[("dp_bar", "bar", 0.2, 0, 3), ("q_nom", "m3/h", 3, 0.01, 5000), ("clog", "", 1.0, 1, 10)]
    ),
    "regulator": dict(role="link", params=[("p_set_bar", "bar", 1.0, 0.2, 10), ("z", "m", 0, -300, 300)]),
    "junction": dict(role="link", params=[]),
    "drip_tape": dict(
        role="emitter",
        method="drip",
        params=[
            ("lines", "pcs", 6, 1, 5000),
            ("length", "m", 10, 0.5, 500),
            ("spacing", "m", 0.3, 0.05, 5),
            ("q_nom", "l/h", 1.0, 0.1, 30),
            ("h_nom_bar", "bar", 1.0, 0.1, 5),
            ("x", "", 0.5, 0, 1),
            ("d_mm", "mm", 16, 8, 40),
            ("slope_m", "m", 0, -20, 20),
            ("z", "m", 0, -300, 300),
        ],
    ),
    "sprinkler": dict(
        role="emitter",
        method="sprinkler",
        params=[
            ("lines", "pcs", 1, 1, 500),
            ("per_line", "pcs", 2, 1, 200),
            ("spacing", "m", 9, 1, 60),
            ("q_nom", "m3/h", 0.8, 0.01, 100),
            ("h_nom_bar", "bar", 2.5, 0.3, 8),
            ("x", "", 0.5, 0, 1),
            ("radius", "m", 9, 1, 80),
            ("d_mm", "mm", 25, 10, 300),
            ("material", "", "pe", None, None),
            ("z", "m", 0, -300, 300),
        ],
    ),
    "pivot": dict(
        role="emitter",
        method="center_pivot",
        params=[
            ("radius", "m", 400, 50, 1200),
            ("outlets", "pcs", 80, 10, 400),
            ("q_design", "m3/h", 120, 5, 2000),
            ("h_nom_bar", "bar", 1.5, 0.5, 6),
            ("d_mm", "mm", 168, 80, 300),
            ("wet_width", "m", 12, 2, 60),
            ("z", "m", 0, -300, 300),
        ],
    ),
    "nozzle": dict(
        role="emitter", method="hose", params=[("d_mm", "mm", 8, 1, 100), ("cd", "", 0.9, 0.5, 1), ("z", "m", 0, -300, 300)]
    ),
}
METHOD_DU = {"drip": 0.90, "sprinkler": 0.75, "center_pivot": 0.85, "hose": 0.65, "micro_sprinkler": 0.85}


# ------------------------------------------------------------------------------ формули
def hw_loss(q_m3h, length, d_mm, c):
    q = abs(q_m3h) / 3600.0
    d = d_mm / 1000.0
    return 10.67 * length * q**1.852 / (c**1.852 * d**4.87)


def minor_loss(q_m3h, d_mm, k):
    v = velocity(q_m3h, d_mm)
    return k * v * v / (2 * G)


def velocity(q_m3h, d_mm):
    a = math.pi * (d_mm / 1000.0) ** 2 / 4.0
    return abs(q_m3h) / 3600.0 / a


def pump_head(p, q):
    if p.get("a") is not None:
        return p["a"] + p["b"] * q + p["c"] * q * q
    return p["h0"] * (1.0 - (q / p["qmax"]) ** 2)


def pump_qmax(p):
    """Витрата, за якої напір насоса падає до нуля (додатний корінь кривої)."""
    if p.get("a") is None:
        return p["qmax"]
    a, b, c = p["a"], p["b"], p["c"]
    if abs(c) < 1e-12:
        return -a / b if b < 0 else p["qmax"]
    disc = b * b - 4 * a * c
    roots = [(-b + s * math.sqrt(max(disc, 0.0))) / (2 * c) for s in (1, -1)]
    pos = [r for r in roots if r > 0]
    return min(pos) if pos else p["qmax"]


def pipe_c(p):
    return float(p.get("hw_c") or HW_C[p["material"]])


def pump_eff(p, q):
    r = q / pump_qmax(p)
    return float(max(0.12, p["eff"] * (1.0 - ((r - 0.55) / 0.55) ** 2)))


def _par(node, key):
    spec = {k: d for k, _, d, _, _ in SPEC[node["type"]]["params"]}
    return (node.get("params") or {}).get(key, spec.get(key))


def _p(node) -> dict:
    spec = SPEC[node["type"]]
    out = {k: _par(node, k) for k, *_ in spec["params"]}
    for k in spec.get("optional", ()):
        out[k] = (node.get("params") or {}).get(k)
    return out


def label(node) -> str:
    return node.get("name") or node["id"]


# ------------------------------------------------------------------------------ групи емітерів
def _line(h_in, n, spacing, k, x, d_mm, c, slope_m, first_len=None, k_out=None):
    """Одна лінія з n виходами: повертає (витрати виходів м³/год, тиски м). Ітерація «від кінця до входу»."""
    ks = np.full(n, k) if k_out is None else np.asarray(k_out, float)
    seg = np.full(n, spacing)
    seg[0] = spacing / 2 if first_len is None else first_len
    dz = np.linspace(0, slope_m, n) if n > 1 else np.zeros(1)
    q = ks * max(h_in, 0.0) ** x
    h = np.full(n, h_in)
    for _ in range(60):
        flow = np.cumsum(q[::-1])[::-1]  # витрата у відрізку перед кожним виходом
        dq = 10.67 * seg * (flow / 3600.0) ** 1.852 / (c**1.852 * (d_mm / 1000.0) ** 4.87)
        h = h_in - np.cumsum(dq) - dz
        q_new = ks * np.maximum(h, 0.0) ** x
        if np.max(np.abs(q_new - q)) < 1e-9 * max(1.0, q.max()):
            q = q_new
            break
        q = 0.5 * q + 0.5 * q_new
    return q, h


def group_flow(node, h_in, detail=False):
    """Витрата групи емітерів (м³/год) при напорі h_in (м над рівнем групи)."""
    t, p = node["type"], _p(node)
    if t == "nozzle":
        a = math.pi * (p["d_mm"] / 1000) ** 2 / 4
        q = p["cd"] * a * math.sqrt(2 * G * max(h_in, 0.0)) * 3600
        return (q, dict(q_out=np.array([q]), h_out=np.array([h_in]), n=1, depth=np.array([q]))) if detail else q
    if t == "drip_tape":
        n = max(1, int(round(p["length"] / p["spacing"])))
        h_nom = p["h_nom_bar"] * BAR
        k = p["q_nom"] / 1000.0 / h_nom ** p["x"]  # м³/год на вихід
        q1, h1 = _line(h_in, n, p["spacing"], k, p["x"], p["d_mm"], HW_C["pe"], p["slope_m"])
        lines = int(p["lines"])
    elif t == "sprinkler":
        n = int(p["per_line"])
        h_nom = p["h_nom_bar"] * BAR
        k = p["q_nom"] / h_nom ** p["x"]
        q1, h1 = _line(
            h_in, n, p["spacing"], k, p["x"], p["d_mm"], pipe_c(p) if p.get("hw_c") else HW_C.get(p["material"], 140), 0.0
        )
        lines = int(p["lines"])
    elif t == "pivot":
        n = int(p["outlets"])
        r = (np.arange(n) + 0.5) / n * p["radius"]
        h_end = p["h_nom_bar"] * BAR
        k_tot = p["q_design"] / h_end**0.5
        k_out = k_tot * r / r.sum()  # сопла підібрано: витрата ∝ радіусу
        q1, h1 = _line(
            h_in, n, p["radius"] / n, 0.0, 0.5, p["d_mm"], HW_C["steel"], 0.0, first_len=p["radius"] / n / 2, k_out=k_out
        )
        lines = 1
    else:
        raise UserError("unknown_element", type=t)
    q = float(q1.sum() * lines)
    if not detail:
        return q
    # для кругової машини рівномірність — за шаром води, а не витратою сопла: шар ∝ q / радіус
    depth = q1 / r if t == "pivot" else q1
    return q, dict(q_out=q1, h_out=h1, n=len(q1) * lines, lines=lines, depth=depth)


def uniformity(q_out):
    q = np.asarray(q_out, float)
    if q.size < 2 or q.mean() <= 0:
        return 1.0, 1.0
    cu = 1.0 - np.mean(np.abs(q - q.mean())) / q.mean()
    low = np.sort(q)[: max(1, q.size // 4)]
    return float(cu), float(low.mean() / q.mean())


# ------------------------------------------------------------------------------ мережа
def validate(net: dict) -> dict:
    """Перевірка дерева; помилки — UserError з кодом і елементом (id), щоб інтерфейс підсвітив його на кресленні."""
    nodes = net.get("nodes") or []
    if not nodes:
        raise UserError("net_empty")
    ids = [n.get("id") for n in nodes]
    if len(set(ids)) != len(ids) or any(not i for i in ids):
        raise UserError("net_duplicate_id")
    by = {n["id"]: n for n in nodes}
    roots = [n for n in nodes if not n.get("parent")]
    if len(roots) != 1 or SPEC.get(roots[0].get("type"), {}).get("role") != "source":
        raise UserError("net_one_source")
    for n in nodes:
        if n.get("type") not in SPEC:
            raise UserError("unknown_element", type=n.get("type"))
        parent = by.get(n.get("parent")) if n.get("parent") else None
        if n.get("parent") and parent is None:
            raise UserError("net_missing_parent", element=n["id"])
        if parent and SPEC[parent["type"]]["role"] == "emitter":
            raise UserError("net_after_emitter", element=n["id"])
        if parent and SPEC[n["type"]]["role"] == "source":
            raise UserError("net_source_not_first", element=n["id"])
        for k, _, d, lo, hi in SPEC[n["type"]]["params"]:
            v = (n.get("params") or {}).get(k, d)
            if lo is not None and isinstance(v, (int, float)) and not isinstance(v, bool) and not lo <= float(v) <= hi:
                raise UserError("param_range", element=label(n), param=k, min=lo, max=hi)
            if k == "material" and v not in HW_C and not (n.get("params") or {}).get("hw_c"):
                raise UserError("unknown_material", element=label(n), material=v)
    for n in nodes:
        seen, cur = set(), n
        while cur.get("parent"):
            if cur["id"] in seen:
                raise UserError("net_loop", element=n["id"])
            seen.add(cur["id"])
            cur = by[cur["parent"]]
    zones = {z["id"]: z for z in net.get("zones") or []}
    for n in nodes:
        if SPEC[n["type"]]["role"] == "emitter" and n.get("zone") not in zones:
            raise UserError("emitter_without_zone", element=label(n))
    for z in zones.values():
        if not z.get("area_m2") or float(z["area_m2"]) <= 0:
            raise UserError("zone_area_required", zone=z.get("name") or z["id"])
    return by


def _path(by, nid):
    out, cur = [], by[nid]
    while cur.get("parent"):
        cur = by[cur["parent"]]
        out.append(cur)
    return out[::-1]  # від джерела до безпосереднього попередника


def solve(net: dict, active_zones=None, fixed_pump_head=None) -> dict:
    """Робоча точка мережі. active_zones — множина id зон, що поливають одночасно (None = усі з відкритими кранами)."""
    by = validate(net)
    nodes = list(by.values())
    src = next(n for n in nodes if not n.get("parent"))
    emit_all = [n for n in nodes if SPEC[n["type"]]["role"] == "emitter"]
    paths = {e["id"]: _path(by, e["id"]) for e in emit_all}

    def is_on(e):
        if active_zones is not None and e.get("zone") not in active_zones:
            return False
        return all(bool(_par(x, "open")) for x in paths[e["id"]] if x["type"] == "valve")

    emit = [e for e in emit_all if is_on(e)]
    warnings = []
    if not emit:
        return dict(
            ok=True, q_total=0.0, groups={}, nodes={}, zones={}, warnings=[dict(code="all_zones_off")], pump=None, source=None
        )
    # потік через кожен елемент — сума витрат груп нижче
    down = {n["id"]: [e["id"] for e in emit if n in paths[e["id"]] or n["id"] == e["id"]] for n in nodes}

    def heads(qv):
        """Напір на вході кожної групи (м абсолютний) при витратах груп qv."""
        qd = dict(zip([e["id"] for e in emit], qv))
        flow = {nid: sum(qd[e] for e in lst) for nid, lst in down.items()}
        info = {}
        sp = _p(src)
        qs = flow[src["id"]]
        if src["type"] == "source_tank":
            h0 = sp["z"] + sp["level"]
        elif src["type"] == "source_well":
            h0 = -(sp["static_m"] + sp["drawdown_m_per_m3h"] * qs)
        elif src["type"] == "source_mains":
            h0 = sp["z"] + sp["pressure_bar"] * BAR
        else:
            h0 = sp["z"]
        info[src["id"]] = dict(h=h0, q=qs, z=sp.get("z", 0.0) if src["type"] != "source_well" else 0.0)
        order = sorted(nodes, key=lambda n: len(_path(by, n["id"])))
        for n in order:
            if n is src or SPEC[n["type"]]["role"] == "emitter":
                continue
            par = info[n["parent"]]
            q = flow[n["id"]]
            p, t = _p(n), n["type"]
            h, extra = par["h"], {}
            z = par["z"]
            if t == "pump":
                gain = fixed_pump_head if fixed_pump_head is not None else pump_head(p, q)
                h = par["h"] + gain
                z = p["z"]
                extra = dict(gain=gain)
            elif t == "pipe":
                c = pipe_c(p)
                loss = hw_loss(q, p["length"], p["d_mm"], c) + minor_loss(q, p["d_mm"], p["k_minor"])
                h = par["h"] - loss
                z = p["z"]
                extra = dict(loss=loss, v=velocity(q, p["d_mm"]))
            elif t in ("valve", "filter"):
                mult = p.get("clog", 1.0) if t == "filter" else 1.0
                loss = p["dp_bar"] * BAR * mult * (q / p["q_nom"]) ** 2
                h = par["h"] - loss
                extra = dict(loss=loss)
            elif t == "regulator":
                z = p["z"]
                h = min(par["h"] - 0.1, z + p["p_set_bar"] * BAR)
                extra = dict(limited=h < par["h"] - 0.1 - 1e-6)
            info[n["id"]] = dict(h=h, q=q, z=z, **extra)
        for e in emit:
            info[e["id"]] = dict(h=info[e["parent"]]["h"], q=qd[e["id"]], z=_p(e)["z"])
        return info

    def resid(qv):
        qv = np.maximum(qv, 0.0)
        info = heads(qv)
        out = []
        for e, q in zip(emit, qv):
            h_rel = info[e["id"]]["h"] - _p(e)["z"]
            out.append(q - group_flow(e, h_rel))
        return np.array(out)

    # початкове наближення: номінальні витрати
    q0 = []
    for e in emit:
        try:
            q0.append(max(group_flow(e, _par(e, "h_nom_bar") * BAR if _par(e, "h_nom_bar") else 10.0), 1e-3))
        except (TypeError, ValueError):
            q0.append(1.0)
    q0 = np.array(q0)
    sol = root(resid, q0, method="hybr")
    qv = np.maximum(sol.x, 0.0)
    err = float(np.max(np.abs(resid(qv)))) if len(qv) else 0.0
    if not sol.success or err > 1e-4 * max(1.0, qv.sum()):
        sol2 = root(resid, q0 * 0.3, method="lm")
        q2 = np.maximum(sol2.x, 0.0)
        e2 = float(np.max(np.abs(resid(q2))))
        if e2 < err:
            qv, err = q2, e2
    ok = bool(err <= 1e-3 * max(1.0, qv.sum()))
    if not ok:
        warnings.append(dict(code="not_converged"))
    info = heads(qv)
    # групи
    groups, zones = {}, {}
    zone_meta = {z["id"]: z for z in net.get("zones") or []}
    for e, q in zip(emit, qv):
        h_rel = info[e["id"]]["h"] - _p(e)["z"]
        _, det = group_flow(e, h_rel, detail=True)
        cu, du = uniformity(det["depth"])
        p = _p(e)
        h_nom = (p.get("h_nom_bar") or 0) * BAR
        h_rel = float(h_rel)
        g = dict(
            id=e["id"],
            name=label(e),
            type=e["type"],
            zone=e["zone"],
            q_m3_h=round(float(q), 4),
            p_in_bar=round(h_rel / BAR, 3),
            p_min_bar=round(float(det["h_out"].min()) / BAR, 3),
            p_max_bar=round(float(det["h_out"].max()) / BAR, 3),
            outlets=int(det["n"]),
            cu=round(cu, 3),
            du=round(du, 3),
            q_outlet_min=round(float(det["q_out"].min()), 5),
            q_outlet_max=round(float(det["q_out"].max()), 5),
        )
        if e["type"] == "sprinkler":  # перекриття струменів: евристика
            ratio = p["spacing"] / (2 * p["radius"])
            pat = 1.0 - 0.5 * max(0.0, ratio - 0.6)
            g["du_pattern_factor"] = round(pat, 3)
            g["du"] = round(du * pat, 3)
            g["cu"] = round(cu * (1 - 0.35 * max(0.0, ratio - 0.6)), 3)
            if ratio > 0.6:
                warnings.append(
                    dict(code="sprinkler_overlap", element=g["name"], spacing=p["spacing"], diameter=round(2 * p["radius"]))
                )
        if h_nom and h_rel < 0.8 * h_nom:
            warnings.append(dict(code="pressure_low", element=g["name"], p=round(h_rel / BAR, 2), need=round(h_nom / BAR, 2)))
        if h_nom and e["type"] == "drip_tape" and h_rel > 2.5 * h_nom:
            warnings.append(dict(code="pressure_high_drip", element=g["name"], p=round(h_rel / BAR, 1)))
        if e["type"] == "pivot":
            r, w = p["radius"], p["wet_width"]
            # пікова інтенсивність на кінці машини (еліптичний розподіл під соплами): 4/π · 2·Q / (R·w)
            g["peak_rate_mm_h"] = round(float(4 / math.pi * 2 * q / (r * w) * 1000.0), 1) if q > 0 else 0.0
        groups[e["id"]] = g
        z = zones.setdefault(
            e["zone"],
            dict(
                id=e["zone"],
                name=zone_meta[e["zone"]].get("name"),
                area_m2=float(zone_meta[e["zone"]]["area_m2"]),
                field_id=zone_meta[e["zone"]].get("field_id"),
                q_m3_h=0.0,
                q_out=[],
                methods=set(),
            ),
        )
        z["q_m3_h"] += float(q)
        z["q_out"].extend((det["depth"] / max(det["depth"].mean(), 1e-12)).tolist() * (det.get("lines") or 1))
        z["methods"].add(SPEC[e["type"]]["method"])
    for z in zones.values():
        cu, du = uniformity(z.pop("q_out"))
        gs = [g for g in groups.values() if g["zone"] == z["id"]]
        if any("du_pattern_factor" in g for g in gs):
            f = min(g.get("du_pattern_factor", 1.0) for g in gs)
            du *= f
            cu *= 1 - 0.7 * (1 - f)
        meth = sorted(z.pop("methods"))
        z["method"] = meth[0] if len(meth) == 1 else "mixed"
        rate = z["q_m3_h"] / z["area_m2"] * 1000.0
        z.update(
            q_m3_h=round(float(z["q_m3_h"]), 4),
            rate_mm_h=round(float(rate), 2),
            cu=round(float(cu), 3),
            du=round(float(du), 3),
            min_per_10mm=round(10.0 / rate * 60, 1) if rate > 0 else None,
        )
        pk = [g.get("peak_rate_mm_h") for g in gs if g.get("peak_rate_mm_h")]
        if pk:
            z["peak_rate_mm_h"] = max(pk)
    # насос, енергія, джерело
    q_tot = float(qv.sum())
    pump = None
    pumps = [n for n in nodes if n["type"] == "pump"]
    if pumps:
        pn = pumps[0]
        pp = _p(pn)
        gain = float(info[pn["id"]].get("gain", 0.0))
        eff = pump_eff(pp, q_tot)
        kw = 1000 * G * (q_tot / 3600.0) * max(gain, 0.0) / eff / 1000.0
        load = q_tot / pump_qmax(pp)
        pump = dict(
            id=pn["id"], q_m3_h=round(q_tot, 3), head_m=round(gain, 2), eff=round(eff, 3), kw=round(kw, 3), load=round(load, 3)
        )
        if gain < 0:
            warnings.append(dict(code="pump_beyond_curve"))
        elif load > 0.9:
            warnings.append(dict(code="pump_near_max"))
        elif load < 0.15:
            warnings.append(dict(code="pump_near_shutoff"))
        if src["type"] in ("source_well", "source_pond", "source_tank"):
            lift = info[pn["id"]]["z"] - info[src["id"]]["h"]
            if src["type"] != "source_well" and lift > 7.5:
                warnings.append(dict(code="suction_lift", lift=round(lift, 1)))
    sp = _p(src)
    src_out = dict(type=src["type"], q_m3_h=round(q_tot, 3))
    if src["type"] == "source_tank":
        minutes = sp["volume_l"] / 1000.0 / max(q_tot, 1e-9) * 60
        src_out["empty_in_min"] = round(minutes, 1)
    elif src["type"] in ("source_well", "source_pond"):
        src_out["share_of_yield"] = round(q_tot / sp["yield_m3_h"], 3)
        if q_tot > sp["yield_m3_h"]:
            warnings.append(dict(code="source_yield", q=round(q_tot, 2), yield_=sp["yield_m3_h"]))
    elif src["type"] == "source_mains" and q_tot > sp["max_m3_h"]:
        warnings.append(dict(code="mains_limit", q=round(q_tot, 2), max=sp["max_m3_h"]))
    for nid, x in info.items():
        n = by[nid]
        if n["type"] == "pipe" and x.get("v", 0) > (2.5 if _p(n)["material"] == "hose" else 1.6):
            warnings.append(dict(code="pipe_velocity", element=label(n), v=round(x["v"], 1)))
    node_out = {
        nid: dict(
            h=round(float(x["h"]), 3),
            p_bar=round(float(x["h"] - x.get("z", 0.0)) / BAR, 3),
            q_m3_h=round(float(x["q"]), 4),
            v=round(float(x["v"]), 3) if "v" in x else None,
            loss_m=round(float(x["loss"]), 3) if "loss" in x else None,
            limited=bool(x.get("limited")),
        )
        for nid, x in info.items()
    }
    return dict(
        ok=ok,
        residual=float(err),
        q_total=round(q_tot, 4),
        groups=groups,
        zones=zones,
        pump=pump,
        source=src_out,
        nodes=node_out,
        warnings=_unique(warnings),
    )


def _unique(items):
    """Без повторів; числа numpy → звичайні float (для JSON)."""
    seen, out = set(), []
    for w in items:
        w = {k: float(v) if isinstance(v, np.floating) else v for k, v in w.items()}
        key = tuple(sorted(w.items()))
        if key not in seen:
            seen.add(key)
            out.append(w)
    return out


def energy(res: dict, price_uah_kwh: float) -> dict | None:
    """Енергія і вартість: на годину роботи і на 10 мм шару поливу в кожній зоні."""
    pump = res.get("pump")
    if not pump:
        return None
    out = dict(kw=pump["kw"], uah_per_hour=round(pump["kw"] * price_uah_kwh, 2), zones={})
    for z in res["zones"].values():
        if z["rate_mm_h"] > 0:
            h = 10.0 / z["rate_mm_h"]
            out["zones"][z["id"]] = dict(
                kwh_per_10mm=round(pump["kw"] * h, 3), uah_per_10mm=round(pump["kw"] * h * price_uah_kwh, 2)
            )
    return out


def system_curve(net: dict, n=14) -> dict | None:
    """Характеристика насоса і мережі: точки (Q, H) для графіка «насос ↔ мережа» з робочою точкою."""
    pumps = [x for x in net["nodes"] if x["type"] == "pump"]
    if not pumps:
        return None
    pp = _p(pumps[0])
    qs = np.linspace(0, pump_qmax(pp), 30)
    pc = [dict(q=round(float(q), 3), h=round(pump_head(pp, q), 2)) for q in qs]
    sc = []
    for h in np.linspace(0, pump_head(pp, 0.0) * 1.1, n):
        r = solve(net, fixed_pump_head=float(h))
        sc.append(dict(q=round(r["q_total"], 3), h=round(float(h), 2)))
    return dict(pump=pc, system=sc)


def zone_compatibility(net: dict) -> dict:
    """Які зони можна вмикати одночасно: кожна окремо, усі разом і пари (критерій — тиск ≥ 90 % номіналу,
    джерело й насос у межах)."""
    zones = [z["id"] for z in net.get("zones") or []]
    out = dict(single={}, pairs=[], all=None)

    def check(active):
        r = solve(net, active_zones=set(active))
        bad = []
        for g in r["groups"].values():
            node = next(n for n in net["nodes"] if n["id"] == g["id"])
            hn = _par(node, "h_nom_bar")
            if hn and g["p_in_bar"] < 0.9 * hn:
                bad.append(dict(code="pressure_low", element=g["name"], p=g["p_in_bar"], need=hn))
        src = r.get("source") or {}
        if src.get("share_of_yield", 0) > 1:
            bad.append(dict(code="source_yield_short"))
        if r.get("pump") and r["pump"]["load"] > 1.0:
            bad.append(dict(code="pump_overloaded"))
        return dict(ok=bool(not bad and r["ok"]), q_m3_h=r["q_total"], problems=bad)

    for z in zones:
        out["single"][z] = check([z])
    for a, b in itertools.combinations(zones, 2):
        out["pairs"].append(dict(zones=[a, b], **check([a, b])))
    if len(zones) > 2:
        out["all"] = check(zones)
    return out


def field_params(zone: dict) -> dict:
    """Що передати в поле HydroBrain із розрахунку зони: витрата, площа, інтенсивність, спосіб поливу і поправка
    ефективності за розрахованою рівномірністю (DU / типове DU способу, у межах 0.5…1.15)."""
    meth = zone["method"] if zone["method"] in METHOD_DU else "drip"
    ei = float(np.clip(zone["du"] / METHOD_DU[meth], 0.5, 1.15))
    out = dict(
        irrigation_method=meth, flow_rate_m3_h=round(zone["q_m3_h"], 4), area_m2=round(zone["area_m2"], 1), ei_mult=round(ei, 3)
    )
    if meth in ("sprinkler", "center_pivot", "micro_sprinkler"):
        out["application_rate_mm_h"] = zone.get("peak_rate_mm_h") or zone["rate_mm_h"]
    return out


def spec() -> dict:
    """Типи елементів для інтерфейсу: роль, спосіб поливу, параметри з одиницями й межами."""
    return dict(
        types={
            k: dict(
                role=v["role"],
                method=v.get("method"),
                params=[dict(key=a, unit=u, default=d, min=lo, max=hi) for a, u, d, lo, hi in v["params"]],
            )
            for k, v in SPEC.items()
        },
        materials=HW_C,
    )
