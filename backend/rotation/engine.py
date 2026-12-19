"""
Field Shift — rotation engine.

1. Screens every allowed crop on the field's own 40-year weather (monoculture tracks).
2. Enumerates all 4-year sequences that respect agronomic rules and the farmer's constraints,
   pre-scores them for three archetypes (water-smart, soil builder, balanced).
3. Re-simulates the best candidates in full (carry-over of soil water between crops, cover crops)
   together with the farmer's current rotation, and picks one strategy per archetype.
4. Aggregates every weather year into Typical (P50) and Bad-year (P10 / P90) values,
   scores them with the farmer's weights (MCDA) and writes 5-block explanations in uk/en.
"""

from __future__ import annotations

import copy
import json
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import numpy as np

from . import physics as ap
from .physics import DAYS, C, H

DATA = Path(__file__).resolve().parent / "data"
CRITERIA = ["water", "income", "soc", "erosion", "nitrogen", "risk"]
HIGHER_BETTER = {"water": False, "income": True, "soc": True, "erosion": False, "nitrogen": True, "risk": False}
MIN_RANGE = {"water": 20.0, "income": 2000.0, "soc": 1.0, "erosion": 0.3, "nitrogen": 10.0, "risk": 0.03}
ARCHETYPES = {
    "water_smart": dict(water=0.35, risk=0.25, income=0.15, soc=0.10, erosion=0.10, nitrogen=0.05),
    "soil_builder": dict(soc=0.30, nitrogen=0.25, erosion=0.25, income=0.10, water=0.05, risk=0.05),
    "balanced": None,  # = farmer's own weights
}
MECHANISED = ("grain", "row", "root", "forage", "veg")  # kits that need a tractor; "hand" = hand tools / walk-behind tractor


def part_weights():
    """(typical-year weight, bad-year weight) — Expert-mode parameter p50_weight."""
    w = H("p50_weight")
    return w, 1.0 - w


def roc_weights(ranking):
    """
    Rank-order-centroid weights (Barron & Barrett, 1996): the farmer ranks what matters;
    position i of n gets (1/n)·Σ_{j=i..n} 1/j. Criteria not ranked share the remaining positions equally.
    """
    n = len(CRITERIA)
    pos = [sum(1.0 / j for j in range(i, n + 1)) / n for i in range(1, n + 1)]
    ranked = [k for k in dict.fromkeys(ranking or []) if k in CRITERIA]
    w = {k: pos[i] for i, k in enumerate(ranked)}
    rest = [k for k in CRITERIA if k not in w]
    if rest:
        share = sum(pos[len(ranked) :]) / len(rest)
        for k in rest:
            w[k] = share
    return w


@lru_cache(maxsize=1)
def load_db():
    return json.loads((DATA / "crops_db.json").read_text(encoding="utf-8"))


# Crop fields an expert may change (path → (min, max)). Everything else is fixed.
CROP_EDITABLE = {
    "sowing.month": (1, 12),
    "sowing.day": (1, 28),
    "water_phenology.kc_ini": (0.1, 1.3),
    "water_phenology.kc_mid": (0.3, 1.4),
    "water_phenology.kc_end": (0.1, 1.3),
    "water_phenology.stage_days.0": (5, 250),
    "water_phenology.stage_days.1": (5, 120),
    "water_phenology.stage_days.2": (5, 200),
    "water_phenology.stage_days.3": (0, 90),
    "water_phenology.root_depth_m": (0.2, 3.0),
    "water_phenology.depletion_p": (0.1, 0.8),
    "water_phenology.ky": (0.2, 1.6),
    "thermal_thresholds.t_frost_damage_c": (-35, 5),
    "thermal_thresholds.t_heat_stress_c": (25, 45),
    "nitrogen_balance.n_removal_kg_per_t": (0, 80),
    "erosion_cover.rusle_c": (0.01, 0.6),
    "min_return_interval_years": (1, 8),
    "economics.ref_yield_t_ha": (0.1, 200),
    "economics.price_uah_t": (0, 500000),
    "economics.cost_uah_ha": (0, 1000000),
}


def _set_path(d, path, value, provenance_note):
    keys = path.split(".")
    node = d
    for k in keys[:-1]:
        node = node[int(k)] if isinstance(node, list) else node[k]
    last = keys[-1]
    if isinstance(node, list):
        node[int(last)] = value
        blk, fld = d[keys[0]], keys[1]
    else:
        node[last] = value
        blk, fld = (node, last)
    if isinstance(blk, dict) and "provenance" in blk:
        blk["provenance"][fld] = "HEURISTIC"
        blk["sources"][fld] = provenance_note


def crops_dict(econ_overrides: dict | None = None, crop_overrides: dict | None = None):
    crops = {c["crop_id"]: copy.deepcopy(c) for c in load_db()["crops"]}
    for cid, ov in (crop_overrides or {}).items():
        if cid not in crops:
            raise ValueError(f"Unknown crop: {cid}")
        for path, v in (ov or {}).items():
            if v is None:
                continue
            if path not in CROP_EDITABLE:
                raise ValueError(f"Crop parameter {path} cannot be edited")
            lo, hi = CROP_EDITABLE[path]
            v = float(v)
            if not lo <= v <= hi:
                raise ValueError(f"{cid}.{path}={v} is outside [{lo}, {hi}]")
            if path.startswith(("sowing.", "water_phenology.stage_days", "min_return")):
                v = int(round(v))
            if path.startswith("economics.") and "economics" not in crops[cid]:
                continue
            _set_path(crops[cid], path, v, "Changed by the user (Expert mode)")
    for cid, ov in (econ_overrides or {}).items():
        if cid in crops and "economics" in crops[cid]:
            e = crops[cid]["economics"]
            for k in ("ref_yield_t_ha", "price_uah_t", "cost_uah_ha"):
                if ov.get(k) is not None:
                    e[k] = float(ov[k])
                    e["provenance"][k] = "HEURISTIC"
                    e["sources"][k] = "Entered by the user"
    return crops


