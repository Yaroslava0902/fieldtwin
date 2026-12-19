"""Field Shift tests. Synthetic weather is used ONLY here (tests/fs_synthetic.py), never by the app."""

import math

import numpy as np
import pytest

from rotation import engine as eng
from rotation import field_data as nc
from rotation import physics as ap
from tests.rotation.synthetic_climate import synthetic_power


def test_eto_fao56_example_18():
    # FAO-56 Example 18 (Brussels, 6 July): ETo = 3.9 mm/day
    v = ap.eto_fao56(21.5, 12.3, 22.07, None, 2.078, 50.80, 187, 100, ea=1.409)
    assert abs(float(v) - 3.9) < 0.1


def test_crop_db_provenance_complete():
    db = eng.load_db()
    assert len(db["crops"]) == 43
    for c in db["crops"]:
        for blk in ("water_phenology", "thermal_thresholds", "nitrogen_balance", "carbon_residue", "erosion_cover"):
            b = c[blk]
            keys = [k for k in b if k not in ("provenance", "sources")]
            for k in keys:
                assert b["provenance"][k] in ("LITERATURE", "DERIVED", "HEURISTIC"), (c["crop_id"], blk, k)
                assert b["sources"][k], (c["crop_id"], blk, k)


def test_literature_values_match_tables():
    cr = eng.crops_dict()
    assert cr["maize"]["water_phenology"]["ky"] == 1.25  # FAO-33
    assert cr["winter_wheat"]["water_phenology"]["ky"] == 1.05  # FAO-33 / FAO-66
    assert cr["sunflower"]["erosion_cover"]["rusle_c"] == 0.32  # Panagos 2015 Table 1
    assert cr["maize"]["erosion_cover"]["rusle_c"] == 0.38
    assert cr["winter_wheat"]["carbon_residue"]["ag_slope"] == 1.61  # IPCC 2006 Table 11.2
    assert cr["potato"]["water_phenology"]["depletion_p"] == 0.35  # FAO-56 Table 22


def test_rusle_factors():
    assert ap.r_factor_renard_freimund(500) == pytest.approx(0.0483 * 500**1.61)
    assert ap.ls_factor(1, 100) < ap.ls_factor(5, 100) < ap.ls_factor(10, 100)
    k = ap.k_factor_williams(15, 55, 30, 2.6)
    assert 0.01 < k < 0.06


def test_theil_sen_on_linear_series():
    yrs = np.arange(1981, 2025)
    r = ap.theil_sen_mk(yrs, 2.0 * (yrs - 1981) + 5)
    assert r["slope_per_decade"] == pytest.approx(20.0)
    assert r["p_value"] < 1e-6


def test_monthly_profiles_ignore_off_season_days_in_water_stress():
    bare = np.zeros((365, 1), dtype=bool)
    bare[:31] = True
    ks = np.full((365, 1), np.nan)
    ks[:10] = 0.6
    bare_m, stress_m = eng._monthly_profiles(bare, ks, [0], np.array([0]))
    assert bare_m[0] == pytest.approx(1.0)
    assert bare_m[1] == pytest.approx(0.0)
    assert stress_m[0] == pytest.approx(0.4)
    assert stress_m[1] is None


def test_climate_chart_indicators_use_april_to_september_and_daily_tmax():
    years = np.arange(2000, 2008)
    shape = (len(years), ap.DAYS)
    gs = (ap.MONTH_OF_DOY >= 3) & (ap.MONTH_OF_DOY <= 8)
    tmax = np.full(shape, 29.0)
    hot_days = np.flatnonzero(gs)[:5]
    tmax[:, hot_days] = 31.0
    cl = ap.Climate(
        years,
        tmax,
        np.full(shape, 10.0),
        np.full(shape, 2.0),
        np.zeros(shape),
        np.zeros(shape),
        np.zeros(shape),
        np.full(shape, 1.0),
        49.0,
        100.0,
    )
    indicators, trends = ap.climate_indicators(cl)
    assert indicators["hot_days_gs"] == [5] * len(years)
    assert indicators["p_minus_eto_gs"] == pytest.approx([int(gs.sum())] * len(years))
    assert trends["p_minus_eto_gs"]["slope_per_decade"] == pytest.approx(0.0)


