"""Ємність-накопичувач між свердловиною і поливом; власні блоки користувача з намальованим символом."""

import copy


def test_well_tank_template_buffers_low_yield_well(client):
    fs = client.get("/api/twin/network/templates/dacha_well_tank").json()
    assert any(b["type"] == "buffer_tank" for b in fs["blocks"])
    r = client.post("/api/twin/network/analyze", json=fs).json()
    st = r["storage"]
    assert st["fill_source"] == "source_well" and st["connected"] and st["minutes_full"] > 0 and st["refill_h"] == 2.5
    # той самий полив напряму від свердловини з дебітом 0,1 м³/год — порада поставити ємність
    direct = copy.deepcopy(fs)
    direct["blocks"] = [b for b in direct["blocks"] if b["type"] != "buffer_tank" and b["id"] != "wpump"]
    for b in direct["blocks"]:
        if b["type"] == "source_well":
            b["params"]["yield_m3_h"] = 0.1
    direct["streams"] = [s for s in direct["streams"] if s["id"] not in ("c_wpump", "fill", "c_pump")]
    direct["streams"].append(dict(id="dw", **{"from": "well"}, to="pump", kind="direct", params={}))
    r2 = client.post("/api/twin/network/analyze", json=direct).json()
    assert any(w["code"] == "source_yield" for w in r2["warnings"])


def test_tank_without_fill_and_two_tanks(client):
    fs = client.get("/api/twin/network/templates/dacha_well_tank").json()
    nofill = copy.deepcopy(fs)
    nofill["streams"] = [s for s in nofill["streams"] if s["id"] != "fill"]
    r = client.post("/api/twin/network/analyze", json=nofill).json()
    assert any(w["code"] == "storage_not_filled" for w in r["warnings"])
    two = copy.deepcopy(fs)
    two["blocks"].append(dict(id="t2", type="buffer_tank", name="T2", params={}, x=0, y=300))
    assert client.post("/api/twin/network/analyze", json=two).status_code == 400


def test_custom_block_catalog(client):
    ok = client.post(
        "/api/twin/catalog",
        json=dict(
            kind="block", name="Мій фільтр", data=dict(base="filter", glyph="M2 2L22 22M2 22L22 2", params=dict(dp_bar=0.3))
        ),
    )
    assert ok.status_code == 200 and ok.json()["data"]["base"] == "filter"
    assert any(x["kind"] == "block" for x in client.get("/api/twin/catalog").json())
    bad = client.post(
        "/api/twin/catalog", json=dict(kind="block", name="x", data=dict(base="filter", glyph="<script>alert(1)</script>"))
    )
    assert bad.status_code == 400
    assert (
        client.post("/api/twin/catalog", json=dict(kind="block", name="x", data=dict(base="zone", glyph="M1 1"))).status_code
        == 400
    )
    # блок зі своїм символом рахується як базовий тип: зайві поля (glyph) гідравліці не заважають
    fs = client.get("/api/twin/network/templates/dacha_barrel_drip").json()
    for b in fs["blocks"]:
        if b["type"] == "filter":
            b["glyph"] = "M2 2L22 22"
    assert client.post("/api/twin/network/analyze", json=fs).json()["ok"]


def test_map_fields_do_not_break_hydraulics_and_elevation_offline(client):
    fs = client.get("/api/twin/network/templates/dacha_well_tank").json()
    for i, b in enumerate(fs["blocks"]):
        b["geo"] = [49.23 + i * 1e-4, 28.47]
    fs["streams"][1]["route"] = [[49.2305, 28.4705]]
    fs["streams"][1]["lenFromMap"] = True
    assert client.post("/api/twin/network/analyze", json=fs).json()["ok"]
    # офлайн без кешу рельєфу — зрозуміла відмова «джерело недоступне», а не падіння
    assert client.post("/api/twin/network/elevation", json=dict(points=[[49.23, 28.47], [49.231, 28.471]])).status_code == 503
    assert client.post("/api/twin/network/elevation", json=dict(points=[[123, 28.47]])).status_code == 400
