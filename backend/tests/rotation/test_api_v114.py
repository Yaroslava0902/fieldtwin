"""HTTP checks for v1.14: expert parameters, ranking, limits, garden equipment and the reality check."""

BASE = {"lat": 49.4, "lon": 32.0, "soil": {"mode": "preset", "key": "chornozem_typical"}, "slope": {"mode": "manual", "pct": 2.5}}


def test_params_endpoint(api):
    r = api.get("/api/rotation/params").json()
    assert "n_deposition_kg_ha" in r["params"] and r["params"]["eff_drip"]["kind"] == "LITERATURE"
    assert "water_phenology.ky" in r["crop_editable"]


def test_garden_analysis_with_everything(api):
    body = dict(
        BASE,
        rotation=[{"crop": c} for c in ["potato", "cabbage", "onion"]],
        ranking=["income", "water"],
        params={"n_deposition_kg_ha": 12},
        crop_overrides={"potato": {"economics.ref_yield_t_ha": 20}},
        constraints={
            "equipment": ["hand"],
            "irrigation": "limited",
            "quota_mm": 100,
            "irrigation_method": "drip",
            "mulch": "organic",
            "manure_t_ha": 20,
            "min_income_ratio": 0.9,
            "cover_policy": "none",
        },
        observations=[
            {"crop": "potato", "year": 2019, "yield_t_ha": 18},
            {"crop": "cabbage", "year": 2020, "yield_t_ha": 35},
            {"crop": "onion", "year": 2021, "yield_t_ha": 22},
        ],
    )
    r = api.post("/api/rotation/analyze", json=body)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["calibration"]["status"] == "ok" and d["calibration"]["n"] == 3
    assert d["weights"]["income"] > d["weights"]["water"] > d["weights"]["risk"]
    assert d["params"]["n_deposition_kg_ha"]["value"] == 12
    for s in d["strategies"]:
        assert not any(sl.get("cover") for sl in s["slots"])
        assert all("hand" in {"hand"} for _ in s["slots"])
    sc = api.post("/api/rotation/scenario", json={"analysis_id": d["analysis_id"], "temp_delta_c": 2})
    assert sc.status_code == 200 and sc.json()["calibration"]["n"] == 3


def test_bad_expert_input_is_rejected(api):
    rot = [{"crop": "maize"}, {"crop": "winter_wheat"}]
    assert api.post("/api/rotation/analyze", json=dict(BASE, rotation=rot, params={"n_deposition_kg_ha": 999})).status_code == 400
    assert api.post("/api/rotation/analyze", json=dict(BASE, rotation=rot, params={"nope": 1})).status_code == 400
    assert (
        api.post("/api/rotation/analyze", json=dict(BASE, rotation=rot, crop_overrides={"maize": {"name_uk": 1}})).status_code
        == 400
    )
    assert api.post("/api/rotation/analyze", json=dict(BASE, rotation=rot, constraints={"mulch": "gold"})).status_code == 400
    assert api.post("/api/rotation/analyze", json=dict(BASE, rotation=rot, ranking=["fun"])).status_code == 400
    assert (
        api.post(
            "/api/rotation/analyze", json=dict(BASE, rotation=rot, constraints={"must_include": ["maize"], "excluded": ["maize"]})
        ).status_code
        == 400
    )
