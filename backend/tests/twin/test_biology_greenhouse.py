"""Біологічна правдоподібність сезону і двійник мікроклімату теплиці."""

from datetime import date, datetime, timedelta, timezone

import numpy as np
import pytest

from agrozone.errors import UserError
from twin.engine import greenhouse as gh
from twin.engine import phenology
from twin.engine import weather as wxm


@pytest.mark.parametrize("crop,sowing", [("tomato", "2025-05-15"), ("cucumber", "2025-05-20"), ("maize", "2025-05-05"),
                                         ("sunflower", "2025-05-01"), ("potato", "2025-04-25"), ("watermelon", "2025-05-20")])
def test_annual_crops_mature_in_vinnytsia(client, crop, sowing):
    plot = client.post("/api/twin/plots", json=dict(name="p", lat=49.23, lon=28.47, area_m2=500)).json()
    s = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop=crop, sowing_date=sowing)).json()
    sim = client.get(f"/api/twin/seasons/{s['field_id']}/simulation").json()
    assert sim["status"] == "finished" and sim["harvest_date"], crop
    days = (date.fromisoformat(sim["harvest_date"]) - date.fromisoformat(sowing)).days
    from hydrobrain.databases import CROPS

    assert 0.8 < days / sum(CROPS[crop]["stages"]) < 1.2
    assert sim["water"]["date"][0] == sowing and sim["water"]["date"][-1] == sim["harvest_date"]
    cc = sim["plant"]["daily"]["cc"]
    assert cc[-1] < max(cc)  # листя наприкінці сезону старіє
    assert min(sim["water"]["eto"]) > 0


def test_speed_is_local_and_bounded():
    north = phenology.field_speed(dict(crop="tomato", lat=49.23, lon=28.47))
    south = phenology.field_speed(dict(crop="tomato", lat=46.75, lon=33.3))
    assert 1 <= south < north <= phenology.LIMITS[1]
    assert phenology.field_speed(dict(crop="winter_wheat", lat=49.2, lon=28.5)) == 1.0


def _wx(month, days=7):
    t0 = datetime(2025, month, 10, tzinfo=timezone.utc)
    return wxm.demo_hourly(49.23, 28.47, t0, t0 + timedelta(days=days))


def _run(month, **cfg):
    c = gh.normalize(cfg)
    r = gh.simulate(_wx(month), c)
    return r, gh.summary(r, c), c


def test_vents_cool_and_dry_the_air():
    _, closed, _ = _run(7, auto_vent=False)
    _, small, _ = _run(7, vent_pct=8)
    _, big, _ = _run(7, vent_pct=25)
    assert closed["t_max"] > small["t_max"] + 3 >= big["t_max"]
    assert closed["rh_mean"] > big["rh_mean"]


def test_heating_screen_and_cover_follow_fao_heat_loss():
    _, cold, _ = _run(12)
    _, warm, _ = _run(12, heating=True, heat_w_m2=500)
    _, screen, _ = _run(12, heating=True, heat_w_m2=500, screen=True)
    _, double, _ = _run(12, heating=True, heat_w_m2=500, cover="film2")
    assert cold["t_min"] < 5 and warm["t_min"] > 14
    assert screen["heat_kwh"] < warm["heat_kwh"] and double["heat_kwh"] < warm["heat_kwh"]


def test_eto_matches_published_range_and_whitening_effect():
    """Almería: ≈4 мм/добу влітку, <1 взимку; побілка зменшувала ETo приблизно на п'яту частину."""
    _, summer, _ = _run(7)
    _, winter, _ = _run(12)
    _, white, _ = _run(7, shade_pct=30)
    assert 2.5 < summer["eto_mm_day"] < 5 and winter["eto_mm_day"] < 1
    assert 0.1 < 1 - white["eto_mm_day"] / summer["eto_mm_day"] < 0.4


def test_state_is_physical():
    r, s, c = _run(7, fog=True)
    assert r["rh"].max() <= 100 and r["vpd"].min() >= 0 and np.isfinite(r["t"]).all()
    assert r["ach"].max() <= gh.MAX_ACH + 1e-6


def test_advice_points_to_the_weak_spot():
    _, s, c = _run(12, heating=True, heat_w_m2=20)
    assert "heater_small" in [a["code"] for a in gh.advice(s, c)]
    _, s, c = _run(7, vent_pct=5)
    assert "vent_small" in [a["code"] for a in gh.advice(s, c)]


def test_config_validation():
    with pytest.raises(UserError):
        gh.normalize(dict(gutter_m=4, ridge_m=3))
    with pytest.raises(UserError):
        gh.normalize(dict(cover="paper"))
    with pytest.raises(UserError):
        gh.normalize(dict(heat_night_c=25, vent_c=20))


def test_greenhouse_api_saves_and_feeds_the_season(client):
    plot = client.post("/api/twin/plots", json=dict(name="g", lat=49.23, lon=28.47, area_m2=72, kind="greenhouse")).json()
    base = f"/api/twin/plots/{plot['id']}/greenhouse"
    assert client.get(base).json()["saved"] is False
    s = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="tomato", sowing_date="2025-05-05")).json()
    url = f"/api/twin/seasons/{s['field_id']}/simulation"
    before = client.get(url).json()["totals"]["eto"]
    r = client.put(base, json=dict(length_m=20, width_m=8, shade_pct=50))
    assert r.status_code == 200 and r.json()["geometry"]["floor_m2"] == 160
    assert client.get(f"/api/twin/seasons/{s['field_id']}").json()["area_m2"] == 160
    assert client.get(url).json()["totals"]["eto"] < before * 0.9  # тінь зменшує потребу у воді всього сезону
    week = client.post(base + "/simulate", json=dict(start="2025-07-10", days=7, field_id=s["field_id"])).json()
    assert len(week["hourly"]["time"]) == 168 and week["summary"]["water_l_day"] > 0
    year = client.post(base + "/simulate", json=dict(start="2025-01-01", days=365)).json()
    assert len(year["daily"]) >= 364


