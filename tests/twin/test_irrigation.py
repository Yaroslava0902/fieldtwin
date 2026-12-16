"""План поливів на тиждень: агрегування сценаріїв, розклад зон, зв'язок з кресленням мережі."""

from datetime import datetime, timezone

from twin.engine import cad
from twin.engine import irrigation_plan as plan

T = datetime(2025, 7, 16, 4, tzinfo=timezone.utc)


def test_aggregate_marks_planned_and_possible_days():
    members = {"a": [(T, 30.0)], "b": [(T, 20.0)], "c": [], "d": [(T.replace(day=18), 25.0)]}
    rows = plan.aggregate(members, 2.0, ["2025-07-16", "2025-07-17", "2025-07-18"])
    assert [r["status"] for r in rows] == ["planned", "none", "possible"]
    assert rows[0]["gross_mm"] == 25.0 and rows[0]["share"] == 0.5


def test_zone_runs_are_sequential_with_energy_and_cost():
    zones = [dict(id="z1", name="A", area_m2=100, rate_mm_h=10, kw=1.0), dict(id="z2", name="B", area_m2=50, rate_mm_h=5, kw=0.5)]
    runs = plan.zone_runs(dict(status="planned", gross_mm=10), zones, 6.0, price=4.0)
    assert [(r["start_h"], r["minutes"], r["volume_m3"], r["kwh"], r["cost"]) for r in runs] == [
        (6.0, 60, 1.0, 1.0, 4.0),
        (7.0, 120, 0.5, 1.0, 4.0),
    ]
    assert plan.zone_runs(dict(status="none", gross_mm=0), zones, 6.0, 4.0) == []


def test_weekly_plan_uses_zones_of_the_linked_network(twin, season):
    fid = season["field_id"]
    drawing = cad.template("dacha_well_sprinkler")
    for z in drawing["zones"]:
        z["field_id"] = fid
    net = twin.networks.save("Dacha", drawing)
    applied = twin.networks.apply(net["id"])
    assert applied["changed"][0]["params"]["area_m2"] == 274.0  # дві зони одного поля об'єднано
    out = twin.irrigation.weekly_plan(fid, members=3, as_of="2025-07-15T08:00:00+00:00")
    assert out["status"] == "ok" and out["from_network"]
    assert {z["id"] for z in out["zones"]} == {"z1", "z2"}
    assert len(out["days"]) == 8
    planned = [d for d in out["days"] if d["status"] == "planned"]
    assert planned, "у липні без дощу томатам потрібен полив"
    assert all(r["kwh"] > 0 for d in planned for r in d["runs"])


def test_finished_season_without_as_of_reports_window(twin, season):
    out = twin.irrigation.weekly_plan(season["field_id"])
    assert out["status"] == "season_over" and out["sowing"] < out["season_end"]


def test_history_sums_journal_irrigation(twin, season):
    fid = season["field_id"]
    twin.journal.add(fid, "irrigation", "2025-06-01T05:00:00+00:00", dict(amount_mm=12))
    twin.journal.add(fid, "irrigation", "2025-06-08T05:00:00+00:00", dict(amount_mm=8))
    h = twin.irrigation.history(fid)
    assert h["totals"]["mm"] == 20 and h["totals"]["volume_m3"] == 5.0
    assert h["cumulative"]["irr"][-1] >= 20


def test_hydrobrain_actions_on_irrigation_tab(client, season):
    """Кнопки з інтерфейсу HydroBrain: «Калібрувати ґрунт» і «Донавчити на полі» працюють на сезоні двійника."""
    fid = season["field_id"]
    for i, theta in enumerate((31.0, 28.5, 26.0, 24.0)):
        entry = dict(kind="sensor", time=f"2025-06-{10 + i:02d}T06:00:00+00:00", payload=dict(theta=theta, depth_cm=20))
        r = client.post(f"/api/twin/seasons/{fid}/journal", json=entry)
        assert r.status_code == 200
    cal = client.post(f"/api/twin/seasons/{fid}/calibrate-soil")
    assert cal.status_code == 200 and "applied" in cal.json()
    ft = client.post(f"/api/twin/seasons/{fid}/finetune")
    assert ft.status_code == 200 and "enabled" in ft.json()
    assert client.post("/api/twin/seasons/nope/calibrate-soil").status_code == 404


def test_irrigation_with_advice_reports_learning(client, season):
    fid = season["field_id"]
    r = client.post(f"/api/twin/seasons/{fid}/journal", json=dict(kind="irrigation", time="2025-06-20T06:00:00+00:00",
                                                                  payload=dict(amount_mm=20, recommended_mm=25)))
    assert r.status_code == 200 and "learned" in r.json()


def test_ui_files_are_revalidated(client):
    """Після оновлення застосунку браузер не бере старий app.js із кешу (була причина «Not Found» на сівозміні)."""
    for path in ("/rotation", "/static/app.js", "/static/twin/irrigation.js"):
        assert client.get(path).headers.get("cache-control") == "no-cache", path
