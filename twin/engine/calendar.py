"""Агрокалендар двійника: коли культуру можна сіяти, чи встигне вона дозріти до заморозків, як її б'є мороз,
і що робити з багаторічними (виноград, сад, полуниця, газон).

Джерела й чесність:
  * вікна сівби — типові агротерміни для відкритого ґрунту України (Лісостеп/Степ), зсунуті за широтою: південь раніше,
    північ пізніше. Для теплиці вікон немає (лише попередження про холодну пору без обігріву);
  * дати заморозків — наближена агрокліматична залежність від широти й висоти (`HEURISTIC`): останній весняний
    заморозок ≈ 13 квітня на півдні (46,5° пн. ш.) і ≈ 27 квітня під Києвом; перший осінній ≈ 27 жовтня / 11 жовтня.
    Справжні добові мінімуми сезону (погода Open-Meteo / ERA5) у моделі рослини мають пріоритет над цією оцінкою;
  * пороги морозу (пошкодження листя / загибель) — довідкові значення для культур (FAO, агрономічні довідники),
    наближено; для багаторічних — окремо поріг для бруньок узимку і для молодих пагонів навесні.
"""

from __future__ import annotations

from datetime import date, timedelta

from hydrobrain import databases

# kind: warm — теплолюбна однорічна (боїться заморозку); cool — холодостійка однорічна; winter — озима (сіють восени);
# perennial — багаторічна (сезон = рік вегетації, «дата сівби» = відновлення вегетації / розпускання бруньок).
# window — (місяць, день) початку й кінця типового вікна сівби/висадки для широти 49° (центр України);
# transplant — культуру висаджують розсадою (вікно — для висадки, а цикл у полі коротший на частину першої фази);
# frost — (t_damage, t_kill) °C для листя: нижче t_damage листя пошкоджується, нижче t_kill рослина гине.
CAL = {
    "maize": dict(kind="warm", window=((4, 20), (5, 20)), frost=(-0.5, -2.5)),
    "sunflower": dict(kind="warm", window=((4, 15), (5, 15)), frost=(-2.0, -5.0)),
    "soybean": dict(kind="warm", window=((4, 25), (5, 25)), frost=(-1.0, -3.0)),
    "winter_wheat": dict(kind="winter", window=((9, 15), (10, 15)), frost=(-15.0, -22.0)),
    "winter_rapeseed": dict(kind="winter", window=((8, 15), (9, 10)), frost=(-12.0, -18.0)),
    "spring_barley": dict(kind="cool", window=((3, 20), (4, 25)), frost=(-4.0, -8.0)),
    "sugar_beet": dict(kind="cool", window=((4, 1), (5, 5)), frost=(-2.0, -5.0)),
    "potato": dict(kind="cool", window=((4, 10), (5, 20)), frost=(-1.0, -3.0)),
    "tomato": dict(kind="warm", window=((5, 5), (6, 10)), transplant=True, frost=(0.0, -1.5)),
    "cucumber": dict(kind="warm", window=((5, 10), (6, 20)), frost=(1.0, -1.0)),
    "pepper": dict(kind="warm", window=((5, 10), (6, 10)), transplant=True, frost=(0.0, -1.0)),
    "onion": dict(kind="cool", window=((3, 25), (5, 5)), frost=(-4.0, -8.0)),
    "cabbage": dict(kind="cool", window=((4, 1), (6, 30)), transplant=True, frost=(-4.0, -8.0)),
    "carrot": dict(kind="cool", window=((4, 1), (6, 15)), frost=(-3.0, -6.0)),
    "peas": dict(kind="cool", window=((3, 25), (4, 30)), frost=(-3.0, -6.0)),
    "green_beans": dict(kind="warm", window=((5, 10), (6, 30)), frost=(0.0, -1.5)),
    "watermelon": dict(kind="warm", window=((5, 5), (6, 5)), frost=(0.5, -1.0)),
    # багаторічні: budbreak — поріг середньої температури для відновлення вегетації; winter_kill — мороз, що
    # пошкоджує бруньки/кореневу шийку взимку; bearing — роки від посадки до повного плодоношення (частка урожаю)
    "grape": dict(kind="perennial", budbreak_t=10.0, frost=(-1.0, -2.5), winter_kill=(-18.0, -24.0),
                  bearing={1: 0.0, 2: 0.15, 3: 0.5, 4: 0.85}),
    "apple": dict(kind="perennial", budbreak_t=6.0, frost=(-1.5, -3.0), winter_kill=(-28.0, -35.0),
                  bearing={1: 0.0, 2: 0.0, 3: 0.15, 4: 0.35, 5: 0.6, 6: 0.85}),
    "cherry": dict(kind="perennial", budbreak_t=5.0, frost=(-1.5, -3.0), winter_kill=(-24.0, -30.0),
                   bearing={1: 0.0, 2: 0.0, 3: 0.2, 4: 0.5, 5: 0.8}),
    "strawberry": dict(kind="perennial", budbreak_t=5.0, frost=(-1.0, -3.0), winter_kill=(-15.0, -20.0),
                       bearing={1: 0.4, 2: 1.0}),
    "lawn": dict(kind="perennial", budbreak_t=5.0, frost=(-6.0, -15.0), winter_kill=(-25.0, -35.0), bearing={}),
}
DEFAULT = dict(kind="warm", window=((4, 25), (6, 10)), frost=(-0.5, -2.5))
SOURCE = "heuristic_agro_calendar"
NURSERY_SHARE = 0.6  # частка першої фази, яку розсада проходить до висадки