# --------------------------------------------------------------------------------------------
# Request / context
# --------------------------------------------------------------------------------------------
@dataclass
class Constraints:
    irrigation: str = "rainfed"  # rainfed | limited | full
    quota_mm: float = 0.0
    tillage: str = "conventional"  # conventional | reduced | no_till
    residues_retained: bool = True
    equipment: tuple = ("grain",)  # grain, row, root, forage
    allow_legumes: bool = True
    allow_covers: bool = True
    allow_perennials: bool = False
    excluded: tuple = ()
    slope_length_m: float = 100.0
    irrigation_method: str = "sprinkler"  # surface (hose, furrow) | sprinkler | drip
    mulch: str = "none"  # none | organic | plastic
    cover_policy: str = "gap"  # none | slopes | gap
    must_include: tuple = ()
    min_income_ratio: float | None = None  # e.g. 0.9 → income ≥ 90 % of the current rotation
    risk_not_worse: bool = False  # bad-year yield loss not worse than the current rotation
    manure_t_ha: float = 0.0  # farmyard manure / compost, t fresh per ha per year


@dataclass
class FieldContext:
    climate: ap.Climate
    soil: ap.Soil
    slope_pct: float
    slope_source: str
    constraints: Constraints
    weights: dict
    crops: dict
    lat: float = 0.0
    lon: float = 0.0
    area_ha: float | None = None
    sources: dict = field(default_factory=dict)
    satellite: dict | None = None
    correction: object | None = None  # fitted reality-check model (fieldshift.calibration), or None

    @property
    def n_years(self):
        return len(self.climate.years)


def normalize_weights(w: dict) -> dict:
    vals = {k: max(0.0, float(w.get(k, 0.0))) for k in CRITERIA}
    s = sum(vals.values())
    if s <= 0:
        return {k: 1 / len(CRITERIA) for k in CRITERIA}
    return {k: v / s for k, v in vals.items()}


# --------------------------------------------------------------------------------------------
# Simulation of a batch of strategies
# --------------------------------------------------------------------------------------------
def _canon(seq):
    """Rotations of the same cycle are the same rotation."""
    seq = tuple(seq)
    return min(seq[i:] + seq[:i] for i in range(len(seq)))


def simulate_raw(strategies, ctx: FieldContext, climate: ap.Climate | None = None):
    """Daily simulation of every strategy in every phase. Returns tracks, seasons, outcomes, water balance."""
    cl = climate or ctx.climate
    crops = ctx.crops
    tracks = []
    for si, s in enumerate(strategies):
        for o in range(len(s["slots"])):
            tracks.append(dict(slots=s["slots"], offset=o, strategy=si))
    Y = len(cl.years)
    c = ctx.constraints
    cal, seasons = ap.build_calendar(tracks, crops, Y, ctx.soil, mulch=c.mulch)
    wb = ap.run_water_balance(cal, seasons, cl, ctx.soil, c.irrigation, c.quota_mm, ctx.slope_pct, method=c.irrigation_method)
    outc = ap.season_outcomes(seasons, wb, cl, crops)
    return tracks, seasons, outc, wb, cl


def simulate(strategies, ctx: FieldContext, climate: ap.Climate | None = None):
    tracks, seasons, outc, wb, cl = simulate_raw(strategies, ctx, climate)
    return _aggregate(strategies, tracks, seasons, outc, wb, cl, ctx)


def _monthly_profiles(bare, ks, track_indices, years_used):
    """Monthly surface exposure and crop water-stress profiles.

    Bare soil is the share of all calendar days where modelled cover is below
    the configured threshold. Water stress is 1 - Ks averaged only over days
    with an active main crop; off-season NaNs must not be treated as zero.
    """
    bare_m, stress_m = [], []
    for mo in range(12):
        sel = mo == ap.MONTH_OF_DOY
        days = np.concatenate([np.arange(y * DAYS, (y + 1) * DAYS)[sel] for y in years_used])
        bare_m.append(float(bare[np.ix_(days, track_indices)].mean()))
        active_stress = 1.0 - ks[np.ix_(days, track_indices)]
        finite = np.isfinite(active_stress)
        stress_m.append(float(active_stress[finite].mean()) if finite.any() else None)
    return bare_m, stress_m


