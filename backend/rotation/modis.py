"""Load MODIS vegetation indices from NASA ORNL without blocking analysis requests."""

import json
import math
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path
from threading import Lock

import numpy as np

from .sources import SourceError

ORNL_URL = "https://modis.ornl.gov/rst/api/v1/"
BANDS = {"250m_16_days_NDVI": "ndvi", "250m_16_days_EVI": "evi"}
LOOKBACK_DAYS = 3 * 365
REQUEST_TIMEOUT_S = 60
TIMEOUT_RETRIES = 2


def request_windows(start, end):
    """Group 16-day composites into requests of at most ten dates."""
    dates = []
    for year in range(start.year, end.year + 1):
        day = date(year, 1, 1)
        while day.year == year:
            if start <= day <= end:
                dates.append(day)
            day += timedelta(days=16)
    return [(group[0], group[-1]) for offset in range(0, len(dates), 10) if (group := dates[offset : offset + 10])]


def vegetation_summary(series):
    """Summarize monthly NDVI and the fraction of samples below 0.25."""
    ndvi = series.get("ndvi")
    if not ndvi or not ndvi["dates"]:
        return {}
    months = np.array([date.fromisoformat(day).month for day in ndvi["dates"]])
    values = np.asarray(ndvi["values"], dtype=float)
    bare, monthly = [], []
    for month in range(1, 13):
        samples = values[months == month]
        bare.append(float(np.mean(samples < 0.25)) if samples.size else None)
        monthly.append(float(np.mean(samples)) if samples.size else None)
    return {"ndvi_bare": bare, "ndvi_monthly": monthly}


def parse_subsets(responses):
    """Convert ORNL integer samples to NDVI/EVI values, grouped by date."""
    records = {name: {} for name in BANDS.values()}
    for name, response in responses:
        for row in response.get("subset", []):
            if row.get("band") and not row["band"].lower().endswith(name):
                continue
            day = row.get("calendar_date")
            values = []
            for raw in row.get("data", []):
                try:
                    value = float(raw) * 0.0001
                except (TypeError, ValueError):
                    continue
                if math.isfinite(value) and -0.3 < value <= 1:
                    values.append(value)
            if day and values:
                records[name][day] = float(np.mean(values))
    result = {"source": "NASA ORNL DAAC TESViS MOD13Q1", "series": {}, "products": {}}
    for band, name in BANDS.items():
        days = sorted(records[name])
        if days:
            result["series"][name] = {"dates": days, "values": [records[name][day] for day in days]}
            result["products"][name] = {"product": "MOD13Q1", "layer": band, "provider": "ORNL DAAC"}
    result.update(vegetation_summary(result["series"]))
    return result


class ModisClient:
    def __init__(self, data_sources, cache_dir):
        self.data_sources = data_sources
        self.cache_dir = Path(cache_dir) / "modis"
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self._executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="modis")
        self._jobs = {}
        self._progress = {}  # ключ точки → [готово запитів, усього]
        self._lock = Lock()

    @staticmethod
    def _key(lat, lon):
        return f"{lat:.4f}_{lon:.4f}"

    def _cache_path(self, lat, lon):
        return self.cache_dir / f"modis_ornl_{self._key(lat, lon)}.json"

    def cached(self, lat, lon):
        path = self._cache_path(lat, lon)
        if not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    def start(self, lat, lon):
        cached = self.cached(lat, lon)
        if cached:
            return {"status": "done", "result": cached}
        key = self._key(lat, lon)
        with self._lock:
            job = self._jobs.get(key)
            if job is None or job.done():
                self._jobs[key] = self._executor.submit(self._fetch, lat, lon)
        return {"status": "processing"}

    def forget(self, lat, lon):
        """Прибрати завершене завдання (напр. з помилкою), щоб наступний запуск почав заново."""
        with self._lock:
            self._jobs.pop(self._key(lat, lon), None)
            self._progress.pop(self._key(lat, lon), None)

    def poll(self, lat, lon):
        cached = self.cached(lat, lon)
        if cached:
            return {"status": "done", "result": cached}
        with self._lock:
            job = self._jobs.get(self._key(lat, lon))
        if job is None:
            return {"status": "idle"}
        if not job.done():
            done, total = self._progress.get(self._key(lat, lon), (0, 0))
            return {"status": "processing", "done": done, "total": total}
        try:
            return {"status": "done", "result": job.result()}
        except Exception as error:
            return {"status": "error", "error": str(error)}

    def _fetch(self, lat, lon):
        end = date.today()
        windows = request_windows(end - timedelta(days=LOOKBACK_DAYS), end)
        requests = [(start, finish, band, name) for start, finish in windows for band, name in BANDS.items()]
        key = self._key(lat, lon)
        self._progress[key] = [0, len(requests)]

        def fetch_window(request):
            start, finish, band, name = request
            params = {
                "latitude": round(lat, 5),
                "longitude": round(lon, 5),
                "startDate": start.strftime("A%Y%j"),
                "endDate": finish.strftime("A%Y%j"),
                "kmAboveBelow": 0,
                "kmLeftRight": 0,
                "band": band,
            }
            for attempt in range(TIMEOUT_RETRIES + 1):
                try:
                    response = self.data_sources._get(
                        ORNL_URL + "MOD13Q1/subset",
                        params,
                        ttl_s=30 * 86400,
                        timeout=REQUEST_TIMEOUT_S,
                    )
                    self._progress[key][0] += 1
                    return name, response
                except SourceError as error:
                    # ORNL occasionally accepts a request but needs longer than
                    # the default timeout to produce a subset. Retry only this
                    # transient condition; permanent HTTP errors stay visible.
                    if "timed out" not in str(error).lower() or attempt == TIMEOUT_RETRIES:
                        raise
                    time.sleep(attempt + 1)

        # A small pool avoids overloading the public ORNL endpoint with all
        # date/band windows at once.
        with ThreadPoolExecutor(max_workers=2) as pool:
            result = parse_subsets(pool.map(fetch_window, requests))
        if not result["series"]:
            raise SourceError("NASA ORNL returned no vegetation samples for this location")
        path = self._cache_path(lat, lon)
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps(result), encoding="utf-8")
        temporary.replace(path)
        return result
