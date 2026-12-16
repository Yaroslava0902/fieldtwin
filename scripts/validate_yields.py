"""
Validate FieldTwin against REAL yields — does the model see the good and the bad years?

    python scripts/validate_yields.py my_yields.csv                       # NASA POWER + SoilGrids for each point
    python scripts/validate_yields.py my_yields.csv --soil chornozem_typical --out report.md
    python scripts/validate_yields.py my_yields.csv --irrigation full     # irrigated fields

CSV columns (header required, comma-separated, decimal point):
    lat,lon,crop,year,yield_t_ha[,label]
    49.23,28.47,winter_wheat,2010,3.9,Vinnytsia oblast (Ukrstat)
crop = FieldTwin crop id (winter_wheat, maize, sunflower, soybean, spring_barley, potato, watermelon, ...;
see GET /api/crops). Use either your own field records (best) or oblast averages from the State Statistics
Service of Ukraine (oblast centre coordinates).

What it computes for every (point, crop) with ≥ 6 years:
  1. Technology trend: real yields grow over time (varieties, fertiliser). A straight line is fitted to the
     real yields and each year is expressed as a ratio to the trend → weather anomaly of the real yield.
  2. The crop is simulated every year on that point's NASA weather → modelled relative yield RY (0..1) →
     ratio to its own mean → weather anomaly of the model.
  3. Agreement: Pearson r and Spearman ρ of the two anomaly series (with p-values), and how many of the
     worst 25 % real years the model also puts in its worst 25 % ("bad-year hits").
  4. Reality-check (MOS) leave-one-out: how much the farmer correction would reduce the error.
Interpretation: r > 0.5 with p < 0.05 → the model captures weather-driven variation well; 0.3-0.5 →
partly; < 0.3 → weather is not the main driver there (or the model misses it) — see the guide.
Needs internet the first time (NASA POWER), then the local cache is used.
"""

from __future__ import annotations

import argparse
import csv
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
from scipy import stats

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from agrozone.settings import get_settings  # noqa: E402
from rotation import calibration as cal  # noqa: E402
from rotation import engine as eng  # noqa: E402
from rotation.field_data import NasaClient  # noqa: E402


