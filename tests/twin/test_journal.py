"""Журнал — джерело правди: зміни перебудовують події HydroBrain; помилки вводу мають коди."""

import pytest

from agrozone.errors import UserError


def _events(twin, fid, kind):
    return twin.brain.load_field(fid)["events"][kind]


def test_irrigation_by_volume_is_converted_to_mm(twin, season):
    fid = season["field_id"]
    out = twin.journal.add(fid, "irrigation", "2025-06-01T05:00:00+00:00", dict(volume_m3=5))
    assert out["entry"]["payload"]["amount_mm"] == pytest.approx(20.0)  # 5 м³ на 250 м²
    assert [e["gross_mm"] for e in _events(twin, fid, "irrigation")] == [20.0]


def test_void_restore_and_edit_rebuild_events(twin, season):
    fid = season["field_id"]
    eid = twin.journal.add(fid, "sensor", "2025-06-02T06:00:00+00:00", dict(theta=27, depth_cm=20))["entry"]["id"]
    assert len(_events(twin, fid, "sensor")) == 1
    twin.journal.void(eid, "typo")
    assert _events(twin, fid, "sensor") == []
    twin.journal.restore(eid)
    twin.journal.edit(eid, payload=dict(theta=31))
    assert [e["theta"] for e in _events(twin, fid, "sensor")] == [31]


def test_notes_do_not_reach_the_model(twin, season):
    out = twin.journal.add(season["field_id"], "note", None, dict(note="weeded"))
    assert out["entry"]["used_by_model"] is False


@pytest.mark.parametrize(
    "kind,payload,code",
    [
        ("sensor", dict(theta=140), "number_range"),
        ("irrigation", dict(amount_mm=5, volume_m3=1), "irrigation_amount_or_volume"),
        ("phenology", dict(code="blooming"), "phenology_unknown"),
        ("magic", {}, "entry_kind_unknown"),
    ],
)
def test_invalid_entries_have_codes(twin, season, kind, payload, code):
    with pytest.raises(UserError) as e:
        twin.journal.add(season["field_id"], kind, None, payload)
    assert e.value.code == code


def test_system_event_note_keeps_its_code(twin, season):
    out = twin.journal.add(season["field_id"], "note", None, dict(event=dict(code="network_applied", zone="z1")))
    assert out["entry"]["payload"]["event"] == dict(code="network_applied", zone="z1")