def _aggregate(strategies, tracks, seasons, outc, wb, cl, ctx):
    crops, cons = ctx.crops, ctx.constraints
    Y = len(cl.years)
    years_used = np.arange(1, Y)  # year 0 = spin-up
    r_y = ap.r_factor_renard_freimund(cl.precip.sum(axis=1))
    k_f = ap.k_factor_williams(ctx.soil.sand, ctx.soil.silt, ctx.soil.clay, ctx.soil.soc_pct)
    ls = ap.ls_factor(ctx.slope_pct, cons.slope_length_m)
    c_till = C("c_tillage").get(cons.tillage, 1.0)
    # residues on the surface or an organic mulch layer protect the soil the same way (Panagos 2015, eq. 5)
    c_res = C("c_residues") if (cons.residues_retained or cons.mulch == "organic") else 1.0
    corr = ctx.correction
    fc_daily = wb["fc"]
    bare = fc_daily < H("bare_cover_threshold")
    ks = wb["ks"]
    re, t_annual = ap.icbm_re(cl)
    soc0 = ctx.soil.soc_stock_t_ha

    # per track × year tables
    n_tr = len(tracks)
    per = {
        k: np.full((n_tr, Y), np.nan)
        for k in ("ry", "ry_level", "deficit", "irr", "margin", "n_bal", "c_in", "c_fac", "heat", "frost", "late")
    }
    has_cover = np.zeros((n_tr, Y), dtype=bool)
    cover_days = np.zeros((n_tr, Y))
    cover_c = np.zeros((n_tr, Y))
    cover_n = np.zeros((n_tr, Y))
    crop_of = np.full((n_tr, Y), "", dtype=object)
    for s, o in zip(seasons, outc):
        y = s.harvest_year_idx
        if y < 0 or y >= Y:
            continue
        c = crops[s.crop]
        if s.is_cover:
            has_cover[s.track, y] = True
            cover_days[s.track, y] += o["cover_days"]
            cover_c[s.track, y] += ap.cover_carbon_input(c, o["cover_days"])
            if c.get("is_legume"):
                cover_n[s.track, y] += H("legume_n_fix_kg_per_t") * ap.cover_biomass(c, o["cover_days"])
            continue
        e = c.get("economics", {})
        nb = c["nitrogen_balance"]
        ry = o["ry"]
        level = 1.0
        if corr is not None:  # reality check: model output statistics from the farmer's yields
            ry, level = corr.adjust(s.crop, o)
        yld = e.get("ref_yield_t_ha", 0.0) * ry * level
        per["ry"][s.track, y] = ry
        per["ry_level"][s.track, y] = ry * level
        per["deficit"][s.track, y] = o["deficit"]
        per["irr"][s.track, y] = o["irr"]
        per["margin"][s.track, y] = (
            e.get("price_uah_t", 0.0) * yld - e.get("cost_uah_ha", 0.0) - o["irr"] * H("irrigation_cost_uah_mm")
        )
        per["n_bal"][s.track, y] = ap.legume_n_fixation(c, ry * level) + H("n_deposition_kg_ha") - nb["n_removal_kg_per_t"] * yld
        per["c_in"][s.track, y] = ap.crop_carbon_input(c, ry * level, cons.residues_retained)
        per["c_fac"][s.track, y] = c["erosion_cover"]["rusle_c"]
        per["heat"][s.track, y] = o["heat_days"]
        per["frost"][s.track, y] = float(o["frost"] or o["winterkill"])
        per["late"][s.track, y] = float(o["late"])
        crop_of[s.track, y] = s.crop
    per["margin"] -= has_cover * H("cover_cost_uah_ha")
    per["n_bal"] += cover_n + cons.manure_t_ha * H("manure_n_kg_per_t")
    manure_c = cons.manure_t_ha * H("manure_c_kg_per_t") / 1000.0
    per["c_in"] += cover_c
    c_cover = np.where(has_cover, C("c_cover"), 1.0)
    erosion = r_y[None, :] * k_f * ls * per["c_fac"] * c_cover * c_till * c_res  # t/ha/yr
    bare_days = np.array([[bare[y * DAYS : (y + 1) * DAYS, t].sum() for y in range(Y)] for t in range(n_tr)], dtype=float)

    results = []
    base_input = None
    for si, strat in enumerate(strategies):
        tr = [i for i, t in enumerate(tracks) if t["strategy"] == si]

        def yearly(a, rows=tr):
            return np.nanmean(a[rows][:, years_used], axis=0)

        water_y = yearly(per["deficit"] + np.nan_to_num(per["irr"]))
        income_y = yearly(per["margin"])
        n_y = yearly(per["n_bal"])
        risk_y = 1.0 - yearly(per["ry"])
        eros_y = yearly(erosion)
        cin_y = yearly(per["c_in"])
        bare_y = bare_days[tr][:, years_used].mean(axis=0)
        if base_input is None:
            base_input = float(np.nanmean(cin_y))  # first strategy = farmer's baseline
        young0 = base_input / (C("icbm_k1") * re)
        soc_p50 = ap.icbm(float(np.nanmean(cin_y)), soc0, re, young0=young0, manure_c=manure_c)
        soc_bad = ap.icbm(float(np.nanpercentile(cin_y, 10)), soc0, re, young0=young0, manure_c=manure_c)

        def pct(a, q):
            return float(np.nanpercentile(a, q))

        m = {
            "water": dict(p50=pct(water_y, 50), bad=pct(water_y, 90), unit="mm"),
            "income": dict(p50=pct(income_y, 50), bad=pct(income_y, 10), unit="UAH/ha"),
            "soc": dict(p50=soc_p50, bad=soc_bad, unit="t C/ha / 10 yr"),
            "erosion": dict(p50=pct(eros_y, 50), bad=pct(eros_y, 90), unit="t/ha/yr"),
            "nitrogen": dict(p50=pct(n_y, 50), bad=pct(n_y, 10), unit="kg N/ha/yr"),
            "risk": dict(p50=pct(risk_y, 50), bad=pct(risk_y, 90), unit="share"),
        }
        extra = {
            "bare_days": dict(p50=pct(bare_y, 50), bad=pct(bare_y, 90), unit="days/yr"),
            "irrigation": dict(
                p50=pct(yearly(np.nan_to_num(per["irr"])), 50), bad=pct(yearly(np.nan_to_num(per["irr"])), 90), unit="mm"
            ),
            "deficit": dict(p50=pct(yearly(per["deficit"]), 50), bad=pct(yearly(per["deficit"]), 90), unit="mm"),
            "yield_index": dict(p50=pct(1 - risk_y, 50), bad=pct(1 - risk_y, 10), unit="share"),
            "yield_level": dict(p50=pct(yearly(per["ry_level"]), 50), bad=pct(yearly(per["ry_level"]), 10), unit="share"),
            "heat_days": dict(p50=pct(yearly(per["heat"]), 50), bad=pct(yearly(per["heat"]), 90), unit="days"),
            "frost_prob": dict(p50=float(np.nanmean(per["frost"][tr][:, years_used])), bad=None, unit="share"),
            "late_sowing": dict(p50=float(np.nanmean(per["late"][tr][:, years_used])), bad=None, unit="share"),
            "c_input": dict(p50=float(np.nanmean(cin_y)), bad=pct(cin_y, 10), unit="t C/ha/yr"),
        }
        # per-crop table inside the rotation
        crop_rows = []
        for cid in dict.fromkeys(sl["crop"] for sl in strat["slots"]):
            mask = crop_of[tr] == cid
            mask[:, 0] = False
            if mask.any():
                crop_rows.append(
                    dict(
                        crop=cid,
                        ry_p50=float(np.nanmedian(per["ry"][tr][mask])),
                        ry_p10=float(np.nanpercentile(per["ry"][tr][mask], 10)),
                        deficit_p50=float(np.nanmedian(per["deficit"][tr][mask])),
                        irr_p50=float(np.nanmedian(per["irr"][tr][mask])),
                        frost_share=float(np.nanmean(per["frost"][tr][mask])),
                        late_share=float(np.nanmean(per["late"][tr][mask])),
                        heat_days_p50=float(np.nanmedian(per["heat"][tr][mask])),
                    )
                )
        # monthly profile: surface exposure and mean 1-Ks on active crop days
        bare_m, stress_m = _monthly_profiles(bare, ks, tr, years_used)
        results.append(
            dict(
                metrics=m,
                extra=extra,
                crops=crop_rows,
                monthly=dict(bare=bare_m, stress=stress_m),
                yearly=dict(
                    years=cl.years[years_used].tolist(),
                    water=water_y.tolist(),
                    income=income_y.tolist(),
                    risk=risk_y.tolist(),
                    erosion=eros_y.tolist(),
                    nitrogen=n_y.tolist(),
                ),
            )
        )
    factors = dict(
        R_p50=float(np.median(r_y)),
        K=float(k_f),
        LS=float(ls),
        C_tillage=c_till,
        C_residues=c_res,
        icbm_re=float(re),
        t_annual=float(t_annual),
        soc0_t_ha=float(soc0),
    )
    results[0]["_profile0"] = wb["w0"]
    return results, factors


