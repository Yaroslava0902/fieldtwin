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
