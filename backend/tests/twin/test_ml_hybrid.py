"""«Фізика + дані»: обмеження справді діють, результати повні, сторінка отримує їх через API."""

import numpy as np
import pytest

from twin.engine import ml_data as md
from twin.engine import ml_hybrid as mh


def test_saved_results_are_served_and_complete(client):
    r = client.get("/api/twin/ml/hybrid").json()
    assert set(r["horizons"]) == {"1", "2"} and not set(r["years"]["test"]) & set(r["years"]["train"] + r["years"]["cal"])
    for o in r["horizons"].values():
        assert set(o["temporal"]) == set(o["storms"]) == set(o["forecast"]) == set(mh.MODELS)
        for c in (o["classify"], o["classify_fcst"]):
            for m in c["models"].values():
                assert m["tp"] + m["fn"] == c["events"] and m["fp"] + m["tn"] == c["n"] - c["events"]
    p = r["play"]
    assert all(len(v) == len(p["rain"]) * len(p["eto"]) * len(p["wet"]) for v in p["pred"].values())


def test_constraints_hold_after_training():
    pytest.importorskip("sklearn")
    d = md.view(md.load().query("site in ['kyiv', 'odesa']"), 1, "ideal").dropna(subset=["y", "phys", "P_h"])
    tr, te = d[d["year"] < 2022], d[d["year"] >= 2023]
    best = dict.fromkeys(mh.LEARNED, dict(max_iter=40, max_leaf_nodes=15, loss="squared_error")) | dict(ramp=5)
    models = mh.fit_all(tr, 1, best)
    c = mh.consistency(models, te)
    assert c["guided"] == dict(rain_dries=0, heat_wets=0, from_nowhere=0) and c["fusion"]["from_nowhere"] == 0
    dry, wet = te[te["P_h"] < 5], te[te["P_h"] >= 10]
    np.testing.assert_allclose(models["fusion"].predict(dry), models["guided"].predict(dry))
    full = np.minimum(models["residual"].predict(wet), wet["P_h"] / mh.mm(wet))
    np.testing.assert_allclose(models["fusion"].predict(wet), full)


def test_contributions_add_up_to_the_forecast(client):
    """Внески Шеплі: сума дає прогноз; модель, яка бачить лише дощ, має внесок лише від дощу."""
    e = client.get("/api/twin/ml/hybrid").json()["explain"]
    for d in e["days"]:
        for m in d["models"].values():
            assert abs(m["base"] + sum(m["phi"].values()) - m["pred"]) < 0.06
    d = md.view(md.load().query("site == 'kyiv'"), 1, "ideal").dropna(subset=["y", "phys", "P_h", "ph_et"])

    class RainOnly:
        def predict(self, x):
            return x["P_h"].to_numpy() / mh.mm(x)

    class Physics:
        def predict(self, x):
            return x["phys"].to_numpy()

    days, back = d[d["P_h"] > 5].head(5), d.sample(20, random_state=1)
    r = mh.shapley(dict(rain=RainOnly(), physics=Physics()), days, back)
    np.testing.assert_allclose(r["rain"]["phi"][0], days["P_h"] - back["P_h"].mean())
    np.testing.assert_allclose(r["rain"]["phi"][1:], 0, atol=1e-9)
    np.testing.assert_allclose(r["physics"]["pred"], days["phys"] * mh.mm(days), atol=1e-6)  # повний набір = справжній баланс
    np.testing.assert_allclose(r["physics"]["phi"][3], 0, atol=1e-9)  # минула погода балансу напряму не стосується