# --------------------------------------------------------------------------------------------
# MCDA
# --------------------------------------------------------------------------------------------
def mcda(metric_sets, weights):
    """metric_sets: list of metrics dicts. Returns scores 0-100 and normalised components."""
    scores = np.zeros(len(metric_sets))
    comps = [dict() for _ in metric_sets]
    for k in CRITERIA:
        w = weights.get(k, 0.0)
        for part, pw in zip(("p50", "bad"), part_weights()):
            v = np.array([ms[k][part] for ms in metric_sets], dtype=float)
            if not HIGHER_BETTER[k]:
                v = -v
            lo, hi = np.nanmin(v), np.nanmax(v)
            rng = max(hi - lo, MIN_RANGE[k])
            n = np.clip(0.5 + (v - (hi + lo) / 2) / rng, 0, 1)
            scores += 100 * w * pw * n
            for i in range(len(metric_sets)):
                comps[i][f"{k}_{part}"] = float(n[i])
    return scores, comps


# --------------------------------------------------------------------------------------------
# Candidate generation
# --------------------------------------------------------------------------------------------
def allowed_pool(ctx: FieldContext):
    c = ctx.constraints
    pool = []
    for cid, cr in ctx.crops.items():
        if cr["is_cover_crop"] or cid in c.excluded:
            continue
        if cr["is_legume"] and not c.allow_legumes:
            continue
        if cr["is_perennial"] and not c.allow_perennials:
            continue
        if not crop_equipment_ok(cr, c.equipment):
            continue
        pool.append(cid)
    for cid in c.must_include:  # what the farmer insists on is always in the pool
        if cid in ctx.crops and cid not in pool and not ctx.crops[cid]["is_cover_crop"]:
            pool.append(cid)
    return pool


def crop_equipment_ok(cr, equipment):
    """A crop is possible if any of its equipment kits is available. Mechanised kits need a tractor
    (older requests without 'tractor' / 'hand' keys are treated as having one)."""
    eq = set(equipment)
    tractor = "tractor" in eq or not ({"tractor", "hand"} & eq)
    for kit in cr["equipment"]:
        if kit == "hand" and "hand" in eq:
            return True
        if kit in MECHANISED and kit in eq and tractor:
            return True
    return False


def _harvest_doy(c):
    sd = ap.doy0(c["sowing"]["month"], c["sowing"]["day"])
    return (sd + sum(c["water_phenology"]["stage_days"])) % DAYS


def pair_feasible(prev, nxt):
    """Can `nxt` be sown on time after `prev` (≤ 14 days late)?"""
    if nxt["season_class"] != "winter":
        return True  # spring crop: sown next spring
    if prev["season_class"] == "winter":
        return _harvest_doy(prev) + 7 <= ap.doy0(nxt["sowing"]["month"], nxt["sowing"]["day"]) + 14
    return _harvest_doy(prev) + 7 <= ap.doy0(nxt["sowing"]["month"], nxt["sowing"]["day"]) + 14


def screen_crops(pool, ctx):
    strategies = [dict(slots=[dict(crop=cid, cover=None)]) for cid in pool]
    res, _ = simulate(strategies, ctx)
    out = {}
    for cid, r in zip(pool, res):
        m = r["metrics"]
        out[cid] = {k: (m[k]["p50"], m[k]["bad"]) for k in CRITERIA if k not in ("soc", "erosion")}
        out[cid]["c_in"] = (r["extra"]["c_input"]["p50"], r["extra"]["c_input"]["bad"])
    return out


def enumerate_sequences(pool, ctx, screen, length=4):
    """
    All `length`-year cycles that respect the agronomic rules:
    consecutive crops from different botanical families (perennials may repeat once), the next crop can be
    sown on time, each annual crop at most once, ≥3 families, at least one cash crop, and the farmer's
    must-include crops present. Built pairwise (prefix join) so 40+ crops stay fast.
    """
    crops = ctx.crops
    M = len(pool)
    if M < 3:
        return np.zeros((0, length), dtype=int)
    fam_ids = {f: i for i, f in enumerate(sorted({crops[c]["botanical_family"] for c in pool}))}
    fam = np.array([fam_ids[crops[c]["botanical_family"]] for c in pool])
    per = np.array([crops[c]["is_perennial"] for c in pool])
    feas = np.array([[pair_feasible(crops[a], crops[b]) for b in pool] for a in pool])
    same = np.eye(M, dtype=bool) & per[:, None]
    ok_pair = ((fam[:, None] != fam[None, :]) & feas) | same
    seqs = np.arange(M)[:, None]
    for _ in range(length - 1):
        last = seqs[:, -1]
        a_idx, b_idx = np.nonzero(ok_pair[last])
        seqs = np.concatenate([seqs[a_idx], b_idx[:, None]], axis=1)
        # annual crops at most once inside the prefix; perennials at most twice
        cnt = (seqs[:, :, None] == seqs[:, None, :]).sum(axis=2)
        seqs = seqs[((cnt <= 1) | (per[seqs] & (cnt <= 2))).all(axis=1)]
        if len(seqs) == 0:
            return np.zeros((0, length), dtype=int)
    grid = seqs[ok_pair[seqs[:, -1], seqs[:, 0]]]  # cycle closes
    for j in range(M):
        cnt = (grid == j).sum(axis=1)
        grid = grid[(cnt == 0) | (cnt == 2)] if per[j] else grid[cnt <= 1]
    # shared diseases: two crops of one family must be at least their return interval apart in the cycle
    ret = np.array([crops[c]["min_return_interval_years"] for c in pool])
    L_ = grid.shape[1]
    for i in range(L_):
        for j in range(i + 1, L_):
            d = min(j - i, L_ - (j - i))
            a, b = grid[:, i], grid[:, j]
            clash = (fam[a] == fam[b]) & ~((a == b) & per[a]) & (d < np.maximum(ret[a], ret[b]))
            grid = grid[~clash]
    fam_grid = np.sort(fam[grid], axis=1)
    n_fam = 1 + (np.diff(fam_grid, axis=1) != 0).sum(axis=1)
    grid = grid[n_fam >= 3]
    cash = np.array([crops[c]["category"] not in ("forage",) for c in pool])
    grid = grid[cash[grid].any(axis=1)]
    for cid in ctx.constraints.must_include:
        if cid in pool:
            grid = grid[(grid == pool.index(cid)).any(axis=1)]
    return grid


