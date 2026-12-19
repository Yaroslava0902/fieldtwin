"""
Перевірка всіх зовнішніх джерел FieldTwin однією командою.

    python scripts/check_sources.py                 # точка за замовчуванням (Черкащина, рілля)
    python scripts/check_sources.py 49.25 31.95     # своя точка

Кожен рядок — OK / FAIL з поясненням. Нічого не змінює, лише читає (і кешує) дані.
"""

import sys
import time
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from agrozone.settings import get_settings
from rotation.sources import DataSources  # noqa: E402

GREEN, RED, YEL, END = "\033[32m", "\033[31m", "\033[33m", "\033[0m"


def row(ok, name, msg):
    tag = f"{GREEN}OK  {END}" if ok is True else (f"{YEL}SKIP{END}" if ok is None else f"{RED}FAIL{END}")
    print(f"[{tag}] {name:<34} {msg}")


def main():
    lat = float(sys.argv[1]) if len(sys.argv) > 2 else 49.25
    lon = float(sys.argv[2]) if len(sys.argv) > 2 else 31.95
    cache = str(get_settings().cache_dir)
    ds = DataSources(cache, timeout=60)
    print(f"Точка: {lat}, {lon}   кеш: {cache}\n")

    # 1. NASA POWER — короткий запит (1 місяць), щоб не чекати
    t = time.time()
    try:
        p = ds.nasa_power_series(lat, lon, date(2024, 7, 1), date(2024, 7, 31), parameters=DataSources.POWER_CLIMATE)
        row(
            True,
            "NASA POWER (daily, AG)",
            f"{len(p['dates'])} днів, Tmax липня {p['T2M_MAX'].mean():.1f} °C, "
            f"опади {p['PRECTOTCORR'].sum():.0f} мм, радіація [{p['units'].get('ALLSKY_SFC_SW_DWN')}] "
            f"({time.time() - t:.1f} с)",
        )
    except Exception as e:
        row(False, "NASA POWER (daily, AG)", str(e)[:160])

    # 2. SoilGrids — окремо REST і WCS
    try:
        r = ds._soilgrids_rest(lat, lon)
        row(True, "SoilGrids REST", f"пісок {r['sand']:.0f}%, глина {r['clay']:.0f}%, гумус {r.get('om', float('nan')):.1f}%")
    except Exception as e:
        row(False, "SoilGrids REST", "(очікувано: ISRIC призупинив REST) " + str(e)[:110])
    try:
        import tifffile  # noqa: F401

        r = ds._soilgrids_wcs(lat, lon)
        row(
            True,
            "SoilGrids WCS (запасний канал)",
            f"пісок {r['sand']:.0f}%, глина {r['clay']:.0f}%, гумус {r.get('om', float('nan')):.1f}%",
        )
    except ImportError:
        row(False, "SoilGrids WCS (запасний канал)", "немає пакета tifffile → pip install tifffile")
    except Exception as e:
        row(False, "SoilGrids WCS (запасний канал)", str(e)[:160])

    # 3. Висоти для обчислення ухилу
    try:
        tr = ds.terrain(lat, lon)
        row(True, "Рельєф (Copernicus DEM, Open-Meteo)", f"висота {tr['alt']:.0f} м, ухил {tr['slope_deg']:.2f}°")
    except Exception as e:
        row(False, "Рельєф (Copernicus DEM, Open-Meteo)", str(e)[:160])

    print(
        "\nДля аналізу потрібна погода NASA POWER або її кеш. "
        "Якщо SoilGrids недоступний, можна вибрати тип ґрунту або ввести власний аналіз."
    )


if __name__ == "__main__":
    main()
