"""MODIS download lifecycle and source isolation, without external requests."""

from datetime import date
from threading import Event
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app import app
from rotation import service
from rotation.field_data import NasaClient
from rotation.modis import REQUEST_TIMEOUT_S, ModisClient, parse_subsets, request_windows
from rotation.sources import DataSources, SourceError


@pytest.fixture
def modis(tmp_path):
    client = ModisClient(DataSources(tmp_path, offline=True), tmp_path)
    yield client
    client._executor.shutdown(wait=True)


def test_parse_subsets_filters_missing_values_and_preserves_band_dates():
    result = parse_subsets(
        [
            (
                "ndvi",
                {
                    "subset": [
                        {"calendar_date": "2024-01-17", "data": [-3000, None, "bad", 2000]},
                        {"calendar_date": "2024-01-01", "data": [4000, 6000, float("inf")]},
                    ]
                },
            ),
            ("evi", {"subset": [{"calendar_date": "2024-01-17", "data": [3000]}]}),
        ]
    )
    assert result["series"]["ndvi"] == {
        "dates": ["2024-01-01", "2024-01-17"],
        "values": [0.5, 0.2],
    }
    assert result["series"]["evi"]["dates"] == ["2024-01-17"]
    assert result["ndvi_bare"][0] == 0.5
    assert result["ndvi_bare"][1] is None


def test_request_windows_include_last_composite_of_leap_year():
    windows = request_windows(date(2024, 12, 1), date(2025, 1, 17))
    assert windows == [(date(2024, 12, 2), date(2025, 1, 17))]


def test_download_uses_only_ornl_and_reuses_disk_cache(modis, monkeypatch):
    calls = []

    def fetch(url, params, **kwargs):
        assert url == "https://modis.ornl.gov/rst/api/v1/MOD13Q1/subset"
        calls.append(params)
        return {"subset": [{"band": params["band"], "calendar_date": "2024-06-01", "data": [6000]}]}

    monkeypatch.setattr(modis.data_sources, "_get", fetch)
    assert modis.poll(49, 31)["status"] == "idle"
    assert modis.start(49, 31)["status"] == "processing"
    modis._jobs[modis._key(49, 31)].result(timeout=10)
    result = modis.poll(49, 31)
    assert result["status"] == "done"
    assert set(result["result"]["series"]) == {"ndvi", "evi"}
    assert all(product["provider"] == "ORNL DAAC" for product in result["result"]["products"].values())
    before = len(calls)
    assert modis.start(49, 31) == result
    assert len(calls) == before


def test_download_uses_extended_timeout_and_retries_timeouts(modis, monkeypatch):
    calls = []

    def fetch(url, params, **kwargs):
        calls.append(kwargs)
        if len(calls) == 1:
            raise SourceError("Read timed out")
        return {"subset": [{"band": params["band"], "calendar_date": "2024-06-01", "data": [6000]}]}

    monkeypatch.setattr(modis.data_sources, "_get", fetch)
    monkeypatch.setattr("rotation.modis.time.sleep", lambda *_: None)
    result = modis._fetch(49, 31)
    assert result["series"]
    assert calls[0]["timeout"] == REQUEST_TIMEOUT_S
    assert len(calls) > 1


def test_download_error_is_visible_and_can_be_retried(modis, monkeypatch):
    def fail(*args, **kwargs):
        raise SourceError("ORNL unavailable")

    monkeypatch.setattr(modis.data_sources, "_get", fail)
    modis.start(49, 31)
    with pytest.raises(SourceError):
        modis._jobs[modis._key(49, 31)].result(timeout=10)
    assert modis.poll(49, 31) == {"status": "error", "error": "ORNL unavailable"}
    monkeypatch.setattr(modis.data_sources, "_get", lambda *args, **kwargs: {"subset": []})
    assert modis.start(49, 31)["status"] == "processing"
    with pytest.raises(SourceError, match="no vegetation samples"):
        modis._jobs[modis._key(49, 31)].result(timeout=10)


def test_repeated_start_reuses_running_job(modis, monkeypatch):
    release = Event()
    monkeypatch.setattr(modis, "_fetch", lambda *args: release.wait(timeout=10))
    try:
        modis.start(49, 31)
        job = modis._jobs[modis._key(49, 31)]
        modis.start(49, 31)
        assert modis._jobs[modis._key(49, 31)] is job
        assert modis.poll(49, 31)["status"] == "processing"
    finally:
        release.set()


def test_automatic_slope_uses_terrain_without_satellite_lookup(tmp_path, monkeypatch):
    client = NasaClient(tmp_path)
    monkeypatch.setattr(client.ds, "terrain", lambda *args: {"slope_deg": 0})
    monkeypatch.setattr(client, "cached_satellite", lambda *args: pytest.fail("Slope must not read vegetation data"))
    assert client.slope(49, 31, {"mode": "auto"})[0] == 0
    assert client.slope(49, 31, {"mode": "manual", "pct": 4})[0] == 4


def test_satellite_http_retains_results_for_scenarios(monkeypatch):
    context = SimpleNamespace(lat=49, lon=31, satellite=None)
    analysis_id = service._remember({"ctx": context})
    result = {"series": {"ndvi": {"dates": ["2024-01-01"], "values": [0.4]}}}
    monkeypatch.setattr(service.client, "start_satellite", lambda *args: {"status": "done", "result": result})
    monkeypatch.setattr(service.client, "poll_satellite", lambda *args: {"status": "done", "result": result})
    with TestClient(app) as api:
        for action in ("start", "status"):
            response = api.post(f"/api/rotation/satellite/{action}", json={"analysis_id": analysis_id})
            assert response.status_code == 200
            assert response.json()["result"] == result
            assert context.satellite == result
        assert api.post("/api/rotation/satellite/start", json={"analysis_id": "expired"}).status_code == 404
        assert "/api/rotation/satellite/apply-slope" not in api.get("/openapi.json").json()["paths"]


def test_modis_poll_reports_progress_while_processing(tmp_path):
    """Поки NASA ORNL готує вибірку, опитування повертає прогрес (готово / усього запитів), а не лише «processing»."""
    import threading
    import time

    from rotation.modis import ModisClient

    gate = threading.Event()

    class SlowSources:
        def _get(self, url, params, ttl_s=0, timeout=0):
            gate.wait(5)
            return {"subset": []}

    client = ModisClient(SlowSources(), tmp_path)
    assert client.start(49.2, 31.9)["status"] == "processing"
    time.sleep(0.2)
    st = client.poll(49.2, 31.9)
    assert st["status"] == "processing" and st["total"] > 0 and st["done"] == 0
    gate.set()
    for _ in range(100):
        st = client.poll(49.2, 31.9)
        if st["status"] != "processing":
            break
        time.sleep(0.05)
    assert st["status"] in ("done", "error")
