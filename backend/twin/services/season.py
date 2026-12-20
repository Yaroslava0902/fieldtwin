"""Сезон як ціле: водний баланс + рослина з двостороннім зв'язком, калібрування рослини, сценарії «що якщо», карта.

Обчислення — у twin.engine (season, plant, weather); тут: зібрати вхідні дані з поля й журналу, закешувати
результат, зберегти версії калібрування. Файл стану HydroBrain не змінюється.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import threading
from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone

import numpy as np

from agrozone.errors import UserError
from hydrobrain import crop as cropm
from hydrobrain.balance import WaterBalanceEngine
from hydrobrain.brain import _concat_weather

from ..engine import calendar as cal
from ..engine import crops as crop_catalog
from ..engine import greenhouse as gh
from ..engine import plant as pl
from ..engine import season as se
from ..engine import weather as wxm
from . import validation

PERENNIAL_DAYS = 200  # «сезон» газону для відображення (вегетація без збирання)


def utcnow():
    return datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)


def _round(x, n=3):
    return None if x is None else round(float(x), n)


@dataclass
class SeasonContext:
    """Усе, що потрібно для прогонів одного сезону: параметри, культура, рослина, вікно, події журналу."""

    field_id: str
    field: dict
    params: dict
    crop: dict
    crop_id: str
    plant: dict
    extras: dict
    sowing: datetime
    season_end: datetime
    events: se.Events
    entries: list
    plant_cal: dict  # дані активного калібрування рослини (порожньо — типові параметри)
    greenhouse: dict | None = None  # конструкція і керування теплиці

    @property
    def speed(self) -> float:
        return float(self.plant_cal.get("speed", 1.0))

    @property
    def plant_multipliers(self) -> dict:
        return dict(ccx_mult=float(self.plant_cal.get("ccx_mult", 1.0)), wp_mult=float(self.plant_cal.get("wp_mult", 1.0)))


class SeasonService:
    def __init__(self, store, brain):
        self.store, self.brain = store, brain
        self._cache, self._lock = {}, threading.Lock()
        self._agro = None

    def as_of(self, field_id):
        """Власна дата ділянки-прикладу (ISO) або None."""
        try:
            return (self.store.season(field_id).get("meta") or {}).get("as_of")
        except KeyError:
            return None

    def now(self, field_id):
        """«Сьогодні» для сезону: ділянка-приклад має свою дату, решта живе за справжнім годинником."""
        as_of = self.as_of(field_id)
        return se.utc(as_of) if as_of else utcnow()

    # ------------------------------------------------------------------ контекст сезону
    @property
    def agro(self) -> dict:
        if self._agro is None:
            self._agro = crop_catalog._agro_db()
        return self._agro

    def base_crop(self, crop_id):
        """Для культури користувача — базова культура (її параметри рослини й архетип у 3D)."""
        if crop_id and crop_id.startswith("custom_"):
            return next((c["base"] for c in self.store.custom_crops() if c["id"] == crop_id), crop_id)
        return crop_id

    def context(self, field_id, until=None) -> SeasonContext:
        f = self.brain.load_field(field_id)
        P = dict(f["params"])
        row = self.store.season(field_id) if self._has_season(field_id) else dict(meta={}, plot_id=None)
        meta = row.get("meta") or {}
        plot_kind, gh_cfg = "field", None
        if row.get("plot_id"):
            with contextlib.suppress(KeyError):
                plot = self.store.plot(row["plot_id"])
                plot_kind = plot.get("kind") or "field"
                if plot_kind == "greenhouse":
                    gh_cfg = gh.normalize(plot.get("greenhouse"), plot.get("area_m2"))
        crop = WaterBalanceEngine(P).crop
        crop_id = (f.get("inputs") or {}).get("crop") or P.get("crop")
        base = self.base_crop(crop_id)
        sowing = se.utc(P["sowing_date"])
        days = PERENNIAL_DAYS if base == "lawn" else float(sum(crop["stages"])) * 1.15
        events, entries = self.events(field_id, f, until)
        calibration = self.store.active_calibration(field_id, "plant")
        extras = pl.agro_extras(base if base in self.agro else crop_id, self.agro)
        # мороз, вік насаджень, середовище (теплиця), огляд стану рослин — з журналу й метаданих сезону
        tz = float(P.get("tz_offset_h") or 2.0)
        frost_obs, winter = {}, []
        for e in entries:
            if e["kind"] == "frost":
                t = se.utc(e["time"])
                day = (t + timedelta(hours=tz)).date().isoformat()
                frost_obs[day] = min(frost_obs.get(day, 99.0), float(e["payload"]["tmin_c"]))
                if t < sowing:
                    winter.append(float(e["payload"]["tmin_c"]))
        health = [e for e in entries if e["kind"] == "health"]
        if health:
            P["plant_health"] = validation.HEALTH_LEVELS.get(int(health[-1]["payload"]["level"]), 1.0)
        planting = meta.get("planting_year")
        year = sowing.year
        extras = dict(extras, crop_key=base, env="greenhouse" if plot_kind == "greenhouse" else "field", frost_obs=frost_obs,
                      winter_tmin=min(winter) if winter else meta.get("winter_tmin"),
                      age_years=(year - int(planting) + 1) if planting else None)
        return SeasonContext(
            field_id,
            f,
            P,
            crop,
            crop_id,
            pl.plant_params(crop_id, base),
            extras,
            sowing,
            sowing + timedelta(days=days),
            events,
            entries,
            (calibration or {}).get("data") or {},
            gh_cfg,
        )

    def _has_season(self, field_id) -> bool:
        try:
            self.store.season(field_id)
            return True
        except KeyError:
            return False

    def events(self, field_id, f, until=None):
        ev = se.Events()
        for e in f["events"].get("fertilizer", []):
            if e.get("origin") == "inputs" and e.get("time"):
                ev.fertilizer.append(dict(time=e["time"], dose_kg_ha=e.get("dose_kg_ha", 0), type=e.get("type", "npk_complex")))
        entries = self.store.active_entries(field_id)
        for e in entries:
            t, p = se.utc(e["time"]), e["payload"]
            if until is not None and t > until:
                continue
            if e["kind"] == "irrigation":
                ev.irrigation.append((t, float(p["amount_mm"]), bool(p.get("cycles"))))
            elif e["kind"] == "sensor":
                ev.sensors.append((t, float(p["theta"]), p.get("depth_cm"), e["id"]))
            elif e["kind"] == "fertilizer":
                ev.fertilizer.append(dict(time=e["time"], dose_kg_ha=p["dose_kg_ha"], type=p["fert_type"]))
            elif e["kind"] == "rain":
                ev.rain.append((t, float(p["mm"])))
        return ev, entries

    def weather(self, ctx: SeasonContext, end, prefer_demo=False):
        wx, src = wxm.season_weather(self.brain, ctx.params, ctx.sowing - timedelta(days=2), end, prefer_demo=prefer_demo)
        if ctx.greenhouse:
            wx, src = self.indoor(ctx, wx), dict(src, greenhouse=True)
        return wx, src

    @staticmethod
    def indoor(ctx, wx):
        return gh.inside_weather(wx, ctx.greenhouse, gh.kc_series(wx["times"], ctx.sowing, ctx.crop))

    # ------------------------------------------------------------------ кеш
    def _cached(self, key_parts, compute):
        key = hashlib.sha1(json.dumps(key_parts, sort_keys=True, default=str).encode()).hexdigest()
        with self._lock:
            if key in self._cache:
                return self._cache[key]
        value = compute()
        with self._lock:
            if len(self._cache) > 48:
                self._cache.pop(next(iter(self._cache)))
            self._cache[key] = value
        return value

    def _key(self, kind, field_id, *extra):
        return [
            kind,
            field_id,
            self.brain.load_field(field_id)["params"],
            self.store.fingerprint(field_id),
            utcnow().isoformat()[:13],
            getattr(self.brain.sources, "offline", False),
            getattr(self.brain.sources, "epoch", 0),
            self._meta_key(field_id),
            *extra,
        ]

    def _meta_key(self, field_id):
        """Метадані сезону й тип ділянки теж впливають на прогін (вік насаджень, теплиця)."""
        try:
            row = self.store.season(field_id)
            plot = self.store.plot(row["plot_id"])
            return [row.get("meta"), plot.get("kind"), plot.get("greenhouse")]
        except KeyError:
            return None

    # ------------------------------------------------------------------ сезон: вода + рослина
    def simulate(self, field_id, prefer_demo=False) -> dict:
        return self._cached(self._key("sim", field_id, prefer_demo), lambda: self._simulate(field_id, prefer_demo))

    def coupled_run(self, ctx: SeasonContext, wx, end):
        """Два проходи: вода за типовою кривою Kc → рослина → поправка Kcb → вода з урахуванням рослини."""
        first = se.replay(ctx.params, wx, ctx.sowing, end, ctx.events, dvs_speed=ctx.speed)
        d1 = se.daily(first)
        plant1 = pl.simulate(d1, ctx.crop, ctx.plant, ctx.extras, ctx.plant_multipliers)
        ratio = pl.hourly_ratio(first["times"], d1["date"], plant1["kc_ratio_daily"], first["tz"])
        run = se.replay(ctx.params, wx, ctx.sowing, end, ctx.events, dvs_speed=ctx.speed, kc_ratio=ratio)
        return run, se.daily(run)

    def _simulate(self, field_id, prefer_demo):
        ctx = self.context(field_id)
        now = self.now(field_id)
        projection = now < ctx.sowing + timedelta(days=2)
        end = ctx.season_end if projection else min(now, ctx.season_end)
        wx, source = self.weather(ctx, end, prefer_demo=prefer_demo)
        run, daily = self.coupled_run(ctx, wx, end)
        daily, harvest = self._trim(ctx, daily)
        observations = self._plant_observations(ctx, daily, run["tz"])
        plant = pl.simulate(
            daily,
            ctx.crop,
            ctx.plant,
            ctx.extras,
            ctx.plant_multipliers,
            obs_cc={o["i"]: (o["cc"], o["sigma"]) for o in observations["cc"]},
        )
        over = now >= ctx.season_end or (harvest is not None and not projection)
        status = "projection" if projection else ("finished" if over else "running")
        return dict(
            field_id=field_id,
            crop=ctx.crop_id,
            crop_name=ctx.crop.get("name_uk"),
            crop_name_en=crop_catalog.name_en(ctx.crop_id),
            status=status,
            sowing=ctx.sowing.isoformat(),
            season_end=ctx.season_end.isoformat(),
            harvest_date=harvest,
            greenhouse=ctx.greenhouse,
            weather_source=dict(source, projection=projection),
            water=self._water_series(daily),
            totals=self._totals(daily),
            theta_fc=run["theta_fc"],
            theta_wp=run["theta_wp"],
            sensors=self._sensor_points(ctx, run),
            k_field=_round(run["k_field"]),
            gauge_used=run["gauge_used"],
            stage_bounds=[_round(x) for x in cropm.stage_bounds(ctx.crop)],
            plant=dict(
                params=dict(ctx.plant, **ctx.extras),
                summary=plant["summary"],
                calibration=self.store.active_calibration(field_id, "plant"),
                daily={
                    k: plant[k]
                    for k in ("cc", "cc_pot", "lai", "height_m", "biomass_g_m2", "yield_g_m2", "ndvi", "ks_exp", "stage")
                },
                obs=self._observations_public(observations, plant, daily),
                pheno_codes=list(pl.PHENO),
            ),
        )

    @staticmethod
    def _trim(ctx, d):
        """Сезон від дня сівби до збирання: без доби перед сівбою, без неповної останньої доби й без «росту» після
        дозрівання. Повертає (ряди, дата збирання за моделлю або None)."""
        dates = d["date"]
        first = str(ctx.params["sowing_date"])[:10]
        a = next((i for i, x in enumerate(dates) if x >= first), 0)
        b, harvest = len(dates), None
        if not ctx.plant.get("perennial") and not cal.is_perennial(ctx.extras.get("crop_key") or ctx.crop_id):
            ripe = next((i for i, v in enumerate(d["dvs"]) if v >= 1.0), None)
            if ripe is not None:
                b, harvest = ripe + 1, dates[ripe]
        if b - a > 2 and harvest is None and d["eto"][b - 1] < 0.02 * max(d["eto"][a:b]):
            b -= 1  # остання доба щойно почалась: показувати її нулі як добу не можна
        return {k: v[a:b] for k, v in d.items()}, harvest

    @staticmethod
    def _water_series(d):
        keys = (
            "date",
            "theta",
            "theta_up",
            "dr",
            "taw",
            "raw",
            "ks",
            "aw_pct",
            "t",
            "tpot",
            "et",
            "eto",
            "rain",
            "irr",
            "dp",
            "ro",
            "dvs",
            "tmean",
            "tmax",
            "tmin",
            "zr",
        )
        return {k: d[k] for k in keys}

    @staticmethod
    def _totals(d):
        return {k: _round(sum(d[k]), 1) for k in ("rain", "irr", "et", "t", "tpot", "eto", "dp", "ro")}

    @staticmethod
    def _sensor_points(ctx, run):
        a, b, off = run["sensor_cal"]
        logs = {log["jid"]: log for log in run["kalman_logs"]}
        out = []
        for t, theta, depth, jid in ctx.events.sensors:
            if run["times"][0] <= t <= run["times"][-1]:
                log = logs.get(jid)
                out.append(
                    dict(
                        time=t.isoformat(),
                        depth_cm=depth,
                        theta_obs=_round(se.sensor_theta(theta, a, b, off), 4),
                        theta_pred=_round(log["theta_pred"], 4) if log else None,
                        accepted=log["accepted"] if log else None,
                        id=jid,
                    )
                )
        return out

    @staticmethod
    def _plant_observations(ctx, daily, tz):
        for e in ctx.entries:
            e["local_date"] = (se.utc(e["time"]) + timedelta(hours=float(tz))).date().isoformat()
        return pl.observations(ctx.entries, daily["date"], ctx.crop)

    @staticmethod
    def _observations_public(ob, plant, daily):
        return dict(
            cc=[
                dict(date=o["date"], cc=_round(o["cc"]), source=o["source"], model=_round(plant["cc"][o["i"]])) for o in ob["cc"]
            ],
            pheno=[
                dict(date=o["date"], code=o["code"], dvs_obs=_round(o["dvs"]), dvs_model=_round(daily["dvs"][o["i"]]))
                for o in ob["pheno"]
            ],
            height=[dict(date=o["date"], h=o["h"], model=_round(plant["height_m"][o["i"]])) for o in ob["height"]],
            yield_=ob["yield_"],
        )

    # ------------------------------------------------------------------ калібрування рослини
    def calibrate_plant(self, field_id) -> dict:
        ctx = self.context(field_id)
        now = self.now(field_id)
        if now < ctx.sowing + timedelta(days=2):
            raise UserError("season_not_started")
        end = min(now, ctx.season_end)
        wx, _ = self.weather(ctx, end)
        run = se.replay(ctx.params, wx, ctx.sowing, end, ctx.events)
        daily = se.daily(run)
        ob = self._plant_observations(ctx, daily, run["tz"])
        result = pl.calibrate(daily, ctx.crop, ctx.plant, ctx.extras, ob)
        result["wp_mult"] = 1.0
        if result["accepted"] or ob["yield_"]:
            sim = pl.simulate(
                daily, ctx.crop, ctx.plant, ctx.extras, dict(ccx_mult=result["ccx_mult"]), dvs_scale=result["speed"]
            )
            factor = pl.yield_factor(sim["summary"]["yield_dry_t_ha"], ob, ctx.extras)
            if factor:
                result.update(yield_=factor, wp_mult=factor["wp_mult"], accepted=True)
                result["notes"].append(dict(code="plant_cal_yield_scale", clipped=factor["clipped"]))
        return self.store.add_calibration(field_id, "plant", result, result["accepted"])

    # ------------------------------------------------------------------ вплив схеми поливу
    def network_effect(self, field_id, net_params: dict, zones: list[dict]) -> dict:
        """Той самий сезон із поливом за порадою: з теперішніми параметрами поля і зі схемою.

        Схема не змінює погоди й потреби рослини. Вона задає спосіб поливу, площу, інтенсивність і рівномірність; від них
        залежить, скільки води подати, щоб рослина отримала своє, і скільки це хвилин та грошей. Якщо схему вже передано
        полю, порівнюємо її з типовою мережею того ж способу (ei_mult = 1)."""
        ctx = self.context(field_id)
        t1 = ctx.season_end
        wx, source = self.weather(ctx, t1)
        keys = ("irrigation_method", "area_m2", "ei_mult", "flow_rate_m3_h", "application_rate_mm_h")
        now = {k: ctx.params.get(k) for k in keys}
        applied = all(_same(now[k], v) for k, v in net_params.items())
        before = dict(net_params, ei_mult=1.0) if applied else {}

        def run(params):
            c = replace(ctx, params={**ctx.params, **params})
            r = self._scenario_run(c, "advice", wx, ctx.sowing, t1, 0, 1)
            eff, _, _ = method_limits(c.params)
            area = float(c.params.get("area_m2") or 0)
            return dict(
                method=c.params.get("irrigation_method"),
                area_m2=area or None,
                efficiency=round(eff, 2),
                per_10mm_net=round(10 / max(eff, 0.3), 1),  # скільки подати, щоб коріння отримало 10 мм
                gross_mm=round(r["irr_mm"]),
                events=r["n_irr"],
                volume_m3=round(r["irr_mm"] * area / 1000.0, 1) if area else None,
                stress_days=r["stress_days"],
                yield_fresh=_round(r["yield_fresh"], 1),
            )

        old, new = run(before), run(net_params)
        total = sum(z["area_m2"] for z in zones)
        hours = kwh = cost = 0.0
        rows = []
        for z in zones:  # зони працюють по черзі
            rate = float(z["rate_mm_h"])
            h = new["gross_mm"] / rate if rate > 0 else 0.0
            hours += h
            kwh += h * (z.get("kw") or 0.0)
            cost += h * (z.get("kw") or 0.0) * (z.get("price") or 0.0)
            rows.append(dict(name=z["name"], area_m2=z["area_m2"], rate_mm_h=rate, du=round(float(z["du"]), 2),
                             q_m3_h=z["q_m3_h"], min_per_10mm=round(600 / rate) if rate > 0 else None))
        plot_area = now["area_m2"]
        return dict(
            applied=applied,
            compare="typical" if applied else "now",
            plot_area_m2=plot_area,
            area_m2=round(total, 1),
            before=old,
            after=new,
            zones=rows,
            hours=round(hours, 1),
            kwh=round(kwh, 1) if kwh else None,
            cost=round(cost) if cost else None,
            weather_source=source,
        )

    # ------------------------------------------------------------------ сценарії «що якщо»
    def scenarios(self, field_id, horizon_days=None, schedule_mm=20.0, schedule_every_days=5, members=None) -> dict:
        ctx = self.context(field_id)
        now = self.now(field_id)
        if now >= ctx.season_end:
            mode, t0, t1 = "retrospective", ctx.sowing, ctx.season_end
        else:
            mode, t0 = "forecast", max(now, ctx.sowing)
            t1 = ctx.season_end if not horizon_days else min(ctx.season_end, t0 + timedelta(days=int(horizon_days)))
        weathers, source = self._scenario_weathers(ctx, mode, t0, t1, members)
        strategies = ["advice", "schedule", "nothing"] if mode == "forecast" else ["actual", "advice", "schedule", "nothing"]
        out = dict(
            mode=mode,
            t0=t0.isoformat(),
            t1=t1.isoformat(),
            weather_source=source,
            members=[m for m, _ in weathers],
            schedule=dict(mm=schedule_mm, every_days=schedule_every_days),
            strategies=[],
            yield_reaches_end=t1 >= ctx.season_end,
        )
        for sid in strategies:
            rows = [self._scenario_run(ctx, sid, w, t0, t1, schedule_mm, schedule_every_days) for _, w in weathers]
            out["strategies"].append(self._scenario_summary(sid, rows))
        return out

    def _scenario_weathers(self, ctx, mode, t0, t1, members):
        if mode == "retrospective":
            wx, source = self.weather(ctx, t1)
            return [("actual", wx)], source
        history = None
        if t0 > ctx.sowing + timedelta(days=1):
            history, _ = self.weather(ctx, t0)
        years = wxm.climate_years()[-int(members) :] if members else wxm.climate_years()
        start = history["times"][-1] if history else ctx.sowing - timedelta(days=2)
        out = []
        for year in years:
            future = wxm.demo_hourly(
                float(ctx.params["lat"]),
                float(ctx.params["lon"]),
                start,
                t1 + timedelta(hours=3),
                float(ctx.params.get("alt") or 150.0),
                year=year,
            )
            future.pop("_demo", None)
            if ctx.greenhouse:
                future = self.indoor(ctx, future)
            out.append((str(year), _concat_weather(history, future) if history else future))
        return out, dict(kind="climate_members", years=list(years))

    def advice_events(self, ctx, wx, t0, t1) -> list[tuple]:
        """Поливи за правилом «за порадою» у вікні [t0, t1) при погоді wx (для тижневого плану)."""
        applied = []
        efficiency, max_mm, tz = method_limits(ctx.params)
        events = se.Events(
            irrigation=[x for x in ctx.events.irrigation if x[0] < t0],
            sensors=[x for x in ctx.events.sensors if x[0] < t0],
            fertilizer=ctx.events.fertilizer,
            rain=ctx.events.rain,
        )
        se.replay(
            ctx.params,
            wx,
            ctx.sowing,
            t1,
            events,
            dvs_speed=ctx.speed,
            controller=advice_controller(t0, t1, tz, efficiency, max_mm, applied),
        )
        return applied

    def forecast_weathers(self, ctx, t0, t1, members=None):
        """Погода на найближчі дні: онлайн — прогноз (один сценарій), офлайн — роки клімату (ансамбль)."""
        wx, source = self.weather(ctx, t1)
        if source.get("kind") == "live":
            return [("forecast", wx)], source
        return self._scenario_weathers(ctx, "forecast", t0, t1, members)

    def _scenario_run(self, ctx, strategy, wx, t0, t1, schedule_mm, schedule_every_days):
        efficiency, max_mm, tz = method_limits(ctx.params)
        irrigations = list(ctx.events.irrigation) if strategy == "actual" else [x for x in ctx.events.irrigation if x[0] < t0]
        sensors = ctx.events.sensors if strategy == "actual" else [x for x in ctx.events.sensors if x[0] < t0]
        applied = []
        controller = None
        if strategy == "schedule":
            t = t0 + timedelta(hours=(30 - (t0.hour + tz)) % 24)
            while t < t1:
                irrigations.append((t, float(schedule_mm), False))
                applied.append((t, float(schedule_mm)))
                t += timedelta(days=int(schedule_every_days))
        elif strategy == "advice":
            controller = advice_controller(t0, t1, tz, efficiency, max_mm, applied)
        events = se.Events(irrigation=irrigations, sensors=sensors, fertilizer=ctx.events.fertilizer, rain=ctx.events.rain)
        run = se.replay(ctx.params, wx, ctx.sowing, t1, events, dvs_speed=ctx.speed, controller=controller)
        d, _ = self._trim(ctx, se.daily(run))
        plant = pl.simulate(d, ctx.crop, ctx.plant, ctx.extras, ctx.plant_multipliers)
        first_day = (t0 + timedelta(hours=tz)).date().isoformat()
        win = [i for i, x in enumerate(d["date"]) if x >= first_day]
        ks = np.asarray(d["ks"])[win] if win else np.array([1.0])
        n_irr = sum(1 for x in events.irrigation if x[0] >= t0) if strategy == "actual" else len(applied)
        return dict(
            irr_mm=float(np.sum(np.asarray(d["irr"])[win])) if win else 0.0,
            n_irr=n_irr,
            stress_days=int(np.sum(ks < 0.8)),
            mean_ks=float(np.mean(ks)),
            losses_mm=float(np.sum(np.asarray(d["dp"])[win]) + np.sum(np.asarray(d["ro"])[win])) if win else 0.0,
            final_aw=float(d["aw_pct"][-1]),
            yield_dry=plant["summary"]["yield_dry_t_ha"],
            yield_fresh=plant["summary"]["yield_fresh_t_ha"],
            biomass=plant["summary"]["biomass_t_ha"],
            aw=[d["aw_pct"][i] for i in win],
            dates=[d["date"][i] for i in win],
        )

    @staticmethod
    def _scenario_summary(strategy, rows):
        def spread(key):
            vals = [r[key] for r in rows if r[key] is not None]
            return None if not vals else dict(med=_round(np.median(vals), 2), lo=_round(min(vals), 2), hi=_round(max(vals), 2))

        longest = max(rows, key=lambda r: len(r["dates"]))
        series = dict(dates=longest["dates"], med=[], lo=[], hi=[])
        if longest["aw"]:
            # у теплий рік культура достигає раніше: після збирання тримаємо останнє значення того року
            n = len(longest["aw"])
            stack = np.array([r["aw"] + [r["aw"][-1]] * (n - len(r["aw"])) for r in rows if r["aw"]])
            series.update(
                med=np.round(np.median(stack, axis=0), 1).tolist(),
                lo=np.round(stack.min(axis=0), 1).tolist(),
                hi=np.round(stack.max(axis=0), 1).tolist(),
            )
        return dict(
            id=strategy,
            aw_series=series,
            **{
                k: spread(k)
                for k in (
                    "irr_mm",
                    "n_irr",
                    "stress_days",
                    "mean_ks",
                    "losses_mm",
                    "final_aw",
                    "yield_dry",
                    "yield_fresh",
                    "biomass",
                )
            },
        )


def _same(old, new) -> bool:
    if old is None or isinstance(new, str):
        return old == new
    return abs(float(old) - float(new)) <= 0.01 * max(1.0, abs(float(new)))


def method_limits(P) -> tuple[float, float, float]:
    """ККД способу поливу (з поправкою рівномірності мережі), найбільша разова норма і часовий пояс поля."""
    eng = WaterBalanceEngine(P)
    efficiency = float(eng.method["ea"]) * float(P.get("ei_mult", 1.0))
    max_mm = float(P.get("max_single_mm") or eng.method["max_mm"])
    return efficiency, max_mm, float(P.get("tz_offset_h") or 2.0)


def advice_controller(t0, t1, tz, efficiency, max_mm, applied):
    """Стратегія «за порадою»: о 06:00 місцевого часу, якщо дефіцит дійшов до порогу RAW, — полив до польової
    вологоємності (брутто з урахуванням ККД системи, не більше максимальної разової норми).
    Кожен полив дописується в applied як (час, мм брутто)."""

    def control(i, times, dr, raw, taw, irr):
        t = times[i]
        if t0 <= t < t1 and int((t.hour + tz) % 24) == 6 and dr > raw * 0.95 and i + 1 < len(irr):
            gross = min(dr / max(efficiency, 0.3), max_mm)
            irr[i + 1] += gross
            applied.append((times[i + 1], gross))

    return control
