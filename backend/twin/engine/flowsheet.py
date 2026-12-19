"""Схема мережі з готових блоків (як у ChemCAD) ↔ креслення для гідравлічного розрахунку.

Схема (координати — пікселі полотна, на гідравліку не впливають):

    blocks:   [{id, type, x, y, name?, params}]
              type — джерело (source_tank | source_well | source_mains | source_pond), обладнання в лінії
              (pump | filter | valve | regulator | junction), група емітерів (drip_tape | sprinkler | pivot | nozzle)
              або зона (zone: params.area_m2, params.field_id). Висота блока над умовним нулем — params.z.
              Емітер належить зоні params.zone (id блока-зони); якщо зона одна — їй.
    streams:  [{id, from, to, kind, name?, params}]   з'єднання «вихід блока → вхід блока»:
              kind = pipe (труба: length, d_mm, material | material_id, k_minor) або direct (без труби).
    settings: {price_uah_kwh}

Порти: джерело — лише вихід; обладнання — вхід і вихід (з виходу може йти кілька з'єднань — розгалуження);
трійник (junction) — один вхід і кілька виходів; емітер — лише вхід; зона — без портів.

compile(): кожен порт — точка креслення; пряме з'єднання зливає дві точки в одну; обладнання — відрізок між
своїми точками входу й виходу; труба — відрізок з явною довжиною; емітер — група в точці входу.
Результат — креслення того самого формату, що й у engine.cad (з полями blocks/streams поруч), тож розрахунок,
застосування до сезонів, DXF і 3D працюють без змін. id елементів креслення = id блоків і з'єднань,
тож результати розрахунку (nodes[id], groups[id]) прив'язуються до блоків і труб напряму.

from_drawing(): старе геометричне креслення або шаблон → блоки: кожна точка стає трійником, обладнання й емітери —
блоками, труби — з'єднаннями з довжиною з геометрії; потім зайві трійники (один вхід, один вихід) прибираються,
а блоки розкладаються деревом зліва направо.
"""

from __future__ import annotations

import contextlib
import math
from collections import deque

from agrozone.errors import UserError

from . import cad

INLINE = ("pump", "filter", "valve", "regulator", "junction")
STORAGE = ("buffer_tank",)
BLOCK_TYPES = (*cad.SOURCE_TYPES, *INLINE, *STORAGE, *cad.EMITTER_TYPES, "zone")
SCALE = 0.1  # м схеми на піксель: лише для DXF і контурів зон, не для гідравліки
DEFAULT_PIPE = dict(length=10.0, d_mm=20.0, material="pe", k_minor=2.0)


def is_flowsheet(drawing: dict) -> bool:
    return isinstance(drawing, dict) and "blocks" in drawing


def _role(t):
    if t in cad.SOURCE_TYPES:
        return "source"
    if t in INLINE:
        return "inline"
    if t in STORAGE:
        return "storage"
    if t in cad.EMITTER_TYPES:
        return "emitter"
    if t == "zone":
        return "zone"
    raise UserError("unknown_element", type=t)


# ------------------------------------------------------------------------------ блоки → креслення
def _with_storage(fs: dict, tank: dict) -> dict:
    """Ємність-накопичувач розриває тиск: полив рахується від неї (як від бака з рівнем води), а гілка
    «джерело → … → ємність» — це лише наповнення (його дебіт порівнюється з витратою поливу)."""
    blocks = {b["id"]: b for b in fs.get("blocks") or []}
    streams = fs.get("streams") or []
    down, queue = set(), deque([tank["id"]])
    while queue:
        u = queue.popleft()
        for s in streams:
            if s.get("from") == u and s.get("to") in blocks and s["to"] not in down:
                down.add(s["to"])
                queue.append(s["to"])
    if tank["id"] in down:
        raise UserError("net_loop", element=tank.get("name") or tank["id"])
    p = dict(tank.get("params") or {})
    as_source = dict(tank, type="source_tank", params=dict(z=float(p.get("z", 1.5)), level=float(p.get("level", 1.0)),
                                                        volume_l=float(p.get("volume_l", 2000))))
    sub_blocks = [as_source] + [b for b in blocks.values() if b["id"] in down or b["type"] == "zone"]
    sub_streams = [s for s in streams if s.get("to") in down and (s.get("from") in down or s.get("from") == tank["id"])]
    sources = [b for b in blocks.values() if _role(b["type"]) == "source"]
    fill_in = any(s.get("to") == tank["id"] for s in streams)
    src = sources[0] if sources else None
    sp = (src or {}).get("params") or {}
    fill_yield = sp.get("yield_m3_h") or sp.get("max_m3_h")
    out = compile(dict(fs, blocks=sub_blocks, streams=sub_streams))
    out.update(blocks=fs.get("blocks") or [], streams=streams, storage=dict(
        tank=tank["id"], name=tank.get("name"), volume_l=as_source["params"]["volume_l"], connected=fill_in,
        fill_source=src["type"] if src else None, fill_source_id=src["id"] if src else None,
        fill_yield_m3_h=float(fill_yield) if fill_yield else None))
    return out


