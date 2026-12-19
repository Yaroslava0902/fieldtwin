"""Імпорт спостережень у журнал: CSV (датчики, поливи, дощомір, NDVI, фази, урожай…) і NDVI з MODIS.

CSV: роздільник «;» або «,» (визначається автоматично), колонка time (дата або дата й час, місцевий час ≈ UTC+2)
і будь-які колонки з CSV_COLUMNS. Кожна непорожня клітинка — окремий запис журналу; помилки повертаються
з номером рядка і кодом, решта рядків імпортується.
"""

from __future__ import annotations

import csv
import io
from datetime import datetime, timedelta, timezone

from agrozone.errors import UserError
from hydrobrain.sources import SourceError

from ..engine import season as se
from . import validation

CSV_COLUMNS = {
    "theta": ("sensor", "theta"),
    "amount_mm": ("irrigation", "amount_mm"),
    "rain_mm": ("rain", "mm"),
    "ndvi": ("ndvi", "ndvi"),
    "cover_pct": ("cover", "cover_pct"),
    "height_cm": ("height", "height_cm"),
    "yield_t_ha": ("yield", "t_ha"),
    "phenology": ("phenology", "code"),
    "note": ("note", "note"),
    "dose_kg_ha": ("fertilizer", "dose_kg_ha"),
}
TEXT_KEYS = ("code", "note")
MODIS_PIXEL_M2 = 60000


