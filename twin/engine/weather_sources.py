"""Погода, що не залежить від одного сервера.

Навіщо. Open-Meteo рахує безкоштовний ліміт за IP-адресою. У хмарі ця адреса спільна з чужими застосунками, тож ліміт
може бути вичерпаний ще до нашого першого запиту (HTTP 429), і раніше вся порада поливу падала з помилкою 503.

Порядок (кожен крок — лише якщо попередній не відповів):
  1. свіжий кеш → Open-Meteo із сервера;
  2. Open-Meteo через браузер користувача («ретранслятор»): сервер віддає точний запит, сторінка виконує його зі своєї
     адреси й повертає відповідь, сервер перевіряє її та кладе в кеш (див. pending() / accept_relay());
  3. учорашній кеш того самого запиту (до STALE_H годин);
  4. прогноз MET Norway + історія NASA POWER (погодинно). MET Norway не дає радіації — її рахуємо з хмарності за
     FAO-56, рівн. 35 (Rs = (0,25 + 0,50·n/N)·Ra);
  5. демо-клімат ERA5-Land — уже у twin.engine.weather, завжди з позначкою в інтерфейсі.

Після відмови (429/403/мережа) сервер Open-Meteo не турбуємо COOLDOWN_S секунд: без цього кожна вкладка чекала б таймаут.
HydroBrain лишається без змін — двійник передає йому цей клас замість стандартного DataSources.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import threading
import time
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlencode, urlparse

import numpy as np

from hydrobrain import meteo
from hydrobrain.sources import HOURLY_VARS, DataSources, SourceError

COOLDOWN_S = 15 * 60
STALE_H = 24
PENDING_TTL_S = 15 * 60
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
ELEVATION_URL = "https://api.open-meteo.com/v1/elevation"
MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/complete"
POWER_HOURLY_URL = "https://power.larc.nasa.gov/api/temporal/hourly/point"
TOPO_URL = "https://api.opentopodata.org/v1/srtm30m"
OM_HOSTS = {urlparse(u).hostname for u in (FORECAST_URL, ARCHIVE_URL, ELEVATION_URL)}
# фізично можливі межі: захист від пошкодженої чи підробленої відповіді ретранслятора
RANGES = {
    "temperature_2m": (-60, 60),
    "relative_humidity_2m": (0, 101),
    "wind_speed_10m": (0, 80),
    "shortwave_radiation": (0, 1500),
    "precipitation": (0, 250),
    "surface_pressure": (450, 1100),
}
KEYS = tuple(RANGES)


def _utc(ts) -> datetime:
    return datetime.fromtimestamp(ts, tz=timezone.utc)


class ResilientSources(DataSources):
    def __init__(self, *args, **kwargs):
        kwargs.setdefault("timeout", 12)
        super().__init__(*args, **kwargs)
        self.key = self.key or os.environ.get("OPEN_METEO_API_KEY") or None
        self._blocked = {}  # host → до якого часу не звертатися
        self._pending = {}  # id → запит, який може виконати браузер
        self._lock = threading.Lock()
        self.epoch = 0  # зростає, коли ретранслятор приніс нові дані: кеш сезонів має оновитись
        self.last_error = None
        self.last_provider = "open-meteo"

    # ------------------------------------------------------------------ кеш, «запобіжник» і черга ретранслятора
    def _cache_path(self, url, params):
        key = hashlib.sha1((url + json.dumps(params, sort_keys=True)).encode()).hexdigest()
        return key, os.path.join(self.cache_dir, key + ".json")

    def _get(self, url, params, ttl_s=3600, binary=False, expect_tiff=False):
        host = urlparse(url).hostname
        if binary or self.offline or host not in OM_HOSTS:
            return super()._get(url, params, ttl_s, binary, expect_tiff)
        rid, path = self._cache_path(url, params)
        fresh = os.path.exists(path) and time.time() - os.path.getmtime(path) < ttl_s
        if not fresh and time.time() < self._blocked.get(host, 0):
            return self._stale_or_raise(rid, url, params, path, f"{host}: {self.last_error or 'тимчасово недоступний'}")
        try:
            return super()._get(url, params, ttl_s)
        except SourceError as e:
            self._blocked[host] = time.time() + COOLDOWN_S
            self.last_error = str(e)[:160]
            return self._stale_or_raise(rid, url, params, path, str(e))

    def _stale_or_raise(self, rid, url, params, path, message):
        if not self.key:  # із платним ключем запит у браузер не віддаємо: ключ став би видимим
            with self._lock:
                now = time.time()
                self._pending = {k: v for k, v in self._pending.items() if now - v["at"] < PENDING_TTL_S}
                if len(self._pending) < 24:
                    self._pending[rid] = dict(url=url, params=dict(params), path=path, at=now)
        if os.path.exists(path) and time.time() - os.path.getmtime(path) < STALE_H * 3600:
            with open(path, encoding="utf-8") as fh:
                return json.load(fh)
        raise SourceError(message)

    def pending(self) -> list[dict]:
        """Запити до Open-Meteo, які не пройшли із сервера: браузер може виконати їх зі своєї IP-адреси."""
        with self._lock:
            now = time.time()
            return [
                dict(id=k, url=v["url"] + "?" + urlencode(v["params"]))
                for k, v in self._pending.items()
                if now - v["at"] < PENDING_TTL_S
            ]

    def accept_relay(self, rid: str, data: dict) -> bool:
        """Прийняти відповідь, яку приніс браузер. Лише на запит, який сервер сам видав, і лише правдоподібну."""
        with self._lock:
            req = self._pending.get(rid)
        if req is None or not isinstance(data, dict):
            return False
        ok = self._valid_elevation(req, data) if req["url"] == ELEVATION_URL else self._valid_hourly(req, data)
        if not ok:
            return False
        tmp = req["path"] + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(data, fh)
        os.replace(tmp, req["path"])
        with self._lock:
            self._pending.pop(rid, None)
            self.epoch += 1
        return True

    @staticmethod
    def _valid_elevation(req, data) -> bool:
        z = data.get("elevation")
        n = len(str(req["params"].get("latitude", "")).split(","))
        return isinstance(z, list) and len(z) == n and all(isinstance(v, (int, float)) and -500 < v < 9000 for v in z)

    @staticmethod
    def _valid_hourly(req, data) -> bool:
        h = data.get("hourly")
        try:
            if abs(float(data["latitude"]) - float(req["params"]["latitude"])) > 0.5:
                return False
            if abs(float(data["longitude"]) - float(req["params"]["longitude"])) > 0.5:
                return False
            times = h["time"]
            if not 24 <= len(times) <= 24 * 2200 or any(b - a != 3600 for a, b in zip(times, times[1:])):
                return False
            for name in str(req["params"]["hourly"]).split(","):
                values = h.get(name)
                if values is None:
                    continue
                if len(values) != len(times):
                    return False
                lo, hi = RANGES.get(name, (-1e5, 1e5))
                if any(v is not None and not lo <= float(v) <= hi for v in values):
                    return False
        except (KeyError, TypeError, ValueError):
            return False
        return True

    # ------------------------------------------------------------------ прогноз
    def forecast(self, lat, lon, past_days=7, forecast_days=7, models=None):
        try:
            wx = super().forecast(lat, lon, past_days, forecast_days, models)
            self.last_provider = "open-meteo"
            return dict(wx, provider="open-meteo")
        except SourceError as first:
            if self.offline:
                raise
            try:
                wx = self._backup_forecast(lat, lon, past_days, forecast_days)
                self.last_provider = wx["provider"]
                return wx
            except (SourceError, KeyError, TypeError, ValueError, IndexError) as second:
                raise SourceError(f"{first}; резерв: {second}") from first

    def archive(self, lat, lon, start_date, end_date):
        try:
            return dict(super().archive(lat, lon, start_date, end_date), provider="open-meteo")
        except SourceError as first:
            if self.offline:
                raise
            try:
                wx = self.power_hourly(lat, lon, _as_date(start_date), _as_date(end_date))
                if np.isfinite(wx["temperature_2m"]).mean() < 0.9:
                    raise SourceError("NASA POWER: забагато пропусків")
                return wx
            except (SourceError, KeyError, TypeError, ValueError) as second:
                raise SourceError(f"{first}; резерв: {second}") from first

    def _backup_forecast(self, lat, lon, past_days, forecast_days):
        met = self.met_norway(lat, lon)
        now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        start = datetime.combine(now.date() - timedelta(days=int(past_days)), datetime.min.time(), timezone.utc)
        end = min(met["times"][-1], now + timedelta(days=int(forecast_days)))
        times = [start + timedelta(hours=i) for i in range(int((end - start).total_seconds() // 3600) + 1)]
        out = {k: np.full(len(times), np.nan) for k in KEYS}
        index = {t: i for i, t in enumerate(times)}
        providers = ["met-norway"]
        try:
            past = self.power_hourly(lat, lon, start.date(), now.date())
            providers.append("nasa-power")
        except SourceError:
            past = None
        for part in (past, met):  # прогноз має пріоритет над історією там, де вони перетинаються
            if part is None:
                continue
            for j, t in enumerate(part["times"]):
                i = index.get(t)
                if i is None:
                    continue
                for k in KEYS:
                    if np.isfinite(part[k][j]):
                        out[k][i] = part[k][j]
        # супутникова історія POWER відстає на кілька діб: проміжок до сьогодні заповнює клімат тієї самої пори року
        gap = ~np.isfinite(out["temperature_2m"]) | ~np.isfinite(out["shortwave_radiation"])
        gap_h = int(gap.sum())
        if gap.any():
            from .weather import demo_hourly

            demo = demo_hourly(lat, lon, times[0] - timedelta(hours=1), times[-1], 150.0)
            di = {t: j for j, t in enumerate(demo["times"])}
            for i in np.nonzero(gap)[0]:
                j = di.get(times[i])
                if j is not None:
                    for k in KEYS:
                        if not np.isfinite(out[k][i]):
                            out[k][i] = demo[k][j]
        rain = out["precipitation"]
        out["precipitation"] = np.where(np.isfinite(rain), rain, 0.0)
        return dict(out, times=times, elevation=met.get("elevation"), provider="+".join(providers), climate_filled_h=gap_h)

    # ------------------------------------------------------------------ MET Norway (CC BY 4.0)
    def met_norway(self, lat, lon):
        # умови сервісу: не більше 4 знаків у координатах і кеш не менше 3 год поза Скандинавією
        data = self._get(MET_URL, dict(lat=round(lat, 3), lon=round(lon, 3)), ttl_s=3 * 3600)
        series = data["properties"]["timeseries"]
        t0 = datetime.fromisoformat(series[0]["time"].replace("Z", "+00:00"))
        t1 = datetime.fromisoformat(series[-1]["time"].replace("Z", "+00:00"))
        n = int((t1 - t0).total_seconds() // 3600) + 1
        times = [t0 + timedelta(hours=i) for i in range(n)]
        x, inst, rain = [], {k: [] for k in ("t", "rh", "u", "p", "cloud")}, np.zeros(n)
        for row in series:
            i = int((datetime.fromisoformat(row["time"].replace("Z", "+00:00")) - t0).total_seconds() // 3600)
            d = row["data"]["instant"]["details"]
            x.append(i)
            inst["t"].append(d["air_temperature"])
            inst["rh"].append(d["relative_humidity"])
            inst["u"].append(d["wind_speed"])
            inst["p"].append(d["air_pressure_at_sea_level"])
            inst["cloud"].append(d.get("cloud_area_fraction", 50.0))
            for key, hours in (("next_1_hours", 1), ("next_6_hours", 6)):  # далі 2–3 діб крок стає 6-годинним
                block = row["data"].get(key)
                if block:
                    mm = float(block["details"].get("precipitation_amount", 0.0))
                    rain[i + 1 : i + 1 + hours] = mm / hours
                    break
        grid = np.arange(n)
        v = {k: np.interp(grid, x, vals) for k, vals in inst.items()}
        coords = data.get("geometry", {}).get("coordinates", [lon, lat, 150.0])
        alt = float(coords[2]) if len(coords) > 2 else 150.0
        # МДж/м² за годину → середні Вт/м² за годину
        ra = np.array([meteo.ra_hourly(lat, lon, t)[0] for t in times]) * 1e6 / 3600.0
        sun = 1.0 - np.clip(v["cloud"], 0, 100) / 100.0  # n/N ≈ 1 − хмарність
        return dict(
            times=times,
            elevation=alt,
            temperature_2m=v["t"],
            relative_humidity_2m=v["rh"],
            wind_speed_10m=v["u"],
            surface_pressure=v["p"] * math.exp(-alt / 8434.0),
            precipitation=rain,
            shortwave_radiation=(0.25 + 0.50 * sun) * ra,
        )

    # ------------------------------------------------------------------ NASA POWER, погодинно
    def power_hourly(self, lat, lon, start: date, end: date):
        names = "T2M,RH2M,WS10M,PS,PRECTOTCORR,ALLSKY_SFC_SW_DWN"
        cols = {k: [] for k in KEYS}
        times = []
        y0 = start
        while y0 <= end:  # сервіс віддає погодинні дані не більше ніж за рік
            y1 = min(end, date(y0.year, 12, 31))
            params = dict(parameters=names, community="RE", latitude=round(lat, 4), longitude=round(lon, 4),
                          start=y0.strftime("%Y%m%d"), end=y1.strftime("%Y%m%d"), format="JSON", **{"time-standard": "UTC"})
            data = self._get(POWER_HOURLY_URL, params, ttl_s=12 * 3600)
            p = data["properties"]["parameter"]
            units = str((data.get("parameters") or {}).get("ALLSKY_SFC_SW_DWN", {}).get("units", "Wh/m^2")).lower()
            k_rad = 1e6 / 3600.0 if "mj" in units else (1000.0 if units.startswith("kw") else 1.0)
            for stamp in sorted(p["T2M"]):
                # значення POWER — за годину, що починається о HH; у двійнику час позначає кінець години
                times.append(datetime.strptime(stamp, "%Y%m%d%H").replace(tzinfo=timezone.utc) + timedelta(hours=1))
                for k, src, mul in (("temperature_2m", "T2M", 1.0), ("relative_humidity_2m", "RH2M", 1.0),
                                    ("wind_speed_10m", "WS10M", 1.0), ("surface_pressure", "PS", 10.0),
                                    ("precipitation", "PRECTOTCORR", 1.0), ("shortwave_radiation", "ALLSKY_SFC_SW_DWN", k_rad)):
                    raw = float(p[src].get(stamp, -999.0))
                    cols[k].append(np.nan if raw <= -900 else raw * mul)
            y0 = y1 + timedelta(days=1)
        if not times:
            raise SourceError("NASA POWER: порожня відповідь")
        return dict({k: np.array(v, float) for k, v in cols.items()}, times=times, elevation=None, provider="nasa-power")

    # ------------------------------------------------------------------ рельєф
    def elevations(self, lats, lons) -> list[float]:
        """Висоти точок: Copernicus DEM (Open-Meteo), резерв — SRTM 30 м (Open Topo Data)."""
        pts = dict(latitude=",".join(map(str, lats)), longitude=",".join(map(str, lons)))
        try:
            return [float(v) for v in self._get(ELEVATION_URL, pts, ttl_s=365 * 86400)["elevation"]]
        except SourceError:
            if self.offline:
                raise
            loc = "|".join(f"{a},{b}" for a, b in zip(lats, lons))
            data = self._get(TOPO_URL, dict(locations=loc), ttl_s=365 * 86400)
            z = [r.get("elevation") for r in data.get("results", [])]
            if len(z) != len(lats) or any(v is None for v in z):
                raise SourceError("Open Topo Data: неповна відповідь") from None
            return [float(v) for v in z]

    def terrain(self, lat, lon, spacing_m=90.0):
        try:
            return super().terrain(lat, lon, spacing_m)
        except SourceError:
            if self.offline:
                raise
            dlat = spacing_m / 111320.0
            dlon = dlat / math.cos(math.radians(lat))
            grid = [(round(lat + r * dlat, 6), round(lon + c * dlon, 6)) for r in (1, 0, -1) for c in (-1, 0, 1)]
            z = np.array(self.elevations([g[0] for g in grid], [g[1] for g in grid])).reshape(3, 3)
            dzdx = ((z[0, 2] + 2 * z[1, 2] + z[2, 2]) - (z[0, 0] + 2 * z[1, 0] + z[2, 0])) / (8 * spacing_m)
            dzdy = ((z[0, 0] + 2 * z[0, 1] + z[0, 2]) - (z[2, 0] + 2 * z[2, 1] + z[2, 2])) / (8 * spacing_m)
            slope = math.degrees(math.atan(math.hypot(dzdx, dzdy)))
            aspect = (math.degrees(math.atan2(-dzdx, -dzdy)) + 360.0) % 360.0
            return dict(alt=float(z[1, 1]), slope_deg=round(slope, 2), aspect_deg=round(aspect, 1))


def _as_date(x) -> date:
    return x if isinstance(x, date) and not isinstance(x, datetime) else date.fromisoformat(str(x)[:10])


__all__ = ["HOURLY_VARS", "ResilientSources"]
