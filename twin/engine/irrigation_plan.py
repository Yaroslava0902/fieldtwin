"""План поливів на тиждень: коли, скільки міліметрів, скільки хвилин кожна зона мережі, м³, кВт·год і гривні.

Звідки беруться дати й норми. Двійник прокручує водний баланс HydroBrain від «зараз» на 7 діб із тим самим
правилом, що й стратегія «за порадою» у сценаріях: о 06:00, коли дефіцит дійшов до порогу RAW, — полив до
польової вологоємності (брутто з урахуванням ККД способу поливу). Погода:
  * онлайн — прогноз Open-Meteo (один сценарій);
  * офлайн — кілька років клімату ERA5-Land для цієї точки (ансамбль). Тоді для кожного дня рахується частка
    років, у яких полив потрібен: ≥ 50 % — «заплановано», 20–50 % — «можливо», норма — медіана серед цих років.

Як план розкладається на зони. Для кожної зони, прив'язаної до поля в кресленні мережі, розв'язувач дає
інтенсивність (мм/год) і потужність насоса, коли працює лише ця зона. Тривалість = норма / інтенсивність;
об'єм = норма × площа зони; енергія = кВт × години. Зони вмикаються по черзі (як у звичайному контролері
поливу: один клапан за раз) — тоді потужність насоса для кожної зони відома точно.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta

import numpy as np

PLANNED_SHARE = 0.5
POSSIBLE_SHARE = 0.2


def aggregate(member_events: dict[str, list[tuple[datetime, float]]], tz_h: float, days: list[str]) -> list[dict]:
    """Події поливу кожного сценарію погоди → рядок на кожен день: частка сценаріїв, медіана норми, статус."""
    n = max(1, len(member_events))
    per_day = defaultdict(list)
    for events in member_events.values():
        daily = defaultdict(float)
        for t, mm in events:
            daily[(t + timedelta(hours=tz_h)).date().isoformat()] += mm
        for d, mm in daily.items():
            per_day[d].append(mm)
    out = []
    for d in days:
        mm = per_day.get(d, [])
        share = len(mm) / n
        status = "planned" if share >= PLANNED_SHARE else "possible" if share >= POSSIBLE_SHARE else "none"
        out.append(
            dict(
                date=d,
                share=round(share, 2),
                gross_mm=round(float(np.median(mm)), 1) if mm else 0.0,
                status=status,
                members=len(mm),
            )
        )
    return out


def zone_runs(day: dict, zones: list[dict], start_hour: float, price: float) -> list[dict]:
    """Розклад зон на день (по черзі від start_hour): тривалість, початок, м³, кВт·год, грн."""
    if day["status"] == "none" or day["gross_mm"] <= 0:
        return []
    runs, clock = [], float(start_hour)
    for z in zones:
        if z["rate_mm_h"] <= 0:
            runs.append(dict(zone=z["id"], name=z["name"], error="no_flow"))
            continue
        hours = day["gross_mm"] / z["rate_mm_h"]
        kwh = (z.get("kw") or 0.0) * hours
        runs.append(
            dict(
                zone=z["id"],
                name=z["name"],
                start_h=round(clock, 2),
                hours=round(hours, 2),
                minutes=round(hours * 60),
                volume_m3=round(day["gross_mm"] * z["area_m2"] / 1000.0, 2),
                kwh=round(kwh, 2) if z.get("kw") else None,
                cost=round(kwh * price, 2) if z.get("kw") else None,
                rate_mm_h=z["rate_mm_h"],
            )
        )
        clock += hours
    return runs


def totals(days: list[dict]) -> dict:
    runs = [r for d in days if d["status"] == "planned" for r in d.get("runs", []) if "error" not in r]
    return dict(
        events=sum(1 for d in days if d["status"] == "planned"),
        gross_mm=round(sum(d["gross_mm"] for d in days if d["status"] == "planned"), 1),
        volume_m3=round(sum(r["volume_m3"] for r in runs), 2),
        kwh=round(sum(r["kwh"] or 0 for r in runs), 2) if any(r["kwh"] is not None for r in runs) else None,
        cost=round(sum(r["cost"] or 0 for r in runs), 2) if any(r["cost"] is not None for r in runs) else None,
        hours=round(sum(r["hours"] for r in runs), 2),
    )
