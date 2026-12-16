"""Synthetic POWER-like weather for TESTS ONLY (never used by the app)."""

from datetime import date, timedelta

import numpy as np


def synthetic_power(start_year=1981, end_year=2024, seed=1, precip_mm=560.0):
    rng = np.random.default_rng(seed)
    d = date(start_year, 1, 1)
    dates = []
    while d <= date(end_year, 12, 31):
        dates.append(d)
        d += timedelta(days=1)
    n = len(dates)
    doy = np.array([x.timetuple().tm_yday for x in dates])
    yr = np.array([x.year for x in dates])
    season = np.sin(2 * np.pi * (doy - 105) / 365)
    trend = 0.03 * (yr - start_year)  # warming 0.3 °C/decade
    tmean = 8.5 + 12.5 * season + trend + rng.normal(0, 3, n)
    amp = 9 + 2 * season
    tmax, tmin = tmean + amp / 2, tmean - amp / 2
    wet = rng.random(n) < 0.32
    pr = np.where(wet, rng.gamma(0.8, 1.0, n), 0.0)
    pr *= precip_mm / (pr.sum() / (end_year - start_year + 1))
    rs = np.clip(12 + 10 * season + rng.normal(0, 3, n), 1, 32)
    rh = np.clip(72 - 10 * season + rng.normal(0, 8, n), 25, 100)
    ws = np.clip(3.2 + rng.normal(0, 1, n), 0.5, 10)
    return dict(
        dates=dates,
        T2M=tmean,
        T2M_MAX=tmax,
        T2M_MIN=tmin,
        PRECTOTCORR=pr,
        ALLSKY_SFC_SW_DWN=rs,
        RH2M=rh,
        WS2M=ws,
        units={"ALLSKY_SFC_SW_DWN": "MJ/m^2/day"},
        source="SYNTHETIC (test)",
        elevation_m=120.0,
    )