def info(crop_id: str) -> dict:
    """Календарні властивості культури (для культур користувача — від базової культури, якщо вона відома)."""
    c = databases.CROPS.get(crop_id) or {}
    base = c.get("based_on") or c.get("base")
    out = dict(CAL.get(crop_id) or CAL.get(base) or DEFAULT)
    if crop_id not in CAL and base not in CAL and c.get("winter"):
        out.update(kind="winter", window=((9, 15), (10, 15)), frost=(-15.0, -22.0))
    return out


def is_perennial(crop_id: str) -> bool:
    return info(crop_id)["kind"] == "perennial"


def cycle_days(crop_id: str) -> int:
    """Тривалість циклу в полі, діб (сума фаз FAO-56; для розсади — без частини першої фази)."""
    c = databases.CROPS.get(crop_id) or {}
    st = c.get("stages") or (30, 40, 50, 30)
    days = int(sum(st))
    if info(crop_id).get("transplant"):
        days -= int(st[0] * NURSERY_SHARE)
    return days


# ------------------------------------------------------------------ заморозки за широтою (HEURISTIC)
def frost_doys(lat: float, alt: float = 150.0) -> tuple[int, int]:
    """(доба року останнього весняного заморозку, доба першого осіннього) — середні багаторічні, наближено.
    Кожні 100 м висоти додають ~2 доби весною і забирають ~2 доби восени."""
    dl = float(lat) - 46.5
    da = max(0.0, (float(alt or 150.0) - 150.0) / 100.0) * 2.0
    last_spring = 103 + 3.6 * dl + da
    first_autumn = 300 - 4.2 * dl - da
    return int(round(last_spring)), int(round(first_autumn))


def _doy_date(year: int, doy: int) -> date:
    return date(year, 1, 1) + timedelta(days=int(doy) - 1)


def frost_dates(lat: float, year: int, alt: float = 150.0) -> dict:
    ls, fa = frost_doys(lat, alt)
    return dict(last_spring=_doy_date(year, ls).isoformat(), first_autumn=_doy_date(year, fa).isoformat(),
                frost_free_days=fa - ls, source=SOURCE)


def _shift(lat: float) -> int:
    """Зсув вікна сівби за широтою: на південь від 49° — раніше (≈ 3 доби на градус), на північ — пізніше."""
    return int(round(3.0 * (float(lat) - 49.0)))


def window(crop_id: str, year: int, lat: float) -> tuple[date, date] | None:
    w = info(crop_id).get("window")
    if not w:
        return None
    (m1, d1), (m2, d2) = w
    k = _shift(lat)
    if info(crop_id)["kind"] == "winter":
        k = -k  # озимі на півдні сіють пізніше
    return date(year, m1, d1) + timedelta(days=k), date(year, m2, d2) + timedelta(days=k)


def budbreak(crop_id: str, year: int, lat: float, alt: float = 150.0) -> date:
    """Оцінка відновлення вегетації багаторічної культури (середня дата переходу температури через поріг)."""
    ls, _ = frost_doys(lat, alt)
    t = info(crop_id).get("budbreak_t", 8.0)
    # перехід через 5 °C ≈ за 18 діб до останнього заморозку, через 10 °C — ≈ через 6 діб після нього
    doy = ls - 18 + (t - 5.0) * 4.8
    return _doy_date(year, int(round(doy)))


def bearing_share(crop_id: str, age_years: int | None) -> float:
    """Частка повного урожаю за віком насаджень (1 — рік посадки)."""
    if age_years is None:
        return 1.0
    table = info(crop_id).get("bearing") or {}
    if not table:
        return 1.0
    if age_years <= 0:
        return 0.0
    return float(table.get(int(age_years), 1.0 if age_years > max(table) else 0.0))


