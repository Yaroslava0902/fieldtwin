"""Спільні фікстури тестів сівозміни: застосунок без мережі, клімат — синтетичний."""

import pytest
from fastapi.testclient import TestClient

from app import app
from rotation import physics as ap
from rotation import service
from tests.rotation.synthetic_climate import synthetic_power


@pytest.fixture
def api(monkeypatch):
    climate = ap.climate_from_power(synthetic_power(), 49.4, 120)
    monkeypatch.setattr(service.client, "climate", lambda *args: (climate, {"name": "SYNTHETIC TEST WEATHER", "nasa": False}))
    monkeypatch.setattr(service.client, "cached_satellite", lambda *args: None)

    def no_network(*args, **kwargs):
        raise AssertionError("Unexpected network request")

    monkeypatch.setattr(service.client.ds, "_get", no_network)
    service._STORE.clear()
    with TestClient(app) as client:
        yield client
    service._STORE.clear()