def compile(fs: dict) -> dict:
    blocks = {b["id"]: b for b in fs.get("blocks") or []}
    streams = fs.get("streams") or []
    for b in blocks.values():
        _role(b.get("type"))
    tanks = [b for b in blocks.values() if b["type"] in STORAGE]
    if len(tanks) > 1:
        raise UserError("net_one_storage")
    if tanks:
        return _with_storage(fs, tanks[0])
    sources = [b for b in blocks.values() if _role(b["type"]) == "source"]
    if len(sources) != 1:
        raise UserError("net_one_source")

    # точки: порт = "id:in" / "id:out"; трійник — один спільний порт
    parent = {}

    def port(bid, side):
        b = blocks[bid]
        key = f"{bid}:io" if b["type"] == "junction" else f"{bid}:{side}"
        parent.setdefault(key, key)
        return key

    def find(k):
        while parent[k] != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    incoming = {}
    for s in streams:
        a, b = blocks.get(s.get("from")), blocks.get(s.get("to"))
        if a is None or b is None or a["id"] == b["id"]:
            raise UserError("link_endpoints", element=s.get("name") or s.get("id"))
        if _role(a["type"]) in ("emitter", "zone") or _role(b["type"]) in ("source", "zone"):
            raise UserError("stream_ports", element=s.get("name") or s.get("id"))
        incoming.setdefault(b["id"], []).append(s)
    for ins in incoming.values():
        if len(ins) > 1:
            raise UserError("net_loop", element=ins[1].get("name") or ins[1]["id"])

    for b in blocks.values():
        r = _role(b["type"])
        if r == "source":
            port(b["id"], "out")
        elif r == "inline":
            port(b["id"], "in"), port(b["id"], "out")
        elif r == "emitter":
            port(b["id"], "in")
    for s in streams:
        if s.get("kind", "pipe") == "direct":
            ra, rb = find(port(s["from"], "out")), find(port(s["to"], "in"))
            if ra != rb:
                parent[rb] = ra

    def z_of(b):
        return float((b.get("params") or {}).get("z") or 0.0)

    nodes = {}

    def node_of(bid, side):
        root = find(port(bid, side))
        if root not in nodes:
            b = blocks[bid]
            nodes[root] = dict(id=root, x=round(b.get("x", 0) * SCALE, 2), y=round(-b.get("y", 0) * SCALE, 2), z=z_of(b))
        return root

    for s in streams:  # спільна точка прямого з'єднання — на висоті блока, куди тече вода
        if s.get("kind", "pipe") == "direct":
            nodes[node_of(s["to"], "in")]["z"] = z_of(blocks[s["to"]])
    src = sources[0]
    src_params = {k: v for k, v in (src.get("params") or {}).items()}
    drawing_source = dict(node=node_of(src["id"], "out"), type=src["type"], name=src.get("name"), params=src_params)
    links, emitters, zones = [], [], []
    for b in blocks.values():
        r = _role(b["type"])
        if r == "inline" and b["type"] != "junction":
            params = dict(b.get("params") or {})
            if b["type"] != "pump":
                params.pop("z", None)
            links.append(
                dict(
                    id=b["id"],
                    kind=b["type"],
                    a=node_of(b["id"], "in"),
                    b=node_of(b["id"], "out"),
                    name=b.get("name"),
                    params=params,
                )
            )
        elif r == "inline":
            node_of(b["id"], "in")
    for s in streams:
        if s.get("kind", "pipe") != "pipe":
            continue
        params = {**DEFAULT_PIPE, **(s.get("params") or {})}
        params["length"] = max(float(params.get("length") or DEFAULT_PIPE["length"]), 0.1)
        a, b = node_of(s["from"], "out"), node_of(s["to"], "in")
        if a == b:
            raise UserError("net_loop", element=s.get("name") or s["id"])
        links.append(dict(id=s["id"], kind="pipe", a=a, b=b, name=s.get("name"), params=params))
    zone_blocks = [b for b in blocks.values() if b["type"] == "zone"]
    for b in zone_blocks:
        p = b.get("params") or {}
        x, y, w, h = b.get("x", 0) * SCALE, -b.get("y", 0) * SCALE, 16.0, 8.0
        zones.append(
            dict(
                id=b["id"],
                name=b.get("name"),
                polygon=cad._rect(x, y - h, w, h),
                area_m2=float(p.get("area_m2") or 100.0),
                field_id=p.get("field_id") or None,
            )
        )
    for b in blocks.values():
        if _role(b["type"]) != "emitter":
            continue
        params = dict(b.get("params") or {})
        zone = params.pop("zone", None)
        if not zone and len(zone_blocks) == 1:
            zone = zone_blocks[0]["id"]
        if not zone or zone not in blocks or blocks[zone]["type"] != "zone":
            raise UserError("emitter_without_zone", element=b.get("name") or b["id"])
        emitters.append(
            dict(id=b["id"], type=b["type"], node=node_of(b["id"], "in"), name=b.get("name"), path=[], params=params, zone=zone)
        )
    return dict(
        fs,
        nodes=list(nodes.values()),
        source=drawing_source,
        links=links,
        emitters=emitters,
        zones=zones,
        settings=fs.get("settings") or {},
    )


