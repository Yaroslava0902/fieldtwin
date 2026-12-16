"""Сівозміна поля: історія сезонів → базова сівозміна, урожаї журналу → спостереження, план → наступний сезон."""

import pytest

from agrozone.errors import UserError
from rotation import physics as ap
from rotation import service
from tests.rotation.synthetic_climate import synthetic_power


@pytest.fixture
def history(twin):
    plot = twin.fields.create_plot("Rotation plot", 49.4, 32.0, area_m2=20000)
    for year, crop in ((2023, "winter_wheat"), (2024, "lawn"), (2025, "sunflower")):
        made = twin.fields.create_season(plot["id"], crop, f"{year}-04-20")
        if crop == "sunflower":
            twin.journal.add(made["field_id"], "yield", "2025-09-20T10:00:00+00:00", dict(t_ha=2.9, basis="dry"))
    return plot["id"]


def test_baseline_maps_crops_and_skips_perennials(twin, history):
    base = twin.rotation.baseline(history)
    assert [s["crop"] for s in base["slots"]] == ["winter_wheat", "sunflower"]
    assert base["skipped"] == [dict(year=2024, crop="lawn")]
    assert base["observations"][0]["crop"] == "sunflower" and base["observations"][0]["yield_t_ha"] == 2.9


def test_analyze_save_plan_and_create_next_season(twin, history, monkeypatch):
    climate = ap.climate_from_power(synthetic_power(), 49.4, 120)
    monkeypatch.setattr(service.client, "climate", lambda *a: (climate, {"name": "SYNTHETIC", "nasa": False}))
    monkeypatch.setattr(service.client, "cached_satellite", lambda *a: None)
    out = twin.rotation.analyze(
        history, dict(soil={"mode": "preset", "key": "chornozem_typical"}, slope={"mode": "manual", "pct": 2})
    )
    assert out["strategies"] and out["calibration"] is not None
    best = out["strategies"][0]
    saved = twin.rotation.save_plan(history, best)
    assert saved["summary"]["start_year"] == 2026
    nxt = twin.rotation.next_crop(history, 2026)
    assert nxt["crop"] == best["slots"][0]["crop"]
    if nxt["twin_crop"]:
        made = twin.rotation.create_next_season(history, "2026-04-20")
        assert made["crop"] == nxt["twin_crop"] and made["year"] == 2026
    else:
        with pytest.raises(UserError):
            twin.rotation.create_next_season(history, "2026-04-20")


def test_no_history_is_a_clear_error(twin):
    plot = twin.fields.create_plot("Empty", 49.4, 32.0)
    with pytest.raises(UserError) as e:
        twin.rotation.analyze(plot["id"])
    assert e.value.code == "rotation_no_history"