def test_open_field_has_no_greenhouse(client, season):
    r = client.get(f"/api/twin/plots/{season['plot_id']}/greenhouse")
    assert r.status_code == 400 and r.json()["code"] == "gh_not_greenhouse"


def test_quick_advice_leaves_nothing_behind(client, twin):
    n = len(twin.brain.list_fields())
    body = dict(lat=49.23, lon=28.47, crop="tomato", sowing_date="2025-05-15", area_m2=100, theta=24,
                as_of="2025-07-20T06:00:00Z")
    r = client.post("/api/twin/quick-advice", json=body)
    assert r.status_code == 200, r.text
    assert r.json()["action"] in ("irrigate_now", "postpone", "skip", "measure") and r.json()["weather_source"]["kind"] == "demo"
    assert len(twin.brain.list_fields()) == n


def test_advice_and_overview_agree_on_soil_water(client):
    """Довгий сезон: порада й головний екран показують той самий запас води (раніше розходились утричі)."""
    plot = client.post("/api/twin/plots", json=dict(name="p", lat=46.75, lon=33.3, area_m2=500)).json()
    s = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="tomato", sowing_date="2025-05-15")).json()
    base = f"/api/twin/seasons/{s['field_id']}"
    water = client.get(base + "/simulation").json()["water"]
    aw = water["aw_pct"][water["date"].index("2025-08-10")]
    adv = client.post(base + "/advice", json=dict(as_of="2025-08-11T03:00:00Z")).json()
    assert abs(adv["moisture"]["available_water_pct"] - aw) < 15


def test_yield_range_is_positive_and_usable(client):
    plot = client.post("/api/twin/plots", json=dict(name="p", lat=49.23, lon=28.47, area_m2=500)).json()
    s = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="tomato", sowing_date="2025-05-15")).json()
    y = client.get(f"/api/twin/seasons/{s['field_id']}/insights").json()["yield"]["hybrid"]
    assert 10 < y["fresh_low"] < y["fresh_t_ha"] < y["fresh_high"] < 100


def test_sowing_suggestion_is_in_the_next_window():
    from twin.services.fields import FieldService

    svc = FieldService(None, None)
    s = svc.suggest_sowing("tomato", 49.2, today=date(2026, 12, 19))
    assert s["year"] == 2027 and s["window"][0] <= s["sowing_date"] <= s["window"][1]
    assert svc.suggest_sowing("winter_wheat", 49.2, today=date(2026, 8, 1))["year"] == 2026


def test_quick_advice_advanced_mode(client):
    """Розширений режим сторінки HydroBrain: параметри моделі справді змінюють пораду, чужі ключі відхиляються."""
    body = dict(lat=49.23, lon=28.47, crop="tomato", sowing_date="2025-05-15", area_m2=100, theta=24,
                as_of="2025-07-20T06:00:00Z", mode="expert")

    def ask(**inputs):
        return client.post("/api/twin/quick-advice", json=dict(body, inputs=inputs))

    sand, clay = ask(sand=85, clay=5).json(), ask(sand=10, clay=50).json()
    assert sand["moisture"]["taw_mm"] < clay["moisture"]["taw_mm"]  # пісок тримає менше води
    assert sand["moisture"]["available_water_pct"] > clay["moisture"]["available_water_pct"]
    assert ask(sand=300).status_code >= 400
    assert ask(lat=3).json()["code"] == "param_locked"


def test_example_plot_lives_on_its_own_date(client):
    """Ділянка-приклад: «сьогодні» пересувається, сезон триває, пізніших записів ще немає."""
    plot = client.post("/api/twin/plots", json=dict(name="p", lat=49.23, lon=28.47, area_m2=200)).json()
    s = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="tomato", sowing_date="2025-05-15")).json()
    base = f"/api/twin/seasons/{s['field_id']}"
    for day in ("2025-07-02", "2025-08-04"):
        client.post(base + "/journal", json=dict(kind="irrigation", time=f"{day}T06:00:00Z", payload=dict(amount_mm=25)))
    assert client.get(base + "/simulation").json()["status"] == "finished"
    assert client.put(base + "/as-of", json=dict(as_of="2025-07-20T06:00:00Z")).status_code == 200
    sim = client.get(base + "/simulation").json()
    assert sim["status"] == "running" and sim["water"]["date"][-1] in ("2025-07-19", "2025-07-20") and sim["totals"]["irr"] == 25
    adv = client.post(base + "/advice", json={}).json()
    assert adv["time_local"].startswith("2025-07-20") and len(client.get(base + "/journal").json()) == 1
    assert client.post(base + "/irrigation-plan", json={}).json()["days"][0]["date"] == "2025-07-20"
    r = client.post(base + "/scenarios", json={})
    assert r.status_code == 200, r.text
    assert r.json()["mode"] == "forecast"
    client.put(base + "/as-of", json=dict(as_of="2025-08-10T06:00:00Z"))
    assert len(client.get(base + "/journal").json()) == 2 and client.get(base + "/simulation").json()["totals"]["irr"] == 50
    r = client.put(base + "/as-of", json=dict(as_of="2100-01-01T00:00:00Z"))
    assert r.status_code == 400 and r.json()["code"] == "as_of_range"
