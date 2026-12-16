"""Агрокалендар (дати сівби), мороз у моделі рослини, багаторічні культури, стан рослин, ділянки й сезони як об'єкти."""

from datetime import date

from twin.engine import calendar as cal


def test_calendar_rules():
    # томат у вересні у відкритому ґрунті не встигає до заморозків; у травні — добрий термін
    assert cal.check_sowing("tomato", date(2025, 9, 10), 49.2)["code"] == "too_late"
    assert cal.check_sowing("tomato", date(2025, 5, 20), 49.2)["level"] == "ok"
    # раніше за останній весняний заморозок — попередження, не заборона
    early = cal.check_sowing("tomato", date(2025, 4, 10), 49.2)
    assert early["level"] == "warn" and early["code"] == "frost_risk"
    # теплиця: календар відкритого ґрунту не діє
    assert cal.check_sowing("tomato", date(2025, 9, 10), 49.2, env="greenhouse")["level"] == "ok"
    # озима пшениця: осінь — так; липень — ні; весна — відновлення вегетації (попередження)
    assert cal.check_sowing("winter_wheat", date(2025, 10, 1), 49.2)["level"] == "ok"
    assert cal.check_sowing("winter_wheat", date(2025, 7, 1), 49.2)["level"] == "error"
    assert cal.check_sowing("winter_wheat", date(2025, 4, 1), 49.2)["code"] == "winter_resumption"
    # південь тепліший: заморозки пізніше восени й раніше навесні
    south, north = cal.frost_dates(46.6, 2025), cal.frost_dates(51.0, 2025)
    assert south["last_spring"] < north["last_spring"] and south["first_autumn"] > north["first_autumn"]


def test_frost_and_bearing_functions():
    assert cal.frost_damage(5.0, "tomato") == 0.0 and cal.frost_damage(-3.0, "tomato") == 1.0
    assert 0 < cal.frost_damage(-0.5, "tomato") < 1
    assert cal.frost_damage(-3.0, "winter_wheat") == 0.0  # загартована озима витримує
    assert cal.bearing_share("grape", 1) == 0.0 and cal.bearing_share("grape", 3) == 0.5 and cal.bearing_share("grape", 10) == 1.0
    assert cal.winter_damage(-10.0, "grape") == 0.0 and cal.winter_damage(-25.0, "grape") > 0.8
    assert cal.is_perennial("grape") and not cal.is_perennial("tomato")


def _plot(client, **kw):
    body = dict(name="P", lat=49.23, lon=28.47, area_m2=400, **kw)
    return client.post("/api/twin/plots", json=body).json()


def test_impossible_sowing_is_rejected_with_reason(client):
    plot = _plot(client)
    r = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="tomato", sowing_date="2025-09-10"))
    assert r.status_code == 400
    err = r.json()["detail"] if "detail" in r.json() else r.json()
    assert "sowing_too_late" in str(err)
    # та сама дата в теплиці — можна
    gh = _plot(client, kind="greenhouse")
    assert (
        client.post(f"/api/twin/plots/{gh['id']}/seasons", json=dict(crop="tomato", sowing_date="2025-09-10")).status_code == 200
    )
    chk = client.get("/api/twin/calendar/check", params=dict(crop="tomato", sowing_date="2025-04-10", plot_id=plot["id"])).json()
    assert chk["level"] == "warn" and chk["frost"]["last_spring"].startswith("2025-04")


def test_frost_kills_tomato_and_greenhouse_protects(client):
    plot, gh = _plot(client), _plot(client, kind="greenhouse")
    out = {}
    for name, p in (("open", plot), ("gh", gh)):
        s = client.post(f"/api/twin/plots/{p['id']}/seasons", json=dict(crop="tomato", sowing_date="2025-05-10")).json()
        fid = s["field_id"]
        r = client.post(
            f"/api/twin/seasons/{fid}/journal", json=dict(kind="frost", time="2025-06-20T03:00:00+00:00", payload=dict(tmin_c=-3))
        )
        assert r.status_code == 200, r.text
        out[name] = client.get(f"/api/twin/seasons/{fid}/simulation").json()["plant"]["summary"]
    assert out["open"]["frost"]["killed_on"] == "2025-06-20" and out["open"]["yield_dry_t_ha"] == 0
    assert (
        out["gh"]["frost"]["killed_on"] is None and out["gh"]["frost"]["env"] == "greenhouse" and out["gh"]["yield_dry_t_ha"] > 0
    )