# ------------------------------------------------------------------ перевірка дати сівби
def check_sowing(crop_id: str, sowing: date, lat: float, alt: float = 150.0, env: str = "field") -> dict:
    """Чи має сенс така дата сівби/висадки. level: ok | warn | error; code — пояснення для інтерфейсу.

    error — культура фізично не встигне (до осінніх заморозків бракує діб) або озиму сіють навесні;
    warn — дата поза типовим вікном, але сезон можливий (ризик заморозку, пізня сівба).
    Теплиця: перевіряється лише холодна пора без обігріву (warn).
    """
    ci = info(crop_id)
    if isinstance(sowing, str):
        sowing = date.fromisoformat(sowing[:10])
    year = sowing.year
    fd = frost_dates(lat, year, alt)
    base = dict(crop=crop_id, kind=ci["kind"], sowing=sowing.isoformat(), frost=fd, source=SOURCE)
    if ci["kind"] == "perennial":
        bb = budbreak(crop_id, year, lat, alt)
        return dict(base, level="ok", code="perennial", budbreak=bb.isoformat())
    if env == "greenhouse":
        if ci["kind"] == "warm" and (sowing.month in (11, 12, 1)):
            return dict(base, level="warn", code="greenhouse_winter")
        return dict(base, level="ok", code="greenhouse")
    w = window(crop_id, year, lat)
    if ci["kind"] == "winter":
        if date(year, 2, 15) <= sowing <= date(year, 5, 15):  # «відновлення весняної вегетації» (як у HydroBrain)
            return dict(base, level="warn", code="winter_resumption", window=[w[0].isoformat(), w[1].isoformat()])
        if sowing.month in range(1, 8):
            return dict(base, level="error", code="winter_in_spring", window=[w[0].isoformat(), w[1].isoformat()])
        if not (w[0] - timedelta(days=10) <= sowing <= w[1] + timedelta(days=15)):
            return dict(base, level="warn", code="outside_window", window=[w[0].isoformat(), w[1].isoformat()])
        return dict(base, level="ok", code="in_window", window=[w[0].isoformat(), w[1].isoformat()])
    need = cycle_days(crop_id)
    first_autumn = date.fromisoformat(fd["first_autumn"])
    last_spring = date.fromisoformat(fd["last_spring"])
    available = (first_autumn - sowing).days
    out = dict(base, need_days=need, available_days=available, window=[w[0].isoformat(), w[1].isoformat()])
    # теплолюбна культура не встигає дозріти до осінніх заморозків (або сівба вже після них)
    tolerance = 1.0 if ci["kind"] == "warm" else 1.25  # холодостійкі витримують легкі осінні заморозки
    if available < need * 0.6 / tolerance or (ci["kind"] == "warm" and available < need * 0.85):
        latest = first_autumn - timedelta(days=int(need * (0.85 if ci["kind"] == "warm" else 0.6)))
        return dict(out, level="error", code="too_late", latest=latest.isoformat())
    if ci["kind"] == "warm" and sowing < last_spring:
        return dict(out, level="warn", code="frost_risk", safe_from=last_spring.isoformat())
    if sowing < w[0] - timedelta(days=12):
        return dict(out, level="warn", code="too_early")
    if sowing > w[1] + timedelta(days=12) or available < need:
        return dict(out, level="warn", code="late")
    return dict(out, level="ok", code="in_window")


# ------------------------------------------------------------------ мороз у моделі рослини
def frost_damage(tmin: float, crop_id: str) -> float:
    """Частка пошкодження листя за добу з мінімумом tmin (0 — немає, 1 — загибель надземної частини)."""
    t_dmg, t_kill = info(crop_id)["frost"]
    if tmin >= t_dmg:
        return 0.0
    if tmin <= t_kill:
        return 1.0
    return float((t_dmg - tmin) / max(t_dmg - t_kill, 0.1))


def winter_damage(tmin: float, crop_id: str) -> float:
    """Пошкодження бруньок багаторічної культури зимовим морозом (частка втрати урожаю)."""
    wk = info(crop_id).get("winter_kill")
    if not wk or tmin is None:
        return 0.0
    t_dmg, t_kill = wk
    if tmin >= t_dmg:
        return 0.0
    if tmin <= t_kill:
        return 0.9
    return float(0.9 * (t_dmg - tmin) / max(t_dmg - t_kill, 0.1))
