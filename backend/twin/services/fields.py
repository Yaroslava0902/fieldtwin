"""Ділянки й сезони.

Ділянка — місце (координати, контур, площа); сезон — одна культура в одному році, технічно поле HydroBrain.
Створення сезону = створення поля HydroBrain із координатами ділянки + рядок у таблиці seasons.
"""

from __future__ import annotations

import math
from datetime import date, datetime, timedelta, timezone

from agrozone.errors import NotFound, UserError
from hydrobrain import GROUP_NAMES, HydroBrain, input_schema
from hydrobrain.sources import SourceError

from ..engine import calendar as cal
from ..engine import crops
from ..engine import season as se
from ..engine.weather_sources import NeedBrowser
from ..storage import PLOT_KINDS, Store

# Звідки значення, словами користувача. «За замовчуванням» не показується: параметр або з карти (API за координатами),
# або розрахований (з ґрунту, культури, геології, датчика), або ваш; решта — «уточніть» (модель поки бере типове),
# необов'язкові виміри і налаштування моделі (лише в режимі експерта).
MODEL_SETTINGS = {
    "sigma_sens", "sigma_spat", "sigma_meas", "sigma_geo", "mc_samples", "horizon_h", "weather_model", "use_ensemble",
    "pstress_calibration", "forecast_core", "cn_lambda", "dev_mode", "gs_ref", "tz_offset_h", "albedo", "co2_ppm",
    "surface_storage_mm", "hydrophobicity",
}
OPTIONAL_MEASUREMENTS = {
    "lai_measured", "gs", "plant_density", "plant_density_opt", "sensor_calib", "sensor_offset", "sensor_calibrated",
}
FROM_CROP = {"kc_mid_override": ("kcb_mid", None), "zr_max_override": ("zr", 1)}
FROM_SOIL = {"theta_fc": "theta_fc", "theta_wp": "theta_wp", "ksat_mm_h": "ksat_mm_h", "hsg": "hsg"}


def _category(key, source):
    if source == "user":
        return "user"
    if source == "api":
        return "map"
    if source in ("derived", "preset", "sensor"):
        return "calc"
    if key in MODEL_SETTINGS:
        return "model"
    if key in OPTIONAL_MEASUREMENTS:
        return "optional"
    if key in FROM_CROP:
        return "calc"
    return "ask"


# Параметри, якими керує не форма параметрів, а інші частини двійника:
#   lat/lon — координати ділянки (спільні для всіх її сезонів), fertilizers — записи «Добрива» в журналі.
LOCKED_PARAMS = {"lat": "plot", "lon": "plot", "fertilizers": "journal"}


def polygon_area_m2(polygon) -> float:
    """Площа контуру [[lat, lon], …] у м² (локальна рівнопроміжна проєкція, точно для ділянок до кількох км)."""
    pts = [(float(a), float(b)) for a, b in polygon]
    lat0 = sum(a for a, _ in pts) / len(pts)
    xy = [(b * 111320 * math.cos(math.radians(lat0)), a * 110540) for a, b in pts]
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(xy, xy[1:] + xy[:1]))) / 2


def _check_polygon(polygon):
    if len(polygon) < 3 or any(not (-90 <= float(a) <= 90 and -180 <= float(b) <= 180) for a, b in polygon):
        raise UserError("polygon_invalid")


