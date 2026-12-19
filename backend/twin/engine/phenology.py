"""Скільки триває сезон культури саме тут.

Проблема, яку це вирішує. HydroBrain переводить тривалість фаз FAO-56 у температурну шкалу за однією «типовою»
температурою культури для всієї України. У Лісостепу вона нижча, тож томат, висаджений у травні, до жовтня проходив
лише ≈70 % розвитку: не дозрівав, не старів і «стояв у середині сезону» аж до кінця розрахунку.

Припущення. Для кожної місцевості сіють районовані сорти й гібриди: у середній за погодою рік вони проходять увесь
цикл за тривалість фаз FAO-56. Тому швидкість розвитку множиться на таке число, щоб медіана за роки клімату
ERA5-Land найближчої точки дала DVS = 1 наприкінці циклу. Теплий рік і далі пришвидшує розвиток, холодний — сповільнює.
Записані фази («цвітіння», «збирання») уточнюють цю швидкість калібруванням рослини.
"""

from __future__ import annotations

from datetime import timedelta
from functools import lru_cache

import numpy as np

from hydrobrain import crop as cropm
from hydrobrain import databases

from . import calendar as cal
from .weather import climate_years, demo_daily, nearest_site

LIMITS = (0.80, 1.70)


def field_speed(P: dict, greenhouse=False) -> float:
    crop_id = P.get("crop")
    if greenhouse or crop_id not in databases.CROPS or P.get("dev_mode", "thermal") != "thermal":
        return 1.0
    site, _ = nearest_site(float(P["lat"]), float(P["lon"]))
    crop = databases.CROPS[crop_id]
    return _speed(crop_id, site, round(float(P["lat"]) * 2) / 2, tuple(crop["stages"]), tuple(crop["t_card"]), crop["t_typ"])


@lru_cache(maxsize=512)
def _speed(crop_id, site, lat, stages, t_card, t_typ) -> float:
    crop = databases.CROPS[crop_id]
    if crop.get("winter") or cal.is_perennial(crop_id):
        return 1.0
    from .weather import SITES

    la, lo = SITES[site]
    total = int(sum(stages))
    f_typ = float(cropm.beta_rate(t_typ, *t_card))
    hours = np.cos(2 * np.pi * (np.arange(24) + 0.5 - 15.0) / 24.0)
    reached = []
    for year in climate_years():
        w = cal.window(crop_id, year, lat)
        start = w[0] + (w[1] - w[0]) / 2
        rows, _ = demo_daily(la, lo, start, start + timedelta(days=total - 1), year=year)
        rate = 0.0
        for _, r in rows:  # той самий добовий хід, що й у demo_hourly
            dtr = float(np.clip(4.0 + 0.035 * r["sw"], 5.0, 14.0))
            rate += float(np.mean(cropm.beta_rate(r["tmax"] - dtr / 2 + dtr / 2 * hours, *t_card)))
        reached.append(rate / (total * max(f_typ, 1e-3)))
    return round(float(np.clip(1.0 / max(float(np.median(reached)), 1e-3), *LIMITS)), 3)