def prescore(grid, pool, screen, ctx, weights):
    crops = ctx.crops
    vals = {}
    for k in ("water", "income", "nitrogen", "risk", "c_in"):
        a50 = np.array([screen[c][k][0] for c in pool])
        abad = np.array([screen[c][k][1] for c in pool])
        vals[k] = (a50[grid].mean(axis=1), abad[grid].mean(axis=1))
    cf = np.array([crops[c]["erosion_cover"]["rusle_c"] for c in pool])[grid].mean(axis=1)
    vals["soc"] = vals.pop("c_in")
    vals["erosion"] = (cf, cf)
    score = np.zeros(len(grid))
    for k in CRITERIA:
        for part, pw in zip((0, 1), part_weights()):
            v = vals[k][part].astype(float)
            if not HIGHER_BETTER[k]:
                v = -v
            lo, hi = np.nanmin(v), np.nanmax(v)
            score += weights[k] * pw * (v - lo) / max(hi - lo, 1e-9)
    ret = np.array([crops[c]["min_return_interval_years"] for c in pool])
    score -= H("return_penalty") * (ret[grid] > grid.shape[1]).sum(axis=1)  # soft penalty
    return score


def choose_cover(prev_id, next_id, rotation_ids, archetype, ctx):
    """Pick a cover/catch crop for the gap after `prev_id` (or None)."""
    c = ctx.constraints
    if not c.allow_covers or c.cover_policy == "none":
        return None
    if c.cover_policy == "slopes" and ctx.slope_pct <= 2.0:
        return None
    crops = ctx.crops
    nxt = crops[next_id]
    gap = (ap.doy0(nxt["sowing"]["month"], nxt["sowing"]["day"]) - _harvest_doy(crops[prev_id])) % DAYS
    if nxt["season_class"] != "winter" and crops[prev_id]["season_class"] != "winter":
        gap = DAYS - _harvest_doy(crops[prev_id]) + ap.doy0(nxt["sowing"]["month"], nxt["sowing"]["day"])
    if gap < H("cover_min_days") + 7:
        return None
    steep = ctx.slope_pct > 2.0
    if archetype == "water_smart" and not steep:
        return None
    if archetype == "balanced" and gap < 60 and not steep:
        return None
    has_brassica_main = any(crops[x]["botanical_family"] == "Brassicaceae" for x in rotation_ids)
    if nxt["season_class"] == "winter":
        options = ["cover_phacelia", "cover_white_mustard"]  # short catch crop before autumn sowing
    elif archetype == "water_smart":
        options = ["cover_phacelia", "cover_white_mustard"]  # frost-killed → no spring water use
    elif archetype == "soil_builder" and c.allow_legumes and not nxt["is_legume"]:
        options = ["cover_crimson_clover", "cover_winter_rye", "cover_phacelia"]
    else:
        options = ["cover_winter_rye", "cover_phacelia", "cover_white_mustard"]
    prv = crops[prev_id]
    for o in options:
        oc = crops[o]
        # no "green bridge": the cover must not share a family with the crop before or after it
        if oc["botanical_family"] in (nxt["botanical_family"], prv["botanical_family"]):
            continue
        if o == "cover_white_mustard" and has_brassica_main:
            continue
        if oc["is_legume"] and not c.allow_legumes:
            continue
        return o
    return None


def with_covers(seq, archetype, ctx):
    slots = []
    for i, cid in enumerate(seq):
        nxt = seq[(i + 1) % len(seq)]
        cov = None if (ctx.crops[cid]["is_perennial"] and nxt == cid) else choose_cover(cid, nxt, seq, archetype, ctx)
        slots.append(dict(crop=cid, cover=cov))
    return slots


def generate_candidates(ctx, baseline_seq, top_k=4):
    pool = allowed_pool(ctx)
    screen = screen_crops(pool, ctx)
    grid = enumerate_sequences(pool, ctx, screen)
    cands = {}
    for arch, aw in ARCHETYPES.items():
        w = (
            ctx.weights
            if aw is None
            else {k: H("archetype_blend") * ctx.weights[k] + (1 - H("archetype_blend")) * aw[k] for k in CRITERIA}
        )
        if len(grid) == 0:
            cands[arch] = []
            continue
        sc = prescore(grid, pool, screen, ctx, w)
        order = np.argsort(-sc)
        picked, seen = [], {frozenset(baseline_seq)}
        for i in order:
            seq = tuple(pool[j] for j in grid[i])
            cs = frozenset(seq)
            if cs in seen:  # different crop sets → genuinely different options
                continue
            seen.add(cs)
            picked.append(seq)
            if len(picked) >= top_k:
                break
        cands[arch] = picked
    return cands, screen, pool


# --------------------------------------------------------------------------------------------
# Explanations (uk / en)
# --------------------------------------------------------------------------------------------
ARCH_TEXT = {
    "baseline": {"uk": "Поточна сівозміна", "en": "Current rotation"},
    "water_smart": {"uk": "Сівозміна з пріоритетом води", "en": "Water-priority rotation"},
    "soil_builder": {"uk": "Сівозміна для збереження ґрунту", "en": "Soil-conservation rotation"},
    "balanced": {"uk": "Збалансована сівозміна", "en": "Balanced rotation"},
}
CRIT_TEXT = {
    "water": {"uk": "водний дефіцит + полив", "en": "water deficit + irrigation"},
    "income": {"uk": "маржа", "en": "gross margin"},
    "soc": {"uk": "вуглець ґрунту за 10 років", "en": "soil carbon over 10 years"},
    "erosion": {"uk": "ерозія", "en": "erosion"},
    "nitrogen": {"uk": "біологічний баланс азоту", "en": "biological N balance"},
    "risk": {"uk": "втрати врожаю", "en": "yield loss"},
}
UNITS = {
    "water": {"uk": "мм/рік", "en": "mm/yr"},
    "income": {"uk": "грн/га", "en": "UAH/ha"},
    "soc": {"uk": "т C/га", "en": "t C/ha"},
    "erosion": {"uk": "т/га/рік", "en": "t/ha/yr"},
    "nitrogen": {"uk": "кг N/га/рік", "en": "kg N/ha/yr"},
    "risk": {"uk": "п.п.", "en": "pp"},
}


