"""HTTP: сторінки, довідники, аналіз і сценарій сівозміни (без мережі)."""

import re

from rotation import service
from rotation.sources import SourceError


def test_pages_and_assets(api):
    for path in ("/", "/rotation"):
        page = api.get(path)
        assert page.status_code == 200, path
        for asset in re.findall(r'(?:src|href)="(/(?:static|vendor)/[^"]+)"', page.text):
            assert api.get(asset).status_code == 200, asset
    assert api.get("/favicon.ico").headers["content-type"].startswith("image/svg")


def test_catalogs(api):
    assert api.get("/api/rotation/health").json()["ok"] is True
    assert len(api.get("/api/rotation/crops").json()["crops"]) == 43
    assert api.get("/api/rotation/soils").json()
    assert "/api/rotation/analyze" in api.get("/openapi.json").json()["paths"]


def test_analysis_and_scenario_http(api):
    response = api.post(
        "/api/rotation/analyze",
        json={
            "lat": 49.4,
            "lon": 32.0,
            "rotation": [{"crop": c} for c in ["maize", "sunflower", "winter_wheat"]],
            "soil": {"mode": "preset", "key": "chornozem_typical"},
            "slope": {"mode": "manual", "pct": 2.5},
        },
    )
    assert response.status_code == 200, response.text
    analysis = response.json()
    assert any(s["archetype"] == "baseline" for s in analysis["strategies"])
    assert len(analysis["strategies"]) >= 2
    scenario = api.post(
        "/api/rotation/scenario", json={"analysis_id": analysis["analysis_id"], "precip_delta_pct": -20, "temp_delta_c": 2}
    )
    assert scenario.status_code == 200, scenario.text
    assert {s["id"] for s in scenario.json()["strategies"]} == {s["id"] for s in analysis["strategies"]}
    assert scenario.json()["scenario"]["precip_delta_pct"] == -20


def test_missing_location_and_expired_analysis(api):
    assert api.post("/api/rotation/analyze", json={"rotation": [{"crop": "maize"}]}).status_code == 400
    assert api.post("/api/rotation/scenario", json={"analysis_id": "expired"}).status_code == 404


def test_no_weather_cache_returns_503(api, monkeypatch):
    def unavailable(*args):
        raise SourceError("No cached NASA POWER weather")

    monkeypatch.setattr(service.client, "climate", unavailable)
    response = api.post("/api/rotation/analyze", json={"lat": 49.4, "lon": 32.0, "rotation": [{"crop": "maize"}]})
    assert response.status_code == 503
