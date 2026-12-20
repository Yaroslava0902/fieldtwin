"""Погода для сезонних прогонів двійника.

Порядок джерел:
  1. живі дані HydroBrain (Open-Meteo forecast + архів ERA5), якщо є мережа або кеш;
  2. «демо-клімат»: СПРАВЖНЯ добова погода ERA5-Land 2021–2025 найближчої з 14 агроточок України
     (вирізка з набору HydroBrain ds/data/processed/daily.csv.gz), розкладена на години типовим добовим ходом.

Другий варіант — не прогноз і не погода саме вашого поля: це правдоподібний сезон для демонстрації й
офлайн-досліджень. Джерело завжди повертається разом із рядом, і інтерфейс показує його поруч із графіками.
"""

from __future__ import annotations

import csv
import gzip
import math
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

import numpy as np

from hydrobrain import meteo
from hydrobrain.balance import moving_mean
from hydrobrain.sources import SourceError

from .weather_sources import NeedBrowser

DATA = Path(__file__).resolve().parents[1] / "data" / "era5l_daily_ua.csv.gz"
# координати точок — як у HydroBrain ds/fetch_data.py
SITES = {
    "kherson": (46.75, 33.30),
    "mykolaiv": (47.20, 31.80),
    "odesa": (46.40, 30.20),
    "zaporizhzhia": (47.60, 35.60),
    "dnipro": (48.30, 34.60),
    "kropyvnytskyi": (48.40, 32.60),
    "poltava": (49.50, 34.20),
    "kharkiv": (49.70, 36.60),
    "cherkasy": (49.20, 31.70),
    "vinnytsia": (49.10, 28.70),
    "kyiv": (50.20, 30.90),
    "zhytomyr": (50.40, 28.30),
    "ternopil": (49.40, 25.80),
    "sumy": (50.80, 34.40),
}


