"""Усі параметри сезону HydroBrain: читання, ручне введення, повернення до автоматичних, обмеження."""


def _params(client, fid):
    r = client.get(f"/api/twin/seasons/{fid}/params")
    assert r.status_code == 200
    return {p["key"]: p for p in r.json()["params"]}


def test_all_catalog_parameters_are_exposed(client, season):
    from hydrobrain import CATALOG

    rows = _params(client, season["field_id"])
    assert set(rows) == {p.key for p in CATALOG}
    assert rows["lat"]["locked"] == "plot" and rows["fertilizers"]["locked"] == "journal"
    assert rows["sand"]["source"] in {"api", "default", "preset"} and not rows["sand"]["user"]


def test_set_and_reset_parameters(client, season):
    fid = season["field_id"]
    values = dict(sand=42, clay=18, sensor_depth_cm=30, mulch_type="organic")
    r = client.patch(f"/api/twin/seasons/{fid}/params", json=dict(values=values))
    assert r.status_code == 200
    rows = {p["key"]: p for p in r.json()["params"]}
    assert rows["sand"]["value"] == 42 and rows["sand"]["source"] == "user" and rows["sand"]["user"]
    assert rows["mulch_type"]["value"] == "organic"
    # повернути пісок до автоматичного; глина лишається
    rows = {p["key"]: p for p in client.patch(f"/api/twin/seasons/{fid}/params", json=dict(reset=["sand"])).json()["params"]}
    assert not rows["sand"]["user"] and rows["sand"]["source"] != "user"
    assert rows["clay"]["value"] == 18 and rows["clay"]["user"]
    # сезон перераховується з новими параметрами
    assert client.get(f"/api/twin/seasons/{fid}/simulation").status_code == 200


def test_crop_and_sowing_date_keep_season_in_sync(client, twin, season):
    fid = season["field_id"]
    values = dict(crop="maize", sowing_date="2024-04-28")
    client.patch(f"/api/twin/seasons/{fid}/params", json=dict(values=values)).raise_for_status()
    row = twin.store.season(fid)
    assert row["crop"] == "maize" and row["year"] == 2024


def test_invalid_and_locked_parameters_are_rejected(client, season):
    fid = season["field_id"]
    assert client.patch(f"/api/twin/seasons/{fid}/params", json=dict(values=dict(clay=500))).status_code == 400
    r = client.patch(f"/api/twin/seasons/{fid}/params", json=dict(values=dict(lat=50)))
    assert r.status_code == 400 and r.json()["code"] == "param_locked"
    r = client.patch(f"/api/twin/seasons/{fid}/params", json=dict(reset=["crop"]))
    assert r.status_code == 400 and r.json()["code"] == "param_required"
    assert _params(client, fid)["clay"]["value"] != 500


def test_virtual_field_is_gone(client):
    assert client.post("/api/twin/virtual-season", json=dict(plot_id="x")).status_code in (404, 405)
    assert "virtualBtn" not in client.get("/").text
