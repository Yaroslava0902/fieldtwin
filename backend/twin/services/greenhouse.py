"""Двійник теплиці: налаштування зберігаються на ділянці, мікроклімат рахується для тижня, сезону чи року."""

from __future__ import annotations

import json
from datetime import date, datetime, time, timedelta, timezone

from agrozone.errors import UserError

from ..engine import greenhouse as gh
from ..engine import weather as wxm
from ..engine.crops import databases

MAX_DAYS = 366


class GreenhouseService:
    def __init__(self, store, brain, fields, seasons):
        self.store, self.brain, self.fields, self.seasons = store, brain, fields, seasons
        self._cache = {}

    def _plot(self, plot_id):
        plot = self.fields.plot(plot_id)
        if plot.get("kind") != "greenhouse":
            raise UserError("gh_not_greenhouse")
        return plot

    def config(self, plot_id) -> dict:
        plot = self._plot(plot_id)
        cfg = gh.normalize(plot.get("greenhouse"), plot.get("area_m2"))
        return dict(config=cfg, saved=bool(plot.get("greenhouse")), geometry=gh.geometry(cfg), covers=gh.COVERS,
                    limits={k: [lo, hi] for k, (_, lo, hi) in gh.FIELDS.items()})

    def save(self, plot_id, raw) -> dict:
        plot = self._plot(plot_id)
        cfg = gh.normalize(raw, plot.get("area_m2"))
        self.store.update_plot(plot_id, greenhouse=json.dumps(cfg))
        floor = gh.geometry(cfg)["floor_m2"]
        if abs(floor - float(plot.get("area_m2") or 0)) > 0.5:  # площа ділянки = площа підлоги: від неї рахуються літри поливу
            self.fields.update_plot(plot_id, area_m2=floor)
        return self.config(plot_id)

    def simulate(self, plot_id, raw=None, start=None, days=7, crop=None, field_id=None) -> dict:
        plot = self._plot(plot_id)
        cfg = gh.normalize(raw if raw is not None else plot.get("greenhouse"), plot.get("area_m2"))
        days = int(days)
        if not 1 <= days <= MAX_DAYS:
            raise UserError("number_range", field="days", lo=1, hi=MAX_DAYS)
        try:
            d0 = date.fromisoformat(str(start)[:10]) if start else datetime.now(timezone.utc).date()
        except ValueError:
            raise UserError("date_invalid", value=start) from None
        t0 = datetime.combine(d0, time(0), timezone.utc) - timedelta(hours=2)
        t1 = t0 + timedelta(days=days)
        wx, source = self._weather(plot, t0, t1)
        kc, kc_info = 1.0, dict(kind="full")
        if field_id:
            ctx = self.seasons.context(field_id)
            kc, kc_info = gh.kc_series(wx["times"], ctx.sowing, ctx.crop), dict(kind="season", crop=ctx.crop_id)
        elif crop in databases.CROPS:
            kc = float(databases.CROPS[crop]["kc_mid"])
            kc_info = dict(kind="mid", crop=crop)
        r = gh.simulate(wx, cfg, kc)
        s = gh.summary(r, cfg)
        targets = dict(t_avg=gh.T_AVG, t_min=gh.T_MIN, t_max=gh.T_MAX, rh=gh.RH_OK, rh_rot=gh.RH_ROT,
                       vent_pct=gh.VENT_OK, rad_min=gh.RAD_MIN)
        out = dict(config=cfg, geometry=r["geometry"], summary=s, advice=gh.advice(s, cfg), weather_source=source, crop=kc_info,
                   start=d0.isoformat(), days=days, daily=gh.daily(r) if days > 14 else None, hourly=None, targets=targets)
        if days <= 14:
            keys = ("t", "t_out", "rh", "rh_out", "vpd", "vent", "ach", "heat", "fog", "g_in", "etc", "cond", "t_soil")
            out["hourly"] = {k: [round(float(v), 3) for v in r[k]] for k in keys}
            out["hourly"]["time"] = [t.isoformat() for t in r["times"]]
            # надворі + Kc: з цього браузер сам перераховує тиждень, поки користувач крутить повзунки
            kcs = [float(kc)] * len(r["times"]) if isinstance(kc, float) else [float(v) for v in kc]
            outdoor = dict(t=r["t_out"], rh=r["rh_out"], wind=wx["wind_speed_10m"], g=r["g_out"], kc=kcs)
            out["outdoor"] = {k: [round(float(v), 4) for v in a] for k, a in outdoor.items()}
        return out

    def _weather(self, plot, t0, t1):
        """Реальна погода, де вона є; для майбутніх дат і цілого року — клімат найближчої точки ERA5-Land."""
        now = datetime.now(timezone.utc)
        P = dict(lat=plot["lat"], lon=plot["lon"], alt=150.0)
        future = t1 > now + timedelta(days=7)
        key = (round(plot["lat"], 3), round(plot["lon"], 3), t0.isoformat(), t1.isoformat(), future,
               getattr(self.brain.sources, "epoch", 0), now.strftime("%Y%m%d%H"))
        if key not in self._cache:
            wx, source = wxm.season_weather(self.brain, P, t0, t1, prefer_demo=False)
            idx = [i for i, t in enumerate(wx["times"]) if t0 < t <= t1]
            n = len(wx["times"])
            cut = {k: ([v[i] for i in idx] if isinstance(v, list) else v[idx]) if hasattr(v, "__len__") and len(v) == n else v
                   for k, v in wx.items() if not k.startswith("_")}
            if len(self._cache) > 16:
                self._cache.pop(next(iter(self._cache)))
            self._cache[key] = (cut, source)
        wx, source = self._cache[key]
        return dict(wx), source
