"""Дані й ознаки для ML-прогнозу вологи — спільні для застосунку (ml_lab) і досліджень HydroBrain (research/).

Ціль: y_h = w(d + h) − w(d), де w — відносна вологість кореневої зони 0–100 см з ERA5-Land
(0 — найсухіше за сезони, 1 — найвологіше). Колонки phys і ph_* — прогін водного балансу HydroBrain (FAO-56)
від спостереженого стану на ті самі доби (див. research/stage2/build_dataset.py).
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

DATASET = Path(__file__).resolve().parents[1] / "data" / "hydro_daily.csv.gz"
UA_SITES = [
    "kherson",
    "mykolaiv",
    "odesa",
    "zaporizhzhia",
    "dnipro",
    "kropyvnytskyi",
    "poltava",
    "kharkiv",
    "cherkasy",
    "vinnytsia",
    "kyiv",
    "zhytomyr",
    "ternopil",
    "sumy",
]

STATE = ["w_rz", "w__0_7", "w_7_28", "w__100", "dw_past1", "dw_past3"]
PAST = ["P_past1", "P_past3", "P_past7", "ET0_past1", "ET0_past3", "ET0_past7", "T_past3"]
SEASON = ["doy_sin", "doy_cos"]
STATIC = ["theta_range", "elevation"]
WEATHER = ["P", "ET0", "Tmax", "RH", "SW", "U"]
PHYS_FLUX = ["et", "e", "t", "pe", "dp", "ro"]
HYBRID_CAP = 0.06  # найбільша ML-поправка до фізики, відносні одиниці (≈ 1 % об.)


def load(path: Path | str | None = None) -> pd.DataFrame:
    df = pd.read_csv(path or DATASET, parse_dates=["time"])
    df["doy_sin"] = np.sin(2 * np.pi * df["doy"] / 365.25)
    df["doy_cos"] = np.cos(2 * np.pi * df["doy"] / 365.25)
    return df


def view(df: pd.DataFrame, horizon: int, weather_mode: str) -> pd.DataFrame:
    """Таблиця для горизонту і режиму погоди: «ideal» — фактична погода, «fcst» — архівний прогноз (2024–2025)."""
    out = df[["site", "time", "year", "theta_range", f"y{horizon}"] + STATE + PAST + SEASON + ["elevation"]].copy()
    out = out.rename(columns={f"y{horizon}": "y"})
    for day in range(1, horizon + 1):
        for var in WEATHER:
            col = f"{var}_{day}_{weather_mode}"
            out[f"{var}_{day}"] = df.get(col, np.nan)
    days = range(1, horizon + 1)
    out["P_h"] = sum(out[f"P_{d}"] for d in days)
    out["P_act"] = sum(df[f"P_{d}_ideal"] for d in days)
    out["ET0_h"] = sum(out[f"ET0_{d}"] for d in days)
    phys_col = f"wphys_{horizon}_{weather_mode}"
    out["phys"] = (df[phys_col] - df["w_rz"]) if phys_col in df else np.nan
    for flux in PHYS_FLUX:
        cols = [f"{flux}_{d}_{weather_mode}" for d in days]
        out[f"ph_{flux}"] = df[cols].sum(axis=1, min_count=len(cols)) if all(c in df for c in cols) else np.nan
    return out


def features(horizon: int, with_physics: bool) -> list[str]:
    cols = STATE + PAST + SEASON + STATIC
    cols += [f"{v}_{d}" for d in range(1, horizon + 1) for v in WEATHER] + ["P_h", "ET0_h"]
    if with_physics:
        cols += ["phys"] + [f"ph_{k}" for k in PHYS_FLUX]
    return cols


def monotone(cols: list[str]) -> list[int]:
    """Фізична узгодженість для бустингу: більше опадів → не сухіше; більша ETo → не вологіше."""
    out = []
    for c in cols:
        if c.startswith("P_") and c[2:] in ("1", "2", "h"):
            out.append(1)
        elif c.startswith("ET0_") and c[4:] in ("1", "2", "h"):
            out.append(-1)
        else:
            out.append(0)
    return out


def fit_physics_calibration(train: pd.DataFrame, min_days: int = 0) -> dict:
    """y ≈ a·phys + c для кожної точки (якщо в неї ≥ min_days діб) і спільне «_pooled» для решти/нових точок."""
    cal = {}
    ok = train.dropna(subset=["phys", "y"])
    for site, g in ok.groupby("site"):
        if len(g) >= max(min_days, 2):
            a, c = np.polyfit(g["phys"], g["y"], 1)
            cal[site] = (float(a), float(c))
    cal["_pooled"] = tuple(map(float, np.polyfit(ok["phys"], ok["y"], 1)))
    return cal


def apply_physics_calibration(df: pd.DataFrame, cal: dict) -> np.ndarray:
    coef = np.array([cal.get(s, cal["_pooled"]) for s in df["site"]])
    return coef[:, 0] * df["phys"].to_numpy() + coef[:, 1]
