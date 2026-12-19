"""Експорт креслення поливу в DXF (AutoCAD R12, ASCII) — відкривається в AutoCAD, LibreCAD, QCAD, DraftSight.

Шари: NODES (точки), PIPES, PUMPS, FITTINGS (кран, фільтр, регулятор), EMITTERS (лінії емітерів), ZONES (контури),
TEXT (підписи), RESULTS (тиск і витрата після розрахунку, якщо передано). Одиниці — метри.
R12 не знає Юнікоду, тому текст кодується в cp1251 і в заголовку стоїть $DWGCODEPAGE ANSI_1251.
"""

from __future__ import annotations

import math

LAYERS = dict(NODES=8, PIPES=5, PUMPS=1, FITTINGS=3, EMITTERS=4, ZONES=2, TEXT=7, RESULTS=6)
KIND_LAYER = dict(pipe="PIPES", pump="PUMPS", valve="FITTINGS", filter="FITTINGS", regulator="FITTINGS")


class _Writer:
    def __init__(self):
        self.lines: list[str] = []

    def pair(self, code, value):
        self.lines += [str(code), value if isinstance(value, str) else _num(value)]

    def text(self) -> str:
        return "\r\n".join(self.lines) + "\r\n"


def _num(v):
    return f"{float(v):.4f}".rstrip("0").rstrip(".") if isinstance(v, float) else str(v)


def _header(w, bounds):
    x0, y0, x1, y1 = bounds
    w.pair(0, "SECTION"), w.pair(2, "HEADER")
    w.pair(9, "$ACADVER"), w.pair(1, "AC1009")
    w.pair(9, "$DWGCODEPAGE"), w.pair(3, "ANSI_1251")
    w.pair(9, "$INSUNITS"), w.pair(70, 6)
    w.pair(9, "$EXTMIN"), w.pair(10, float(x0)), w.pair(20, float(y0))
    w.pair(9, "$EXTMAX"), w.pair(10, float(x1)), w.pair(20, float(y1))
    w.pair(0, "ENDSEC")
    w.pair(0, "SECTION"), w.pair(2, "TABLES")
    w.pair(0, "TABLE"), w.pair(2, "LAYER"), w.pair(70, len(LAYERS))
    for name, color in LAYERS.items():
        w.pair(0, "LAYER"), w.pair(2, name), w.pair(70, 0), w.pair(62, color), w.pair(6, "CONTINUOUS")
    w.pair(0, "ENDTAB"), w.pair(0, "ENDSEC")


def _line(w, layer, a, b):
    w.pair(0, "LINE"), w.pair(8, layer)
    w.pair(10, float(a[0])), w.pair(20, float(a[1])), w.pair(30, float(a[2] if len(a) > 2 else 0.0))
    w.pair(11, float(b[0])), w.pair(21, float(b[1])), w.pair(31, float(b[2] if len(b) > 2 else 0.0))


def _polyline(w, layer, pts, closed=False):
    w.pair(0, "POLYLINE"), w.pair(8, layer), w.pair(66, 1), w.pair(70, 1 if closed else 0)
    for x, y in pts:
        w.pair(0, "VERTEX"), w.pair(8, layer), w.pair(10, float(x)), w.pair(20, float(y))
    w.pair(0, "SEQEND"), w.pair(8, layer)


def _circle(w, layer, c, r):
    w.pair(0, "CIRCLE"), w.pair(8, layer), w.pair(10, float(c[0])), w.pair(20, float(c[1])), w.pair(40, float(r))


def _text(w, layer, at, height, value, angle=0.0):
    w.pair(0, "TEXT"), w.pair(8, layer), w.pair(10, float(at[0])), w.pair(20, float(at[1]))
    w.pair(40, float(height)), w.pair(1, str(value).replace("\n", " ")), w.pair(50, float(angle))


def _offset(path, d):
    """Паралельна копія ламаної на відстані d (для кількох поливних ліній)."""
    (x0, y0), (x1, y1) = path[0], path[-1]
    length = math.hypot(x1 - x0, y1 - y0) or 1.0
    nx, ny = -(y1 - y0) / length, (x1 - x0) / length
    return [(x + nx * d, y + ny * d) for x, y in path]


