"""Вкладка «Полив»: порада на 72 год (HydroBrain), план на тиждень по зонах мережі, історія поливів і витрата води.

Порада — без змін фізики HydroBrain: записи дощоміра з журналу замінюють модельні опади. Текст поради інтерфейс
складає мовою користувача з кодів причин (reasons) і дії (action).
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from hydrobrain.sources import SourceError

from ..engine import irrigation_plan as plan
from ..engine import season as se
from ..engine.weather import demo_hourly
from ..engine.weather_sources import NeedBrowser
from .season import utcnow

PLAN_DAYS = 7


class IrrigationService:
    def __init__(self, store, brain, seasons, networks):
        self.store, self.brain, self.seasons, self.networks = store, brain, seasons, networks
        self._epochs = {}

    # ------------------------------------------------------------------ порада HydroBrain (72 год)
    def advice(self, field_id, now=None) -> dict:
        """now — «станом на» (машина часу для завершених сезонів); None — зараз."""
        if now is not None:
            self._rewind(field_id, now)
        self._forget_other_weather(field_id)
        rain = [
            (se.utc(e["time"]), float(e["payload"]["mm"])) for e in self.store.active_entries(field_id) if e["kind"] == "rain"
        ]
        offline = getattr(self.brain.sources, "offline", False)
        weather, notes = None, []
        start = self._season_state(field_id)
        if self._greenhouse(field_id):
            return self._greenhouse_advice(field_id, now, offline)
        if rain and not offline:
            try:
                f = self.brain.load_field(field_id)
                t_now = now or datetime.now(timezone.utc)
                weather = self.brain._weather(f["params"], t_now - timedelta(days=61), int(f["params"].get("horizon_h", 72)))
                n = se.apply_rain_gauge(weather, weather["times"], rain)
                if n:
                    notes.append(dict(code="rain_gauge_used", n=n))
            except NeedBrowser:
                raise
            except SourceError:
                weather = None
        try:
            out = self.brain.recommend(field_id, now=now, weather=weather, season_state=start)
            out["note_codes"] = notes
            return out
        except NeedBrowser:
            raise
        except SourceError:
            pass
        # жодне джерело погоди не відповіло: та сама порада на демо-кліматі ERA5-Land — і інтерфейс про це попереджає.
        # «Зараз» округлюється вгору до години, як у HydroBrain для живої поради: інакше показ датчика, доданий
        # у поточну годину, опинявся б «у майбутньому» і порада його не бачила.
        if now is None:
            now = datetime.now(timezone.utc)
            if now.minute or now.second or now.microsecond:
                now = now.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        P = self.brain.load_field(field_id)["params"]
        wx = demo_hourly(
            float(P["lat"]), float(P["lon"]), now - timedelta(days=60), now + timedelta(hours=96), float(P.get("alt") or 150.0)
        )
        source = wx.pop("_demo")
        n = se.apply_rain_gauge(wx, wx["times"], rain)
        out = self.brain.recommend(field_id, now=now, weather=wx, season_state=start)
        out["note_codes"] = [dict(code="demo_weather", **{k: source[k] for k in ("site", "distance_km")})] + (
            [dict(code="rain_gauge_used", n=n)] if n else []
        )
        out["demo_weather"] = True
        return out

    def _forget_other_weather(self, field_id):
        """Збережений стан поради порахований за певною погодою. Прийшла нова відповідь джерела — рахуємо заново,
        інакше тиждень типового клімату лишився б у стані поля й після появи справжнього прогнозу."""
        epoch = getattr(self.brain.sources, "epoch", 0)
        if self._epochs.get(field_id, epoch) != epoch:
            with self.brain.lock(field_id):
                f = self.brain.load_field(field_id)
                f["state"] = None
                self.brain._save(f)
        self._epochs[field_id] = epoch

    def _season_state(self, field_id):
        """Порада має стартувати з того самого запасу води й фази, які показує двійник, а не з припущення:
        інакше «Сьогодні» і порада суперечили б одне одному."""

        def at(moment):
            water = self.seasons.simulate(field_id)["water"]
            day = moment.date().isoformat()
            before = [i for i, d in enumerate(water["date"]) if d <= day]
            return dict(dr=water["dr"][before[-1]], dvs=water["dvs"][before[-1]]) if before and before[-1] > 0 else None

        return at

    def _greenhouse(self, field_id) -> bool:
        try:
            return self.store.plot(self.store.season(field_id)["plot_id"]).get("kind") == "greenhouse"
        except KeyError:
            return False

    def _greenhouse_advice(self, field_id, now, offline):
        """Теплиця: та сама порада HydroBrain, але на погоді всередині (без дощу, менше сонця й вітру)."""
        f = self.brain.load_field(field_id)
        P = f["params"]
        t_now = now or datetime.now(timezone.utc)
        if now is None and (t_now.minute or t_now.second or t_now.microsecond):
            t_now = t_now.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        demo = None
        wx = None
        if not offline:
            try:
                wx = self.brain._weather(P, t_now - timedelta(days=61), int(P.get("horizon_h", 72)))
            except NeedBrowser:
                raise
            except SourceError:
                wx = None
        if wx is None:
            wx = demo_hourly(float(P["lat"]), float(P["lon"]), t_now - timedelta(days=60), t_now + timedelta(hours=96),
                             float(P.get("alt") or 150.0))
            demo = wx.pop("_demo")
        out = self.brain.recommend(field_id, now=t_now, season_state=self._season_state(field_id),
                                   weather=self.seasons.indoor(self.seasons.context(field_id), wx))
        out["note_codes"] = [dict(code="greenhouse_weather")] + (
            [dict(code="demo_weather", **{k: demo[k] for k in ("site", "distance_km")})] if demo else [])
        if demo:
            out["demo_weather"] = True
        out["greenhouse"] = True
        return out

    def _rewind(self, field_id, now):
        """HydroBrain рахує пораду від збереженого стану й не йде назад у часі. Стан — похідний від журналу
        (його так само скидає кожна зміна журналу), тож для дати раніше за нього стан скидається і
        перераховується від сівби."""
        with self.brain.lock(field_id):
            f = self.brain.load_field(field_id)
            if f.get("state") and se.utc(f["state"]["time"]) > now:
                f["state"] = None
                self.brain._save(f)

    # ------------------------------------------------------------------ план на тиждень
    def weekly_plan(self, field_id, start_hour=6.0, members=None, as_of=None) -> dict:
        """as_of — «станом на» (для завершеного сезону: що двійник запланував би того дня); None — зараз."""
        ctx = self.seasons.context(field_id)
        now = se.utc(as_of) if as_of else utcnow()
        t0 = max(now, ctx.sowing)
        t1 = min(ctx.season_end, t0 + timedelta(days=PLAN_DAYS))
        if t0 >= ctx.season_end:
            return dict(
                status="season_over",
                days=[],
                zones=[],
                totals=None,
                sowing=ctx.sowing.isoformat(),
                season_end=ctx.season_end.isoformat(),
            )
        tz = float(ctx.params.get("tz_offset_h") or 2.0)
        weathers, source = self.seasons.forecast_weathers(ctx, t0, t1, members)
        member_events = {name: self.seasons.advice_events(ctx, wx, t0, t1) for name, wx in weathers}
        first = (t0 + timedelta(hours=tz)).date()
        days = [(first + timedelta(days=i)).isoformat() for i in range((t1 - t0).days + 1)]
        rows = plan.aggregate(member_events, tz, days)
        zones = self.networks.zones_for_field(field_id)
        price = zones[0]["price"] if zones else None
        if not zones:
            zones = self._zones_from_field(ctx.params)
        for row in rows:
            row["runs"] = plan.zone_runs(row, zones, start_hour, price or 0.0)
        return dict(
            status="ok",
            as_of=t0.isoformat(),
            weather_source=source,
            members=len(weathers),
            start_hour=start_hour,
            days=rows,
            zones=zones,
            from_network=bool(price is not None),
            totals=plan.totals(rows),
        )

    @staticmethod
    def _zones_from_field(P) -> list[dict]:
        """Без креслення мережі: одна «зона» = усе поле з витратою з параметрів (якщо її задано)."""
        area, flow = P.get("area_m2"), P.get("flow_rate_m3_h")
        if not area or not flow:
            return []
        return [
            dict(
                id="field",
                name=None,
                area_m2=float(area),
                rate_mm_h=round(float(flow) / float(area) * 1000.0, 2),
                q_m3_h=float(flow),
                kw=None,
                price=None,
            )
        ]

    # ------------------------------------------------------------------ історія і витрата води
    def history(self, field_id) -> dict:
        area = self.brain.load_field(field_id)["params"].get("area_m2")
        rows = []
        for e in self.store.active_entries(field_id):
            if e["kind"] != "irrigation":
                continue
            p = e["payload"]
            rows.append(
                dict(
                    id=e["id"],
                    time=e["time"],
                    mm=p["amount_mm"],
                    recommended_mm=p.get("recommended_mm"),
                    volume_m3=round(p["amount_mm"] * area / 1000.0, 2) if area else p.get("volume_m3"),
                    cycles=bool(p.get("cycles")),
                    source=e["source"],
                    note=p.get("note"),
                )
            )
        rows.sort(key=lambda r: r["time"])
        sim = self.seasons.simulate(field_id)
        w = sim["water"]
        cum = dict(date=w["date"], irr=_cumsum(w["irr"]), rain=_cumsum(w["rain"]), et=_cumsum(w["et"]), tpot=_cumsum(w["tpot"]))
        totals = dict(
            events=len(rows),
            mm=round(sum(r["mm"] for r in rows), 1),
            volume_m3=round(sum(r["volume_m3"] or 0 for r in rows), 2) if rows else 0.0,
            season=sim["totals"],
            area_m2=area,
            followed_advice=sum(1 for r in rows if r["recommended_mm"] is not None),
        )
        return dict(entries=rows, cumulative=cum, totals=totals, weather_source=sim["weather_source"])


def _cumsum(xs):
    out, s = [], 0.0
    for x in xs:
        s += float(x or 0.0)
        out.append(round(s, 1))
    return out