def _fmt(k, v):
    if k == "risk":
        return f"{v * 100:+.0f}"
    if k == "income":
        return f"{v:+,.0f}".replace(",", " ")
    if k in ("soc", "erosion"):
        return f"{v:+.2f}"
    return f"{v:+.0f}"


def _crop_name(ctx, cid, lang):
    return ctx.crops[cid]["name_uk" if lang == "uk" else "name_en"]


def explain(strat, res, base_res, ctx, trends, lang):
    uk = lang == "uk"
    m, bm = res["metrics"], base_res["metrics"]
    arch = strat["archetype"]
    names = " → ".join(
        _crop_name(ctx, s["crop"], lang) + (f" (+{_crop_name(ctx, s['cover'], lang)})" if s.get("cover") else "")
        for s in strat["slots"]
    )
    # deltas vs baseline
    deltas = {}
    for k in CRITERIA:
        d50 = m[k]["p50"] - bm[k]["p50"]
        dbad = m[k]["bad"] - bm[k]["bad"]
        good = (d50 > 0) == HIGHER_BETTER[k] and abs(d50) > MIN_RANGE[k] * 0.1
        deltas[k] = (d50, dbad, good)
    top_w = sorted(ctx.weights, key=lambda k: -ctx.weights[k])[:2]
    # 1. why
    if arch == "baseline":
        why = (
            "Це ваша поточна сівозміна. Вона — точка відліку: усі інші варіанти порівнюються з нею на тій самій погоді."
            if uk
            else "This is your current rotation. It is the reference: every other option is compared with it on the same weather."
        )
    else:
        pr = ", ".join(CRIT_TEXT[k][lang] for k in top_w)
        ordered = sorted(CRITERIA, key=lambda k: -ctx.weights[k])
        good = [k for k in ordered if deltas[k][2]]
        worse = [
            k
            for k in ordered
            if not deltas[k][2] and abs(deltas[k][0]) > MIN_RANGE[k] * 0.1 and ((deltas[k][0] > 0) != HIGHER_BETTER[k])
        ]
        gain = good[0] if good else None
        trade = worse[0] if worse else None
        gain_txt = (
            f"{CRIT_TEXT[gain][lang]} {_fmt(gain, deltas[gain][0])} {UNITS[gain][lang]}"
            if gain
            else ("без суттєвої переваги в типовий рік" if uk else "no material typical-year advantage")
        )
        trade_txt = (
            f"{CRIT_TEXT[trade][lang]} {_fmt(trade, deltas[trade][0])} {UNITS[trade][lang]}"
            if trade
            else (
                "без суттєвого погіршення за оціненими показниками" if uk else "no material deterioration in the assessed metrics"
            )
        )
        why = (
            f"Найважливіші для рейтингу показники: {pr}. Головна фактична перевага до поточної сівозміни: {gain_txt}. "
            f"Головний компроміс: {trade_txt}. Варіант також враховує вашу техніку, полив і дозволені культури."
            if uk
            else f"The highest-weighted ranking metrics are {pr}. Main measured advantage versus the current rotation: {gain_txt}. "
            f"Main trade-off: {trade_txt}. The option also respects your equipment, irrigation and allowed crops."
        )
    # 2. evidence
    cl = ctx.climate
    t = trends
    pe = t["p_minus_eto_gs"]
    hd = t["hot_days_gs"]
    sig = lambda p: ("значущий" if p < 0.05 else "незначущий") if uk else ("significant" if p < 0.05 else "not significant")
    ev = []
    if uk:
        ev.append(
            f"NASA POWER (сітка ~0.5°), {int(cl.years[0])}–{int(cl.years[-1])}: баланс опадів і ETo за квітень–вересень "
            f"змінюється на {pe['slope_per_decade']:+.0f} мм/десятиліття (Тейл–Сен; Манн–Кендалл p={pe['p_value']:.2f}, {sig(pe['p_value'])}); "
            f"дні >30 °C: {hd['slope_per_decade']:+.1f} днів/десятиліття (p={hd['p_value']:.2f})."
        )
        ev.append(
            f"Ґрунт ({ctx.soil.source}): пісок {ctx.soil.sand:.0f}%, глина {ctx.soil.clay:.0f}%, гумус {ctx.soil.om:.1f}% → "
            f"доступна волога {ctx.soil.awc_mm_per_m:.0f} мм/м (Saxton & Rawls, 2006). Ухил {ctx.slope_pct:.1f}% ({ctx.slope_source})."
        )
        ev.append(
            f"Кожну культуру змодельовано щодня на {len(cl.years) - 1} роках реальної погоди у всіх фазах сівозміни "
            f"(водний баланс FAO-56, урожай FAO-33)."
        )
    else:
        ev.append(
            f"NASA POWER (~0.5° grid), {int(cl.years[0])}–{int(cl.years[-1])}: April–September rain minus ETo changes by "
            f"{pe['slope_per_decade']:+.0f} mm/decade (Theil–Sen; Mann–Kendall p={pe['p_value']:.2f}, {sig(pe['p_value'])}); "
            f"days >30 °C: {hd['slope_per_decade']:+.1f} days/decade (p={hd['p_value']:.2f})."
        )
        ev.append(
            f"Soil ({ctx.soil.source}): sand {ctx.soil.sand:.0f}%, clay {ctx.soil.clay:.0f}%, organic matter {ctx.soil.om:.1f}% → "
            f"plant-available water {ctx.soil.awc_mm_per_m:.0f} mm/m (Saxton & Rawls, 2006). Slope {ctx.slope_pct:.1f}% ({ctx.slope_source})."
        )
        ev.append(
            f"Every crop was simulated day by day on {len(cl.years) - 1} years of real weather in every phase of the rotation "
            f"(FAO-56 water balance, FAO-33 yield response)."
        )
    sat = ctx.satellite or {}
    if sat.get("ndvi_bare"):
        ev.append(
            "MODIS NDVI (250 м) показує, у які місяці поле зазвичай голе (NDVI<0.25) — див. графік."
            if uk
            else "MODIS NDVI (250 m) shows the months when the field is usually bare (NDVI<0.25) — see chart."
        )
    # 3. benefits
    ben = []
    if arch == "baseline":
        ben.append("Точка відліку для порівняння." if uk else "Reference for comparison.")
    else:
        for k in CRITERIA:
            d50, dbad, good = deltas[k]
            mark = "✓" if good else "·"
            ben.append(
                f"{mark} {CRIT_TEXT[k][lang]}: {_fmt(k, d50)} "
                f"({'типовий рік' if uk else 'typical year'}), {_fmt(k, dbad)} ({'несприятливий рік' if uk else 'adverse year'}) {UNITS[k][lang]}"
            )
        db = res["extra"]["bare_days"]["p50"] - base_res["extra"]["bare_days"]["p50"]
        ben.append(f"Днів без покриву: {db:+.0f} на рік." if uk else f"Bare-soil days: {db:+.0f} per year.")
    # 4. gaps
    gaps = [
        (
            "NASA POWER — сітка ~0.5°×0.625° (близько 50 км): локальні зливи й мікроклімат поля згладжені."
            if uk
            else "NASA POWER is a ~0.5°×0.625° grid (~50 km): local storms and field microclimate are smoothed."
        ),
        (
            "SoilGrids — модельна карта 250 м, не лабораторний аналіз вашого поля. Найкраще — підставити свій аналіз ґрунту."
            if uk
            else "SoilGrids is a modelled 250 m map, not a lab test of your field. Enter your own soil test if you have one."
        ),
        (
            "Ціни, витрати, базова врожайність і тривалість фаз — редаговані припущення команди для умов України, а не виміряння вашого господарства. Їх можна змінити в розширеному режимі."
            if uk
            else "Prices, costs, baseline yields and stage lengths are editable team assumptions for Ukrainian conditions, not measurements from your farm. They can be changed in Advanced mode."
        ),
        (
            "Фактор R (Renard & Freimund, 1994) відкалібровано в США — абсолютна ерозія приблизна, але порівняння сівозмін коректне (R однаковий для всіх)."
            if uk
            else "The R factor (Renard & Freimund, 1994) is US-calibrated — absolute erosion is approximate, but the comparison between rotations holds (same R for all)."
        ),
        (
            "Хвороби, шкідники, бур'яни, мінеральні добрива та ефект CO₂ не моделюються."
            if uk
            else "Diseases, pests, weeds, mineral fertiliser and the CO₂ effect are not modelled."
        ),
    ]
    if not sat.get("series", {}).get("ndvi"):
        gaps.append(
            "Дані MODIS для цього поля ще не завантажено." if uk else "MODIS data has not been loaded for this field yet."
        )
    # 5. risks
    risks = []
    seen = set()
    for s in strat["slots"]:
        for cid in (s["crop"], s.get("cover")):
            if not cid or cid in seen:
                continue
            seen.add(cid)
            c = ctx.crops[cid]
            note = c["notes_uk" if uk else "notes_en"]
            if note:
                risks.append(f"{_crop_name(ctx, cid, lang)}: {note}")
            if c["min_return_interval_years"] > len(strat["slots"]) and not c["is_cover_crop"]:
                risks.append(
                    f"{_crop_name(ctx, cid, lang)} повертається через {len(strat['slots'])} р., а рекомендовано ≥{c['min_return_interval_years']} р."
                    if uk
                    else f"{_crop_name(ctx, cid, lang)} returns every {len(strat['slots'])} yr; ≥{c['min_return_interval_years']} yr is recommended."
                )
    for row in res["crops"]:
        if row["late_share"] > 0.2:
            risks.append(
                f"{_crop_name(ctx, row['crop'], lang)}: у {row['late_share'] * 100:.0f}% років сівба запізнюється через пізнього попередника."
                if uk
                else f"{_crop_name(ctx, row['crop'], lang)}: sowing is late in {row['late_share'] * 100:.0f}% of years because of a late predecessor."
            )
        if row["frost_share"] > 0.1:
            risks.append(
                f"{_crop_name(ctx, row['crop'], lang)}: пошкодження морозом/вимерзання в {row['frost_share'] * 100:.0f}% років (модель)."
                if uk
                else f"{_crop_name(ctx, row['crop'], lang)}: frost damage / winter-kill in {row['frost_share'] * 100:.0f}% of years (model)."
            )
    risks.append(
        "Перевірте з агрономом: насіння й техніку, контракти з елеватором чи переробником, гербіцидні обмеження попередника."
        if uk
        else "Check with an agronomist: seed and machinery, elevator/processor contracts, herbicide carry-over from the previous crop."
    )
    return dict(title=ARCH_TEXT[arch][lang], sequence=names, why=why, evidence=ev, benefits=ben, gaps=gaps, risks=risks)