def export(drawing: dict, bounds, result: dict | None = None) -> bytes:
    """DXF-файл креслення; result — розрахунок мережі (тиск у вузлах і витрата труб для шару RESULTS)."""
    nodes = {n["id"]: n for n in drawing.get("nodes") or []}
    x0, y0, x1, y1 = bounds
    size = max(x1 - x0, y1 - y0, 1.0)
    h = max(size / 120.0, 0.1)
    w = _Writer()
    _header(w, bounds)
    w.pair(0, "SECTION"), w.pair(2, "ENTITIES")
    for z in drawing.get("zones") or []:
        if len(z.get("polygon") or []) >= 3:
            _polyline(w, "ZONES", z["polygon"], closed=True)
            cx = sum(p[0] for p in z["polygon"]) / len(z["polygon"])
            cy = sum(p[1] for p in z["polygon"]) / len(z["polygon"])
            _text(w, "TEXT", (cx, cy), h * 1.4, z.get("name") or z["id"])
    for link in drawing.get("links") or []:
        a, b = nodes[link["a"]], nodes[link["b"]]
        pa, pb = (a["x"], a["y"], a.get("z", 0.0)), (b["x"], b["y"], b.get("z", 0.0))
        _line(w, KIND_LAYER[link["kind"]], pa, pb)
        mid = ((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2)
        angle = math.degrees(math.atan2(pb[1] - pa[1], pb[0] - pa[0]))
        if 90 < angle <= 270 or -270 <= angle < -90:
            angle -= 180
        p = link.get("params") or {}
        tag = link.get("name") or link["id"]
        if link["kind"] == "pipe" and p.get("d_mm"):
            tag += f" D{p['d_mm']:g}"
        _text(w, "TEXT", (mid[0], mid[1] + h * 0.4), h, tag, angle)
        if result and (r := result.get("nodes", {}).get(link["id"])):
            _text(w, "RESULTS", (mid[0], mid[1] - h * 1.4), h * 0.8, f"Q={r['q_m3_h']:g} m3/h", angle)
    src = drawing.get("source") or {}
    for nid, n in nodes.items():
        _circle(w, "NODES", (n["x"], n["y"]), h * (0.8 if nid == src.get("node") else 0.3))
        if n.get("z"):
            _text(w, "TEXT", (n["x"] + h * 0.6, n["y"] - h * 1.2), h * 0.7, f"z={n['z']:g}")
    for e in drawing.get("emitters") or []:
        path = e.get("path") or []
        p = e.get("params") or {}
        if e["type"] == "pivot" and len(path) >= 2:
            _circle(w, "EMITTERS", path[0], math.dist(path[0], path[-1]))
            _line(w, "EMITTERS", tuple(path[0]) + (0.0,), tuple(path[-1]) + (0.0,))
        elif len(path) >= 2:
            lines = int(p.get("lines") or 1)
            step = float(p.get("row_spacing") or (2 * float(p.get("radius") or 1.0)))
            for i in range(lines):
                _polyline(w, "EMITTERS", _offset(path, i * step))
        else:
            n = nodes[e["node"]]
            _circle(w, "EMITTERS", (n["x"], n["y"]), h * 0.5)
        n = nodes[e["node"]]
        _text(w, "TEXT", (n["x"] + h * 0.6, n["y"] + h * 0.6), h, e.get("name") or e["id"])
        if result and (g := result.get("groups", {}).get(e["id"])):
            _text(
                w,
                "RESULTS",
                (n["x"] + h * 0.6, n["y"] - h * 2.4),
                h * 0.8,
                f"p={g['p_in_bar']:g} bar  Q={g['q_m3_h']:g} m3/h  DU={g['du']:g}",
            )
    w.pair(0, "ENDSEC"), w.pair(0, "EOF")
    return w.text().encode("cp1251", errors="replace")
