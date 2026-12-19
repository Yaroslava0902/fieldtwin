"""ML на полі поряд із фізикою: гребенева регресія, робастний z, групування аномалій, прогноз урожаю,
HTTP-маршрути /insights і /progress, а також документація для вкладки «Довідка»."""

import numpy as np

from twin.engine import field_ml


def test_ridge_recovers_linear_signal():
    rng = np.random.default_rng(0)
    X = rng.normal(size=(200, 3))
    y = 2.0 + 1.5 * X[:, 0] - 0.7 * X[:, 2] + rng.normal(0, 0.05, 200)
    m = field_ml.ridge_fit(X, y, alpha=0.1)
    pred = field_ml.ridge_predict(m, X)
    assert np.mean(np.abs(pred - y)) < 0.1
    # стала ознака не ламає розв'язок (стандартизація з sd = 1)
    Xc = np.column_stack([X, np.ones(200)])
    assert np.all(np.isfinite(field_ml.ridge_predict(field_ml.ridge_fit(Xc, y), Xc)))


def test_robust_z_flags_outlier_only():
    x = np.r_[np.linspace(-1, 1, 30), 25.0]
    z, med, _ = field_ml._robust_z(x)
    assert abs(med) < 0.1
    assert abs(z[-1]) > field_ml.ROBUST_Z and np.all(np.abs(z[:-1]) < field_ml.ROBUST_Z)


def test_group_collapses_repeats():
    items = [dict(code="irrigation_wet_soil", severity="info", time=f"2025-06-{d:02d}T06:00:00+00:00", entries=[d], mm=10.0)
             for d in range(1, 6)]
    items.append(dict(code="sensor_flat", severity="warn", time="2025-06-03T06:00:00+00:00", entries=[99]))
    out = field_ml._group(items)
    many = next(a for a in out if a["code"] == "irrigation_wet_soil_many")
    assert many["n"] == 5 and many["mm"] == 50.0 and many["first"].startswith("2025-06-01") and len(many["entries"]) == 5
    assert any(a["code"] == "sensor_flat" for a in out) and len(out) == 2


def test_yield_forecast_converts_ky_to_dry_and_shrinks():
    summary = dict(yield_dry_t_ha=8.0, yield_fresh_t_ha=9.3, ky_yield_t_ha=9.3 * 1.1, stress_days=3, t_ratio=0.9)
    none = field_ml.yield_forecast(summary, [], "maize")
    assert none["status"] == "ok" and none["field_factor"] == 1.0
    # FAO-33 рахує від сирої маси: у суху масу ділимо на fresh/dry, тож обидві оцінки одного порядку
    assert abs(none["physics"]["ky_dry"] - 8.8) < 0.05
    assert none["hybrid"]["low"] < none["hybrid"]["dry_t_ha"] < none["hybrid"]["high"]
    # один сезон із фактом −30 %: поправка йде вниз, але обережно (n0 = 2)
    one = field_ml.yield_forecast(summary, [dict(crop="maize", ratio=0.7)], "maize")
    assert 0.7 < one["field_factor"] < 1.0
    many = field_ml.yield_forecast(summary, [dict(crop="maize", ratio=0.7)] * 8, "maize")
    assert many["field_factor"] < one["field_factor"]
    # інша культура важить менше
    other = field_ml.yield_forecast(summary, [dict(crop="wheat", ratio=0.7)], "maize")
    assert other["field_factor"] > one["field_factor"]
    assert field_ml.yield_forecast(dict(yield_dry_t_ha=0), [], "maize")["status"] == "no_model"


def _season(client):
    plot = client.post("/api/twin/plots", json=dict(name="ML", lat=49.23, lon=28.47, area_m2=1000)).json()
    s = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="maize", sowing_date="2025-04-25")).json()
    return s["field_id"]


def test_insights_and_progress_endpoints(client):
    fid = _season(client)
    base = f"/api/twin/seasons/{fid}"
    pr = client.get(base + "/progress").json()
    assert pr["total"] == 5 and [s["key"] for s in pr["steps"]] == ["params", "journal", "irrigation", "network", "analysis"]
    assert pr["next"] in ("params", "journal") and not pr["steps"][1]["done"]

    # 10 показів датчика зі «сходинкою» і помилкова норма поливу ×10 серед звичайних
    for i in range(10):
        day = 10 + 3 * i
        month, d = (6, day) if day <= 30 else (7, day - 30)
        r = client.post(base + "/journal", json=dict(kind="sensor", time=f"2025-{month:02d}-{d:02d}T06:00:00+00:00",
                                                    payload=dict(theta=24.0 + (6.0 if i % 4 == 0 else 0.0), depth_cm=20)))
        assert r.status_code == 200, r.text
    for d, mm in ((3, 15), (8, 15), (12, 16), (16, 15), (20, 14), (24, 15), (27, 150)):
        client.post(base + "/journal",
                    json=dict(kind="irrigation", time=f"2025-06-{d:02d}T06:00:00+00:00", payload=dict(amount_mm=mm)))

    ins = client.get(base + "/insights").json()
    assert ins["physics_first"] is True
    corr = ins["correction"]
    assert corr["n"] == 10 and corr["status"] in ("ok", "no_gain")
    if corr["status"] == "ok":
        assert corr["mae_physics"] >= 0 and corr["enabled"] == (corr["mae_hybrid"] < 0.95 * corr["mae_physics"])
    unusual = [a for a in ins["anomalies"] if a["code"].startswith("irrigation_unusual")]
    assert len(unusual) == 1 and unusual[0]["mm"] == 150  # 14 і 16 мм серед 15 — не аномалія
    assert ins["yield"]["status"] == "ok" and ins["yield"]["hybrid"]["dry_t_ha"] > 0

    pr = client.get(base + "/progress").json()
    assert pr["steps"][1]["done"] and pr["steps"][1]["entries"] == 17
    assert client.get("/api/twin/seasons/missing/insights").status_code == 404


def test_manual_is_served(client):
    for doc in ("USER_MANUAL_UA.md", "TECHNICAL_UA.md", "TESTING_UA.md", "fieldshift/MODEL.md"):
        r = client.get("/manual/" + doc)
        assert r.status_code == 200 and r.text.startswith("#")
    md = client.get("/manual/USER_MANUAL_UA.md").text
    import re
    for img in re.findall(r"\]\((img/[^)]+)\)", md):
        assert client.get("/manual/" + img).status_code == 200, img
