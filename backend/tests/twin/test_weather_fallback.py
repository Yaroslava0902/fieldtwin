"""Open-Meteo відмовив: двійник має працювати далі. Тут сервер сам звертається до джерел (FIELDTWIN_SERVER_METEO=1),
а браузера немає, тож за кожним запитом із черги повідомляємо, що він не вдався."""

import math
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app import app
from hydrobrain import sources as hs
from twin.api import deps
from twin.container import build
from twin.engine.weather import weather_at
from twin.engine.weather_sources import FORECAST_URL, MET_URL, POWER_HOURLY_URL, NeedBrowser


class Reply:
    def __init__(self, data, code=200):
        self.status_code, self._data, self.text = code, data, str(data)[:80]

    def json(self):
        return self._data


def met_reply():
    t0 = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    rows = []
    for h in [*range(0, 60), *range(60, 240, 6)]:
        details = dict(air_temperature=20 + 6 * math.sin(h / 24 * 6.28), relative_humidity=60, wind_speed=3,
                       air_pressure_at_sea_level=1013, cloud_area_fraction=25)
        key = "next_1_hours" if h < 60 else "next_6_hours"
        rows.append(dict(time=(t0 + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                         data={"instant": dict(details=details), key: dict(details=dict(precipitation_amount=0.6))}))
    return dict(geometry=dict(coordinates=[28.5, 49.2, 250]), properties=dict(timeseries=rows))


def power_reply(params):
    d0 = datetime.strptime(params["start"], "%Y%m%d")
    n = (datetime.strptime(params["end"], "%Y%m%d") - d0).days * 24 + 24
    stamps = [(d0 + timedelta(hours=i)).strftime("%Y%m%d%H") for i in range(n)]
    last = datetime.now(timezone.utc) - timedelta(days=4)  # супутникові дані відстають
    late = last.strftime("%Y%m%d%H")
    vals = dict(T2M=18, RH2M=65, WS10M=2, PS=98, PRECTOTCORR=0.1, ALLSKY_SFC_SW_DWN=200)
    return dict(properties=dict(parameter={k: {s: (v if s < late else -999) for s in stamps} for k, v in vals.items()}),
                parameters=dict(ALLSKY_SFC_SW_DWN=dict(units="Wh/m^2")))


@pytest.fixture
def online(tmp_path, monkeypatch):
    state = dict(calls=[], backup=True)

    def get(url, params=None, **_):
        state["calls"].append(url)
        if "open-meteo" in url:
            return Reply("Daily API request limit exceeded", 429)
        if state["backup"] and url == MET_URL:
            return Reply(met_reply())
        if state["backup"] and url == POWER_HOURLY_URL:
            return Reply(power_reply(params))
        return Reply("no", 503)

    monkeypatch.setattr(hs.requests, "get", get)
    monkeypatch.setenv("FIELDTWIN_SERVER_METEO", "1")
    instance = build(tmp_path, offline=False)
    deps.reset(instance)
    with TestClient(app) as client:
        yield client, instance, state
    deps.reset(None)


def browser_fails(sources, call, rounds=6):
    """Викликати call(); щоразу, як потрібен браузер, відповісти, що йому теж не вдалося."""
    for _ in range(rounds):
        try:
            return call()
        except NeedBrowser:
            for r in sources.pending():
                sources.fail_relay(r["id"])
    raise AssertionError("черга не спорожніла")


def request(client, method, path):
    """Те саме через HTTP — як робить сторінка, коли Open-Meteo не відповідає їй."""
    for _ in range(8):
        r = client.request(method, path, json={} if method == "POST" else None)
        if r.status_code != 425:
            return r
        assert r.headers["X-Weather-Needed"] == "1"
        for q in client.get("/api/twin/weather/pending").json()["requests"]:
            assert client.post("/api/twin/weather/relay", json=dict(id=q["id"])).json()["failed"]
    raise AssertionError("черга не спорожніла")


def _season(twin):
    plot = twin.fields.create_plot("P", 49.23, 28.47, area_m2=250)
    sow = datetime.now(timezone.utc).date() - timedelta(days=40)
    made = twin.brain.create_field(dict(lat=49.23, lon=28.47, crop="tomato", sowing_date=sow.isoformat()), mode="beginner")
    twin.store.add_season(made["field_id"], plot["id"], sow.year, "tomato")
    return made["field_id"]


def test_advice_survives_rate_limit_with_backup_forecast(online):
    client, twin, state = online
    fid = _season(twin)
    r = request(client, "POST", f"/api/twin/seasons/{fid}/advice")
    assert r.status_code == 200, r.text
    assert not r.json().get("demo_weather")
    src = request(client, "GET", f"/api/twin/seasons/{fid}/simulation").json()["weather_source"]
    assert src["kind"] == "live" and src["provider"].startswith("met-norway")


def test_backup_forecast_is_physical(online):
    _, twin, _ = online
    src = twin.brain.sources
    wx = browser_fails(src, lambda: src.forecast(49.23, 28.47, past_days=10, forecast_days=4))
    t = wx["times"]
    assert all((b - a) == timedelta(hours=1) for a, b in zip(t, t[1:]))
    assert wx["climate_filled_h"] > 24  # проміжок між POWER і прогнозом заповнено кліматом і порахований
    assert wx["shortwave_radiation"].min() >= 0 and wx["shortwave_radiation"].max() < 1200
    for k in ("temperature_2m", "relative_humidity_2m", "wind_speed_10m", "precipitation"):
        assert not any(math.isnan(v) for v in wx[k]), k


def test_everything_down_means_marked_demo_climate_not_503(online):
    client, twin, state = online
    state["backup"] = False
    fid = _season(twin)
    r = request(client, "POST", f"/api/twin/seasons/{fid}/advice")
    assert r.status_code == 200 and r.json()["demo_weather"]
    assert any(n["code"] == "demo_weather" for n in r.json()["note_codes"])


def test_blocked_host_is_not_hammered(online):
    _, twin, state = online
    src = twin.brain.sources
    for _ in range(4):
        browser_fails(src, lambda: src.forecast(49.23, 28.47, past_days=2, forecast_days=3))
    assert sum(u == FORECAST_URL for u in state["calls"]) == 1


def test_browser_relay_accepts_only_issued_and_sane_answers(online):
    client, twin, state = online
    s = twin.brain.sources
    with pytest.raises(NeedBrowser):
        s.forecast(49.23, 28.47, past_days=2, forecast_days=3)
    req = next(r for r in client.get("/api/twin/weather/pending").json()["requests"] if "/forecast" in r["url"])
    t0 = int((datetime.now(timezone.utc) - timedelta(days=2)).timestamp()) // 3600 * 3600
    n = 120
    hourly = dict(time=[t0 + 3600 * i for i in range(n)], temperature_2m=[21.0] * n, relative_humidity_2m=[55] * n,
                  wind_speed_10m=[2.0] * n, shortwave_radiation=[100] * n, precipitation=[-0.03] * n)
    good = dict(latitude=49.25, longitude=28.5, hourly=hourly)
    bad = [dict(good, latitude=10), dict(good, hourly=dict(hourly, temperature_2m=[900.0] * n)), dict(good, hourly={})]
    for k, data in enumerate(bad):  # підробку не приймаємо, запит одразу вважаємо невдалим
        reply = client.post("/api/twin/weather/relay", json=dict(id=req["id"], data=data)).json()
        assert reply == dict(accepted=False, failed=k == 0)
    s._failed.clear()
    with pytest.raises(NeedBrowser):
        s.forecast(49.23, 28.47, past_days=2, forecast_days=3)
    assert not client.post("/api/twin/weather/relay", json=dict(id="0" * 40, data=good)).json()["accepted"]
    assert client.post("/api/twin/weather/relay", json=dict(id=req["id"], data=good)).json()["accepted"]
    wx = s.forecast(49.23, 28.47, past_days=2, forecast_days=3)
    assert wx["precipitation"].min() == 0  # дрібне від'ємне округлення обрізано, а не відкинуто всю відповідь
    assert wx["provider"] == "open-meteo" and wx["temperature_2m"][5] == 21.0


def test_paid_key_never_leaves_the_server(online):
    client, twin, _ = online
    twin.brain.sources.key = "SECRET"
    twin.brain.sources.forecast(49.23, 28.47, past_days=2, forecast_days=3)
    assert client.get("/api/twin/weather/pending").json()["requests"] == []


def test_long_history_waits_for_the_browser(tmp_path):
    """Прогноз уже є, а архів ще несе браузер: короткий ряд не можна видати за повний."""
    brain = build(tmp_path, offline=True).brain
    t0 = datetime.now(timezone.utc)

    class Sources:
        def forecast(self, *_, **__):
            return dict(times=[t0])

        def archive(self, *_):
            raise NeedBrowser("archive")

    brain.sources = Sources()
    with pytest.raises(NeedBrowser):
        brain._weather(dict(lat=49.2, lon=28.5), t0 - timedelta(days=150), 72)
    with pytest.raises(NeedBrowser):  # давня дата йде одразу в архів
        weather_at(brain, dict(lat=49.2, lon=28.5), t0 - timedelta(days=150))