def parse_time(value: str) -> datetime:
    value = str(value).strip()
    for fmt in ("%d.%m.%Y %H:%M", "%d.%m.%Y", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(value, fmt)
        except ValueError:
            continue
        if "%H" not in fmt:
            dt = dt.replace(hour=8)
        return (dt - timedelta(hours=2)).replace(tzinfo=timezone.utc)
    return se.utc(value)


def template() -> str:
    return (
        "time;theta;depth_cm;amount_mm;rain_mm;ndvi;cover_pct;height_cm;phenology;yield_t_ha;note\n"
        "01.06.2025 08:00;27,5;20;;;;;;;;\n"
        "02.06.2025 06:30;;;15;;;;;;;\n"
        "03.06.2025 09:00;;;;12;;;;;;\n"
        "10.06.2025;;;;;0,62;;;;;Sentinel-2\n"
        "12.06.2025;;;;;;45;60;flowering;;\n"
        "20.09.2025;;;;;;;;harvest;8,4;\n"
    )


def example() -> str:
    """Повний приклад сезону (томат, крапельний полив): датчик раз на 3 доби, поливи, дощі, NDVI, фази, урожай.
    Значення правдоподібні, але вигадані — це зразок формату, а не дані реального поля."""
    def n(x, d=1):
        return f"{x:.{d}f}".replace(".", ",")

    rows = ["time;theta;depth_cm;amount_mm;rain_mm;ndvi;cover_pct;height_cm;phenology;yield_t_ha;note"]
    start = datetime(2025, 5, 10)
    theta = 30.0
    rain_days = {6: 14, 17: 6, 29: 22, 44: 9, 61: 18, 78: 11, 96: 7}
    phen = {0: "sowing", 12: "emergence", 30: "leaves", 50: "flowering", 70: "full", 95: "ripening", 118: "harvest"}
    for d in range(0, 120):
        stamp = (start + timedelta(days=d)).strftime("%d.%m.%Y")
        irr = 12 if (d % 4 == 2 and 14 < d < 112) else None
        rain = rain_days.get(d)
        theta += -0.9 - 0.012 * min(d, 70) + (0.45 * irr if irr else 0) + (0.35 * rain if rain else 0)
        theta = max(17.0, min(36.0, theta))
        if d in phen:
            harvest = phen[d] == "harvest"
            rows.append(f"{stamp};;;;;;;;{phen[d]};{'62,5' if harvest else ''};{'урожай свіжої маси, т/га' if harvest else ''}")
        if irr:
            rows.append(f"{stamp} 06:30;;;{irr};;;;;;;")
        if d % 3 == 0:
            rows.append(f"{stamp} 08:00;{n(theta)};20;;;;;;;;")
        if rain:
            rows.append(f"{stamp} 18:00;;;;{rain};;;;;;")
        if d % 14 == 7 and d < 112:
            ndvi = 0.18 + 0.62 * min(1.0, d / 70) - 0.15 * max(0, d - 95) / 25
            rows.append(f"{stamp};;;;;{n(ndvi, 2)};{n(min(85, 4 + 1.3 * d), 0)};{n(min(110, 5 + 1.2 * d), 0)};;;")
    return "\n".join(rows) + "\n"


class ImportService:
    def __init__(self, store, brain, seasons, journal, data_dir):
        self.store, self.brain, self.seasons, self.journal, self.data_dir = store, brain, seasons, journal, data_dir
        self._modis = None

    def csv(self, field_id, text: str, dry_run=False) -> dict:
        area = self.brain.load_field(field_id)["params"].get("area_m2")
        sample = text[:2000]
        delim = ";" if sample.count(";") > sample.count(",") else ","
        reader = csv.DictReader(io.StringIO(text), delimiter=delim)
        if not reader.fieldnames or "time" not in [c.strip() for c in reader.fieldnames]:
            raise UserError("csv_columns", columns=[c for c in CSV_COLUMNS])
        rows, errors = [], []
        for line, raw in enumerate(reader, start=2):
            r = {(k or "").strip(): (v or "").strip() for k, v in raw.items()}
            try:
                t = parse_time(r["time"])
            except (ValueError, TypeError):
                errors.append(dict(line=line, code="csv_time", value=r.get("time")))
                continue
            for column, (kind, key) in CSV_COLUMNS.items():
                if r.get(column) in (None, ""):
                    continue
                value = r[column] if key in TEXT_KEYS else r[column].replace(",", ".")
                payload = {key: value}
                if kind == "sensor" and r.get("depth_cm"):
                    payload["depth_cm"] = r["depth_cm"].replace(",", ".")
                try:
                    rows.append(dict(kind=kind, time=t.isoformat(), payload=validation.entry_payload(kind, payload, area)))
                except UserError as e:
                    errors.append(dict(line=line, column=column, code=e.code, **e.params))
        if not dry_run:
            for x in rows:
                self.journal.add(field_id, x["kind"], x["time"], x["payload"], source="csv", resync=False)
            if rows:
                self.journal.resync(field_id)
        return dict(
            parsed=len(rows),
            errors=errors[:50],
            saved=0 if dry_run else len(rows),
            preview=rows[:20],
            kinds=sorted({x["kind"] for x in rows}),
        )

    def modis_ndvi(self, field_id) -> dict:
        """NDVI MODIS (250 м, композит 16 діб) у журнал; для ділянок, менших за піксель, сигнал змішаний із сусідами."""
        from rotation.modis import ModisClient
        from rotation.sources import DataSources

        f = self.brain.load_field(field_id)
        lat, lon = float(f["inputs"]["lat"]), float(f["inputs"]["lon"])
        if self._modis is None:
            cache = str(self.data_dir / "cache")
            self._modis = ModisClient(DataSources(cache, offline=getattr(self.brain.sources, "offline", False)), cache)
        # спершу опитуємо: запускаємо лише якщо завдання ще немає (раніше кожне опитування перезапускало
        # завершене з помилкою завдання — помилка не доходила до інтерфейсу, і завантаження «крутилося» безкінечно)
        st = self._modis.poll(lat, lon)
        if st["status"] == "idle":
            self._modis.start(lat, lon)
            st = self._modis.poll(lat, lon)
        if st["status"] == "error":
            self._modis.forget(lat, lon)  # наступне натискання — нова спроба
            raise SourceError(st.get("error") or "MODIS")
        if st["status"] != "done":
            return dict(status=st["status"], added=0, done=st.get("done", 0), total=st.get("total", 0))
        series = (st["result"].get("series") or {}).get("ndvi") or {}
        ctx = self.seasons.context(field_id)
        have = {e["time"][:10] for e in self.store.active_entries(field_id) if e["kind"] == "ndvi"}
        added = 0
        for d, v in zip(series.get("dates", []), series.get("values", [])):
            t = se.utc(d + "T10:00:00+00:00")
            if ctx.sowing <= t <= ctx.season_end and d not in have:
                self.journal.add(field_id, "ndvi", t.isoformat(), dict(ndvi=round(float(v), 3)), source="modis", resync=False)
                added += 1
        area = f["params"].get("area_m2") or 0
        return dict(status="done", added=added, mixed_pixel=area < MODIS_PIXEL_M2)
