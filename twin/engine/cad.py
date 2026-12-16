"""Креслення поливу «як у CAD»: геометрія → гідравлічне дерево для розв'язувача.

Креслення (усі координати в метрах, локальна система поля; z — висота точки над умовним нулем):

    nodes:    [{id, x, y, z}]                                  точки (вузли) креслення
    source:   {node, type, name?, params}                       джерело води в одній із точок
    links:    [{id, kind, a, b, name?, params}]                 відрізки між точками: pipe | pump | valve | filter | regulator
    emitters: [{id, type, node, name?, path?, params, zone?}]   групи емітерів, приєднані до точки:
              drip_tape — path = одна поливна лінія (довжина = довжина ламаної), params.lines і row_spacing — скільки
                          таких ліній і на якій відстані; sprinkler — path = крило (дощувачів = довжина/крок + 1);
              pivot — path від центру до кінця машини (радіус); nozzle — лише точка
    zones:    [{id, name, polygon, field_id?, area_m2?}]        зони поливу — багатокутники; площа — з геометрії
    settings: {price_uah_kwh, grid_m, origin?: {lat, lon}}

Правила перетворення:
  * обхід у ширину від точки джерела: кожен відрізок стає елементом дерева, «батько» — елемент, що живить його
    верхню точку; якщо обхід приходить у вже відвідану точку — у мережі кільце (помилка з id відрізка);
  * довжина труби = 3D-відстань між її точками (можна задати вручну params.length — тоді вона головна);
    висота кінця труби / регулятора / емітера = z відповідної точки, насоса — z верхньої точки;
  * зона емітера — явна (emitter.zone) або та, чий багатокутник містить точку приєднання чи середину лінії;
  * позиції каталогу (params.catalog) розгортаються в параметри: насос — коефіцієнти кривої, емітер — q, p, x,
    матеріал — коефіцієнт C.
"""

from __future__ import annotations

import copy
import math
from collections import deque

from agrozone.errors import UserError

from . import catalog as cat
from .hydraulics import SPEC

LINK_KINDS = ("pipe", "pump", "valve", "filter", "regulator")
EMITTER_TYPES = ("drip_tape", "sprinkler", "pivot", "nozzle")
SOURCE_TYPES = ("source_tank", "source_well", "source_mains", "source_pond")


# ------------------------------------------------------------------------------ геометрія
def polyline_length(path) -> float:
    return sum(math.dist(p, q) for p, q in zip(path, path[1:]))


def polygon_area(poly) -> float:
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]))) / 2


def contains(poly, pt) -> bool:
    """Точка в багатокутнику (парність перетинів променя)."""
    x, y = pt
    inside = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def _midpoint(path):
    half, run = polyline_length(path) / 2, 0.0
    for p, q in zip(path, path[1:]):
        seg = math.dist(p, q)
        if run + seg >= half and seg > 0:
            t = (half - run) / seg
            return (p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]))
        run += seg
    return tuple(path[0])


# ------------------------------------------------------------------------------ каталог
class CatalogResolver:
    """Шукає позицію каталогу: спершу власні (зі сховища), потім вбудовані."""

    def __init__(self, custom: dict | None = None):
        self.items = dict(cat.BUILTIN)
        self.items.update(custom or {})

    def get(self, item_id, kind):
        item = self.items.get(item_id)
        if not item or item["kind"] != kind:
            raise UserError("catalog_item_missing", item=item_id)
        return item["data"]

    def expand(self, kind, params):
        """Параметри елемента з урахуванням позиції каталогу (явні параметри креслення мають пріоритет)."""
        params = dict(params or {})
        if kind == "pipe" and params.get("material_id"):
            params = {**cat.material_params(self.get(params["material_id"], "material")), **params}
        ref = params.pop("catalog", None)
        if not ref:
            return params
        if kind == "pump":
            return {**cat.pump_params(self.get(ref, "pump")), **{k: v for k, v in params.items() if k in ("z",)}}
        if kind in ("drip_tape", "sprinkler"):
            data = self.get(ref, "emitter")
            if data.get("type") != kind:
                raise UserError("catalog_emitter_type")
            return {**params, **cat.emitter_params(data)}
        return params


# ------------------------------------------------------------------------------ перетворення
def zone_areas(drawing) -> dict:
    return {z["id"]: float(z.get("area_m2") or polygon_area(z.get("polygon") or [])) for z in drawing.get("zones") or []}


