"""Приватні сесії, погода через браузер користувача, копія сесії, вплив схеми поливу."""

import math
from datetime import date, datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient

from app import app
from hydrobrain import sources as hs
from twin import sessions
from twin.api import deps
from twin.engine import crops

API = "/api/twin"
PLOT = dict(name="P", lat=49.23, lon=28.47, area_m2=250)


def open_meteo(url):
    """Те, що відповів би Open-Meteo на точний запит із черги."""
    u = urlparse(url)
    q = {k: v[0] for k, v in parse_qs(u.query).items()}
    if u.path.endswith("/elevation"):
        return dict(elevation=[250.0 + i for i in range(len(q["latitude"].split(",")))])
    if "start_date" in q:
        d0, d1 = date.fromisoformat(q["start_date"]), date.fromisoformat(q["end_date"])
    else:
        today = datetime.now(timezone.utc).date()
        d0, d1 = today - timedelta(days=int(q.get("past_days", 0))), today + timedelta(days=int(q["forecast_days"]) - 1)
    t0 = int(datetime(d0.year, d0.month, d0.day, tzinfo=timezone.utc).timestamp())
    n = ((d1 - d0).days + 1) * 24
    hour = [i % 24 for i in range(n)]
    vals = dict(temperature_2m=[20 + 6 * math.sin((h - 9) / 24 * 6.28) for h in hour], relative_humidity_2m=[60] * n,
                wind_speed_10m=[2] * n, shortwave_radiation=[max(0, 700 * math.sin((h - 4) / 16 * 3.14)) for h in hour],
                precipitation=[0.0] * n, surface_pressure=[985] * n, dew_point_2m=[12] * n)
    hourly = {k: vals.get(k, [0.3] * n) for k in q["hourly"].split(",")}
    return dict(latitude=float(q["latitude"]), longitude=float(q["longitude"]), elevation=250.0,
                hourly=dict(hourly, time=[t0 + 3600 * i for i in range(n)]))


class Browser:
    """Сторінка користувача: свій cookie і свої відповіді Open-Meteo."""

    def __init__(self):
        self.http, self.fetched = TestClient(app), []

    def call(self, method, path, **kw):
        for _ in range(8):
            r = self.http.request(method, API + path, **kw)
            if r.status_code != 425:
                return r
            for q in self.http.get(API + "/weather/pending").json()["requests"]:
                self.fetched.append(q["url"])
                reply = self.http.post(API + "/weather/relay", json=dict(id=q["id"], data=open_meteo(q["url"])))
                assert reply.json()["accepted"], q["url"]
        raise AssertionError("черга не спорожніла")

    def season(self, sowing, crop="tomato"):
        plot = self.call("POST", "/plots", json=PLOT).json()
        r = self.call("POST", f"/plots/{plot['id']}/seasons", json=dict(crop=crop, sowing_date=sowing))
        assert r.status_code == 200, r.text
        return r.json()["field_id"]


@pytest.fixture
def server(tmp_path, monkeypatch):
    calls = []

    def get(url, params=None, **_):
        calls.append(url)
        raise hs.requests.ConnectionError("немає мережі")

    monkeypatch.setattr(hs.requests, "get", get)
    deps.reset(None)
    deps.reset_sessions(sessions.Sessions(tmp_path))
    yield dict(path=tmp_path, calls=calls)
    deps.reset_sessions(None)


def test_two_visitors_never_see_each_other(server):
    a, b = Browser(), Browser()
    fid = a.season("2025-05-05")
    plot = a.call("GET", "/plots").json()[0]["id"]
    assert b.call("GET", "/plots").json() == []
    for method, path in (("GET", f"/seasons/{fid}/simulation"), ("GET", f"/seasons/{fid}/journal"), ("DELETE", f"/plots/{plot}"),
                         ("GET", f"/seasons/{fid}"), ("DELETE", f"/seasons/{fid}")):
        assert b.call(method, path).status_code == 404, path
    assert len(a.call("GET", "/plots").json()) == 1
    keys = {a.http.cookies["ft_session"], b.http.cookies["ft_session"]}
    folders = {p.name for p in (server["path"] / "sessions").iterdir()}
    assert len(keys) == 2 and len(folders) == 2 and not keys & folders


def test_session_cookie_is_protected_and_forged_one_is_replaced(server):
    r = TestClient(app).get(API + "/session", headers={"x-forwarded-proto": "https"})
    cookie = r.headers["set-cookie"]
    assert all(x in cookie for x in ("HttpOnly", "SameSite=Lax", "Secure")) and r.headers["cache-control"] == "no-store"
    evil = TestClient(app, cookies={"ft_session": "../../etc"}).get(API + "/session")
    assert sessions.valid_key(evil.headers["set-cookie"].split(";")[0].split("=")[1])


def test_weather_comes_only_from_the_browser(server):
    a = Browser()
    fid = a.season("2025-05-05")
    r = a.call("GET", f"/seasons/{fid}/simulation").json()
    assert r["weather_source"]["kind"] == "live" and r["weather_source"]["provider"] == "open-meteo"
    assert not [u for u in server["calls"] if "open-meteo" in u]  # сервер сам туди не ходить
    assert any("archive-api.open-meteo.com" in u for u in a.fetched)
    n = len(a.fetched)
    a.call("GET", f"/seasons/{fid}/simulation")
    assert len(a.fetched) == n  # повторно не питаємо: відповідь у кеші сесії


