"""Field data: NASA POWER weather, SoilGrids soil, Open-Meteo terrain and ORNL MODIS."""

from __future__ import annotations

import math
from datetime import date

from agrozone.settings import get_settings
from rotation.soil_catalog import SOILS_UA
from rotation.sources import DataSources, SourceError

from . import physics as ap
from .modis import ModisClient

SLOPE_CLASSES = {"flat": 0.5, "gentle": 2.0, "moderate": 5.0, "steep": 9.0}  # HEURISTIC class midpoints, %


class NasaClient:
    def __init__(self, cache_dir=None, offline=False):
        cache_dir = str(cache_dir) if cache_dir is not None else str(get_settings().cache_dir)
        self.cache_dir = cache_dir
        # Bound each upstream request; POWER history is fetched in 20-year chunks.
        self.ds = DataSources(cache_dir, offline=offline, timeout=20)
        self.modis = ModisClient(self.ds, cache_dir)

    # ------------------------------------------------------------------ cached-or-stale helper
    def _with_stale_fallback(self, fetch, *args, **kwargs):
        try:
            return fetch(*args, **kwargs), False
        except SourceError:
            if self.ds.offline:
                raise
            self.ds.offline = True  # network failed → use any cached copy
            try:
                return fetch(*args, **kwargs), True
            finally:
                self.ds.offline = False

    # ------------------------------------------------------------------ climate
    def climate(self, lat, lon, first_year=1981, last_year=None):
        last_year = last_year or date.today().year - 1
        power, stale = self._with_stale_fallback(
            self.ds.nasa_power_series,
            lat,
            lon,
            date(first_year, 1, 1),
            date(last_year, 12, 31),
            parameters=DataSources.POWER_CLIMATE,
            chunk_years=20,
        )
        cl = ap.climate_from_power(power, lat, power.get("elevation_m"))
        info = dict(
            name="NASA POWER (AG community, daily)",
            variables=DataSources.POWER_CLIMATE,
            resolution="0.5° × 0.625° (MERRA-2 meteorology) / 1° (CERES radiation)",
            period=f"{int(cl.years[0])}-{int(cl.years[-1])}",
            from_cache_only=stale,
            url="https://power.larc.nasa.gov/",
            nasa=True,
        )
        return cl, info

    # ------------------------------------------------------------------ soil
    def soil(self, lat, lon, spec: dict | None):
        spec = spec or {"mode": "auto"}
        mode = spec.get("mode", "auto")
        if mode == "manual":
            s = ap.Soil(
                sand=float(spec["sand"]),
                clay=float(spec["clay"]),
                om=float(spec.get("om", 2.5)),
                bd=float(spec.get("bd", 1.3)),
                depth_m=float(spec.get("depth_m", 1.5)),
                source="your soil test" if spec.get("lang") != "uk" else "ваш аналіз ґрунту",
            )
            return s, dict(name="Farmer input", nasa=False)
        if mode == "preset":
            key = spec.get("key", "chornozem_typical")
            p = SOILS_UA[key]
            s = ap.Soil(
                sand=p["sand"],
                clay=p["clay"],
                om=p["om"],
                bd=p["bd"],
                depth_m=p.get("depth", 1.5),
                source=p["name_uk"],
                theta_fc=p.get("fc", 0.0) or 0.0,
                theta_wp=p.get("wp", 0.0) or 0.0,
            )
            return s, dict(name="HydroBrain Ukrainian soil presets", detail=p.get("src", ""), nasa=False)
        try:
            # WCS needs 28 requests. Use a labelled preset if REST is unavailable.
            sg, stale = self._with_stale_fallback(self.ds.soilgrids, lat, lon, allow_wcs=False)
            s = ap.Soil(
                sand=sg["sand"],
                clay=sg["clay"],
                om=sg.get("om", 2.5),
                bd=sg.get("bd", 1.3) or 1.3,
                depth_m=ap.H("profile_depth_m"),
                source=sg.get("source", "SoilGrids"),
                note=sg.get("note", ""),
            )
            return s, dict(
                name="ISRIC SoilGrids 2.0",
                resolution="250 m, modelled (0-60 cm weighted)",
                url="https://soilgrids.org",
                from_cache_only=stale,
                nasa=False,
            )
        except Exception as e:
            p = SOILS_UA["chornozem_typical"]
            s = ap.Soil(
                sand=p["sand"],
                clay=p["clay"],
                om=p["om"],
                bd=p["bd"],
                depth_m=p.get("depth", 1.5),
                source=p["name_uk"] + " (резервне значення)",
                theta_fc=p["fc"],
                theta_wp=p["wp"],
                note=f"SoilGrids: {e}",
            )
            return s, dict(name="Ukrainian soil preset (fallback)", nasa=False)

    # ------------------------------------------------------------------ slope
    def slope(self, lat, lon, spec: dict | None):
        spec = spec or {"mode": "auto"}
        mode = spec.get("mode", "auto")
        if mode == "manual":
            return float(spec["pct"]), "farmer input", dict(name="Farmer input", nasa=False)
        if mode == "dem":  # висоти з Copernicus DEM уже має сторінка або двійник (Open-Meteo з адреси користувача)
            pct = min(max(float(spec["pct"]), 0.0), 100.0)
            return pct, "Copernicus DEM 90 m via Open-Meteo", dict(name="Copernicus GLO-90 DEM (Open-Meteo)", nasa=False)
        if mode == "class":
            return (
                SLOPE_CLASSES.get(spec.get("class"), 2.0),
                f"class '{spec.get('class')}' [HEURISTIC]",
                dict(name="Farmer slope class", nasa=False),
            )
        try:
            t, _ = self._with_stale_fallback(self.ds.terrain, lat, lon)
            pct = math.tan(math.radians(t["slope_deg"])) * 100
            return pct, "Copernicus DEM 90 m via Open-Meteo", dict(name="Copernicus GLO-90 DEM (Open-Meteo)", nasa=False)
        except Exception as e:
            return 2.0, "default 2 % [HEURISTIC] — DEM unavailable", dict(name="Default", error=str(e), nasa=False)

    def cached_satellite(self, lat, lon):
        return self.modis.cached(lat, lon)

    def start_satellite(self, lat, lon):
        return self.modis.start(lat, lon)

    def poll_satellite(self, lat, lon):
        return self.modis.poll(lat, lon)


def polygon_area_ha(coords):
    """coords: [[lat, lon], ...] — equal-area projection on a sphere, good to <1 % for fields."""
    if not coords or len(coords) < 3:
        return None
    lat0 = math.radians(sum(c[0] for c in coords) / len(coords))
    R = 6371008.8
    pts = [(math.radians(c[1]) * R * math.cos(lat0), math.radians(c[0]) * R) for c in coords]
    a = 0.0
    for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1]):
        a += x1 * y2 - x2 * y1
    return abs(a) / 2 / 1e4


def centroid(coords):
    return (sum(c[0] for c in coords) / len(coords), sum(c[1] for c in coords) / len(coords))