# ------------------------------------------------------------------------------ креслення → блоки
def from_drawing(d: dict) -> dict:
    nodes = {n["id"]: n for n in d.get("nodes") or []}
    src = d.get("source") or {}
    if src.get("node") not in nodes:
        return dict(blocks=[], streams=[], settings=d.get("settings") or {}, name=d.get("name"))
    z = lambda nid: float(nodes[nid].get("z") or 0.0)  # noqa: E731
    adjacency = {nid: [] for nid in nodes}
    for link in d.get("links") or []:
        if link.get("a") in nodes and link.get("b") in nodes:
            adjacency[link["a"]].append(link)
            adjacency[link["b"]].append(link)
    blocks, streams = {}, []
    sid = "src" if "src" not in nodes else "src_0"
    blocks[sid] = dict(id=sid, type=src["type"], name=src.get("name"), params=dict(src.get("params") or {}))
    at = {src["node"]: sid}  # точка → блок, з виходу якого йде вода в цій точці

    def junction(nid):
        if nid not in at:
            bid = f"j_{nid}"
            blocks[bid] = dict(id=bid, type="junction", name=None, params=dict(z=z(nid)))
            at[nid] = bid
        return at[nid]

    seen, queue = set(), deque([src["node"]])
    while queue:
        u = queue.popleft()
        for link in adjacency[u]:
            if link["id"] in seen:
                continue
            seen.add(link["id"])
            v = link["b"] if link["a"] == u else link["a"]
            up = at[u] if u in at else junction(u)
            params = dict(link.get("params") or {})
            if link["kind"] == "pipe":
                if not params.get("length"):
                    a, b = nodes[u], nodes[v]
                    params["length"] = round(max(math.hypot(math.dist((a["x"], a["y"]), (b["x"], b["y"])), z(v) - z(u)), 0.1), 2)
                params.pop("z", None)
                streams.append(
                    dict(id=link["id"], **{"from": up}, to=junction(v), kind="pipe", name=link.get("name"), params=params)
                )
            else:
                params.setdefault("z", z(v) if link["kind"] == "regulator" else z(u))
                blocks[link["id"]] = dict(id=link["id"], type=link["kind"], name=link.get("name"), params=params)
                streams.append(dict(id=f"c_{link['id']}", **{"from": up}, to=link["id"], kind="direct", params={}))
                if v in at:
                    raise UserError("net_loop", element=link["id"])
                at[v] = link["id"]
            queue.append(v)
    zones = d.get("zones") or []
    areas = cad.zone_areas(d)
    for zn in zones:
        blocks[zn["id"]] = dict(
            id=zn["id"],
            type="zone",
            name=zn.get("name"),
            params=dict(area_m2=round(areas[zn["id"]], 1), field_id=zn.get("field_id")),
        )
    for e in d.get("emitters") or []:
        if e.get("node") not in nodes:
            continue
        up = at.get(e["node"]) or junction(e["node"])
        params = cad._emitter_geometry(e, dict(e.get("params") or {}))
        params.pop("row_spacing", None)
        params["z"] = z(e["node"])
        with contextlib.suppress(UserError):  # без зони — користувач обере її у властивостях
            params["zone"] = cad._zone_of(e, (nodes[e["node"]]["x"], nodes[e["node"]]["y"]), zones)
        blocks[e["id"]] = dict(id=e["id"], type=e["type"], name=e.get("name"), params=params)
        streams.append(dict(id=f"c_{e['id']}", **{"from": up}, to=e["id"], kind="direct", params={}))
    streams = _simplify(blocks, streams)
    fs = dict(blocks=list(blocks.values()), streams=streams, settings=d.get("settings") or {})
    if d.get("template"):
        fs["template"] = d["template"]
    return layout(fs)