def read_csv(path):
    rows = []
    with open(path, newline="", encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            rows.append(
                dict(
                    lat=float(r["lat"]),
                    lon=float(r["lon"]),
                    crop=r["crop"].strip(),
                    year=int(r["year"]),
                    y=float(r["yield_t_ha"]),
                    label=(r.get("label") or "").strip(),
                )
            )
    return rows


def model_series(client, lat, lon, crop, soil_spec, irrigation):
    cl, _ = client.climate(lat, lon)
    soil, _ = client.soil(lat, lon, soil_spec)
    crops = eng.crops_dict()
    if crop not in crops or crops[crop]["is_cover_crop"]:
        raise ValueError(f"unknown crop id {crop}")
    ctx = eng.FieldContext(
        cl,
        soil,
        1.5,
        "validation",
        eng.Constraints(irrigation=irrigation, equipment=("tractor", "hand")),
        eng.normalize_weights({k: 1 for k in eng.CRITERIA}),
        crops,
    )
    tracks, seasons, outc, wb, cl = eng.simulate_raw([dict(slots=[dict(crop=crop)])], ctx)
    ry = {}
    for s, o in zip(seasons, outc):
        if not s.is_cover and 1 <= s.harvest_year_idx < len(cl.years):
            ry[int(cl.years[s.harvest_year_idx])] = o["ry"]
    return ry, (tracks, seasons, outc, cl, crops)


def analyse(group, ry, raw):
    years = np.array([g["year"] for g in group])
    obs = np.array([g["y"] for g in group])
    keep = np.array([y in ry for y in years])
    years, obs = years[keep], obs[keep]
    if len(years) < 6:
        return None
    slope, icpt, *_ = stats.linregress(years, obs)
    trend = icpt + slope * years
    a_obs = obs / trend
    mod = np.array([ry[y] for y in years])
    a_mod = mod / mod.mean()
    r, p = stats.pearsonr(a_obs, a_mod)
    rho, prho = stats.spearmanr(a_obs, a_mod)
    k = max(1, round(len(years) / 4))
    worst_obs = set(years[np.argsort(a_obs)[:k]])
    worst_mod = set(years[np.argsort(a_mod)[:k]])
    tracks, seasons, outc, cl, crops = raw
    for t in tracks:
        t.setdefault("strategy", 0)
    obs_rows = [dict(crop=group[0]["crop"], year=int(y), yield_t_ha=float(v)) for y, v in zip(years, obs)]
    _, rep = cal.fit(obs_rows, tracks, seasons, outc, cl, crops)
    return dict(
        n=len(years),
        years=f"{years.min()}–{years.max()}",
        trend_t_ha_per_yr=slope,
        r=r,
        p=p,
        rho=rho,
        p_rho=prho,
        bad_hits=len(worst_obs & worst_mod),
        bad_n=k,
        worst_obs=sorted(worst_obs),
        worst_mod=sorted(worst_mod),
        loo=rep.get("loo"),
        level=rep.get("level", {}).get("factor"),
    )


def verdict(res):
    if res["p"] < 0.05 and res["r"] >= 0.5:
        return "captures weather-driven variation well / добре ловить погодні коливання"
    if res["r"] >= 0.3:
        return "partly / частково"
    return "weak — weather is not the main driver here or the model misses it / слабко"


def main():
    ap_ = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap_.add_argument("csv")
    ap_.add_argument("--soil", default=None, help="Ukrainian soil preset key instead of SoilGrids (e.g. chornozem_typical)")
    ap_.add_argument("--irrigation", default="rainfed", choices=["rainfed", "limited", "full"])
    ap_.add_argument("--out", default=None, help="write a Markdown report here")
    a = ap_.parse_args()
    soil_spec = {"mode": "preset", "key": a.soil} if a.soil else {"mode": "auto"}
    client = NasaClient(str(get_settings().cache_dir))
    groups = defaultdict(list)
    for r in read_csv(a.csv):
        groups[(round(r["lat"], 4), round(r["lon"], 4), r["crop"])].append(r)
    lines = [
        "# FieldTwin validation against real yields",
        "",
        "| Point | Crop | Years | Trend, t/ha/yr | r (p) | Spearman ρ | Bad years hit | Leave-one-out error: model → corrected | Verdict |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    for (lat, lon, crop), grp in sorted(groups.items()):
        label = grp[0]["label"] or f"{lat}, {lon}"
        try:
            ry, raw = model_series(client, lat, lon, crop, soil_spec, a.irrigation)
            res = analyse(grp, ry, raw)
        except Exception as e:  # keep going with the other points
            lines.append(f"| {label} | {crop} | – | – | – | – | – | – | error: {e} |")
            continue
        if res is None:
            lines.append(f"| {label} | {crop} | <6 | – | – | – | – | – | need ≥ 6 years with NASA weather |")
            continue
        loo = res["loo"]
        loo_txt = f"{loo['rmse_model_pct']:.0f}% → {loo['rmse_corrected_pct']:.0f}%" if loo else "–"
        lines.append(
            f"| {label} | {crop} | {res['n']} ({res['years']}) | {res['trend_t_ha_per_yr']:+.3f} | "
            f"{res['r']:.2f} ({res['p']:.3f}) | {res['rho']:.2f} | {res['bad_hits']}/{res['bad_n']} "
            f"(real {res['worst_obs']}, model {res['worst_mod']}) | {loo_txt} | {verdict(res)} |"
        )
    report = "\n".join(lines) + "\n"
    print(report)
    if a.out:
        Path(a.out).write_text(report, encoding="utf-8")
        print("written", a.out)


if __name__ == "__main__":
    main()