# --------------------------------------------------------------------------------------------
# Main entry
# --------------------------------------------------------------------------------------------
def analyze(ctx: FieldContext, baseline_slots, top_k=3):
    base_seq = tuple(s["crop"] for s in baseline_slots)
    ind, trends = ap.climate_indicators(ctx.climate)
    cands, screen, pool = generate_candidates(ctx, base_seq, top_k=top_k)
    batch = [dict(slots=baseline_slots, archetype="baseline")]
    for arch, seqs in cands.items():
        for seq in seqs:
            batch.append(dict(slots=with_covers(seq, arch, ctx), archetype=arch))
    res, factors = simulate(batch, ctx)
    chosen = [0]
    used = {frozenset(base_seq)}
    ok_flags = [constraint_check(res[i]["metrics"], res[0]["metrics"], ctx.constraints) for i in range(len(batch))]
    report = []
    for arch, aw in ARCHETYPES.items():
        w = (
            ctx.weights
            if aw is None
            else {k: H("archetype_blend") * ctx.weights[k] + (1 - H("archetype_blend")) * aw[k] for k in CRITERIA}
        )
        idx = [i for i, b in enumerate(batch) if b["archetype"] == arch]
        if not idx:
            continue
        sc, _ = mcda([res[i]["metrics"] for i in [0] + idx], w)
        order = [idx[j] for j in np.argsort(-sc[1:])]
        fresh = [i for i in order if frozenset(s["crop"] for s in batch[i]["slots"]) not in used]
        good = [i for i in fresh if not ok_flags[i]]
        if good:
            pick = good[0]
        elif fresh:
            pick = None  # every candidate breaks a limit → do not offer this archetype
            report.append(dict(archetype=arch, dropped=True, reasons=ok_flags[fresh[0]]))
        else:
            pick = None
        if pick is not None:
            used.add(frozenset(s["crop"] for s in batch[pick]["slots"]))
            chosen.append(pick)
    final = [batch[i] for i in chosen]
    final_res = [res[i] for i in chosen]
    profile0 = final_res[0].pop("_profile0", None)
    for r in res:
        r.pop("_profile0", None)
    out = _package(final, final_res, factors, ctx, ind, trends, screen, pool, len(batch))
    n_ok = sum(1 for f in ok_flags[1:] if not f)
    out["constraints_report"] = dict(candidates=len(batch) - 1, passing=n_ok, dropped=report)
    state = dict(
        final=final,
        final_res=final_res,
        factors=factors,
        ind=ind,
        trends=trends,
        screen=screen,
        pool=pool,
        n_eval=len(batch),
        profile0=profile0,
        constraints_report=out["constraints_report"],
    )
    return out, state