def test_season_is_not_created_until_terrain_arrives(server):
    a = Browser()
    plot = a.http.post(API + "/plots", json=PLOT).json()
    r = a.http.post(f"{API}/plots/{plot['id']}/seasons", json=dict(crop="tomato", sowing_date="2025-05-05"))
    assert r.status_code == 425 and r.json()["code"] == "weather_needed"
    assert a.http.get(API + "/plots").json()[0]["seasons"] == []


def test_future_season_uses_own_field_weather_of_a_past_year(server):
    a = Browser()
    year = datetime.now(timezone.utc).year + 1
    fid = a.season(f"{year}-05-05")
    src = a.call("GET", f"/seasons/{fid}/simulation").json()["weather_source"]
    assert src["kind"] == "analog" and src["provider"] == "open-meteo" and src["year"] < year
    assert a.call("POST", f"/seasons/{fid}/advice", json={}).status_code == 200


def test_backup_restores_the_session_after_the_server_lost_its_disk(server, tmp_path):
    a = Browser()
    fid = a.season("2025-05-05")
    body = dict(kind="irrigation", time="2025-06-10T06:00:00+00:00", payload=dict(amount_mm=12))
    assert a.call("POST", f"/seasons/{fid}/journal", json=body).status_code == 200
    copy = a.call("GET", "/session/export").json()
    before = a.call("GET", f"/seasons/{fid}/simulation").json()
    deps.reset_sessions(sessions.Sessions(tmp_path / "fresh"))
    assert a.call("GET", "/session").json() == dict(empty=True)
    r = a.call("POST", "/session/import", json=copy)
    assert r.status_code == 200 and r.json() == dict(plots=1, seasons=1, entries=len(copy["tables"]["entries"]))
    assert a.call("GET", f"/seasons/{fid}/simulation").json() == before


def test_hostile_backup_is_rejected_and_keeps_the_data(server):
    a = Browser()
    fid = a.season("2025-05-05")
    good = a.call("GET", "/session/export").json()
    field = good["fields"][fid]
    bad = [
        dict(good, version=9),
        dict(good, tables="x"),
        dict(good, tables=dict(good["tables"], plots=5)),
        dict(good, tables=dict(good["tables"], plots=[dict(good["tables"]["plots"][0], id="../x")])),
        dict(good, tables=dict(good["tables"], plots=[dict(good["tables"]["plots"][0], lat="x")])),
        dict(good, fields={"../../evil": dict(field, field_id="../../evil")}),
        dict(good, fields={fid: dict(field, params=dict(field["params"], crop="__nope__"))}),
        dict(good, fields={fid: "x"}),
        dict(good, fields={fid: dict(field, params=5)}),
    ]
    for i, body in enumerate(bad):
        r = a.call("POST", "/session/import", json=body)
        assert r.status_code == 400 and r.json()["code"] == "backup_invalid", i
    assert a.call("GET", f"/seasons/{fid}/simulation").status_code == 200


def test_custom_crops_are_private(server):
    a, b = Browser(), Browser()
    made = a.call("POST", "/crops/custom", json=dict(name_uk="Моя диня", base="tomato", params={}))
    assert made.status_code == 200, made.text
    cid = next(c["id"] for c in a.call("GET", "/crops").json() if c["id"].startswith("custom_"))
    assert not [c for c in b.call("GET", "/crops").json() if c["id"] == cid]
    assert b.call("GET", f"/crops/{cid}").status_code == 404
    plot = b.call("POST", "/plots", json=PLOT).json()
    assert b.call("POST", f"/plots/{plot['id']}/seasons", json=dict(crop=cid, sowing_date="2025-05-05")).status_code == 400
    crops.databases.CROPS.pop(cid, None)


def test_scheme_effect_is_losses_minutes_and_water(client, season):
    fid = season["field_id"]
    d = client.get(f"{API}/network/templates/dacha_well_sprinkler").json()
    body = dict(drawing={k: d[k] for k in ("blocks", "streams", "settings") if k in d}, field_id=fid)
    r = client.post(API + "/network/effect", json=body)
    assert r.status_code == 400 and r.json()["code"] == "no_zone_linked"
    next(b for b in d["blocks"] if b["type"] == "zone")["params"]["field_id"] = fid
    r = client.post(API + "/network/effect", json=body)
    assert r.status_code == 200, r.text
    e = r.json()
    assert not e["applied"] and e["compare"] == "now"
    assert e["before"]["method"] == "drip" and e["after"]["method"] == "sprinkler"
    assert e["after"]["efficiency"] < e["before"]["efficiency"] and e["after"]["per_10mm_net"] > e["before"]["per_10mm_net"]
    z = e["zones"][0]
    assert z["min_per_10mm"] == round(600 / z["rate_mm_h"])
    saved = client.post(API + "/networks", json=dict(name="N", drawing=body["drawing"])).json()
    assert client.post(f"{API}/networks/{saved['id']}/apply").status_code == 200
    again = client.post(API + "/network/effect", json=body).json()
    assert again["applied"] and again["compare"] == "typical"
    assert again["after"]["gross_mm"] == e["after"]["gross_mm"]
