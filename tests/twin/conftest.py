"""Двійник у тимчасовому каталозі, офлайн (погода — демо-клімат ERA5-Land з репозиторію)."""

import pytest
from fastapi.testclient import TestClient

from app import app
from twin.api import deps
from twin.container import build


@pytest.fixture
def twin(tmp_path):
    instance = build(tmp_path, offline=True)
    deps.reset(instance)
    yield instance
    deps.reset(None)


@pytest.fixture
def client(twin):
    with TestClient(app) as c:
        yield c


@pytest.fixture
def season(twin):
    """Ділянка 250 м² під Вінницею з томатами 2025 року."""
    plot = twin.fields.create_plot("Test plot", 49.23, 28.47, area_m2=250)
    made = twin.fields.create_season(plot["id"], "tomato", "2025-05-05")
    return dict(plot_id=plot["id"], field_id=made["field_id"])
