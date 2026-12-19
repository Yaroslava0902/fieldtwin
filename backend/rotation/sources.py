"""Cached NASA POWER, SoilGrids and Copernicus elevation access for Field Shift."""

from __future__ import annotations

import hashlib
import json
import math
import os
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import numpy as np

from agrozone.settings import get_settings

try:
    import requests
except ImportError:  # pragma: no cover
    requests = None


UA = "FieldTwin/1.13 (crop rotation decision support; NASA Space Apps 2026)"


class SourceError(RuntimeError):
    pass


class DataSources:
    def __init__(self, cache_dir=None, offline=False, timeout=20):
        cache_dir = str(cache_dir) if cache_dir is not None else str(get_settings().cache_dir)
        self.cache_dir = cache_dir
        self.offline = offline
        self.timeout = timeout
        os.makedirs(cache_dir, exist_ok=True)

    # ------------------------------------------------------------------
    def _get(self, url, params, ttl_s=3600, binary=False, expect_tiff=False, timeout=None):
        key = hashlib.sha1((url + json.dumps(params, sort_keys=True)).encode()).hexdigest()
        path = os.path.join(self.cache_dir, key + (".bin" if binary else ".json"))
        if os.path.exists(path) and (self.offline or time.time() - os.path.getmtime(path) < ttl_s):
            with open(path, "rb" if binary else "r", encoding=None if binary else "utf-8") as f:
                return f.read() if binary else json.load(f)
        if self.offline:
            raise SourceError(f"офлайн-режим, немає кешу для {url}")
        if requests is None:
            raise SourceError("не встановлено пакет requests")
        try:
            r = requests.get(
                url,
                params=params,
                timeout=self.timeout if timeout is None else timeout,
                headers={"User-Agent": UA},
            )
        except Exception as e:  # мережа
            raise SourceError(f"{url}: {e}") from e
        if r.status_code != 200:
            raise SourceError(f"{url}: HTTP {r.status_code} {r.text[:200]}")
        data = r.content if binary else r.json()
        if expect_tiff and data[:4] not in (b"II*\x00", b"MM\x00*"):
            raise SourceError(f"{url}: замість GeoTIFF прийшло: {data[:160]!r}")
        with open(path, "wb" if binary else "w", encoding=None if binary else "utf-8") as f:
            if binary:
                f.write(data)
            else:
                json.dump(data, f)
        return data

    # ------------------------------------------------------------------
    # ПОГОДА
    # ------------------------------------------------------------------

    # Параметри NASA POWER (спільнота AG) для задач сівозміни. GWET* — відносна вологість ґрунту
    # (частка 0–1 від повного насичення, НЕ м³/м³): поверхня / кореневий шар / весь профіль.
    POWER_CLIMATE = ["T2M", "T2M_MAX", "T2M_MIN", "PRECTOTCORR", "ALLSKY_SFC_SW_DWN", "RH2M", "WS2M"]
    POWER_SOIL_WETNESS = ["GWETTOP", "GWETROOT", "GWETPROF"]
    POWER_FILL = -999.0

    def nasa_power_series(self, lat, lon, start, end, parameters=None, chunk_years=5):
        """
        Добовий ряд NASA POWER для точки (з 1981 р., без ключа) → dict:
          dates (list[date]), <ПАРАМЕТР> (np.ndarray, NaN там, де POWER віддає fill −999),
          units (dict), source (str).
        Довгий період розбивається на запити по chunk_years років; кожен шматок кешується окремо.
        """
        from datetime import date, timedelta

        names = list(parameters) if parameters else self.POWER_CLIMATE + self.POWER_SOIL_WETNESS
        d0 = start.date() if isinstance(start, datetime) else start
        d1 = end.date() if isinstance(end, datetime) else end
        if d1 < d0:
            raise SourceError("NASA POWER: кінець періоду раніше за початок")
        chunks = []
        cur = d0
        while cur <= d1:
            chunk_end = min(d1, date(cur.year + chunk_years - 1, 12, 31))
            params = dict(
                parameters=",".join(names),
                community="AG",
                longitude=round(lon, 4),
                latitude=round(lat, 4),
                start=cur.strftime("%Y%m%d"),
                end=chunk_end.strftime("%Y%m%d"),
                format="JSON",
            )
            # завершені роки не змінюються → довгий TTL; поточний рік оновлюємо частіше
            ttl = 30 * 86400 if chunk_end < date.today() - timedelta(days=120) else 86400
            chunks.append((params, ttl))
            cur = chunk_end + timedelta(days=1)

        def fetch(chunk):
            params, ttl = chunk
            return self._get("https://power.larc.nasa.gov/api/temporal/daily/point", params, ttl_s=ttl)

        # A new field needs several independent historical blocks. Fetching them
        # together avoids making the user wait for the sum of all network delays.
        if len(chunks) > 1 and not self.offline:
            with ThreadPoolExecutor(max_workers=min(3, len(chunks))) as pool:
                blocks = list(pool.map(fetch, chunks))
        else:
            blocks = [fetch(chunk) for chunk in chunks]

        merged = {p: {} for p in names}
        units = {}
        elevation = None
        for data in blocks:
            block = (data.get("properties") or {}).get("parameter")
            if not block:
                raise SourceError(
                    "NASA POWER: у відповіді немає properties.parameter (" + str(data.get("messages", data))[:200] + ")"
                )
            for p in names:
                if p in block:
                    merged[p].update(block[p])
            coords = (data.get("geometry") or {}).get("coordinates") or []
            if elevation is None and len(coords) >= 3 and coords[2] is not None:
                elevation = float(coords[2])  # середня висота комірки MERRA-2, м
            for p, meta in (data.get("parameters") or {}).items():
                if isinstance(meta, dict) and meta.get("units"):
                    units[p] = meta["units"]
        keys = sorted({k for p in names for k in merged[p]})
        if not keys:
            raise SourceError("NASA POWER: порожній ряд")
        out = dict(
            dates=[datetime.strptime(k, "%Y%m%d").date() for k in keys],
            units=units,
            source="NASA POWER (AG)",
            elevation_m=elevation,
        )
        for p in names:
            arr = np.array([merged[p].get(k, np.nan) for k in keys], dtype=float)
            arr[arr <= self.POWER_FILL + 0.5] = np.nan
            out[p] = arr
        if not any(np.isfinite(out[p]).any() for p in names):
            raise SourceError("NASA POWER: усі значення — fill (−999) для цієї точки/періоду")
        return out

    # ------------------------------------------------------------------
    # РЕЛЬЄФ
    # ------------------------------------------------------------------
    def terrain(self, lat, lon, spacing_m=90.0):
        """Висота (м), ухил (°) і експозиція (°, від півночі за год. стрілкою) за 3×3 сіткою DEM."""
        dlat = spacing_m / 111320.0
        dlon = spacing_m / (111320.0 * math.cos(math.radians(lat)))
        lats, lons = [], []
        for r in (1, 0, -1):  # північ → південь
            for c in (-1, 0, 1):  # захід → схід
                lats.append(round(lat + r * dlat, 6))
                lons.append(round(lon + c * dlon, 6))
        data = self._get(
            "https://api.open-meteo.com/v1/elevation",
            dict(latitude=",".join(map(str, lats)), longitude=",".join(map(str, lons))),
            ttl_s=365 * 86400,
        )
        z = np.array(data["elevation"], dtype=float).reshape(3, 3)
        # метод Горна
        dzdx = ((z[0, 2] + 2 * z[1, 2] + z[2, 2]) - (z[0, 0] + 2 * z[1, 0] + z[2, 0])) / (8 * spacing_m)
        dzdy = ((z[0, 0] + 2 * z[0, 1] + z[0, 2]) - (z[2, 0] + 2 * z[2, 1] + z[2, 2])) / (8 * spacing_m)
        slope = math.degrees(math.atan(math.hypot(dzdx, dzdy)))
        aspect = (math.degrees(math.atan2(-dzdx, -dzdy)) + 360.0) % 360.0  # напрям, куди «дивиться» схил
        return dict(alt=float(z[1, 1]), slope_deg=round(slope, 2), aspect_deg=round(aspect, 1))

    # ------------------------------------------------------------------
    # ҐРУНТИ (SoilGrids)
    # ------------------------------------------------------------------
    SG_PROPS = {
        "sand": 10.0,
        "clay": 10.0,
        "silt": 10.0,
        "soc": 10.0,
        "bdod": 100.0,
        "phh2o": 10.0,
        "cfvo": 10.0,
    }  # ділення: % / g/kg / g/cm3 / pH / vol%
    SG_DEPTHS = ["0-5cm", "5-15cm", "15-30cm", "30-60cm"]
    SG_W = np.array([5, 10, 15, 30], dtype=float)

    def soilgrids(self, lat, lon, depth_cm=60, allow_wcs=True):
        """
        Зважені за товщиною шарів властивості 0-60 см. Спершу REST, потім WCS.
        SoilGrids не має прогнозів для забудови, води та деяких інших масок — тому, якщо в самій
        точці порожньо, береться найближча ділянка з даними (до ~2 км; зазвичай це сусіднє поле).
        """
        errs = []
        try:
            return self._soilgrids_rest(lat, lon)
        except Exception as e:
            errs.append(f"REST: {e}")
        if not allow_wcs:
            raise SourceError("SoilGrids REST недоступний (" + "; ".join(errs) + ")")
        try:
            return self._soilgrids_wcs(lat, lon)
        except Exception as e:
            errs.append(f"WCS: {e}")
        raise SourceError("SoilGrids недоступний (" + "; ".join(errs) + ")")

    def _sg_rest_point(self, lat, lon):
        params = [("lon", round(lon, 5)), ("lat", round(lat, 5)), ("value", "mean")]
        params += [("property", p) for p in self.SG_PROPS] + [("depth", d) for d in self.SG_DEPTHS]
        url = "https://rest.isric.org/soilgrids/v2.0/properties/query"
        # повторювані ключі (property=…&property=…) передаємо списком кортежів, тому запит — напряму
        key = hashlib.sha1((url + json.dumps(params)).encode()).hexdigest()
        path = os.path.join(self.cache_dir, key + ".json")
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
        elif self.offline or requests is None:
            raise SourceError("офлайн / немає requests")
        else:
            try:
                r = requests.get(url, params=params, timeout=self.timeout, headers={"User-Agent": UA})
            except Exception as e:
                raise SourceError(str(e)) from e
            if r.status_code != 200:
                raise SourceError(f"HTTP {r.status_code}")
            data = r.json()
        out = {}
        for layer in data.get("properties", {}).get("layers", []):
            name = layer["name"]
            div = layer.get("unit_measure", {}).get("d_factor", self.SG_PROPS.get(name, 1.0))
            vals = []
            for d in layer["depths"]:
                v = d["values"].get("mean")
                vals.append(np.nan if v is None else v / div)
            vals = np.array(vals[:4], dtype=float)
            if np.all(np.isnan(vals)):
                continue
            w = self.SG_W[: len(vals)][~np.isnan(vals)]
            out[name] = float(np.sum(vals[~np.isnan(vals)] * w) / w.sum())
        if "sand" in out and "clay" in out and not os.path.exists(path):
            with open(path, "w", encoding="utf-8") as f:  # кешуємо лише непорожні відповіді
                json.dump(data, f)
        return out

    def _soilgrids_rest(self, lat, lon):
        # сама точка, потім 4 сусідні ~1 км (ліміт ISRIC — 5 запитів/хв, тому не більше)
        dlat = 0.009
        dlon = 0.009 / max(0.2, math.cos(math.radians(lat)))
        pts = [(lat, lon), (lat + dlat, lon), (lat - dlat, lon), (lat, lon + dlon), (lat, lon - dlon)]
        for k, (la, lo) in enumerate(pts):
            out = self._sg_rest_point(la, lo)
            if "sand" in out and "clay" in out:
                res = self._sg_finalize(out, "SoilGrids REST")
                if k > 0:
                    res["note"] = "у самій точці даних немає (забудова/вода) — взято сусідню ділянку ~1 км"
                return res
        raise SourceError("немає даних у точці і поруч (ймовірно, забудова або водойма)")

    def _soilgrids_wcs(self, lat, lon, half_deg=0.02):
        try:
            import io

            import tifffile
        except ImportError:
            raise SourceError("для WCS потрібен пакет tifffile (pip install tifffile)") from None
        out, used_far = {}, False
        d = half_deg
        for prop, div in self.SG_PROPS.items():
            vals = []
            for depth in self.SG_DEPTHS:
                cov = f"{prop}_{depth}_mean"
                params = {
                    "map": f"/map/{prop}.map",
                    "SERVICE": "WCS",
                    "VERSION": "2.0.1",
                    "REQUEST": "GetCoverage",
                    "COVERAGEID": cov,
                    "FORMAT": "image/tiff",
                    "SUBSET": [f"long({lon - d},{lon + d})", f"lat({lat - d},{lat + d})"],
                    "SUBSETTINGCRS": "http://www.opengis.net/def/crs/EPSG/0/4326",
                    "OUTPUTCRS": "http://www.opengis.net/def/crs/EPSG/0/4326",
                }
                raw = self._get("https://maps.isric.org/mapserv", params, ttl_s=365 * 86400, binary=True, expect_tiff=True)
                arr = np.asarray(tifffile.imread(io.BytesIO(raw)), dtype=float)
                if arr.ndim > 2:
                    arr = arr[..., 0] if arr.shape[-1] < arr.shape[0] else arr[0]
                v, far = self._nearest_valid(arr)
                used_far |= far
                vals.append(np.nan if v is None else v / div)
            vals = np.array(vals)
            if np.all(np.isnan(vals)):
                continue
            w = self.SG_W[~np.isnan(vals)]
            out[prop] = float(np.sum(vals[~np.isnan(vals)] * w) / w.sum())
        res = self._sg_finalize(out, "SoilGrids WCS")
        if used_far:
            res["note"] = "у самій точці даних немає (забудова/вода) — взято найближчі пікселі з даними"
        return res

    @staticmethod
    def _nearest_valid(arr, k=9):
        """Медіана k найближчих до центру пікселів із даними (nodata SoilGrids = −32768)."""
        if arr.ndim != 2 or arr.size == 0:
            return None, False
        ok = (arr > -32000) & (arr != 0) & np.isfinite(arr)
        if not ok.any():
            return None, False
        cy, cx = (arr.shape[0] - 1) / 2.0, (arr.shape[1] - 1) / 2.0
        yy, xx = np.nonzero(ok)
        dist = np.hypot(yy - cy, xx - cx)
        order = np.argsort(dist)[:k]
        far = bool(dist[order[0]] > 1.5)
        return float(np.median(arr[yy[order], xx[order]])), far

    @staticmethod
    def _sg_finalize(out, src):
        if "sand" not in out or "clay" not in out:
            raise SourceError("немає піску/глини")
        res = dict(sand=out["sand"], clay=out["clay"], source=src)
        if res["sand"] + res["clay"] > 100 or res["sand"] < 0 or res["clay"] < 0:
            raise SourceError(f"неправдоподібні значення піску/глини: {res}")
        if "soc" in out:
            res["om"] = out["soc"] / 10.0 * 1.724  # g/kg → % C → % OM (коеф. ван Беммелена)
        if "bdod" in out:
            res["bd"] = out["bdod"]
        if "phh2o" in out:
            res["ph"] = out["phh2o"]
        if "cfvo" in out:
            res["stones"] = out["cfvo"] / 100.0
        return res