def _zone_of(emitter, point, zones):
    if emitter.get("zone"):
        return emitter["zone"]
    probe = _midpoint(emitter["path"]) if len(emitter.get("path") or []) >= 2 else point
    for z in zones:
        if len(z.get("polygon") or []) >= 3 and (contains(z["polygon"], probe) or contains(z["polygon"], point)):
            return z["id"]
    raise UserError("emitter_without_zone", element=emitter.get("name") or emitter["id"])


def _emitter_geometry(e, params):
    """Параметри, що випливають із накресленої лінії емітера."""
    path = e.get("path") or []
    if len(path) < 2:
        return params
    length = polyline_length(path)
    if e["type"] == "drip_tape":
        params.setdefault("length", round(length, 2))
    elif e["type"] == "sprinkler":
        spacing = float(params.get("spacing") or SPEC_DEFAULT["sprinkler"]["spacing"])
        params.setdefault("per_line", max(1, int(length // spacing) + 1))
    elif e["type"] == "pivot":
        params.setdefault("radius", round(length, 1))
    return params


SPEC_DEFAULT = {t: {k: d for k, _, d, _, _ in SPEC[t]["params"]} for t in SPEC}


def to_tree(drawing: dict, custom_catalog: dict | None = None) -> dict:
    """Креслення → дерево для hydraulics.solve. Повертає також відповідність id креслення → id дерева."""
    nodes = {n["id"]: n for n in drawing.get("nodes") or []}
    src = drawing.get("source") or {}
    if src.get("node") not in nodes or src.get("type") not in SOURCE_TYPES:
        raise UserError("net_one_source")
    resolver = CatalogResolver(custom_catalog)
    links = drawing.get("links") or []
    for link in links:
        if link.get("kind") not in LINK_KINDS:
            raise UserError("unknown_element", type=link.get("kind"))
        if link.get("a") not in nodes or link.get("b") not in nodes or link["a"] == link["b"]:
            raise UserError("link_endpoints", element=link.get("id"))
    adjacency = {nid: [] for nid in nodes}
    for link in links:
        adjacency[link["a"]].append(link)
        adjacency[link["b"]].append(link)

    def z_of(nid):
        return float(nodes[nid].get("z") or 0.0)

    src_params = dict(src.get("params") or {})
    if src["type"] in ("source_tank", "source_mains", "source_pond") and "z" not in src_params:
        src_params["z"] = z_of(src["node"])
    tree = [dict(id="source", type=src["type"], parent=None, name=src.get("name"), params=src_params)]
    owner = {src["node"]: "source"}
    used = set()
    queue = deque([src["node"]])
    while queue:
        u = queue.popleft()
        for link in adjacency[u]:
            if link["id"] in used:
                continue
            used.add(link["id"])
            v = link["b"] if link["a"] == u else link["a"]
            if v in owner:
                raise UserError("net_loop", element=link["id"])
            params = resolver.expand(link["kind"], link.get("params"))
            if link["kind"] == "pipe":
                params.pop("material_id", None)
                if not params.get("length"):
                    dx = math.dist((nodes[u]["x"], nodes[u]["y"]), (nodes[v]["x"], nodes[v]["y"]))
                    params["length"] = round(max(math.hypot(dx, z_of(v) - z_of(u)), 0.1), 2)
                params["z"] = z_of(v)
            elif link["kind"] == "regulator":
                params["z"] = z_of(v)
            elif link["kind"] == "pump":
                params.setdefault("z", z_of(u))
            tree.append(dict(id=link["id"], type=link["kind"], parent=owner[u], name=link.get("name"), params=params))
            owner[v] = link["id"]
            queue.append(v)
    zones = drawing.get("zones") or []
    areas = zone_areas(drawing)
    for e in drawing.get("emitters") or []:
        if e.get("type") not in EMITTER_TYPES:
            raise UserError("unknown_element", type=e.get("type"))
        if e.get("node") not in owner:
            raise UserError("emitter_not_connected", element=e.get("name") or e.get("id"))
        params = _emitter_geometry(e, resolver.expand(e["type"], e.get("params")))
        params.pop("row_spacing", None)
        params["z"] = z_of(e["node"])
        point = (nodes[e["node"]]["x"], nodes[e["node"]]["y"])
        tree.append(
            dict(
                id=e["id"],
                type=e["type"],
                parent=owner[e["node"]],
                name=e.get("name"),
                zone=_zone_of(e, point, zones),
                params=params,
            )
        )
    orphans = [link["id"] for link in links if link["id"] not in used]
    if orphans:
        raise UserError("link_not_connected", element=orphans[0])
    return dict(
        nodes=tree,
        zones=[dict(id=z["id"], name=z.get("name"), area_m2=areas[z["id"]], field_id=z.get("field_id")) for z in zones],
        settings=drawing.get("settings") or {},
    )


def bounds(drawing) -> tuple[float, float, float, float]:
    pts = [(n["x"], n["y"]) for n in drawing.get("nodes") or []]
    for e in drawing.get("emitters") or []:
        pts += [tuple(p) for p in e.get("path") or []]
    for z in drawing.get("zones") or []:
        pts += [tuple(p) for p in z.get("polygon") or []]
    if not pts:
        return 0.0, 0.0, 10.0, 10.0
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys)


# ------------------------------------------------------------------------------ шаблони (готові креслення)
def _rect(x0, y0, w, h):
    return [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]]


def _circle(cx, cy, r, n=48):
    return [
        [round(cx + r * math.cos(2 * math.pi * i / n), 2), round(cy + r * math.sin(2 * math.pi * i / n), 2)] for i in range(n)
    ]


def _node(i, x, y, z=0.0):
    return dict(id=i, x=x, y=y, z=z)


def _link(i, kind, a, b, name, **params):
    return dict(id=i, kind=kind, a=a, b=b, name=name, params=params)


def _emitter(i, t, node, name, path=None, **params):
    return dict(id=i, type=t, node=node, name=name, path=path or [], params=params)


TEMPLATES = {
    "dacha_barrel_drip": dict(
        mode="dacha",
        nodes=[_node("n0", 0, 0, 0.5), _node("n1", 1, 0, 0), _node("n2", 2, 0), _node("n3", 12, 0), _node("n4", 12.5, 0)],
        source=dict(node="n0", type="source_tank", name="Barrel 200 l", params=dict(level=0.8, volume_l=200)),
        links=[
            _link("pump", "pump", "n0", "n1", "Barrel pump", catalog="pump_barrel_04"),
            _link("flt", "filter", "n1", "n2", "Disc filter", dp_bar=0.15, q_nom=2.0),
            _link("main", "pipe", "n2", "n3", "PE 20", d_mm=16.6, material="pe", k_minor=3),
            _link("reg", "regulator", "n3", "n4", "Regulator 1 bar", p_set_bar=1.0),
        ],
        emitters=[
            _emitter(
                "tape",
                "drip_tape",
                "n4",
                "Drip tape",
                [[12.5, 0], [12.5, 10]],
                lines=6,
                row_spacing=1.0,
                catalog="drip_1lh",
                d_mm=16,
                slope_m=0,
            )
        ],
        zones=[dict(id="z1", name="Beds", polygon=_rect(12, -0.5, 6, 11), area_m2=60)],
    ),
    "dacha_well_sprinkler": dict(
        mode="dacha",
        nodes=[
            _node("w", 0, -8, -10),
            _node("p", 0, -4, -10),
            _node("j", 0, 2, 0),
            _node("v1", 3, 2),
            _node("g", 31, 2),
            _node("v2", 0, 5),
            _node("t", 0, 18),
            _node("t2", 0, 19),
        ],
        source=dict(node="w", type="source_well", name="Well", params=dict(static_m=8, drawdown_m_per_m3h=1.5, yield_m3_h=2.5)),
        links=[
            _link("pump", "pump", "w", "p", "Submersible pump", catalog="pump_well_075", z=-10),
            _link("riser", "pipe", "p", "j", "Riser PE 32", d_mm=26, material="pe", k_minor=2, length=12),
            _link("v1", "valve", "j", "v1", "Lawn valve", open=True, dp_bar=0.1, q_nom=2),
            _link("p1", "pipe", "v1", "g", "PE 25 to lawn", d_mm=20.4, material="pe", k_minor=4),
            _link("v2", "valve", "j", "v2", "Greenhouse valve", open=True, dp_bar=0.1, q_nom=1),
            _link("p2", "pipe", "v2", "t", "PE 20 to greenhouse", d_mm=16.6, material="pe", k_minor=3),
            _link("reg2", "regulator", "t", "t2", "Regulator 1 bar", p_set_bar=1.0),
        ],
        emitters=[
            _emitter(
                "spr",
                "sprinkler",
                "g",
                "Rotor sprinklers",
                [[31, 2], [40, 2]],
                lines=1,
                catalog="rotor_08",
                d_mm=20.4,
                material="pe",
            ),
            _emitter(
                "drip2",
                "drip_tape",
                "t2",
                "Drip line PC",
                [[0, 19], [6, 19]],
                lines=4,
                row_spacing=1.0,
                catalog="drip_pc_2lh",
                d_mm=13.6,
            ),
        ],
        zones=[
            dict(id="z1", name="Lawn", polygon=_rect(27, -8, 18, 20), area_m2=250),
            dict(id="z2", name="Greenhouse", polygon=_rect(-1, 17.8, 8, 4.5), area_m2=24),
        ],
    ),
    "dacha_hose": dict(
        mode="dacha",
        nodes=[_node("m", 0, 0), _node("h", 25, 0)],
        source=dict(node="m", type="source_mains", name="Mains tap", params=dict(pressure_bar=2.5, max_m3_h=1.5)),
        links=[_link("hose", "pipe", "m", "h", 'Hose 3/4"', d_mm=19, material="hose", k_minor=3)],
        emitters=[_emitter("noz", "nozzle", "h", "Spray nozzle", d_mm=6, cd=0.85)],
        zones=[dict(id="z1", name="Garden", polygon=_rect(20, -4, 10, 8), area_m2=80)],
    ),
    "farm_sprinkler": dict(
        mode="farm",
        nodes=[
            _node("s", 0, 0, -3),
            _node("p", 5, 0),
            _node("f", 10, 0),
            _node("j", 410, 0),
            _node("a", 410, 10),
            _node("b", 420, 0),
            _node("bb", 420, 200, 4),
        ],
        source=dict(node="s", type="source_pond", name="Pond", params=dict(yield_m3_h=250)),
        links=[
            _link("pump", "pump", "s", "p", "Centrifugal pump", catalog="pump_centrifugal_30"),
            _link("flt", "filter", "p", "f", "Screen filter", dp_bar=0.2, q_nom=120),
            _link("main", "pipe", "f", "j", "Main PVC 160", d_mm=146, material="pvc", k_minor=6),
            _link("v1", "valve", "j", "a", "Zone A valve", open=True, dp_bar=0.1, q_nom=60),
            _link("v2", "valve", "j", "b", "Zone B valve", open=True, dp_bar=0.1, q_nom=60),
            _link("p2", "pipe", "b", "bb", "Feeder PVC 110", d_mm=97, material="pvc", k_minor=3),
        ],
        emitters=[
            _emitter(
                "s1",
                "sprinkler",
                "a",
                "Wing A",
                [[410, 10], [410, 280]],
                lines=1,
                catalog="impact_33",
                spacing=18,
                d_mm=104,
                material="aluminium",
            ),
            _emitter(
                "s2",
                "sprinkler",
                "bb",
                "Wing B",
                [[420, 200], [420, 470]],
                lines=1,
                catalog="impact_33",
                spacing=18,
                d_mm=104,
                material="aluminium",
            ),
        ],
        zones=[
            dict(id="z1", name="Zone A", polygon=_rect(401, 0, 18, 300), area_m2=10800),
            dict(id="z2", name="Zone B", polygon=_rect(419.5, 190, 18, 300), area_m2=10800),
        ],
    ),
    "farm_pivot": dict(
        mode="farm",
        nodes=[_node("w", 0, 0, -35), _node("p", 0, 1, -35), _node("c", 600, 0, 2)],
        source=dict(node="w", type="source_well", name="Well", params=dict(static_m=25, drawdown_m_per_m3h=0.08, yield_m3_h=180)),
        links=[
            _link("pump", "pump", "w", "p", "Deep-well pump", catalog="pump_well_45", z=-35),
            _link("main", "pipe", "p", "c", "Main PE 200", d_mm=176, material="pe", k_minor=5),
        ],
        emitters=[
            _emitter(
                "pv",
                "pivot",
                "c",
                "Centre pivot",
                [[600, 0], [1000, 0]],
                outlets=80,
                q_design=120,
                h_nom_bar=1.5,
                d_mm=168,
                wet_width=12,
            )
        ],
        zones=[dict(id="z1", name="Pivot 50 ha", polygon=_circle(600, 0, 400), area_m2=round(math.pi * 400**2))],
    ),
}


def template(key: str) -> dict:
    if key not in TEMPLATES:
        raise UserError("template_unknown", template=key)
    d = copy.deepcopy(TEMPLATES[key])
    d.update(template=key, settings=dict(price_uah_kwh=4.32, grid_m=1.0))
    return d


def templates() -> list[dict]:
    return [dict(id=k, mode=v["mode"]) for k, v in TEMPLATES.items()]
