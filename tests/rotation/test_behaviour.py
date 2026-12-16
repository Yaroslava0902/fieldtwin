"""
Behavioural ("metamorphic") tests: we change ONE input the way nature or the farmer would and check that the
model reacts in the direction agronomy says it must. They do not prove the numbers are right (that needs real
yields, see scripts/validate_yields.py); they prove the model is not wired backwards.
Synthetic weather is used ONLY in tests.
"""

import math

import numpy as np
import pytest

from rotation import calibration as cal
from rotation import engine as eng
from rotation import physics as ap
from tests.rotation.synthetic_climate import synthetic_power

W = {k: 1.0 for k in eng.CRITERIA}


@pytest.fixture(scope="module")
def climate():
    return ap.climate_from_power(synthetic_power(), 49.4, 120)


def ctx_for(cl, soil=None, slope=2.5, **cons):
    cons.setdefault("equipment", ("tractor", "grain", "row", "root", "veg", "hand"))
    return eng.FieldContext(
        cl,
        soil or ap.Soil(sand=20, clay=30, om=3.5),
        slope,
        "test",
        eng.Constraints(**cons),
        eng.normalize_weights(W),
        eng.crops_dict(),
    )


def run(ctx, crops, climate=None):
    res, _ = eng.simulate([dict(slots=[dict(crop=c) for c in crops])], ctx, climate=climate)
    return res[0]


def crop_row(res, crop):
    return next(r for r in res["crops"] if r["crop"] == crop)


# ---------------------------------------------------------------- water
def test_more_rain_less_drought(climate):
    ctx = ctx_for(climate)
    dry = run(ctx, ["maize"], climate.with_scenario(-20, 0))
    wet = run(ctx, ["maize"], climate.with_scenario(+20, 0))
    assert wet["metrics"]["water"]["p50"] < dry["metrics"]["water"]["p50"]
    assert crop_row(wet, "maize")["ry_p50"] > crop_row(dry, "maize")["ry_p50"]


def test_full_irrigation_removes_water_stress(climate):
    rain = run(ctx_for(climate), ["potato"])
    full = run(ctx_for(climate, irrigation="full"), ["potato"])
    assert crop_row(full, "potato")["deficit_p50"] < 0.25 * max(crop_row(rain, "potato")["deficit_p50"], 1)
    assert crop_row(full, "potato")["ry_p50"] > crop_row(rain, "potato")["ry_p50"]


def test_drip_needs_less_pumped_water_than_hose(climate):
    hose = run(ctx_for(climate, irrigation="full", irrigation_method="surface"), ["tomato"])
    drip = run(ctx_for(climate, irrigation="full", irrigation_method="drip"), ["tomato"])
    assert drip["extra"]["irrigation"]["p50"] < hose["extra"]["irrigation"]["p50"]
    ratio = drip["extra"]["irrigation"]["p50"] / hose["extra"]["irrigation"]["p50"]
    assert ratio == pytest.approx(ap.H("eff_surface") / ap.H("eff_drip"), rel=0.05)  # same net water, FAO efficiencies


def test_organic_mulch_saves_water(climate):
    bare = run(ctx_for(climate, residues_retained=False), ["cabbage"])
    mulch = run(ctx_for(climate, mulch="organic", residues_retained=False), ["cabbage"])
    assert mulch["extra"]["deficit"]["p50"] <= bare["extra"]["deficit"]["p50"]
    assert mulch["metrics"]["erosion"]["p50"] < bare["metrics"]["erosion"]["p50"]


def test_sandy_soil_dries_faster(climate):
    loam = run(ctx_for(climate, soil=ap.Soil(sand=20, clay=30, om=3.5)), ["sunflower"])
    sand = run(ctx_for(climate, soil=ap.Soil(sand=85, clay=5, om=1.0)), ["sunflower"])
    assert sand["extra"]["deficit"]["p50"] > loam["extra"]["deficit"]["p50"]


# ---------------------------------------------------------------- temperature
def test_warming_brings_more_heat_days(climate):
    ctx = ctx_for(climate)
    now = run(ctx, ["maize"])
    hot = run(ctx, ["maize"], climate.with_scenario(0, 3))
    assert crop_row(hot, "maize")["heat_days_p50"] >= crop_row(now, "maize")["heat_days_p50"]
    assert hot["extra"]["heat_days"]["p50"] > now["extra"]["heat_days"]["p50"]


def test_frost_tender_crop_suffers_more_than_hardy(climate):
    cold = climate.with_scenario(0, -2)
    ctx = ctx_for(climate)
    tender = crop_row(run(ctx, ["tomato"], cold), "tomato")["frost_share"]
    hardy = crop_row(run(ctx, ["cabbage"], cold), "cabbage")["frost_share"]
    assert tender >= hardy