def constraint_check(m, base, cons: Constraints):
    """Farmer's hard limits. Returns a list of broken limits (empty = OK)."""
    bad = []
    if cons.min_income_ratio is not None:
        b = base["income"]["p50"]
        need = b * cons.min_income_ratio if b >= 0 else b - (1 - cons.min_income_ratio) * abs(b)
        if m["income"]["p50"] < need - 1e-6:
            bad.append("income")
    if cons.risk_not_worse and m["risk"]["bad"] > base["risk"]["bad"] + 0.01:
        bad.append("risk")
    return bad


def rerun(state, ctx: FieldContext, climate=None):
    """Re-simulate the already chosen strategies (scenario sliders, satellite update)."""
    cl = climate or ctx.climate
    res, factors = simulate(state["final"], ctx, climate=cl)
    res[0].pop("_profile0", None)
    ind, trends = ap.climate_indicators(cl)
    sub = copy.copy(ctx)
    sub.climate = cl
    out = _package(state["final"], res, factors, sub, ind, trends, state["screen"], state["pool"], state["n_eval"])
    if state.get("constraints_report"):
        out["constraints_report"] = state["constraints_report"]
    return out


def _package(final, final_res, factors, ctx, ind, trends, screen, pool, n_eval):
    scores, comps = mcda([r["metrics"] for r in final_res], ctx.weights)
    order = list(np.argsort(-scores))
    strategies = []
    for rank, i in enumerate(order, 1):
        s, r = final[i], final_res[i]
        strategies.append(
            dict(
                id=f"S{i}",
                rank=rank,
                archetype=s["archetype"],
                score=round(float(scores[i]), 1),
                slots=s["slots"],
                metrics=r["metrics"],
                extra=r["extra"],
                crops=r["crops"],
                monthly=r["monthly"],
                yearly=r["yearly"],
                components=comps[i],
                explain={lang: explain(s, r, final_res[0], ctx, trends, lang) for lang in ("uk", "en")},
            )
        )
    cl = ctx.climate
    frost_m = [float(((cl.tmin[:, mo == ap.MONTH_OF_DOY] < -2).any(axis=1)).mean()) for mo in range(12)]
    return dict(
        strategies=strategies,
        field=dict(
            lat=ctx.lat,
            lon=ctx.lon,
            area_ha=ctx.area_ha,
            slope_pct=ctx.slope_pct,
            slope_source=ctx.slope_source,
            soil=dict(
                sand=ctx.soil.sand,
                clay=ctx.soil.clay,
                silt=ctx.soil.silt,
                om=ctx.soil.om,
                bd=ctx.soil.bd,
                fc=ctx.soil.theta_fc,
                wp=ctx.soil.theta_wp,
                awc_mm_per_m=ctx.soil.awc_mm_per_m,
                ksat_mm_h=ctx.soil.ksat_mm_h,
                hsg=ctx.soil.hsg,
                depth_m=ctx.soil.depth_m,
                soc_t_ha=ctx.soil.soc_stock_t_ha,
                source=ctx.soil.source,
                note=ctx.soil.note,
            ),
            climate=dict(
                years=[int(cl.years[0]), int(cl.years[-1])],
                n_years=len(cl.years),
                precip_p50=float(np.median(cl.precip.sum(axis=1))),
                eto_p50=float(np.median(cl.eto.sum(axis=1))),
                t_annual=float(((cl.tmax + cl.tmin) / 2).mean()),
                elevation_m=cl.elevation_m,
                filled_fraction=cl.filled_fraction,
                precip_scale=cl.precip_scale,
                temp_delta=cl.temp_delta,
                source=cl.source,
            ),
            factors=factors,
            frost_month_prob=frost_m,
        ),
        indicators=ind,
        trends=trends,
        weights=ctx.weights,
        sources=ctx.sources,
        satellite=ctx.satellite,
        screen=dict(pool=pool or [], crops=screen or {}),
        n_evaluated=n_eval,
        heuristics={
            k: dict(value=p["value"], note=p["source"]) for k, p in ap.params_table().items() if p["kind"] == "HEURISTIC"
        },
        literature={
            **{k: dict(value=v[0], source=v[1]) for k, v in ap.LITERATURE_CONSTANTS.items()},
            **{k: dict(value=p["value"], source=p["source"]) for k, p in ap.params_table().items() if p["kind"] != "HEURISTIC"},
        },
        params=ap.params_table(),
        method=dict(
            p50_weight=part_weights()[0],
            bad_weight=part_weights()[1],
            archetype_blend=H("archetype_blend"),
            archetypes=ARCHETYPES,
        ),
    )