class FieldService:
    def __init__(self, store: Store, brain: HydroBrain):
        self.store, self.brain = store, brain

    # ------------------------------------------------------------------ ділянки
    def create_plot(self, name, lat, lon, area_m2=None, polygon=None, kind="field", farm_id=None) -> dict:
        if polygon:
            _check_polygon(polygon)
            area_m2 = area_m2 or round(polygon_area_m2(polygon), 1)
        if kind not in PLOT_KINDS:
            raise UserError("plot_kind_unknown", kind=kind)
        if farm_id:
            self.farm(farm_id)
        return self.store.add_plot(name or "Ділянка", float(lat), float(lon), area_m2, polygon, kind, farm_id)

    def update_plot(self, plot_id, **fields) -> dict:
        self.plot(plot_id)
        if "kind" in fields and fields["kind"] not in PLOT_KINDS:
            raise UserError("plot_kind_unknown", kind=fields["kind"])
        if fields.get("farm_id"):
            self.farm(fields["farm_id"])
        if "name" in fields:
            fields["name"] = (fields["name"] or "").strip()[:80] or "Ділянка"
        if fields.get("area_m2"):
            for s in self.store.seasons(plot_id):  # площа ділянки — спільна для всіх її сезонів
                self.brain.update_params(s["field_id"], dict(area_m2=float(fields["area_m2"])), mode="expert")
        return self.store.update_plot(plot_id, **fields)

    def delete_plot(self, plot_id) -> dict:
        self.plot(plot_id)
        seasons = self.store.seasons(plot_id)
        for s in seasons:
            self._drop_field(s["field_id"])
        self.store.delete_plot(plot_id)
        return dict(deleted=plot_id, seasons=len(seasons))

    def _drop_field(self, field_id) -> None:
        import os

        try:
            with self.brain.lock(field_id):
                os.remove(self.brain._path(field_id))  # інакше adopt_orphans поверне поле як нову ділянку
        except (OSError, ValueError):
            pass
        self.store.delete_season(field_id)

    # ------------------------------------------------------------------ господарства
    def farms(self) -> list[dict]:
        plots = self.store.plots()
        return [dict(f, plots=[p["id"] for p in plots if p.get("farm_id") == f["id"]]) for f in self.store.farms()]

    def farm(self, farm_id) -> dict:
        try:
            return self.store.farm(farm_id)
        except KeyError:
            raise NotFound("farm", farm_id) from None

    def create_farm(self, name, data=None) -> dict:
        return self.store.add_farm((name or "").strip()[:80] or "Господарство", data or {})

    def update_farm(self, farm_id, name=None, data=None) -> dict:
        self.farm(farm_id)
        return self.store.update_farm(farm_id, name=(name or "").strip()[:80] or None, data=data)

    def delete_farm(self, farm_id) -> dict:
        self.farm(farm_id)
        self.store.delete_farm(farm_id)
        return dict(deleted=farm_id)

    # ------------------------------------------------------------------ агрокалендар
    def check_sowing(self, plot_id, crop, sowing_date) -> dict:
        plot = self.plot(plot_id)
        try:
            d = date.fromisoformat(str(sowing_date)[:10])
        except ValueError:
            raise UserError("date_invalid", value=sowing_date) from None
        env = "greenhouse" if plot.get("kind") == "greenhouse" else "field"
        return cal.check_sowing(self._crop_key(crop), d, plot["lat"], 150.0, env)

    def suggest_sowing(self, crop, lat, kind="field", today=None) -> dict:
        today = today or date.today()
        key = self._crop_key(crop)
        if cal.is_perennial(key):
            year = today.year if today.month < 10 else today.year + 1
            return dict(perennial=True, year=year, sowing_date=cal.budbreak(key, year, lat).isoformat(), window=None)
        year = today.year
        while True:
            a, b = cal.window(key, year, lat)
            if kind == "greenhouse" and cal.info(key)["kind"] == "warm":  # під плівкою висаджують на місяць раніше
                a, b = a - timedelta(days=30), b
            if b >= today:
                break
            year += 1
        return dict(perennial=False, year=year, sowing_date=max(a + (b - a) / 3, today).isoformat(),
                    window=[a.isoformat(), b.isoformat()])

    def calendar(self, plot_id, crop, year) -> dict:
        plot = self.plot(plot_id)
        key = self._crop_key(crop)
        ci = cal.info(key)
        w = cal.window(key, int(year), plot["lat"])
        out = dict(crop=crop, kind=ci["kind"], transplant=bool(ci.get("transplant")),
                   frost=cal.frost_dates(plot["lat"], int(year)), thresholds=list(ci["frost"]), cycle_days=cal.cycle_days(key),
                   window=[w[0].isoformat(), w[1].isoformat()] if w else None)
        if ci["kind"] == "perennial":
            out["budbreak"] = cal.budbreak(key, int(year), plot["lat"]).isoformat()
            out["bearing"] = ci.get("bearing")
        return out

    def _crop_key(self, crop) -> str:
        if crop and crop.startswith("custom_"):
            return next((c["base"] for c in self.store.custom_crops() if c["id"] == crop), crop)
        return crop

    def plot(self, plot_id) -> dict:
        try:
            return self.store.plot(plot_id)
        except KeyError:
            raise NotFound("plot", plot_id) from None

    def set_outline(self, plot_id, polygon, use_area=False) -> dict:
        _check_polygon(polygon)
        area = round(polygon_area_m2(polygon), 1)
        fields = dict(polygon=[[float(a), float(b)] for a, b in polygon])
        if use_area:
            fields["area_m2"] = area
        plot = self.store.update_plot(self.plot(plot_id)["id"], **fields)
        return dict(plot, outline_area_m2=area)

    def tree(self) -> list[dict]:
        """Ділянки з їхніми сезонами (для вибору в шапці)."""
        self.adopt_orphans()
        by_plot = {}
        for s in self.store.seasons():
            by_plot.setdefault(s["plot_id"], []).append(s)
        return [dict(p, seasons=sorted(by_plot.get(p["id"], []), key=lambda s: s["year"])) for p in self.store.plots()]

    # ------------------------------------------------------------------ сезони
    def create_season(self, plot_id, crop, sowing_date, irrigation_method="drip", mode="beginner", extra_inputs=None,
                      year=None, planting_year=None):
        plot = self.plot(plot_id)
        if crop not in crops.known_ids(self.store):
            raise UserError("crop_unknown", crop=crop)
        key = self._crop_key(crop)
        perennial = cal.is_perennial(key)
        if not sowing_date:
            if not (perennial and year):
                raise UserError("param_required", key="sowing_date")
            sowing_date = cal.budbreak(key, int(year), plot["lat"]).isoformat()  # відновлення вегетації (оцінка)
        check = self.check_sowing(plot_id, crop, sowing_date)
        if check["level"] == "error":
            raise UserError("sowing_" + check["code"], **{k: check[k] for k in ("need_days", "available_days", "latest", "window")
                                                          if check.get(k) is not None}, crop=crop)
        if planting_year and int(planting_year) > date.fromisoformat(str(sowing_date)[:10]).year:
            raise UserError("planting_after_season", planting_year=planting_year)
        inputs = dict(
            lat=plot["lat"],
            lon=plot["lon"],
            crop=crop,
            sowing_date=str(sowing_date),
            irrigation_method=irrigation_method,
            **(extra_inputs or {}),
        )
        if plot.get("area_m2"):
            inputs["area_m2"] = plot["area_m2"]

        try:  # рельєф потрібен одразу; якщо його має принести браузер, відповідь 425 піде раніше за будь-який запис
            self.brain.sources.terrain(plot["lat"], plot["lon"])
        except NeedBrowser:
            raise
        except SourceError:
            pass  # типові значення з позначкою «уточніть» поставить HydroBrain
        year = date.fromisoformat(str(sowing_date)[:10]).year
        made = self.brain.create_field(inputs, mode=mode, name=f"{plot['name']} · {year}")
        meta = dict(calendar=dict(level=check["level"], code=check["code"]))
        if perennial and planting_year:
            meta["planting_year"] = int(planting_year)
        self.store.add_season(made["field_id"], plot_id, year, crop, meta)
        self.mark_adopted(made["field_id"])
        return dict(made, plot_id=plot_id, year=year, crop=crop, calendar=check)

    def set_as_of(self, field_id, as_of) -> dict:
        """Ділянка-приклад: уся ділянка рахується так, ніби сьогодні ця дата. Майбутнє і час до сівби не дозволені."""
        self._season_row(field_id)
        t, now = se.utc(as_of), datetime.now(timezone.utc)
        sowing = se.utc(self.brain.load_field(field_id)["params"]["sowing_date"])
        if not sowing + timedelta(days=3) <= t <= now:
            raise UserError("as_of_range", lo=(sowing + timedelta(days=3)).date().isoformat(), hi=now.date().isoformat())
        self.store.update_season_meta(field_id, as_of=t.isoformat())
        return self.season(field_id)

    def update_season(self, field_id, name=None, planting_year=None) -> dict:
        self._season_row(field_id)
        changes = {}
        if name is not None:
            changes["name"] = name.strip()[:80] or None
        if planting_year is not None:
            changes["planting_year"] = int(planting_year)
        self.store.update_season_meta(field_id, **changes)
        return self.season(field_id)

    def delete_season(self, field_id) -> dict:
        self._season_row(field_id)
        self._drop_field(field_id)
        return dict(deleted=field_id)

    def season(self, field_id) -> dict:
        try:
            season = self.store.season(field_id)
        except KeyError:
            raise NotFound("season", field_id) from None
        field = self.brain.load_field(field_id)
        return dict(
            season,
            area_m2=field["params"].get("area_m2"),
            method=field["params"].get("irrigation_method"),
            sowing_date=field["params"].get("sowing_date"),
            plot=self.plot(season["plot_id"]),
            perennial=cal.is_perennial(self._crop_key(season["crop"])),
        )

    # ------------------------------------------------------------------ параметри сезону (усі параметри HydroBrain)
    def params(self, field_id) -> dict:
        """Усі параметри сезону: значення, звідки взято (ви / API / довідник / за замовчуванням / розраховано) і опис полів."""
        self._season_row(field_id)
        f = self.brain.load_field(field_id)
        user = {k: v for k, v in (f.get("inputs") or {}).items() if v is not None and v != ""}
        prov = f.get("provenance") or {}
        hyd = f.get("soil_hydraulics") or {}
        crop = crops.databases.CROPS.get(f["params"].get("crop")) or {}
        rows = []
        for spec in input_schema("expert"):
            key = spec["key"]
            source = (prov.get(key) or {}).get("source", "default")
            value, note = f["params"].get(key), (prov.get(key) or {}).get("note", "")
            if value is None and key in FROM_SOIL and hyd.get(FROM_SOIL[key]) is not None:
                value = hyd[FROM_SOIL[key]]  # розраховане з текстури ґрунту (Saxton & Rawls) — показуємо число, а не порожнє поле
            if value is None and key in FROM_CROP and source != "user":
                ck, idx = FROM_CROP[key]
                cv = crop.get(ck)
                value = cv[idx] if idx is not None and cv is not None else cv
                note = note or "з профілю культури"
            if key == "crop":
                spec = dict(spec, options=crops.form_options(self.store))
            rows.append(dict(spec, value=value, source=source, category=_category(key, source), note=note,
                             user=key in user and key not in LOCKED_PARAMS, locked=LOCKED_PARAMS.get(key)))
        return dict(field_id=field_id, mode=f.get("mode", "beginner"), groups=GROUP_NAMES, params=rows,
                    warnings=f.get("warnings") or [], soil_hydraulics=hyd)

    def set_params(self, field_id, values=None, reset=None, mode=None) -> dict:
        """Задати параметри вручну (values) або повернути автоматичне значення (reset). Решта — як були."""
        season = self._season_row(field_id)
        values, reset = dict(values or {}), list(reset or [])
        for key in [*values, *reset]:
            if key in LOCKED_PARAMS:
                raise UserError("param_locked", key=key, owner=LOCKED_PARAMS[key])
        if "crop" in values and values["crop"] not in crops.known_ids(self.store):
            raise UserError("crop_unknown", crop=values["crop"])
        if "crop" in reset or "sowing_date" in reset:
            raise UserError("param_required", key="crop" if "crop" in reset else "sowing_date")
        if mode is not None and mode not in ("beginner", "expert"):
            raise UserError("mode_invalid", mode=mode)
        if "sowing_date" in values or "crop" in values:
            f0 = self.brain.load_field(field_id)
            check = self.check_sowing(season["plot_id"], values.get("crop") or f0["params"]["crop"],
                                      values.get("sowing_date") or f0["params"]["sowing_date"])
            if check["level"] == "error":
                keys = ("need_days", "available_days", "latest", "window")
                raise UserError("sowing_" + check["code"], **{k: check[k] for k in keys if check.get(k) is not None})
        overrides = {**values, **{k: None for k in reset}}
        if not overrides and mode is None:
            return self.params(field_id)
        # значення з форми параметрів приймаються в обох режимах; режим сезону лише вирішує, що показувати
        prev = self.brain.load_field(field_id).get("mode", "beginner")
        if overrides:
            self.brain.update_params(field_id, overrides, mode="expert")  # HydroBrain перемикає поле в «expert»
        if (mode or prev) != self.brain.load_field(field_id).get("mode"):
            with self.brain.lock(field_id):
                f = self.brain.load_field(field_id)
                f["mode"] = mode or prev
                self.brain._save(f)
        f = self.brain.load_field(field_id)
        year = date.fromisoformat(str(f["params"]["sowing_date"])[:10]).year
        if year != season["year"] or f["params"]["crop"] != season["crop"]:
            self.store.update_season(field_id, year=year, crop=f["params"]["crop"])
        return self.params(field_id)

    def _season_row(self, field_id) -> dict:
        try:
            return self.store.season(field_id)
        except KeyError:
            raise NotFound("season", field_id) from None

    def mark_adopted(self, field_id) -> None:
        """Події, що прийшли з параметрів поля (напр. початкові добрива), позначаються, щоб їх не втратити при
        перебудові подій із журналу."""
        with self.brain.lock(field_id):
            f = self.brain.load_field(field_id)
            if f.get("twin"):
                return
            for events in f["events"].values():
                for e in events:
                    e.setdefault("origin", "inputs")
            f["twin"] = dict(v=2)
            self.brain._save(f)

    def adopt_orphans(self) -> None:
        """Поля HydroBrain без запису про сезон (створені поза двійником) отримують власну ділянку."""
        known = {s["field_id"] for s in self.store.seasons()}
        for fid in self.brain.list_fields():
            if fid in known:
                continue
            f = self.brain.load_field(fid)
            inp = f.get("inputs") or {}
            plot = self.store.add_plot(f.get("name") or fid, float(inp["lat"]), float(inp["lon"]), f["params"].get("area_m2"))
            year = date.fromisoformat(str(f["params"]["sowing_date"])[:10]).year
            self.store.add_season(fid, plot["id"], year, inp.get("crop") or f["params"].get("crop"))
            self.mark_adopted(fid)
