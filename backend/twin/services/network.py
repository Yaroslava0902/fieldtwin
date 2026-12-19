"""Креслення поливних мереж: збереження, каталоги обладнання, гідравлічний розрахунок, застосування до полів,
експорт DXF і схема для 3D-сцени.

Креслення зберігається як є (геометрія + параметри); розрахунок щоразу будує з нього гідравлічне дерево
(engine.cad.to_tree), тож результат завжди відповідає тому, що накреслено.
"""

from __future__ import annotations

import re
import uuid

from agrozone.errors import NotFound, UserError
from hydrobrain.balance import WaterBalanceEngine

from ..engine import cad, dxf
from ..engine import catalog as cat
from ..engine import flowsheet as fsm
from ..engine import hydraulics as hyd
from ..storage import Store

DEFAULT_PRICE = 4.32  # грн/кВт·год, типовий тариф для населення; змінюється в налаштуваннях креслення


class NetworkService:
    def __init__(self, store: Store, brain, journal):
        self.store, self.brain, self.journal = store, brain, journal

    # ------------------------------------------------------------------ довідники
    @staticmethod
    def spec() -> dict:
        return dict(
            hyd.spec(),
            templates=[*cad.templates(), dict(id="dacha_well_tank", mode="garden")],
            link_kinds=cad.LINK_KINDS,
            emitter_types=cad.EMITTER_TYPES,
            source_types=cad.SOURCE_TYPES,
        )

    @staticmethod
    def template(key) -> dict:
        """Шаблон як схема з блоків (для редактора)."""
        if key == "dacha_well_tank":
            return fsm.well_tank_template()
        return fsm.from_drawing(cad.template(key))

    @staticmethod
    def normalize(drawing: dict) -> dict:
        """Схему з блоків компілюємо в креслення; старе геометричне креслення лишається як є."""
        return fsm.compile(drawing) if fsm.is_flowsheet(drawing) else drawing

    # ------------------------------------------------------------------ каталог
    def _custom_catalog(self) -> dict:
        return {x["id"]: dict(kind=x["kind"], name=x["name"], data=x["data"]) for x in self.store.catalog_items()}

    def catalog(self, kind=None) -> list[dict]:
        items = {**cat.BUILTIN, **self._custom_catalog()}
        return [cat.describe(i, it) for i, it in items.items() if kind in (None, it["kind"])]

    def save_catalog_item(self, kind, name, data, item_id=None) -> dict:
        if item_id in cat.BUILTIN:
            raise UserError("catalog_builtin_readonly")
        clean = cat.validate_item(kind, data)
        item_id = item_id or f"user_{uuid.uuid4().hex[:8]}"
        self.store.save_catalog_item(item_id, kind, str(name or kind)[:80], clean)
        return cat.describe(item_id, dict(kind=kind, name=name, data=clean))

    def delete_catalog_item(self, item_id) -> dict:
        if item_id in cat.BUILTIN:
            raise UserError("catalog_builtin_readonly")
        self.store.delete_catalog_item(item_id)
        return dict(deleted=item_id)

    @staticmethod
    def fit_preview(kind, points, unit="l/h") -> dict:
        return cat.fit_pump(points) if kind == "pump" else cat.fit_emitter(points, unit)

    # ------------------------------------------------------------------ збереження креслень
    def list(self) -> list[dict]:
        return self.store.networks()

    def get(self, nid) -> dict:
        try:
            net = self.store.network(nid)
        except KeyError:
            raise NotFound("network", nid) from None
        if not fsm.is_flowsheet(net["data"]):  # креслення з версій до 2.0.5 відкриваються як блоки
            old = net["data"]
            net["data"] = {**fsm.from_drawing(old), **{k: v for k, v in old.items() if k not in ("blocks", "streams")}}
        return net

    def save(self, name, drawing, nid=None) -> dict:
        drawing = self.normalize(drawing)
        self.tree(drawing)  # не зберігаємо креслення, яке не можна розрахувати
        return self.store.save_network(nid or uuid.uuid4().hex[:10], str(name or "network")[:120], drawing)

    def delete(self, nid) -> dict:
        self.get(nid)
        self.store.delete_network(nid)
        return dict(deleted=nid)

    # ------------------------------------------------------------------ розрахунок
    def tree(self, drawing) -> dict:
        return cad.to_tree(self.normalize(drawing), self._custom_catalog())

    def analyze(self, drawing: dict) -> dict:
        tree = self.tree(drawing)
        res = hyd.solve(tree)
        price = float((drawing.get("settings") or {}).get("price_uah_kwh", DEFAULT_PRICE))
        res.update(
            energy=hyd.energy(res, price),
            curve=hyd.system_curve(tree),
            tree=tree,
            compat=hyd.zone_compatibility(tree) if len(tree["zones"]) > 1 else None,
        )
        self._check_infiltration(res)
        self._storage(self.normalize(drawing), res)
        return res

    def elevation(self, points) -> dict:
        pts = [(float(a), float(b)) for a, b in points][:100]
        if not pts or any(not (-90 <= a <= 90 and -180 <= b <= 180) for a, b in pts):
            raise UserError("points_invalid")
        # SourceError → 503 «джерело недоступне» (офлайн без кешу)
        z = self.brain.sources.elevations([f"{a:.6f}" for a, _ in pts], [f"{b:.6f}" for _, b in pts])
        return dict(elevation=z, source="copernicus_dem_glo90", resolution_m=90)

    @staticmethod
    def _storage(d: dict, res: dict) -> None:
        """Ємність-накопичувач: на скільки хвилин поливу вистачає повної ємності і скільки її наповнювати."""
        st = d.get("storage")
        if not st:
            return
        q = float(res.get("q_total") or 0.0)
        v = float(st["volume_l"]) / 1000.0
        info = dict(st, volume_m3=round(v, 3), q_m3_h=round(q, 3),
                    minutes_full=round(v / q * 60.0, 1) if q > 0 else None,
                    refill_h=round(v / st["fill_yield_m3_h"], 2) if st.get("fill_yield_m3_h") else None)
        res["storage"] = info
        if not st["connected"]:
            res["warnings"].append(dict(code="storage_not_filled", element=st.get("name") or st["tank"]))
        elif st.get("fill_yield_m3_h") and q > st["fill_yield_m3_h"]:
            res["warnings"].append(dict(code="storage_ok_buffer", q=round(q, 2), yield_=st["fill_yield_m3_h"],
                                        minutes=info["minutes_full"], refill=info["refill_h"]))

    def _check_infiltration(self, res) -> None:
        """Інтенсивність дощування зони порівнюється з фільтрацією ґрунту прив'язаного поля: якщо більша — стік."""
        for z in res["zones"].values():
            if not z.get("field_id"):
                continue
            try:
                f = self.brain.load_field(z["field_id"])
            except FileNotFoundError:
                z["field_missing"] = True
                continue
            ksat = float((f.get("soil_hydraulics") or {}).get("ksat_mm_h") or WaterBalanceEngine(f["params"]).hyd["ksat_mm_h"])
            z["ksat_mm_h"] = round(ksat, 1)
            peak = z.get("peak_rate_mm_h") or z["rate_mm_h"]
            if z["method"] in ("sprinkler", "center_pivot", "hose") and peak > ksat:
                res["warnings"].append(dict(code="infiltration_runoff", zone=z["name"] or z["id"], rate=peak, ksat=round(ksat)))

    def export_dxf(self, drawing: dict) -> bytes:
        drawing = self.normalize(drawing)
        try:
            result = hyd.solve(self.tree(drawing))
        except UserError:
            result = None  # креслення експортуємо й без розрахунку
        return dxf.export(drawing, cad.bounds(drawing), result)

    @staticmethod
    def dxf_name(name) -> str:
        return (re.sub(r"[^\w\- ]+", "", str(name or "network"), flags=re.UNICODE).strip() or "network") + ".dxf"

    # ------------------------------------------------------------------ прив'язка до полів
    def apply(self, nid) -> dict:
        """Параметри поливу з розрахунку зон → у прив'язані поля HydroBrain (+ запис у журнал). Якщо поле
        поливають кілька зон, вони об'єднуються: площі й витрати сумуються, спосіб — зони з найбільшою площею."""
        net = self.get(nid)
        res = hyd.solve(self.tree(net["data"]))
        by_field = {}
        for z in res["zones"].values():
            if z.get("field_id"):
                by_field.setdefault(z["field_id"], []).append(z)
        if not by_field:
            raise UserError("no_zone_linked")
        changed = []
        for fid, zones in by_field.items():
            params = hyd.field_params(_merge_zones(zones))
            mode = self.brain.load_field(fid)["mode"]
            self.brain.update_params(fid, params, mode="expert")
            with self.brain.lock(fid):
                f = self.brain.load_field(fid)
                f["mode"] = mode  # режим поля (новачок/експерт) лишається
                self.brain._save(f)
            names = ", ".join(z["name"] or z["id"] for z in zones)
            self.journal.add(
                fid,
                "note",
                payload=dict(event=dict(code="network_applied", network=net["name"], zone=names, **params)),
                source="network",
                resync=False,
            )
            changed.append(dict(field_id=fid, zones=[z["id"] for z in zones], params=params))
        return dict(changed=changed)

    def effect(self, drawing, field_id, seasons) -> dict:
        """Що дасть полю ця схема (ще не збережена чи не застосована)."""
        tree = self.tree(drawing)
        price = float((drawing.get("settings") or {}).get("price_uah_kwh", DEFAULT_PRICE))
        linked = [z["id"] for z in tree["zones"] if z.get("field_id") == field_id]
        if not linked:
            raise UserError("no_zone_linked")
        zones = []
        for zid in linked:
            res = hyd.solve(tree, active_zones={zid})
            z = res["zones"].get(zid)
            if z:
                zones.append(dict(z, name=z["name"] or zid, kw=(res.get("pump") or {}).get("kw"), price=price))
        if not zones or not any(z["rate_mm_h"] > 0 for z in zones):
            raise UserError("zone_no_flow")
        full = hyd.solve(tree)["zones"]  # параметри поля — ті самі, що передасть apply()
        return seasons.network_effect(field_id, hyd.field_params(_merge_zones([full[z] for z in linked if z in full])), zones)

    def zones_for_field(self, field_id) -> list[dict]:
        """Зони всіх креслень, що поливають це поле: інтенсивність і потужність, коли зона працює сама
        (план поливів вмикає зони по черзі)."""
        out = []
        for item in self.store.networks():
            drawing = self.store.network(item["id"])["data"]
            linked = [z["id"] for z in drawing.get("zones") or [] if z.get("field_id") == field_id]
            if not linked:
                continue
            try:
                tree = self.tree(drawing)
            except UserError:
                continue
            price = float((drawing.get("settings") or {}).get("price_uah_kwh", DEFAULT_PRICE))
            for zid in linked:
                res = hyd.solve(tree, active_zones={zid})
                z = res["zones"].get(zid)
                if not z:
                    continue
                out.append(
                    dict(
                        id=zid,
                        name=z["name"] or zid,
                        network_id=item["id"],
                        network=item["name"],
                        area_m2=z["area_m2"],
                        rate_mm_h=z["rate_mm_h"],
                        q_m3_h=z["q_m3_h"],
                        du=z["du"],
                        kw=(res.get("pump") or {}).get("kw"),
                        price=price,
                    )
                )
        return out

    def layout(self, field_id) -> dict | None:
        """Схема для 3D-сцени: перше креслення з зоною цього поля, з розрахунком груп емітерів."""
        for item in self.store.networks():
            drawing = self.store.network(item["id"])["data"]
            zones = {z["id"] for z in drawing.get("zones") or [] if z.get("field_id") == field_id}
            if not zones:
                continue
            try:
                tree = self.tree(drawing)
                res = hyd.solve(tree)
            except UserError:
                continue
            groups = [
                dict(type=n["type"], params=hyd._p(n), zone=n["zone"], name=n.get("name"), result=res["groups"].get(n["id"]))
                for n in tree["nodes"]
                if hyd.SPEC[n["type"]]["role"] == "emitter" and n["zone"] in zones
            ]
            return dict(
                id=item["id"],
                name=item["name"],
                source=drawing["source"]["type"],
                groups=groups,
                pump=res.get("pump"),
                has_pump=any(n["type"] == "pump" for n in tree["nodes"]),
                zones=[res["zones"][z] for z in zones if z in res["zones"]],
            )
        return None


def _merge_zones(zones: list[dict]) -> dict:
    if len(zones) == 1:
        return zones[0]
    area = sum(z["area_m2"] for z in zones)
    flow = sum(z["q_m3_h"] for z in zones)
    main = max(zones, key=lambda z: z["area_m2"])
    peaks = [z.get("peak_rate_mm_h") for z in zones if z.get("peak_rate_mm_h")]
    return dict(
        method=main["method"],
        q_m3_h=flow,
        area_m2=area,
        rate_mm_h=round(flow / area * 1000.0, 2),
        du=sum(z["du"] * z["area_m2"] for z in zones) / area,
        peak_rate_mm_h=max(peaks) if peaks else None,
    )