def _simplify(blocks, streams):
    """Трійник з одним входом і одним виходом зайвий, якщо хоча б одне з двох з'єднань пряме: зливаємо їх."""
    changed = True
    while changed:
        changed = False
        for bid in [b for b, x in blocks.items() if x["type"] == "junction"]:
            ins = [s for s in streams if s["to"] == bid]
            outs = [s for s in streams if s["from"] == bid]
            if len(ins) != 1 or len(outs) != 1:
                if not ins and not outs:
                    del blocks[bid]
                    changed = True
                continue
            a, b = ins[0], outs[0]
            if a["kind"] == "pipe" and b["kind"] == "pipe":
                continue
            keep = a if a["kind"] == "pipe" else b
            merged = dict(keep, **{"from": a["from"]}, to=b["to"])
            streams = [s for s in streams if s is not a and s is not b] + [merged]
            del blocks[bid]
            changed = True
    return streams


def layout(fs: dict, dx=250, dy=130, x0=40, y0=60) -> dict:
    """Розкладка деревом: джерело зліва, кожне наступне з'єднання — праворуч; листки рівномірно по вертикалі.
    Зони — окремим стовпчиком праворуч, навпроти своїх емітерів."""
    blocks = {b["id"]: b for b in fs["blocks"]}
    children = {}
    for s in fs["streams"]:
        children.setdefault(s["from"], []).append(s["to"])
    roots = [b["id"] for b in fs["blocks"] if b["type"] in cad.SOURCE_TYPES]
    slot = [0]
    depth_max = [0]

    def place(bid, depth, path):
        if bid in path:
            return y0
        b = blocks[bid]
        kids = [k for k in children.get(bid, []) if k in blocks]
        b["x"] = x0 + depth * dx
        depth_max[0] = max(depth_max[0], depth)
        if not kids:
            b["y"] = y0 + slot[0] * dy
            slot[0] += 1
        else:
            ys = [place(k, depth + 1, path | {bid}) for k in kids]
            b["y"] = sum(ys) / len(ys)
        return b["y"]

    for r in roots:
        place(r, 0, frozenset())
    for b in fs["blocks"]:
        if "x" not in b and b["type"] != "zone":
            b["x"], b["y"] = x0, y0 + slot[0] * dy
            slot[0] += 1
    for zb in [b for b in fs["blocks"] if b["type"] == "zone"]:
        ys = [b["y"] for b in fs["blocks"] if (b.get("params") or {}).get("zone") == zb["id"] and "y" in b]
        zb["x"] = x0 + (depth_max[0] + 1) * dx
        zb["y"] = sum(ys) / len(ys) if ys else y0 + slot[0] * dy
    # зони не накладаються одна на одну
    zs = sorted([b for b in fs["blocks"] if b["type"] == "zone"], key=lambda b: b["y"])
    for a, b in zip(zs, zs[1:]):
        b["y"] = max(b["y"], a["y"] + dy)
    for b in fs["blocks"]:
        b["x"], b["y"] = round(b["x"]), round(b["y"])
    return fs


# ------------------------------------------------------------------------------ шаблон зі свердловиною і ємністю
def well_tank_template() -> dict:
    """Дача: свердловина з малим дебітом наповнює ємність-накопичувач; полив — з ємності поверхневим насосом.
    (Варіант «напряму зі свердловини» — шаблон «Дача: свердловина + насос…».)"""
    fs = from_drawing(cad.template("dacha_barrel_drip"))
    for b in fs["blocks"]:
        if b["id"] == "src":
            b.update(type="buffer_tank", name="Storage tank 2000 l", params=dict(z=1.5, level=1.2, volume_l=2000))
        b["x"] = b.get("x", 0) + 500
    fs["blocks"] = [
        dict(id="well", type="source_well", name="Well", x=40, y=60,
             params=dict(static_m=8, drawdown_m_per_m3h=1.5, yield_m3_h=0.8)),
        dict(id="wpump", type="pump", name="Well pump (fill)", params=dict(h0=45, qmax=1.2, eff=0.4, z=-10), x=290, y=60),
        *fs["blocks"],
    ]
    for b in fs["blocks"]:
        if b["type"] == "zone":
            b["params"]["area_m2"] = 120.0
    fs["streams"] = [
        dict(id="c_wpump", **{"from": "well"}, to="wpump", kind="direct", params={}),
        dict(id="fill", **{"from": "wpump"}, to="src", kind="pipe", name="PE 25 fill",
             params=dict(length=15, d_mm=20.4, material="pe", k_minor=3)),
        *fs["streams"],
    ]
    fs.update(template="dacha_well_tank")
    return fs