def test_perennial_grape_age_and_winter(client):
    plot = _plot(client, kind="orchard")
    young = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="grape", year=2025, planting_year=2024)).json()
    old = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="grape", year=2025, planting_year=2015)).json()
    assert young["calendar"]["code"] == "perennial" and young["calendar"]["budbreak"].startswith("2025-04")
    sy = client.get(f"/api/twin/seasons/{young['field_id']}/simulation").json()["plant"]["summary"]
    so = client.get(f"/api/twin/seasons/{old['field_id']}/simulation").json()["plant"]["summary"]
    assert sy["multiyear"] and sy["age_years"] == 2 and sy["bearing_share"] == 0.15
    assert so["bearing_share"] == 1.0 and so["yield_dry_t_ha"] > sy["yield_dry_t_ha"] * 3
    # зимовий мороз −24 °C (до відновлення вегетації) б'є бруньки
    client.post(
        f"/api/twin/seasons/{old['field_id']}/journal",
        json=dict(kind="frost", time="2025-01-20T03:00:00+00:00", payload=dict(tmin_c=-24)),
    )
    sw = client.get(f"/api/twin/seasons/{old['field_id']}/simulation").json()["plant"]["summary"]
    assert sw["frost"]["winter_loss"] >= 0.85 and sw["yield_dry_t_ha"] < so["yield_dry_t_ha"] * 0.2
    assert (
        client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="grape", year=2025, planting_year=2030)).status_code
        == 400
    )


def test_health_scouting_reduces_transpiration(client):
    plot = _plot(client)
    fid = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="maize", sowing_date="2025-05-01")).json()[
        "field_id"
    ]
    base = client.get(f"/api/twin/seasons/{fid}/simulation").json()["totals"]
    client.post(
        f"/api/twin/seasons/{fid}/journal", json=dict(kind="health", time="2025-06-01T08:00:00+00:00", payload=dict(level=2))
    )
    sick = client.get(f"/api/twin/seasons/{fid}/simulation").json()["totals"]
    assert sick["t"] < base["t"] * 0.95  # уражене листя транспірує менше (рівень 2: Kcb над мінімумом × 0,55)
    assert client.post(f"/api/twin/seasons/{fid}/journal", json=dict(kind="health", payload=dict(level=9))).status_code == 400


def test_plots_seasons_farms_crud(client):
    farm = client.post("/api/twin/farms", json=dict(name="Ферма")).json()
    plot = _plot(client, farm_id=farm["id"])
    fid = client.post(f"/api/twin/plots/{plot['id']}/seasons", json=dict(crop="potato", sowing_date="2025-04-25")).json()[
        "field_id"
    ]
    s = client.patch(f"/api/twin/seasons/{fid}", json=dict(name="Рання")).json()
    tree = client.get("/api/twin/plots").json()
    row = next(x for p in tree for x in p["seasons"] if x["field_id"] == fid)
    assert row["meta"]["name"] == "Рання" and s["field_id"] == fid
    assert client.patch(f"/api/twin/plots/{plot['id']}", json=dict(name="Нова", kind="orchard")).json()["kind"] == "orchard"
    assert client.get("/api/twin/farms").json()[0]["plots"] == [plot["id"]]
    assert client.delete(f"/api/twin/seasons/{fid}").json()["deleted"] == fid
    tree = client.get("/api/twin/plots").json()
    assert all(not p["seasons"] for p in tree if p["id"] == plot["id"])  # поле HydroBrain не «воскресає» як сирота
    assert client.delete(f"/api/twin/plots/{plot['id']}").status_code == 200
    assert all(p["id"] != plot["id"] for p in client.get("/api/twin/plots").json())


def test_farm_schedule_shared_source(client):
    farm = client.post("/api/twin/farms", json=dict(name="Ферма", data=dict(capacity_m3_h=2, hours="6-8"))).json()
    fids = []
    for _ in range(2):
        p = _plot(client, farm_id=farm["id"])
        fids.append(
            client.post(f"/api/twin/plots/{p['id']}/seasons", json=dict(crop="maize", sowing_date="2025-05-01")).json()[
                "field_id"
            ]
        )
    r = client.get(f"/api/twin/farms/{farm['id']}/schedule").json()
    assert len(r["rows"]) == 2 and r["capacity_m3_h"] == 2 and r["allowed_h"] == 2
    timed = [x for x in r["rows"] if x["volume_m3"] > 0]
    assert r["busy_h"] == round(sum(x["volume_m3"] for x in r["rows"]) / 2, 2)
    if len(timed) == 2:  # послідовно: друга ділянка починає, коли закінчила перша
        assert timed[1]["start"] == timed[0]["end"] or r["short_h"] > 0
    assert client.patch(f"/api/twin/farms/{farm['id']}", json=dict(name="Ферма", data=dict(hours="20-5"))).status_code == 200
    assert client.get(f"/api/twin/farms/{farm['id']}/schedule").status_code == 400


def test_greenhouse_has_no_rain_and_own_advice(client):
    out = {}
    for kind in ("field", "greenhouse"):
        p = _plot(client, kind=kind)
        fid = client.post(f"/api/twin/plots/{p['id']}/seasons", json=dict(crop="cucumber", sowing_date="2025-05-20")).json()[
            "field_id"
        ]
        sim = client.get(f"/api/twin/seasons/{fid}/simulation").json()
        out[kind] = (sim["totals"], sim["weather_source"], client.post(f"/api/twin/seasons/{fid}/advice", json={}).json())
    (tf, _, _), (tg, src, adv) = out["field"], out["greenhouse"]
    assert tf["rain"] > 50 and tg["rain"] == 0 and src.get("greenhouse")
    assert tg["eto"] < tf["eto"]  # менше сонця й вітру → менше випаровування
    assert adv.get("greenhouse") and any(n["code"] == "greenhouse_weather" for n in adv["note_codes"])