@pytest.fixture(scope="module")
def ctx():
    cl = ap.climate_from_power(synthetic_power(), 49.4, 120)
    soil = ap.Soil(sand=15, clay=30, om=4.5, bd=1.2, depth_m=1.5, source="test")
    return eng.FieldContext(
        cl,
        soil,
        2.5,
        "test",
        eng.Constraints(equipment=("grain", "row")),
        eng.normalize_weights({k: 1 for k in eng.CRITERIA}),
        eng.crops_dict(),
        49.4,
        32.0,
    )


def test_water_balance_bounds(ctx):
    strategies = [dict(slots=[dict(crop="maize", cover=None), dict(crop="winter_wheat", cover="cover_phacelia")])]
    tracks = [dict(slots=strategies[0]["slots"], offset=o, strategy=0) for o in range(2)]
    cal, seasons = ap.build_calendar(tracks, ctx.crops, len(ctx.climate.years), ctx.soil)
    wb = ap.run_water_balance(cal, seasons, ctx.climate, ctx.soil)
    assert np.all(wb["eta"] <= wb["etc"] + 1e-6)
    assert np.all(wb["eta"] >= 0)
    assert np.nanmin(wb["ks"]) >= 0 and np.nanmax(wb["ks"]) <= 1
    assert wb["w0"].min() >= 0 and wb["w0"].max() <= 1.0001


def test_analyze_end_to_end(ctx):
    base = [dict(crop="maize", cover=None), dict(crop="sunflower", cover=None), dict(crop="winter_wheat", cover=None)]
    out, state = eng.analyze(ctx, base)
    st = out["strategies"]
    assert 3 <= len(st) <= 4
    assert any(s["archetype"] == "baseline" for s in st)
    sets = [frozenset(x["crop"] for x in s["slots"]) for s in st]
    assert len(set(sets)) == len(sets)  # genuinely different options
    for s in st:
        assert 0 <= s["score"] <= 100
        for lang in ("uk", "en"):
            ex = s["explain"][lang]
            for k in ("why", "evidence", "benefits", "gaps", "risks"):
                assert ex[k]
        for k in eng.CRITERIA:
            assert math.isfinite(s["metrics"][k]["p50"]) and math.isfinite(s["metrics"][k]["bad"])
    # covers never share a family with the neighbouring main crops
    for s in st:
        sl = s["slots"]
        for i, x in enumerate(sl):
            if x["cover"]:
                fam = ctx.crops[x["cover"]]["botanical_family"]
                assert fam != ctx.crops[x["crop"]]["botanical_family"]
                assert fam != ctx.crops[sl[(i + 1) % len(sl)]["crop"]]["botanical_family"]
    # scenario re-run: drier & hotter → more water deficit for the baseline
    hot = ctx.climate.with_scenario(-20, 2)
    out2 = eng.rerun(state, ctx, climate=hot)
    b1 = next(s for s in out["strategies"] if s["archetype"] == "baseline")
    b2 = next(s for s in out2["strategies"] if s["archetype"] == "baseline")
    assert b2["metrics"]["water"]["p50"] > b1["metrics"]["water"]["p50"]


def test_polygon_area():
    # ~1 km × 1 km square at 49° N ≈ 100 ha
    dlat = 1000 / 111195
    dlon = 1000 / (111195 * math.cos(math.radians(49)))
    sq = [[49, 31], [49 + dlat, 31], [49 + dlat, 31 + dlon], [49, 31 + dlon]]
    assert nc.polygon_area_ha(sq) == pytest.approx(100, rel=0.01)
