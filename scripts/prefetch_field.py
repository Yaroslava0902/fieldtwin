"""
Pre-download NASA data for args field so the demo works without internet.

    python scripts/prefetch_field.py 49.25 31.95            # POWER 1981..last year + SoilGrids + DEM slope
    python scripts/prefetch_field.py 49.25 31.95 --satellite # + download MODIS NDVI/EVI from NASA ORNL

Uses AGROZONE_DATA (default agrozone_data); the cache goes to its cache/ subfolder.
Start with AGROZONE_OFFLINE=1 to use only cached POWER/soil/terrain data.
"""

import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from agrozone.settings import get_settings
from rotation.field_data import NasaClient  # noqa: E402


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("lat", type=float)
    parser.add_argument("lon", type=float)
    parser.add_argument("--satellite", action="store_true", help="also download MODIS vegetation indices")
    parser.add_argument("--wait", type=int, default=30, help="minutes to wait for MODIS")
    args = parser.parse_args()
    settings = get_settings()
    client = NasaClient(settings.cache_dir, offline=settings.offline)
    started = time.time()
    climate, info = client.climate(args.lat, args.lon)
    print(
        f"NASA POWER: {info['period']}, {len(climate.years)} complete years, elevation {climate.elevation_m:.0f} m "
        f"({time.time() - started:.0f} s)"
    )
    soil, soil_info = client.soil(args.lat, args.lon, {"mode": "auto"})
    print(f"Soil: {soil_info['name']}: sand {soil.sand:.0f}%, clay {soil.clay:.0f}%, OM {soil.om:.1f}%")
    slope, source, _ = client.slope(args.lat, args.lon, {"mode": "auto"})
    print(f"Slope: {slope:.1f}% ({source})")
    if args.satellite:
        print("NASA ORNL MODIS:", client.start_satellite(args.lat, args.lon).get("status"))
        for _ in range(args.wait * 2):
            result = client.poll_satellite(args.lat, args.lon)
            print("  ", result["status"], result.get("error", ""))
            if result["status"] in ("done", "error"):
                break
            time.sleep(30)
    print("Done. Cache:", client.cache_dir)


if __name__ == "__main__":
    main()
