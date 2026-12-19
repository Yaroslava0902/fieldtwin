"""Сівозміна поля: історія сезонів ділянки → базова сівозміна для аналізу FieldTwin, урожаї з журналу →
спостереження для калібрування, збережений план → культура наступного сезону.

Двійник і FieldTwin мають різні довідники культур: двійник — культури HydroBrain (полив, рослина), FieldTwin —
культури сівозміни (баланс гумусу, ерозія, хвороби, економіка). Відповідність — TO_ROTATION; культури без
пари (газон, сад, виноград, полуниця) у сівозміну не входять і повертаються як пропущені.
"""

from __future__ import annotations

import math
from datetime import date

from agrozone.errors import UserError
from rotation import service as rotation_service
from rotation.schemas import AnalyzeIn

TO_ROTATION = {
    "winter_wheat": "winter_wheat",
    "spring_barley": "spring_barley",
    "maize": "maize",
    "soybean": "soybean",
    "peas": "field_pea",
    "green_beans": "dry_bean",
    "sunflower": "sunflower",
    "winter_rapeseed": "winter_rapeseed",
    "sugar_beet": "sugar_beet",
    "potato": "potato",
    "watermelon": "watermelon",
    "cucumber": "cucumber",
    "tomato": "tomato",
    "pepper": "sweet_pepper",
    "cabbage": "cabbage",
    "carrot": "carrot",
    "onion": "onion",
}
TO_TWIN = {v: k for k, v in TO_ROTATION.items()}
IRRIGATION_METHOD = {
    "drip": "drip",
    "micro_sprinkler": "drip",
    "sprinkler": "sprinkler",
    "center_pivot": "sprinkler",
    "hose": "surface",
    "furrow": "surface",
    "flood": "surface",
}
MAX_SLOTS = 6


class RotationService:
    def __init__(self, store, brain, fields):
        self.store, self.brain, self.fields = store, brain, fields

    def _twin_crop(self, crop_id):
        if crop_id and crop_id.startswith("custom_"):
            return next((c["base"] for c in self.store.custom_crops() if c["id"] == crop_id), crop_id)
        return crop_id

    def baseline(self, plot_id) -> dict:
        """Сезони ділянки за роками → слоти сівозміни (останні 6), урожаї з журналу → спостереження."""
        plot = self.fields.plot(plot_id)
        seasons = sorted(self.store.seasons(plot_id), key=lambda s: s["year"])
        slots, skipped, observations, methods, slope = [], [], [], [], None
        for s in seasons:
            rid = TO_ROTATION.get(self._twin_crop(s["crop"]))
            if not rid:
                skipped.append(dict(year=s["year"], crop=s["crop"]))
                continue
            slots.append(dict(crop=rid, year=s["year"], field_id=s["field_id"]))
            params = self.brain.load_field(s["field_id"])["params"]
            methods.append(params.get("irrigation_method"))
            slope = params.get("slope_deg") if params.get("slope_deg") is not None else slope
            for e in self.store.active_entries(s["field_id"]):
                if e["kind"] == "yield":
                    observations.append(
                        dict(
                            crop=rid,
                            year=s["year"],
                            yield_t_ha=e["payload"]["t_ha"],
                            basis=e["payload"].get("basis"),
                            field_id=s["field_id"],
                        )
                    )
        return dict(
            plot=plot,
            slots=slots[-MAX_SLOTS:],
            skipped=skipped,
            observations=observations,
            method=next((m for m in reversed(methods) if m), None),
            years=[s["year"] for s in seasons],
            slope_pct=None if slope is None else round(math.tan(math.radians(float(slope))) * 100, 2),
        )

    def analyze(self, plot_id, options: dict | None = None) -> dict:
        options = dict(options or {})
        base = self.baseline(plot_id)
        if not base["slots"]:
            raise UserError("rotation_no_history")
        plot = base["plot"]
        constraints = dict(options.pop("constraints", None) or {})
        if base["method"]:
            constraints.setdefault("irrigation", "full")
            constraints.setdefault("irrigation_method", IRRIGATION_METHOD.get(base["method"], "sprinkler"))
        if base["slope_pct"] is not None:
            options.setdefault("slope", dict(mode="dem", pct=base["slope_pct"]))
        body = AnalyzeIn(
            lat=plot["lat"],
            lon=plot["lon"],
            polygon=plot.get("polygon") if len(plot.get("polygon") or []) >= 3 else None,
            rotation=[dict(crop=s["crop"]) for s in base["slots"]],
            constraints=constraints,
            observations=[dict(crop=o["crop"], year=o["year"], yield_t_ha=o["yield_t_ha"]) for o in base["observations"]],
            mode="garden" if (plot.get("area_m2") or 0) < 5000 else "field",
            **options,
        )
        out = rotation_service.analyze(body)
        for strategy in out["strategies"]:
            strategy["twin_crops"] = [TO_TWIN.get(s["crop"]) for s in strategy["slots"]]
        return dict(out, baseline=base, saved_plan=self.store.rotation_plan(plot_id))

    def save_plan(self, plot_id, strategy: dict) -> dict:
        self.fields.plot(plot_id)
        slots = [dict(crop=s["crop"], cover=s.get("cover")) for s in strategy.get("slots") or []]
        if not slots:
            raise UserError("rotation_plan_empty")
        seasons = self.store.seasons(plot_id)
        start = max((s["year"] for s in seasons), default=date.today().year) + 1
        summary = dict(
            archetype=strategy.get("archetype"),
            score=strategy.get("score"),
            start_year=start,
            metrics={k: strategy.get("metrics", {}).get(k) for k in ("water", "income", "soc", "erosion", "nitrogen", "risk")},
        )
        return self.store.save_rotation_plan(plot_id, slots, summary)

    def plan(self, plot_id) -> dict | None:
        self.fields.plot(plot_id)
        return self.store.rotation_plan(plot_id)

    def next_crop(self, plot_id, year: int) -> dict:
        saved = self.plan(plot_id)
        if not saved:
            raise UserError("rotation_no_plan")
        slots = saved["plan"]
        slot = slots[(year - int(saved["summary"]["start_year"])) % len(slots)]
        return dict(slot, year=year, twin_crop=TO_TWIN.get(slot["crop"]))

    def create_next_season(self, plot_id, sowing_date, irrigation_method="drip", mode="beginner") -> dict:
        """Наступний сезон ділянки з культурою за збереженим планом."""
        year = date.fromisoformat(str(sowing_date)[:10]).year
        nxt = self.next_crop(plot_id, year)
        if not nxt["twin_crop"]:
            raise UserError("crop_not_in_twin", crop=nxt["crop"])
        made = self.fields.create_season(plot_id, nxt["twin_crop"], sowing_date, irrigation_method, mode)
        return dict(made, from_plan=nxt)
