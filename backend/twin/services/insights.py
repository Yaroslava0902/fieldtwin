"""ML поряд із фізикою для поля (поправка, аномалії, урожай) і «Шлях поля» — що вже зроблено для сезону."""

from __future__ import annotations

from datetime import timedelta

from agrozone.errors import NotFound

from ..engine import field_ml
from ..engine import season as se
from ..engine.weather_sources import NeedBrowser
from .season import utcnow


class InsightsService:
    def __init__(self, store, brain, seasons, networks, fields):
        self.store, self.brain, self.seasons, self.networks, self.fields = store, brain, seasons, networks, fields

    def _season(self, field_id):
        try:
            return self.store.season(field_id)
        except KeyError:
            raise NotFound("season", field_id) from None

    # ------------------------------------------------------------------ ML поряд із фізикою
    def field(self, field_id) -> dict:
        self._season(field_id)
        return self.seasons._cached(self.seasons._key("insights", field_id), lambda: self._compute(field_id))

    def _compute(self, field_id):
        ctx = self.seasons.context(field_id)
        now = utcnow()
        out = dict(field_id=field_id, physics_first=True)
        if now < ctx.sowing + timedelta(days=1):
            out.update(correction=dict(status="not_started", n=0, need=field_ml.MIN_READINGS), anomalies=[])
        else:
            end = min(now, ctx.season_end)
            wx, source = self.seasons.weather(ctx, end)
            # фізика без підтягування до датчика: саме її похибку вчить поправка і з нею порівнюються аномалії
            run = se.replay(ctx.params, wx, ctx.sowing, end, ctx.events, assimilate=False, dvs_speed=ctx.speed)
            out["weather_source"] = source
            out["correction"] = field_ml.residual_model(run, ctx.events, now)
            assim = se.replay(ctx.params, wx, ctx.sowing, end, ctx.events, assimilate=True, dvs_speed=ctx.speed)
            out["anomalies"] = field_ml.anomalies(run, ctx.events, assim)
        sim = self.seasons.simulate(field_id)
        history = self._yield_history(field_id)
        out["yield"] = field_ml.yield_forecast(sim["plant"]["summary"], history, ctx.crop_id)
        actual = self._observed_yield(field_id)
        if actual and out["yield"].get("status") == "ok":
            out["yield"]["observed"] = actual
        return out

    def _observed_yield(self, field_id):
        ys = [e for e in self.store.active_entries(field_id) if e["kind"] == "yield"]
        if not ys:
            return None
        e = sorted(ys, key=lambda e: e["time"])[-1]
        return dict(t_ha=e["payload"]["t_ha"], basis=e["payload"].get("basis", "fresh"), time=e["time"])

    def _yield_history(self, field_id, limit=6):
        """Минулі сезони з записаним урожаєм: відношення «факт / модель» у тій самій основі (сира чи суха маса)."""
        out = []
        for s in sorted(self.store.seasons(), key=lambda s: s["year"], reverse=True):
            if s["field_id"] == field_id or len(out) >= limit:
                continue
            obs = self._observed_yield(s["field_id"])
            if not obs:
                continue
            try:
                summary = self.seasons.simulate(s["field_id"])["plant"]["summary"]
            except NeedBrowser:
                raise
            except Exception:  # noqa: BLE001 — сезон без погоди/параметрів просто не враховуємо
                continue
            model = summary.get("yield_fresh_t_ha") if obs["basis"] == "fresh" else summary.get("yield_dry_t_ha")
            if not model or model <= 0:
                continue
            out.append(dict(season=s["field_id"], year=s["year"], crop=s["crop"], basis=obs["basis"], observed_t_ha=obs["t_ha"],
                            model_t_ha=round(model, 2), ratio=round(obs["t_ha"] / model, 3)))
        return out

    # ------------------------------------------------------------------ шлях поля
    def progress(self, field_id) -> dict:
        season = self._season(field_id)
        params = self.fields.params(field_id)
        ask = sum(1 for p in params["params"] if p["category"] == "ask" and (params["mode"] == "expert" or p["beginner"]))
        basics = ("crop", "sowing_date", "irrigation_method", "lat", "lon", "area_m2")
        user = sum(1 for p in params["params"] if p["user"] and p["key"] not in basics)
        entries = self.store.active_entries(field_id)
        kinds = {}
        for e in entries:
            kinds[e["kind"]] = kinds.get(e["kind"], 0) + 1
        last = self.brain.load_field(field_id).get("last_recommendation") or {}
        zones = self.networks.zones_for_field(field_id)
        plan = self.store.rotation_plan(season["plot_id"])
        steps = [
            dict(key="params", done=user > 0 or ask == 0, ask=ask, user=user),
            dict(key="journal", done=len(entries) > 0, entries=len(entries), kinds=kinds),
            dict(key="irrigation", done=bool(last.get("time")), last=last.get("time"), action=last.get("action")),
            dict(key="network", done=bool(zones), zones=len(zones)),
            dict(key="analysis", done=bool(plan), rotation_plan=bool(plan)),
        ]
        nxt = next((s["key"] for s in steps if not s["done"]), None)
        return dict(field_id=field_id, steps=steps, next=nxt, done=sum(s["done"] for s in steps), total=len(steps))
