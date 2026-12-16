"""HTTP-контракт двійника: маршрути, коди помилок для перекладу, файли (CSV-шаблон, DXF)."""

from twin.engine import cad


def test_health_and_catalogs(client):
    assert client.get("/api/twin/health").json()["offline"] is True
    crops = client.get("/api/twin/crops").json()
    assert {"tomato", "apple", "cherry"} <= {c["id"] for c in crops}
    assert all(c["name_en"] for c in crops)
    spec = client.get("/api/twin/network/spec").json()
    assert "drip_tape" in spec["types"] and "pe" in spec["materials"] and spec["templates"]


def test_plot_season_journal_simulation(client):
    plot = client.post("/api/twin/plots", json=dict(name="P", lat=49.23, lon=28.47, area_m2=400)).json()
    season = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="maize", sowing_date="2025-04-25")).json()
    fid = season["field_id"]
    tree = client.get("/api/twin/plots").json()
    assert tree[0]["seasons"][0]["field_id"] == fid
    r = client.post(
        f"/api/twin/seasons/{fid}/journal", json=dict(kind="sensor", time="2025-06-10T06:00:00+00:00", payload=dict(theta=150))
    )
    assert r.status_code == 400 and r.json()["code"] == "number_range" and r.json()["params"]["field"] == "theta"
    sim = client.get(f"/api/twin/seasons/{fid}/simulation").json()
    assert sim["weather_source"]["kind"] == "demo"
    assert sim["plant"]["daily"]["stage"][0] in ("pre", "ini")
    assert client.get("/api/twin/seasons/missing/simulation").status_code == 404


def test_unknown_crop_is_coded(client):
    plot = client.post("/api/twin/plots", json=dict(name="P", lat=49.2, lon=28.4)).json()
    r = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="banana", sowing_date="2025-04-25"))
    assert r.status_code == 400 and r.json() == dict(detail=r.json()["detail"], code="crop_unknown", params=dict(crop="banana"))


def test_network_analyze_save_and_dxf(client):
    drawing = cad.template("farm_sprinkler")
    res = client.post("/api/twin/network/analyze", json=drawing).json()
    assert res["compat"]["single"]["z1"]["ok"] and res["compat"]["pairs"][0]["zones"] == ["z1", "z2"]
    assert {"pipe_velocity"} == {w["code"] for w in res["warnings"]}
    assert all(isinstance(w["v"], float) for w in res["warnings"])
    saved = client.post("/api/twin/networks", json=dict(name="Ферма", drawing=drawing)).json()
    assert client.get(f"/api/twin/networks/{saved['id']}").json()["data"]["zones"][0]["id"] == "z1"
    r = client.post("/api/twin/network/dxf", json=dict(name="Ферма №1", drawing=drawing))
    assert r.status_code == 200 and r.content.startswith(b"0\r\nSECTION")
    assert "filename*=UTF-8''" in r.headers["content-disposition"]
    broken = dict(drawing, links=drawing["links"] + [dict(id="x", kind="pipe", a="a", b="b", params={})])
    r = client.post("/api/twin/network/analyze", json=broken)
    assert r.status_code == 400 and r.json()["code"] == "net_loop" and r.json()["params"]["element"] == "x"


def test_custom_catalog_roundtrip(client):
    item = client.post(
        "/api/twin/catalog",
        json=dict(
            kind="emitter",
            name="Мій дощувач",
            data=dict(type="sprinkler", unit="m3/h", points=[[2, 1.0], [3, 1.22], [4, 1.41]], radius=11),
        ),
    ).json()
    assert item["fit"]["x"] > 0.4
    assert any(x["id"] == item["id"] for x in client.get("/api/twin/catalog?kind=emitter").json())
    assert client.delete("/api/twin/catalog/pump_well_45").json()["code"] == "catalog_builtin_readonly"
    assert client.delete(f"/api/twin/catalog/{item['id']}").status_code == 200


def test_csv_template_imports_cleanly(client):
    plot = client.post("/api/twin/plots", json=dict(name="P", lat=49.2, lon=28.4, area_m2=100)).json()
    fid = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="tomato", sowing_date="2025-05-01")).json()[
        "field_id"
    ]
    text = client.get("/api/twin/csv-template").text
    out = client.post(f"/api/twin/seasons/{fid}/import", json=dict(text=text)).json()
    assert out["errors"] == [] and out["saved"] == 10


def test_ml_results_are_structured(client):
    res = client.get("/api/twin/ml/results").json()
    assert set(res["models"]) >= {"physics", "gb_phys", "hybrid"}
    assert all("code" in c for c in res["conclusions"])
