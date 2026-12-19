"""Журнал сезону — джерело правди: після будь-якої зміни події поля HydroBrain і навчання «правок користувача»
перебудовуються з журналу, а стан води рахується з початку сезону. Видалений запис зникає з розрахунку цілком.
"""

from __future__ import annotations

import csv
import json
import math
import os

from agrozone.errors import NotFound
from hydrobrain import HydroBrain, learning

from ..storage import Store, to_utc_iso
from . import validation


def public(entry: dict) -> dict:
    """Запис без службових ключів (з «_»), як його бачить користувач."""
    e = dict(entry)
    e["payload"] = {k: v for k, v in e["payload"].items() if not k.startswith("_")}
    return e


class JournalService:
    def __init__(self, store: Store, brain: HydroBrain, fields):
        self.store, self.brain, self.fields = store, brain, fields

    # ------------------------------------------------------------------ читання
    def entry(self, eid) -> dict:
        try:
            return self.store.entry(eid)
        except KeyError:
            raise NotFound("entry", eid) from None

    def timeline(self, field_id, include_voided=True) -> list[dict]:
        self.brain.load_field(field_id)
        return [public(e) for e in self.store.entries(field_id, include_voided)]

    def _area(self, field_id):
        return (self.brain.load_field(field_id)["params"] or {}).get("area_m2")

    # ------------------------------------------------------------------ зміни
    def add(self, field_id, kind, time=None, payload=None, source="manual", resync=True) -> dict:
        self.brain.load_field(field_id)
        self.fields.mark_adopted(field_id)
        clean = validation.entry_payload(kind, payload, self._area(field_id))
        iso = to_utc_iso(time)
        learn = self._log_irrigation(field_id, iso, clean) if kind == "irrigation" else None
        entry = self.store.add_entry(field_id, kind, iso, clean, source)
        if learn:
            self.store.set_hidden(entry["id"], "_learn", learn)
        sync = self.resync(field_id) if resync else None
        return dict(entry=public(self.store.entry(entry["id"])), sync=sync, warnings=[], learned=learn["type"] if learn else None)

    def void(self, eid, reason=None) -> dict:
        e = self.store.void_entry(self.entry(eid)["id"], reason)
        if (e["payload"].get("_learn") or {}).get("type") == "amount":
            self._training_remove(e["field_id"], e["time"])
        return self._after(e, "voided")

    def restore(self, eid) -> dict:
        e = self.store.restore_entry(self.entry(eid)["id"])
        learn = e["payload"].get("_learn")
        if learn and learn["type"] == "amount":
            self._training_add(e["field_id"], e["time"], learn)
        return self._after(e, "restored")

    def edit(self, eid, time=None, payload=None) -> dict:
        old = self.entry(eid)
        field_id = old["field_id"]
        base = {k: v for k, v in old["payload"].items() if not k.startswith("_")}
        patch = payload or {}
        if old["kind"] == "irrigation":  # норма й обсяг взаємовиключні
            if "volume_m3" in patch or "amount_mm" in patch:
                base.pop("volume_m3", None)
                base.pop("amount_mm", None)
            elif "volume_m3" in base:
                base.pop("amount_mm", None)  # обсяг лишається, норму перерахуємо
        merged = validation.entry_payload(old["kind"], {**base, **patch}, self._area(field_id))
        learn = old["payload"].get("_learn")
        if learn and learn["type"] == "amount":
            learn = dict(learn, applied_mm=merged["amount_mm"])
        e = self.store.edit_entry(eid, time=time, payload=dict(merged, **({"_learn": learn} if learn else {})))
        if learn and learn["type"] == "amount" and e["status"] == "active":
            self._training_remove(field_id, old["time"])
            self._training_add(field_id, e["time"], learn)
        return self._after(e, "edited")

    def _after(self, e, action) -> dict:
        sync = self.resync(e["field_id"])
        warnings = []
        if not e["used_by_model"]:
            warnings.append(dict(code="note_only"))
        elif e["model"] == "water" and e["kind"] in ("sensor", "irrigation"):
            f = self.brain.load_field(e["field_id"])
            calibrated = "калібровано за датчиком" in json.dumps(f.get("provenance") or {}, ensure_ascii=False)
            if calibrated or (f.get("ml_local") or {}).get("enabled"):
                warnings.append(dict(code="recalibrate"))
        return dict(entry=public(e), action=action, sync=sync, warnings=warnings)

    # ------------------------------------------------------------------ полив і навчання «правок користувача»
    def _log_irrigation(self, field_id, iso, clean):
        """HydroBrain навчається на різниці між порадою і фактичним поливом; журнал запам'ятовує вхід цього навчання,
        щоб видалення поливу його відкотило."""
        with self.brain.lock(field_id):
            last = self.brain.load_field(field_id).get("last_recommendation")
            res = self.brain.log_irrigation(
                field_id,
                amount_mm=clean["amount_mm"],
                time=iso,
                recommended_mm=clean.get("recommended_mm"),
                cycles=clean.get("cycles"),
                note=clean.get("note"),
            )
        learned = res.get("learned")
        if not learned or not last:
            return None
        if learned["type"] == "amount":
            return dict(
                type="amount",
                ctx=last["ctx"],
                base_mm=learned["base"],
                applied_mm=clean["amount_mm"],
                shown_mm=learned["recommended"],
                user_mult=float(last.get("user_mult") or 1.0),
            )
        return dict(type="timing", dr=last["ctx"]["dr"], raw=last["ctx"]["raw"])

    def resync(self, field_id) -> dict:
        """Події поля HydroBrain = події з параметрів поля + активні записи журналу; стан — з початку сезону."""
        with self.brain.lock(field_id):
            f = self.brain.load_field(field_id)
            events = {k: [e for e in v if e.get("origin") == "inputs"] for k, v in f["events"].items()}
            learner = learning.UserPreferenceLearner(self.brain.fe)
            used = 0
            for e in self.store.active_entries(field_id):
                if self._to_event(e, events, learner):
                    used += 1
            for lst in events.values():
                lst.sort(key=lambda x: x["time"])
            f["events"] = events
            f["state"] = None
            self.brain._reset_event_flags(f)
            f["learners"]["user"] = learner.to_dict()
            self.brain._save(f)
        return dict(events_used=used, counts={k: len(v) for k, v in events.items()})

    @staticmethod
    def _to_event(e, events, learner) -> bool:
        p = e["payload"]
        if e["kind"] == "sensor":
            events["sensor"].append(
                dict(
                    time=e["time"], theta=p["theta"], depth_cm=p.get("depth_cm"), sensor_id=p.get("sensor_id", "s1"), jid=e["id"]
                )
            )
        elif e["kind"] == "irrigation":
            row = dict(
                time=e["time"],
                gross_mm=float(p["amount_mm"]),
                recommended_mm=p.get("recommended_mm"),
                note=p.get("note"),
                jid=e["id"],
            )
            if "cycles" in p:
                row["cycles"] = bool(p["cycles"])
            events["irrigation"].append(row)
            learn = p.get("_learn")
            if learn and learn["type"] == "amount":
                learner.observe_amount(learn["ctx"], learn["base_mm"], p["amount_mm"])
            elif learn and learn["type"] == "timing":
                learner.observe_timing(learn["dr"], learn["raw"])
        elif e["kind"] == "fertilizer":
            events["fertilizer"].append(dict(time=e["time"], dose_kg_ha=p["dose_kg_ha"], type=p["fert_type"], jid=e["id"]))
        else:
            return False
        return True

    # ------------------------------------------------------------------ журнал навчання (для офлайн-досліджень)
    def _training_path(self):
        return os.path.join(self.brain.data_dir, "training_log.csv")

    def _training_remove(self, field_id, iso):
        path = self._training_path()
        with learning._TRAINING_LOG_LOCK:
            if not os.path.exists(path):
                return
            with open(path, newline="", encoding="utf-8") as fh:
                reader = csv.DictReader(fh)
                names, rows = reader.fieldnames, list(reader)
            keep = [r for r in rows if not (r.get("field_id") == field_id and r.get("time") == iso)]
            if len(keep) != len(rows):
                with open(path, "w", newline="", encoding="utf-8") as fh:
                    writer = csv.DictWriter(fh, fieldnames=names)
                    writer.writeheader()
                    writer.writerows(keep)

    def _training_add(self, field_id, iso, learn):
        fe = self.brain.fe
        learning.append_training_row(
            self._training_path(),
            fe.as_dict(fe.build(learn["ctx"])),
            dict(amount_logratio=math.log(max(learn["applied_mm"], 0.1) / learn["base_mm"])),
            dict(field_id=field_id, time=iso, shown_mm=learn["shown_mm"], user_mult=learn["user_mult"]),
        )
