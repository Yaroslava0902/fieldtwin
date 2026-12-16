"""
Correct modelled yields using the farmer's observed yields.

The process model covers water balance, yield response, heat and frost. It does not
describe farm-specific variety, fertiliser, weeds or sowing quality. Model Output
Statistics (MOS; Glahn & Lowry, 1972) estimates a correction from observed seasons.
Bayesian priors keep the correction near zero when observations are scarce.

Model (log scale, one row per observed season i):
    z_i = ln(actual_i / model_i) = b0 + u_crop(i) + β_w·W_i + β_h·Hd_i + β_f·F_i + β_l·L_i + ε_i
      b0         field yield level (management / variety)          prior N(0, mos_prior_level_sd²)
      u_crop     extra level of one crop                           prior N(0, mos_prior_crop_sd²)
      W          water stress of the season 1 − ETa/ETc            ⎫
      Hd         share of mid-season days above the heat threshold ⎬ prior N(0, mos_prior_slope_sd²)
      F, L       damaging frost / winter-kill, late sowing (0/1)   ⎭
      ε          N(0, σ²), σ² ~ Inverse-Gamma with mean mos_noise_sd²
Conjugate Normal-Inverse-Gamma posterior (Bishop 2006, §3.3; Gelman et al. BDA3 §14.8) — closed form,
no iterations, deterministic. Leave-one-out cross-validation tests whether the correction
predicts held-out years better than the uncorrected model.

Use in the simulation: for every simulated season
    relative yield  RY' = clip(RY · exp(β·x), ry_floor, 1)      (stress sensitivity, drives the "risk" metric)
    yield level     × exp(b0 + u_crop)                          (drives income, N removal, carbon input)
Crops without the farmer's data get the field level b0 only (u = 0, its prior mean).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

from .physics import H

FEATURES = ("water", "heat", "frost", "late")


def season_features(o):
    """Stress features of one simulated season (all in 0..1)."""
    etc, eta = o.get("etc", 0.0), o.get("eta", 0.0)
    water = float(np.clip(1.0 - eta / etc, 0.0, 1.0)) if etc > 0 else 0.0
    heat = float(np.clip(o.get("heat_days", 0) / max(o.get("mid_days", 1), 1), 0.0, 1.0))
    frost = float(bool(o.get("frost") or o.get("winterkill")))
    late = float(bool(o.get("late")))
    return np.array([water, heat, frost, late])


@dataclass
class Correction:
    b0: float
    u: dict
    beta: np.ndarray
    report: dict = field(default_factory=dict)

    def level(self, crop):
        return math.exp(self.b0 + self.u.get(crop, 0.0))

    def adjust(self, crop, o):
        """(corrected relative yield, yield-level factor) for one simulated season."""
        x = season_features(o)
        ry = float(np.clip(o["ry"] * math.exp(float(self.beta @ x)), H("ry_floor"), 1.0))
        return ry, self.level(crop)


# ------------------------------------------------------------------------------------------------
# Bayesian linear regression (Normal-Inverse-Gamma)
# ------------------------------------------------------------------------------------------------
def _nig_fit(X, z, prior_sd):
    """Posterior of β (mean, covariance) and of σ² for z = Xβ + ε. prior_sd: per-column prior SD of β."""
    s0 = H("mos_noise_sd")
    a0 = 3.0
    b0 = s0**2 * (a0 - 1.0)  # E[σ²] = s0²
    V0inv = np.diag((s0 / np.asarray(prior_sd)) ** 2)  # β | σ² ~ N(0, σ² V0), V0 = diag(τ²/s0²)
    Vn = np.linalg.inv(V0inv + X.T @ X)
    mn = Vn @ (X.T @ z)
    an = a0 + len(z) / 2.0
    bn = b0 + 0.5 * float(z @ z - mn @ (V0inv + X.T @ X) @ mn)
    bn = max(bn, 1e-9)
    sigma2 = bn / (an - 1.0)
    return mn, Vn * sigma2, sigma2, Vn, an, bn


def _design(rows, crops_seen):
    cols = ["level"] + [f"crop:{c}" for c in crops_seen] + list(FEATURES)
    X = np.zeros((len(rows), len(cols)))
    for i, r in enumerate(rows):
        X[i, 0] = 1.0
        X[i, 1 + crops_seen.index(r["crop"])] = 1.0
        X[i, 1 + len(crops_seen) :] = r["x"]
    prior = [H("mos_prior_level_sd")] + [H("mos_prior_crop_sd")] * len(crops_seen) + [H("mos_prior_slope_sd")] * len(FEATURES)
    return X, cols, prior


# ------------------------------------------------------------------------------------------------
# Matching the farmer's seasons to simulated seasons
# ------------------------------------------------------------------------------------------------
def match_observations(observations, tracks, seasons, outc, cl, crops):
    """
    Each observation (crop, harvest year, yield) is matched to the simulated season of the SAME crop in the
    SAME weather year. The current rotation is simulated in every phase; the phase that agrees with most of
    the farmer's (crop, year) pairs is taken as the field's real phase.
    """
    year_idx = {int(y): i for i, y in enumerate(cl.years)}
    by_track_year = {}
    for s, o in zip(seasons, outc):
        if s.is_cover or tracks[s.track].get("strategy", 0) != 0:
            continue
        by_track_year[(s.track, s.harvest_year_idx)] = (s.crop, o)
    base_tracks = sorted({t for (t, _) in by_track_year})
    obs = [dict(crop=o["crop"], year=int(o["year"]), actual=float(o["yield_t_ha"])) for o in observations]

    def hits(t):
        return sum(
            1 for ob in obs if ob["year"] in year_idx and by_track_year.get((t, year_idx[ob["year"]]), ("",))[0] == ob["crop"]
        )

    best = max(base_tracks, key=hits) if base_tracks else None
    rows, skipped = [], []
    for ob in obs:
        y = year_idx.get(ob["year"])
        ref = float((crops.get(ob["crop"], {}).get("economics") or {}).get("ref_yield_t_ha", 0.0))
        if y is None or y == 0:
            skipped.append(dict(ob, reason="year"))
            continue
        if ref <= 0 or ob["actual"] <= 0:
            skipped.append(dict(ob, reason="yield"))
            continue
        cand = []
        if best is not None and by_track_year.get((best, y), ("",))[0] == ob["crop"]:
            cand = [by_track_year[(best, y)][1]]
            phase = True
        else:
            cand = [o for (t, yy), (c, o) in by_track_year.items() if yy == y and c == ob["crop"]]
            phase = False
        if not cand:
            skipped.append(dict(ob, reason="crop"))
            continue
        ry = float(np.mean([o["ry"] for o in cand]))
        x = np.mean([season_features(o) for o in cand], axis=0)
        model = ref * ry
        rows.append(
            dict(
                ob,
                model=model,
                ry=ry,
                x=x,
                z=math.log(ob["actual"] / model),
                in_phase=phase,
                features=dict(zip(FEATURES, map(float, x))),
            )
        )
    return rows, skipped, best


# ------------------------------------------------------------------------------------------------
# Fit + report
# ------------------------------------------------------------------------------------------------
def fit(observations, tracks, seasons, outc, cl, crops):
    rows, skipped, best = match_observations(observations, tracks, seasons, outc, cl, crops)
    report = dict(
        n=len(rows),
        skipped=[{k: v for k, v in s.items()} for s in skipped],
        method="Bayesian MOS (Normal-Inverse-Gamma), leave-one-out validated",
    )
    if not rows:
        report["status"] = "no_match"
        return None, report
    crops_seen = sorted({r["crop"] for r in rows})
    X, cols, prior = _design(rows, crops_seen)
    z = np.array([r["z"] for r in rows])
    mn, cov, sigma2, *_ = _nig_fit(X, z, prior)
    sd = np.sqrt(np.diag(cov))
    zhat = X @ mn
    # leave-one-out: does the correction predict a year it has not seen?
    loo = None
    if len(rows) >= 3:
        pred = np.zeros(len(rows))
        for i in range(len(rows)):
            keep = np.arange(len(rows)) != i
            m_i, *_ = _nig_fit(X[keep], z[keep], prior)
            pred[i] = X[i] @ m_i
        mse_model = float(np.mean(z**2))
        mse_mos = float(np.mean((z - pred) ** 2))
        loo = dict(
            rmse_model_pct=100 * (math.exp(math.sqrt(mse_model)) - 1),
            rmse_corrected_pct=100 * (math.exp(math.sqrt(mse_mos)) - 1),
            skill=1.0 - mse_mos / mse_model if mse_model > 0 else 0.0,
            n=len(rows),
        )
    b0 = float(mn[0])
    u = {c: float(mn[1 + i]) for i, c in enumerate(crops_seen)}
    beta = np.array(mn[1 + len(crops_seen) :], dtype=float)
    z80 = 1.2816
    crop_rows = []
    for i, c in enumerate(crops_seen):
        j = 1 + i
        var = cov[0, 0] + cov[j, j] + 2 * cov[0, j]
        m = b0 + u[c]
        crop_rows.append(
            dict(
                crop=c,
                n=sum(r["crop"] == c for r in rows),
                factor=math.exp(m),
                lo80=math.exp(m - z80 * math.sqrt(var)),
                hi80=math.exp(m + z80 * math.sqrt(var)),
            )
        )
    slopes = []
    for k, name in enumerate(FEATURES):
        j = 1 + len(crops_seen) + k
        slopes.append(dict(feature=name, beta=float(mn[j]), sd=float(sd[j]), strong=bool(abs(mn[j]) > 1.64 * sd[j])))
    report.update(
        status="ok",
        phase_track=best,
        level=dict(factor=math.exp(b0), lo80=math.exp(b0 - z80 * sd[0]), hi80=math.exp(b0 + z80 * sd[0])),
        crops=crop_rows,
        slopes=slopes,
        sigma_pct=100 * (math.exp(math.sqrt(sigma2)) - 1),
        loo=loo,
        rows=[
            dict(
                crop=r["crop"],
                year=r["year"],
                actual=r["actual"],
                model=r["model"],
                corrected=r["model"] * math.exp(float(zhat[i])),
                in_phase=r["in_phase"],
                features=r["features"],
            )
            for i, r in enumerate(rows)
        ],
        columns=cols,
    )
    return Correction(b0=b0, u=u, beta=beta, report=report), report


def fit_for_context(ctx, baseline_slots, observations):
    """Simulate the farmer's current rotation (no correction) and fit the reality-check model to it."""
    from .engine import simulate_raw  # local import: rotation_engine imports this module's users

    saved = ctx.correction
    ctx.correction = None
    try:
        tracks, seasons, outc, wb, cl = simulate_raw([dict(slots=baseline_slots)], ctx)
    finally:
        ctx.correction = saved
    for t in tracks:
        t.setdefault("strategy", 0)
    return fit(observations, tracks, seasons, outc, cl, ctx.crops)