def test_winterkill_without_snow():
    crops = eng.crops_dict()
    cl = ap.climate_from_power(synthetic_power(), 49.4, 120)
    cl.tmin[:, 0:20] = -30.0  # brutal January
    cl.precip[:, :60] = 0.0  # and no snow
    seasons = [ap.Season(0, "winter_wheat", 2, 1 * 365 + 267, 2 * 365 + 190, 2 * 365 + 100, 2 * 365 + 150, False)]
    wb = dict(etc=np.array([500.0]), eta=np.array([500.0]), irr=np.array([0.0]), swe=np.zeros(cl.tmin.size))
    o = ap.season_outcomes(seasons, wb, cl, crops)[0]
    assert o["winterkill"] and o["ry"] < 0.6


# ---------------------------------------------------------------- soil, carbon, nitrogen, erosion
def test_legumes_add_nitrogen(climate):
    ctx = ctx_for(climate)
    cereals = run(ctx, ["winter_wheat", "spring_barley", "maize"])
    with_pea = run(ctx, ["winter_wheat", "field_pea", "maize"])
    assert with_pea["metrics"]["nitrogen"]["p50"] > cereals["metrics"]["nitrogen"]["p50"]


def test_drought_reduces_legume_fixation(climate):
    c = eng.crops_dict()["soybean"]
    assert ap.legume_n_fixation(c, 0.5) < ap.legume_n_fixation(c, 1.0)
    assert ap.legume_n_fixation(eng.crops_dict()["maize"], 1.0) == 0


def test_residues_build_carbon(climate):
    kept = run(ctx_for(climate, residues_retained=True), ["winter_wheat", "maize"])
    baled = run(ctx_for(climate, residues_retained=False), ["winter_wheat", "maize"])
    assert kept["metrics"]["soc"]["p50"] > baled["metrics"]["soc"]["p50"]


def test_no_till_and_flat_land_erode_less(climate):
    plough = run(ctx_for(climate), ["maize", "sunflower"])
    notill = run(ctx_for(climate, tillage="no_till"), ["maize", "sunflower"])
    steep = run(ctx_for(climate, slope=8.0), ["maize", "sunflower"])
    assert notill["metrics"]["erosion"]["p50"] < plough["metrics"]["erosion"]["p50"]
    assert steep["metrics"]["erosion"]["p50"] > plough["metrics"]["erosion"]["p50"]


# ---------------------------------------------------------------- farmer's choices
def test_rank_order_centroid_weights():
    w = eng.roc_weights(["income", "water"])
    assert sum(w.values()) == pytest.approx(1.0)
    assert w["income"] > w["water"] > w["soc"] == pytest.approx(w["risk"])
    assert eng.roc_weights([]) == pytest.approx({k: 1 / 6 for k in eng.CRITERIA})


def test_equipment_gates_crops(climate):
    hand = eng.allowed_pool(ctx_for(climate, equipment=("hand",)))
    assert "tomato" in hand and "potato" in hand and "winter_wheat" not in hand
    field = eng.allowed_pool(ctx_for(climate, equipment=("tractor", "grain", "row")))
    assert "winter_wheat" in field and "watermelon" not in field
    no_tractor = eng.allowed_pool(ctx_for(climate, equipment=("grain", "row", "hand")))
    assert "winter_wheat" not in no_tractor and "cucumber" in no_tractor
    legacy = eng.allowed_pool(ctx_for(climate, equipment=("grain", "row")))  # old requests: tractor implied
    assert "maize" in legacy


def test_income_floor_and_required_crop(climate):
    ctx = ctx_for(
        climate, equipment=("tractor", "grain", "row"), min_income_ratio=1.0, must_include=("sunflower",), cover_policy="none"
    )
    base = [dict(crop="winter_wheat"), dict(crop="maize"), dict(crop="sunflower")]
    out, _ = eng.analyze(ctx, base)
    b = next(s for s in out["strategies"] if s["archetype"] == "baseline")
    for s in out["strategies"]:
        if s["archetype"] == "baseline":
            continue
        assert s["metrics"]["income"]["p50"] >= b["metrics"]["income"]["p50"] - 1e-6
        assert any(sl["crop"] == "sunflower" for sl in s["slots"])
        assert not any(sl.get("cover") for sl in s["slots"])


def test_expert_overrides_are_scoped_and_validated(climate):
    ctx = ctx_for(climate)
    before = run(ctx, ["winter_wheat"])["metrics"]["nitrogen"]["p50"]
    with ap.param_overrides({"n_deposition_kg_ha": 25.0}):
        assert ap.H("n_deposition_kg_ha") == 25.0
        during = run(ctx, ["winter_wheat"])["metrics"]["nitrogen"]["p50"]
    assert ap.H("n_deposition_kg_ha") == ap.DEFAULTS["n_deposition_kg_ha"]
    assert during == pytest.approx(before + 10.0, abs=0.5)
    with pytest.raises(ValueError):
        ap.validate_overrides({"n_deposition_kg_ha": 999})
    with pytest.raises(ValueError):
        ap.validate_overrides({"no_such_param": 1})