@lru_cache(maxsize=1)
def _table():
    """{site: {date: dict}} з вирізки ERA5-Land; роки з даними для кожної точки."""
    out, years = {}, set()
    with gzip.open(DATA, "rt", encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            d = date.fromisoformat(r["time"][:10])
            years.add(d.year)
            out.setdefault(r["site"], {})[d] = {
                k: float(r[k]) for k in ("p", "et0", "tmax", "rh", "sw", "u", "t3", "w_rz", "elevation")
            }
    return out, sorted(years)


def nearest_site(lat, lon) -> tuple[str, float]:
    best, dist = None, 1e9
    for s, (la, lo) in SITES.items():
        d = math.hypot(la - lat, (lo - lon) * math.cos(math.radians(lat))) * 111.0
        if d < dist:
            best, dist = s, d
    return best, dist


def _climatology_day(lat, d: date) -> dict:
    """Поза вегетаційним сезоном у вирізці (листопад–березень) — проста синусоїдальна кліматологія."""
    doy = d.timetuple().tm_yday
    tmean = 8.5 - 0.35 * (lat - 48) + 12.5 * math.sin(2 * math.pi * (doy - 110) / 365.0)
    return dict(
        p=1.2,
        et0=max(0.2, 0.9 + 0.8 * math.sin(2 * math.pi * (doy - 80) / 365.0)),
        tmax=tmean + 4.5,
        rh=82.0,
        sw=max(25.0, 140 + 110 * math.sin(2 * math.pi * (doy - 80) / 365.0)),
        u=3.5,
        t3=tmean,
        w_rz=float("nan"),
        elevation=150.0,
        clim=True,
    )


def demo_daily(lat, lon, start: date, end: date, year=None):
    """Добові значення для [start, end]: та сама календарна дата з найближчого доступного року ERA5-Land."""
    tab, years = _table()
    site, dist = nearest_site(lat, lon)
    rows, used_years = [], set()
    d = start
    while d <= end:
        y = year if year is not None else (d.year if d.year in years else max(years))
        try:
            src = d.replace(year=y)
        except ValueError:  # 29 лютого → 28-ме
            src = d.replace(year=y, day=28)
        rec = tab[site].get(src)
        if rec is None:
            rec = _climatology_day(lat, d)
        else:
            used_years.add(y)
        rows.append((d, rec))
        d += timedelta(days=1)
    return rows, dict(kind="demo", site=site, distance_km=round(dist, 1), years=sorted(used_years))


def demo_hourly(lat, lon, start_utc: datetime, end_utc: datetime, alt=150.0, year=None) -> dict:
    """Погодинний ряд у форматі Open-Meteo (час = кінець години, UTC) з добових значень ERA5-Land."""
    d0 = (start_utc + timedelta(hours=2)).date() - timedelta(days=1)
    d1 = (end_utc + timedelta(hours=2)).date() + timedelta(days=1)
    rows, meta = demo_daily(lat, lon, d0, d1, year=year)
    by_day = dict(rows)
    t0 = start_utc.replace(minute=0, second=0, microsecond=0)
    n = int((end_utc - t0).total_seconds() // 3600) + 1
    times = [t0 + timedelta(hours=i + 1) for i in range(n)]
    T, RH, U, SW, PR = (np.zeros(n) for _ in range(5))
    for i, tt in enumerate(times):
        loc = tt + timedelta(hours=2)  # місцевий час ≈ UTC+2/3; для добового ходу достатньо
        rec = by_day.get(loc.date()) or _climatology_day(lat, loc.date())
        lh = loc.hour + 0.5
        phase = math.cos(2 * math.pi * (lh - 15.0) / 24.0)  # максимум о 15:00
        dtr = float(np.clip(4.0 + 0.035 * rec["sw"], 5.0, 14.0))  # ясна погода → більший добовий хід
        tmax = rec["tmax"]
        T[i] = tmax - dtr / 2 + dtr / 2 * phase
        RH[i] = float(np.clip(rec["rh"] - 15.0 * phase, 15, 100))
        U[i] = max(0.3, rec["u"] * (1.0 + 0.3 * phase))
        ra, _, _ = meteo.ra_hourly(lat, lon, tt)
        SW[i] = max(0.0, ra)  # форма за позаатмосферною радіацією; масштаб — нижче
        # дощ: денна сума рівномірно 14:00–17:59 місцевого часу (типово для конвективних злив)
        if rec["p"] > 0.05 and 14 <= loc.hour < 18:
            PR[i] = rec["p"] / 4.0
    # масштаб радіації: середнє за добу = sw (Вт/м²) з ERA5-Land
    loc_days = np.array([(t + timedelta(hours=2)).date().toordinal() for t in times])
    for dd in np.unique(loc_days):
        m = loc_days == dd
        rec = by_day.get(date.fromordinal(int(dd))) or _climatology_day(lat, date.fromordinal(int(dd)))
        s = SW[m].sum()
        if s > 0:
            SW[m] = SW[m] / s * rec["sw"] * m.sum()  # середнє за години доби = sw
    return dict(
        times=times,
        temperature_2m=T,
        relative_humidity_2m=RH,
        wind_speed_10m=U,  # м/с, як у HydroBrain
        shortwave_radiation=SW,
        surface_pressure=np.full(n, meteo.pressure_from_altitude(alt) * 10),
        precipitation=PR,
        precipitation_probability=np.where(PR > 0, 80.0, 5.0),
        soil_temperature_18cm=moving_mean(T, 48),
        elevation=alt,
        _demo=meta,
    )


def season_weather(brain, P, start_utc: datetime, end_utc: datetime, prefer_demo=False):
    """(погодинний ряд, джерело) для [start, end].

      kind="live"   — справжня погода цього поля (provider — хто саме відповів);
      kind="analog" — період ще не настав: справжня погода цього ж поля за ті самі дати останнього року, який уже минув;
      kind="demo"   — жодне джерело не відповіло: типовий клімат сусідньої точки ERA5-Land (з відстанню й роками).

    Завершеному сезону прогноз не потрібен — лише архів. NeedBrowser не перехоплюємо: сторінка принесе погоду й повторить."""
    if not prefer_demo and not getattr(brain.sources, "offline", False):
        try:
            now = datetime.now(timezone.utc)
            settled = now - timedelta(days=6)  # архів ERA5 відстає приблизно на 5 діб
            if end_utc > now + timedelta(days=7):
                back = 1
                while end_utc - timedelta(days=365 * back) > settled:
                    back += 1
                shift = timedelta(days=365 * back)
                first, last = (start_utc - shift).date(), (end_utc - shift).date() + timedelta(days=1)
                wx = brain.sources.archive(P["lat"], P["lon"], first, last)
                year = wx["times"][len(wx["times"]) // 2].year
                wx = dict(wx, times=[t + shift for t in wx["times"]])
                source = dict(kind="analog", provider=wx["provider"], year=year)
            elif end_utc < settled:
                wx = brain.sources.archive(P["lat"], P["lon"], start_utc.date(), end_utc.date() + timedelta(days=1))
                source = dict(kind="live", provider=wx["provider"])
            else:
                wx = brain._weather(P, start_utc, max(24.0, (end_utc - now).total_seconds() / 3600.0))
                source = dict(kind="live", provider=wx.get("provider") or brain.sources.last_provider)
            t = wx["times"]
            if t and t[0] <= start_utc + timedelta(hours=2) and t[-1] >= end_utc - timedelta(hours=3):
                return wx, source
        except NeedBrowser:
            raise
        except (SourceError, OSError, ValueError, KeyError):
            pass
    wx = demo_hourly(float(P["lat"]), float(P["lon"]), start_utc, end_utc, float(P.get("alt") or 150.0))
    return wx, wx["_demo"]


def weather_at(brain, P, now: datetime, days=61, margin_h=24) -> dict:
    """Погода для поради «станом на» now. Давня дата — з архіву (там є і наступні дні), недавня й сьогодні — з прогнозу."""
    start, horizon = now - timedelta(days=days), int(P.get("horizon_h", 72))
    end = now + timedelta(hours=horizon + margin_h)
    if end < datetime.now(timezone.utc) - timedelta(days=6):
        return brain.sources.archive(P["lat"], P["lon"], start.date(), end.date())
    return brain._weather(P, start, horizon)


def climate_years():
    return _table()[1]
