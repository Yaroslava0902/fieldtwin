"""Погода: запити до Open-Meteo виконує браузер користувача, зі своєї IP-адреси.

Чому. Open-Meteo рахує безкоштовний ліміт за IP-адресою. У хмарі вона спільна з чужими застосунками, і ліміт буває вичерпаний
ще до нашого першого запиту (HTTP 429). Тому сервер сам до Open-Meteo не звертається:

  1. є свіжа відповідь у кеші сесії — беремо її;
  2. немає — запит стає в чергу pending(), а виклик завершується винятком NeedBrowser (HTTP 425). Сторінка виконує
     запити з черги, повертає відповіді (accept_relay) і повторює виклик;
  3. браузеру теж відмовили (fail_relay) — на FAILED_S секунд вмикаються резерви: вчорашній кеш, далі прогноз MET Norway
     та історія NASA POWER (їх бере сервер), далі типовий клімат ERA5-Land із позначкою в інтерфейсі.

Відповіді браузера лежать у кеші його ж сесії: чужі дані вони зіпсувати не можуть. З ключем OPEN_METEO_API_KEY або з
FIELDTWIN_SERVER_METEO=1 (для скриптів без браузера) сервер звертається до Open-Meteo сам, а браузер лишається резервом.

MET Norway не дає радіації — її рахуємо з хмарності за FAO-56, рівн. 35: Rs = (0,25 + 0,50·n/N)·Ra.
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
from hydrobrain.sources import DataSources, SourceError

COOLDOWN_S = 15 * 60
STALE_H = 24
PENDING_TTL_S = 15 * 60
FAILED_S = 10 * 60
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
ELEVATION_URL = "https://api.open-meteo.com/v1/elevation"
MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/complete"
POWER_HOURLY_URL = "https://power.larc.nasa.gov/api/temporal/hourly/point"
ENSEMBLE_URL = "https://ensemble-api.open-meteo.com/v1/ensemble"
TOPO_URL = "https://api.opentopodata.org/v1/srtm30m"
OM_HOSTS = {urlparse(u).hostname for u in (FORECAST_URL, ARCHIVE_URL, ELEVATION_URL, ENSEMBLE_URL)}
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
ROUNDING = {"precipitation": 1.0, "shortwave_radiation": 20.0, "relative_humidity_2m": 5.0, "wind_speed_10m": 1.0}
# Open-Meteo інколи віддає −0,03 мм дощу чи 100,4 % вологості: такі дрібниці обрізаємо, а не відкидаємо всю відповідь


class NeedBrowser(SourceError):
    """Потрібну відповідь Open-Meteo має принести браузер користувача; запит уже в черзі pending()."""

    must_reach_user = True


def _load(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


class ResilientSources(DataSources):
    def __init__(self, cache_dir, relay_dir=None, **kwargs):
        """cache_dir — спільний кеш відкритих даних, які бере сервер; relay_dir — відповіді браузера цієї сесії."""
        kwargs.setdefault("timeout", 12)
        super().__init__(cache_dir, **kwargs)
        self.relay_dir = str(relay_dir or cache_dir)
        os.makedirs(self.relay_dir, exist_ok=True)
        self.key = self.key or os.environ.get("OPEN_METEO_API_KEY") or None
        self.server_first = bool(self.key) or os.environ.get("FIELDTWIN_SERVER_METEO") == "1"
        self._blocked = {}  # host → до якого часу не звертатися із сервера
        self._pending = {}  # id → запит, який має виконати браузер
        self._failed = {}  # id → до якого часу вважати, що браузеру теж відмовили
        self._lock = threading.Lock()
        self.epoch = 0  # зростає з кожною новою відповіддю: кеш сезонів має оновитись
        self.last_error = None
        self.last_provider = "open-meteo"

    # ------------------------------------------------------------------ кеш і черга
    def _get(self, url, params, ttl_s=3600, binary=False, expect_tiff=False):
        host = urlparse(url).hostname
        if binary or self.offline or host not in OM_HOSTS:
            return super()._get(url, params, ttl_s, binary, expect_tiff)
        public = {k: v for k, v in params.items() if k != "apikey"}
        rid = hashlib.sha1((url + json.dumps(public, sort_keys=True)).encode()).hexdigest()
        path = os.path.join(self.relay_dir, rid + ".json")
        age = time.time() - os.path.getmtime(path) if os.path.exists(path) else None
        if age is not None and age < ttl_s:
            return _load(path)
        error = None
        if self.server_first and time.time() >= self._blocked.get(host, 0):
            try:
                return super()._get(url, params, ttl_s)
            except SourceError as e:
                self._blocked[host] = time.time() + COOLDOWN_S
                self.last_error = error = str(e)[:160]
        with self._lock:
            now = time.time()
            refused = now < self._failed.get(rid, 0)
            if not refused and not self.key:
                self._pending = {k: v for k, v in self._pending.items() if now - v["at"] < PENDING_TTL_S}
                if len(self._pending) < 24:
                    self._pending[rid] = dict(url=url, params=public, path=path, at=now)
                raise NeedBrowser(f"{host}: запит має виконати браузер")
        if age is not None and age < STALE_H * 3600:
            return _load(path)
        raise SourceError(error or f"{host}: не відповів")

    def pending(self) -> list[dict]:
        """Запити до Open-Meteo, які браузер має виконати зі своєї IP-адреси."""
        with self._lock:
            now = time.time()
            return [
                dict(id=k, url=v["url"] + "?" + urlencode(v["params"]))
                for k, v in self._pending.items()
                if now - v["at"] < PENDING_TTL_S
            ]

    def fail_relay(self, rid: str) -> bool:
        """Браузеру теж не відповіли: деякий час обходимось резервними джерелами."""
        with self._lock:
            if self._pending.pop(rid, None) is None:
                return False
            self._failed[rid] = time.time() + FAILED_S
            self.epoch += 1
        return True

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
            self._failed.pop(rid, None)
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
            for name, values in h.items():  # ансамбль додає до назви _member01…
                base = name.split("_member")[0]
                if name == "time":
                    continue
                if base not in str(req["params"]["hourly"]).split(",") or len(values) != len(times):
                    return False
                lo, hi = RANGES.get(base, (-1e5, 1e5))
                slack = ROUNDING.get(base, 0.0)
                if any(v is not None and not lo - slack <= float(v) <= hi + slack for v in values):
                    return False
                if slack:
                    h[name] = [None if v is None else min(hi, max(lo, v)) for v in values]
        except (KeyError, TypeError, ValueError):
            return False
        return True

    # ------------------------------------------------------------------ прогноз
    def forecast(self, lat, lon, past_days=7, forecast_days=7, models=None):
        try:
            wx = super().forecast(lat, lon, past_days, forecast_days, models)
            self.last_provider = "open-meteo"
            return dict(wx, provider="open-meteo")
        except NeedBrowser:
            raise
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
            wx = super().archive(lat, lon, start_date, end_date)
            self.last_provider = "open-meteo"
            return dict(wx, provider="open-meteo")
        except NeedBrowser:
            raise
        except SourceError as first:
            if self.offline:
                raise
            try:
                wx = self.power_hourly(lat, lon, _as_date(start_date), _as_date(end_date))
                if np.isfinite(wx["temperature_2m"]).mean() < 0.9:
                    raise SourceError("NASA POWER: забагато пропусків")
                self.last_provider = wx["provider"]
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
        except NeedBrowser:
            raise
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
        except NeedBrowser:
            raise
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


__all__ = ["NeedBrowser", "ResilientSources"]
