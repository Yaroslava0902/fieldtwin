"""Калібрування води з вимірюваним ефектом на показах датчика з журналу.

Експеримент (engine.calibration.experiment) порівнює варіанти A–D на відкладених показах датчика. Результат
зберігається як версія калібрування; застосувати θFC/θWP до поля можна лише явною дією, і лише якщо експеримент
показав, що калібрування справді точніше (apply_recommended).
"""

from __future__ import annotations

from datetime import timedelta

from agrozone.errors import NotFound, UserError

from ..engine import calibration as calm
from ..engine import season as se
from .season import utcnow


class CalibrationService:
    def __init__(self, store, brain, seasons, journal, fields):
        self.store, self.brain, self.seasons, self.journal, self.fields = store, brain, seasons, journal, fields

    def versions(self, field_id, kind=None) -> list[dict]:
        return self.store.calibrations(field_id, kind)

    def toggle(self, cid, active) -> dict:
        try:
            return self.store.set_calibration_active(cid, bool(active))
        except KeyError:
            raise NotFound("calibration", cid) from None

    def water_experiment(self, field_id) -> dict:
        ctx = self.seasons.context(field_id)
        if not ctx.events.sensors:
            raise UserError("experiment_no_sensors")
        last = max(se.utc(s[0]) for s in ctx.events.sensors)
        end = min(max(last + timedelta(hours=3), ctx.sowing + timedelta(days=3)), utcnow())
        wx, source = self.seasons.weather(ctx, end)
        res = self.seasons._cached(
            self.seasons._key("experiment", field_id, source),
            lambda: calm.experiment(ctx.params, wx, ctx.sowing, ctx.events, end=end),
        )
        saved = self.store.add_calibration(
            field_id,
            "water",
            {
                k: res[k]
                for k in (
                    "calibrated",
                    "variants",
                    "best",
                    "ml",
                    "improvement_vs_physics",
                    "n_train",
                    "n_test",
                    "apply_recommended",
                )
            },
            False,
        )
        return dict(res, weather_source=source, saved_id=saved["id"])

    def apply_water(self, field_id, cid) -> dict:
        try:
            c = self.store.calibration(cid)
        except KeyError:
            raise NotFound("calibration", cid) from None
        if c["field_id"] != field_id or c["kind"] != "water":
            raise UserError("calibration_mismatch")
        cal = c["data"]["calibrated"]
        res = self.brain.update_params(field_id, dict(theta_fc=cal["theta_fc"], theta_wp=cal["theta_wp"]), mode="expert")
        self.store.set_calibration_active(cid, True)
        self.journal.add(
            field_id,
            "note",
            payload=dict(
                event=dict(
                    code="soil_calibration_applied",
                    fc_from=cal["base_theta_fc"],
                    fc_to=cal["theta_fc"],
                    wp_from=cal["base_theta_wp"],
                    wp_to=cal["theta_wp"],
                )
            ),
            source="calibration",
        )
        return res