def test_crop_overrides(climate):
    crops = eng.crops_dict(crop_overrides={"maize": {"water_phenology.ky": 0.5, "sowing.month": 5}})
    assert crops["maize"]["water_phenology"]["ky"] == 0.5
    assert crops["maize"]["water_phenology"]["provenance"]["ky"] == "HEURISTIC"
    with pytest.raises(ValueError):
        eng.crops_dict(crop_overrides={"maize": {"water_phenology.ky": 9}})
    with pytest.raises(ValueError):
        eng.crops_dict(crop_overrides={"maize": {"name_uk": 1}})


def test_every_parameter_is_documented():
    for k, p in ap.PARAMS.items():
        assert p["kind"] in ("LITERATURE", "DERIVED", "HEURISTIC"), k
        assert p["source"] and p["uk"] and p["en"], k
        assert p["min"] <= p["value"] <= p["max"], k


def test_new_crops_have_real_table_values():
    cr = eng.crops_dict()
    assert cr["watermelon"]["water_phenology"]["ky"] == 1.1  # FAO-33
    assert cr["watermelon"]["water_phenology"]["kc_mid"] == 1.00  # FAO-56 Table 12
    assert cr["tomato"]["water_phenology"]["depletion_p"] == 0.40  # FAO-56 Table 22
    assert cr["cabbage"]["water_phenology"]["ky"] == 0.95
    assert cr["winter_wheat"]["nitrogen_balance"]["n_removal_kg_per_t"] == 18.1  # DüV Annex 7
    for cid in ("watermelon", "melon", "pumpkin", "cucumber", "zucchini"):
        assert cr[cid]["botanical_family"] == "Cucurbitaceae"


# ---------------------------------------------------------------- reality check (ML)
def _truth_obs(ctx, slots, factor=0.8, beta_water=-0.6, track=1, since=2000):
    tracks, seasons, outc, wb, cl = eng.simulate_raw([dict(slots=slots)], ctx)
    obs = []
    for s, o in zip(seasons, outc):
        y = s.harvest_year_idx
        if s.track == track and not s.is_cover and 1 <= y < len(cl.years) and cl.years[y] >= since:
            ref = ctx.crops[s.crop]["economics"]["ref_yield_t_ha"]
            x = cal.season_features(o)
            obs.append(dict(crop=s.crop, year=int(cl.years[y]), yield_t_ha=ref * o["ry"] * factor * math.exp(beta_water * x[0])))
    return obs


def test_reality_check_recovers_truth_and_shrinks(climate):
    ctx = ctx_for(climate, equipment=("tractor", "grain", "row"))
    slots = [dict(crop="maize"), dict(crop="sunflower"), dict(crop="winter_wheat")]
    obs = _truth_obs(ctx, slots)
    corr_all, rep_all = cal.fit_for_context(ctx, slots, obs)
    corr_one, rep_one = cal.fit_for_context(ctx, slots, obs[:1])
    assert rep_all["phase_track"] == 1
    assert rep_all["loo"]["skill"] > 0.8  # predicts unseen years much better
    assert abs(math.log(rep_one["level"]["factor"])) < abs(math.log(0.8))  # one year → cautious (shrunk) correction
    for row in rep_all["rows"]:
        assert abs(row["corrected"] / row["actual"] - 1) < abs(row["model"] / row["actual"] - 1) + 1e-9


def test_reality_check_changes_the_analysis(climate):
    ctx = ctx_for(climate, equipment=("tractor", "grain", "row"))
    slots = [dict(crop="maize"), dict(crop="sunflower"), dict(crop="winter_wheat")]
    plain, _ = eng.analyze(ctx, slots)
    ctx.correction, _ = cal.fit_for_context(ctx, slots, _truth_obs(ctx, slots, factor=0.6))
    corrected, _ = eng.analyze(ctx, slots)
    b0 = next(s for s in plain["strategies"] if s["archetype"] == "baseline")
    b1 = next(s for s in corrected["strategies"] if s["archetype"] == "baseline")
    assert b1["metrics"]["income"]["p50"] < b0["metrics"]["income"]["p50"]


def test_reality_check_ignores_unknown_years_and_crops(climate):
    ctx = ctx_for(climate)
    slots = [dict(crop="maize"), dict(crop="winter_wheat")]
    corr, rep = cal.fit_for_context(
        ctx, slots, [dict(crop="maize", year=1950, yield_t_ha=5), dict(crop="potato", year=2010, yield_t_ha=20)]
    )
    assert corr is None and rep["status"] == "no_match" and len(rep["skipped"]) == 2


def test_manure_builds_carbon_and_nitrogen(climate):
    plain = run(ctx_for(climate), ["potato", "cabbage", "onion"])
    manured = run(ctx_for(climate, manure_t_ha=30), ["potato", "cabbage", "onion"])
    assert manured["metrics"]["soc"]["p50"] > plain["metrics"]["soc"]["p50"]
    assert manured["metrics"]["nitrogen"]["p50"] == pytest.approx(
        plain["metrics"]["nitrogen"]["p50"] + 30 * ap.H("manure_n_kg_per_t"), abs=1
    )
