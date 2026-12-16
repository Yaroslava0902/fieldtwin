"""
Field Shift — physics core (daily, vectorised over many "tracks" = rotation × phase).

The same principles as HydroBrain, at a daily step for 40+ years:
  * FAO-56 Penman-Monteith reference ET (Allen et al., 1998, eq. 6, 7, 11-13, 19, 21-39);
  * Saxton & Rawls (2006) pedotransfer functions (re-used from rotation.soil);
  * FAO-56 single crop coefficient curve and water-stress coefficient Ks (eq. 84);
  * a two-zone soil bucket (root zone + soil below the roots) so deep water left by one crop
    is available to the next one, with roots growing into it (HydroBrain idea, daily step);
  * SCS curve-number runoff with a wetness-dependent CN (re-used from rotation.soil);
  * degree-day snow accumulation/melt;
  * FAO-33 yield response to water (Doorenbos & Kassam, 1979);
  * RUSLE soil loss A = R·K·LS·C·P (R: Renard & Freimund 1994; K: Williams 1995 / EPIC;
    LS: Wischmeier & Smith 1978 / McCool et al. 1989; C: Panagos et al. 2015);
  * ICBM two-pool soil carbon model (Andrén & Kätterer, 1997);
  * Theil-Sen slope + Mann-Kendall test for 40-year trends.

Everything that is our own assumption is listed in HEURISTICS below and shown in the UI.
"""

from __future__ import annotations

# --------------------------------------------------------------------------------------------
# Model parameter registry.
#
# Every number that is not a crop property lives here, with:
#   kind  LITERATURE — copied from a named table / paper,
#         DERIVED    — computed from literature values by a documented rule,
#         HEURISTIC  — team assumption, editable in Expert mode;
#   source, unit, allowed range [min, max] for Expert mode, group and short uk/en descriptions.
# H(key) reads the value; per-request overrides (Expert mode) are applied with param_overrides().
# --------------------------------------------------------------------------------------------
import contextlib
import contextvars
import math
from dataclasses import dataclass, field

import numpy as np
from scipy import stats

from rotation.soil import cn_base, cn_effective, hydrologic_group, runoff_cn, saxton_rawls

FAO56 = "FAO-56 (Allen et al., 1998)"
SWAT = "SWAT Theoretical Documentation 2009 (Neitsch et al., 2011), snow parameters SFTMP/SMTMP/SMFMX"


def _p(value, kind, source, unit, lo, hi, group, uk, en):
    return dict(value=value, kind=kind, source=source, unit=unit, min=lo, max=hi, group=group, uk=uk, en=en)


PARAMS = {
    # ---------------------------------------------------------------- snow & water
    "snow_threshold_c": _p(
        1.0,
        "LITERATURE",
        SWAT + ": SFTMP default 1.0 °C (range −5…5)",
        "°C",
        -5,
        5,
        "water",
        "Температура, нижче якої опади йдуть снігом",
        "Air temperature below which precipitation falls as snow",
    ),
    "snow_melt_base_c": _p(
        0.5,
        "LITERATURE",
        SWAT + ": SMTMP default 0.5 °C",
        "°C",
        -5,
        5,
        "water",
        "Температура початку танення снігу",
        "Snow-melt base temperature",
    ),
    "snow_ddf_mm_per_c": _p(
        4.5,
        "LITERATURE",
        SWAT + ": SMFMX default 4.5; rural 1.4–6.9 mm/°C/day",
        "мм/°C/добу",
        1.4,
        6.9,
        "water",
        "Швидкість танення снігу на 1 °C",
        "Degree-day snow-melt factor",
    ),
    "snow_cover_swe_mm": _p(
        5.0,
        "HEURISTIC",
        "Snow water equivalent above which the ground counts as snow-covered (no ET)",
        "мм",
        1,
        30,
        "water",
        "Снігова вода, з якої поле вважається під снігом",
        "SWE that counts as snow cover",
    ),
    "kc_bare": _p(
        0.35,
        "HEURISTIC",
        FAO56 + " Fig. 29: Kc of bare soil 0.2–0.6 depending on wetting interval; mid value",
        "–",
        0.1,
        0.7,
        "water",
        "Коефіцієнт випаровування голого ґрунту між культурами",
        "Bare-soil evaporation coefficient between crops",
    ),
    "zr_bare_m": _p(
        0.15,
        "LITERATURE",
        FAO56 + " eq. 73: evaporating layer Ze = 0.10–0.15 m",
        "м",
        0.1,
        0.25,
        "water",
        "Товщина шару, що висихає від випаровування",
        "Depth of the evaporating surface layer",
    ),
    "zr_initial_m": _p(
        0.30,
        "HEURISTIC",
        "Same as " + FAO56 + " Example 38 (Zr = 0.3 m on day 1); roots grow linearly to the maximum",
        "м",
        0.1,
        0.5,
        "water",
        "Глибина коріння при сівбі",
        "Root depth at sowing",
    ),
    "p_bare": _p(
        0.30,
        "HEURISTIC",
        "Depletion fraction for the bare evaporating layer",
        "–",
        0.1,
        0.6,
        "water",
        "Частка вологи голого шару без «стресу»",
        "Depletion fraction of the bare layer",
    ),
    "profile_depth_m": _p(
        1.5,
        "HEURISTIC",
        "Soil profile depth when the soil source gives none",
        "м",
        0.5,
        3.0,
        "water",
        "Глибина профілю ґрунту за замовчуванням",
        "Default soil profile depth",
    ),
    "start_fill": _p(
        0.8,
        "HEURISTIC",
        "Initial soil water as a share of TAW (spin-up year is discarded)",
        "–",
        0.2,
        1.0,
        "water",
        "Початкове заповнення ґрунту вологою",
        "Initial soil water fill",
    ),
    # ---------------------------------------------------------------- irrigation & mulch
    "eff_surface": _p(
        0.60,
        "LITERATURE",
        "FAO Irrigation Water Management Training Manual 3 (Brouwer & Heibloem, 1986), Annex I, Table 8",
        "–",
        0.4,
        0.8,
        "irrigation",
        "ККД поверхневого поливу / шлангом",
        "Field application efficiency, surface / hose",
    ),
    "eff_sprinkler": _p(
        0.75,
        "LITERATURE",
        "FAO Training Manual 3 (Brouwer & Heibloem, 1986), Annex I, Table 8",
        "–",
        0.6,
        0.9,
        "irrigation",
        "ККД дощування",
        "Field application efficiency, sprinkler",
    ),
    "eff_drip": _p(
        0.90,
        "LITERATURE",
        "FAO Training Manual 3 (Brouwer & Heibloem, 1986), Annex I, Table 8",
        "–",
        0.75,
        0.98,
        "irrigation",
        "ККД крапельного поливу",
        "Field application efficiency, drip",
    ),
    "irrigation_cost_uah_mm": _p(
        30.0,
        "HEURISTIC",
        "Cost of 1 mm on 1 ha (10 m³ ≈ 3 UAH/m³), team estimate",
        "грн/мм/га",
        0,
        200,
        "irrigation",
        "Вартість поливу",
        "Irrigation cost",
    ),
    "mulch_cover_frac": _p(
        0.5,
        "HEURISTIC",
        "Share of soil surface covered by organic mulch (as in the " + FAO56 + " Ch. 10 example)",
        "–",
        0.1,
        1.0,
        "irrigation",
        "Частка поверхні під органічною мульчею",
        "Soil share under organic mulch",
    ),
    "mulch_evap_per_10pct": _p(
        0.05,
        "LITERATURE",
        FAO56 + " Ch. 10: organic mulch cuts soil evaporation ~5 % per 10 % of surface covered",
        "–",
        0.02,
        0.08,
        "irrigation",
        "Зменшення випаровування на кожні 10 % мульчі",
        "Evaporation cut per 10 % mulch cover",
    ),
    "plastic_kc_reduction": _p(
        0.20,
        "LITERATURE",
        FAO56 + " Ch. 10: Kc mid/end of vegetables −10…30 % under plastic mulch",
        "–",
        0.1,
        0.3,
        "irrigation",
        "Зменшення Kc під плівковою мульчею",
        "Kc reduction under plastic mulch",
    ),
    "plastic_kc_ini": _p(
        0.10,
        "LITERATURE",
        FAO56 + " Ch. 10: Kc ini under continuous plastic mulch ≈ 0.10",
        "–",
        0.05,
        0.4,
        "irrigation",
        "Kc ini під плівкою",
        "Kc ini under plastic",
    ),
    # ---------------------------------------------------------------- crop calendar & yield
    "sowing_gap_days": _p(
        7,
        "HEURISTIC",
        "Minimum days between harvest and the next sowing (field work)",
        "днів",
        1,
        30,
        "yield",
        "Мінімум днів між збиранням і наступною сівбою",
        "Minimum days between harvest and next sowing",
    ),
    "late_days": _p(
        14,
        "HEURISTIC",
        "Sowing delayed more than this counts as late",
        "днів",
        3,
        45,
        "yield",
        "Запізнення сівби, яке вважається пізнім",
        "Delay that counts as late sowing",
    ),
    "late_sowing_factor": _p(
        0.9,
        "HEURISTIC",
        "Yield factor when sowing is late",
        "–",
        0.5,
        1.0,
        "yield",
        "Множник урожаю при пізній сівбі",
        "Yield factor for late sowing",
    ),
    "heat_loss_per_day": _p(
        0.02,
        "HEURISTIC",
        "Relative yield loss per mid-season day above the crop heat threshold",
        "1/день",
        0,
        0.1,
        "yield",
        "Втрата врожаю за кожен спекотний день",
        "Yield loss per hot mid-season day",
    ),
    "heat_floor": _p(
        0.5,
        "HEURISTIC",
        "Minimum heat-penalty factor",
        "–",
        0.1,
        1.0,
        "yield",
        "Найменший множник за спеку",
        "Minimum heat factor",
    ),
    "spring_frost_factor": _p(
        0.85,
        "HEURISTIC",
        "Yield factor if a damaging frost hits early in the season",
        "–",
        0.3,
        1.0,
        "yield",
        "Множник урожаю після весняного заморозку",
        "Yield factor after a spring frost",
    ),
    "frost_window_start": _p(
        7,
        "HEURISTIC",
        "Frost check starts this many days after sowing (emergence)",
        "днів",
        0,
        30,
        "yield",
        "Початок перевірки заморозку після сівби",
        "Frost check start after sowing",
    ),
    "frost_window_end": _p(
        45,
        "HEURISTIC",
        "Frost check ends this many days after sowing",
        "днів",
        15,
        90,
        "yield",
        "Кінець перевірки заморозку",
        "Frost check end after sowing",
    ),
    "winterkill_factor": _p(
        0.5,
        "HEURISTIC",
        "Yield factor if winter Tmin falls below the kill threshold without snow",
        "–",
        0.1,
        1.0,
        "yield",
        "Множник урожаю після вимерзання",
        "Yield factor after winter-kill",
    ),
    "snow_protect_mm": _p(
        20.0,
        "HEURISTIC",
        "SWE that insulates winter crops (≈10 cm of snow at density 0.2)",
        "мм",
        5,
        60,
        "yield",
        "Снігова вода, що захищає озимі",
        "SWE that protects winter crops",
    ),
    "establish_days": _p(
        30,
        "HEURISTIC",
        "Days after sowing before a winter / cover crop counts as established",
        "днів",
        10,
        60,
        "yield",
        "Днів до укорінення озимих і покривних",
        "Days to establishment",
    ),
    "ry_floor": _p(
        0.05,
        "HEURISTIC",
        "Minimum relative yield (numerical floor)",
        "–",
        0.0,
        0.3,
        "yield",
        "Найменший відносний урожай",
        "Minimum relative yield",
    ),
    # ---------------------------------------------------------------- cover & erosion
    "establish_cover_floor": _p(
        0.30,
        "HEURISTIC",
        "Ground cover of an established winter crop / cover crop over winter",
        "–",
        0.1,
        0.8,
        "erosion",
        "Покриття поля озимими взимку",
        "Winter ground cover of an established crop",
    ),
    "mulch_cover": _p(
        0.40,
        "HEURISTIC",
        "Ground cover left by a frost-killed cover crop",
        "–",
        0.1,
        0.9,
        "erosion",
        "Покриття мульчею вимерзлої покривної",
        "Cover left by a frost-killed cover crop",
    ),
    "bare_cover_threshold": _p(
        0.30,
        "LITERATURE",
        "CTIC definition: ≥30 % residue/plant cover = protected (conservation) surface",
        "–",
        0.1,
        0.6,
        "erosion",
        "Поріг «голого» ґрунту",
        "Bare-soil threshold",
    ),
    "slope_length_m": _p(
        100.0,
        "HEURISTIC",
        "RUSLE slope length when the farmer gives none",
        "м",
        10,
        1000,
        "erosion",
        "Довжина схилу за замовчуванням",
        "Default slope length",
    ),
    "cover_min_days": _p(
        45,
        "HEURISTIC",
        "Minimum gap between crops worth a cover crop",
        "днів",
        20,
        120,
        "erosion",
        "Мінімальне вікно для покривної культури",
        "Minimum gap for a cover crop",
    ),
    "cover_gap_days": _p(
        3,
        "HEURISTIC",
        "Days from harvest to sowing a cover crop",
        "днів",
        0,
        20,
        "erosion",
        "Днів від збирання до сівби покривної",
        "Days from harvest to cover sowing",
    ),
    "cover_full_days": _p(
        60,
        "HEURISTIC",
        "Cover-crop days at which biomass reaches its reference value",
        "днів",
        20,
        150,
        "erosion",
        "Днів до повної біомаси покривної",
        "Days to full cover-crop biomass",
    ),
    "cover_cost_uah_ha": _p(
        3000.0,
        "HEURISTIC",
        "Seed + sowing + termination of a cover crop (team estimate)",
        "грн/га",
        0,
        20000,
        "erosion",
        "Вартість покривної культури",
        "Cover-crop cost",
    ),
    # ---------------------------------------------------------------- carbon & nitrogen
    "icbm_q10": _p(
        2.0,
        "HEURISTIC",
        "Temperature response of decomposition; Q10≈2 is the conventional default (range 1.5–3)",
        "–",
        1.3,
        3.5,
        "carbon",
        "Чутливість розкладу до температури (Q10)",
        "Decomposition Q10",
    ),
    "icbm_tref_c": _p(
        5.5,
        "LITERATURE",
        "Mean annual temperature of the ICBM calibration site, Ultuna (Andrén & Kätterer, 1997)",
        "°C",
        0,
        15,
        "carbon",
        "Температура ділянки калібрування ICBM",
        "ICBM calibration-site temperature",
    ),
    "soc_depth_cm": _p(
        30.0,
        "LITERATURE",
        "IPCC 2006 Vol. 4 Ch. 2: default 0–30 cm depth for soil carbon stocks",
        "см",
        10,
        100,
        "carbon",
        "Глибина шару для запасу вуглецю",
        "Soil carbon stock depth",
    ),
    "icbm_h_manure": _p(
        0.31,
        "LITERATURE",
        "Andrén & Kätterer, 1997 (ICBM): humification coefficient of farmyard manure (crop residues 0.125)",
        "–",
        0.1,
        0.6,
        "carbon",
        "Гуміфікація гною (частка, що стає гумусом)",
        "Humification of farmyard manure",
    ),
    "manure_c_kg_per_t": _p(
        85.0,
        "HEURISTIC",
        "Carbon in 1 t of fresh farmyard manure / compost (≈25 % DM × 35 % C); typical 50-150",
        "кг C/т",
        30,
        200,
        "carbon",
        "Вуглець у тонні гною / компосту",
        "Carbon per t of manure / compost",
    ),
    "manure_n_kg_per_t": _p(
        5.0,
        "HEURISTIC",
        "Total N in 1 t of fresh farmyard manure / compost; typical 3-7",
        "кг N/т",
        1,
        12,
        "carbon",
        "Азот у тонні гною / компосту",
        "Nitrogen per t of manure / compost",
    ),
    "stubble_fraction": _p(
        0.2,
        "HEURISTIC",
        "Share of above-ground residue left as stubble/chaff when straw is baled",
        "–",
        0,
        0.6,
        "carbon",
        "Частка решток, що лишається при вивезенні соломи",
        "Residue share left when straw is removed",
    ),
    "n_deposition_kg_ha": _p(
        15.0,
        "LITERATURE",
        "Total N deposition 17–22 kg N/ha/yr in the Dniester basin, 2021 (EMEP-based study; −35 % in 2022); "
        "rounded for Ukrainian cropland",
        "кг N/га/рік",
        5,
        30,
        "carbon",
        "Азот з атмосфери (опади, пил)",
        "Atmospheric N deposition",
    ),
    "legume_n_fix_kg_per_t": _p(
        35.0,
        "LITERATURE",
        "Peoples et al., 2009, Symbiosis 48:1–17: 30–40 kg N fixed (whole plant) per t of legume shoot dry matter",
        "кг N/т сухої маси",
        20,
        45,
        "carbon",
        "Фіксація азоту бобовими на тонну біомаси",
        "Legume N fixation per t shoot dry matter",
    ),
    # ---------------------------------------------------------------- scoring
    "p50_weight": _p(
        0.6,
        "HEURISTIC",
        "Weight of the typical year in the score (the bad year gets 1 − this)",
        "–",
        0,
        1,
        "scoring",
        "Вага типового року в індексі",
        "Typical-year weight in the score",
    ),
    "archetype_blend": _p(
        0.5,
        "HEURISTIC",
        "Archetype weights are blended with the farmer's own weights by this share",
        "–",
        0,
        1,
        "scoring",
        "Частка ваг фермера в архетипах",
        "Farmer's share in archetype weights",
    ),
    "return_penalty": _p(
        0.05,
        "HEURISTIC",
        "Soft penalty in pre-screening for a crop returning sooner than recommended",
        "–",
        0,
        0.5,
        "scoring",
        "Штраф за занадто частe повернення культури",
        "Penalty for early crop return",
    ),
    "heat_day_c": _p(
        30.0,
        "HEURISTIC",
        "Tmax threshold for the climate-trend 'hot days' indicator (display only)",
        "°C",
        25,
        40,
        "scoring",
        "Поріг «спекотного дня» для графіка трендів",
        "Hot-day threshold for the trend chart",
    ),
    # ---------------------------------------------------------------- reality check (ML correction)
    "mos_prior_level_sd": _p(
        0.25,
        "HEURISTIC",
        "Prior SD of the field-level log yield correction (±25 % before any data)",
        "ln",
        0.05,
        1.0,
        "ml",
        "Апріорна невизначеність рівня врожаю поля",
        "Prior SD of the field yield level",
    ),
    "mos_prior_crop_sd": _p(
        0.20,
        "HEURISTIC",
        "Prior SD of an extra crop-specific level correction",
        "ln",
        0.02,
        1.0,
        "ml",
        "Апріорна невизначеність рівня окремої культури",
        "Prior SD of a crop-specific level",
    ),
    "mos_prior_slope_sd": _p(
        0.50,
        "HEURISTIC",
        "Prior SD of corrections to the sensitivity to drought, heat, frost and late sowing",
        "ln",
        0.05,
        2.0,
        "ml",
        "Апріорна невизначеність чутливості до стресів",
        "Prior SD of stress-sensitivity corrections",
    ),
    "mos_noise_sd": _p(
        0.15,
        "HEURISTIC",
        "Expected year-to-year scatter of real yields around the corrected model (log scale)",
        "ln",
        0.03,
        0.6,
        "ml",
        "Очікуваний розкид фактичних врожаїв",
        "Expected yield scatter",
    ),
}
# Values the registry was loaded with (Expert-mode "reset").
DEFAULTS = {k: v["value"] for k, v in PARAMS.items()}
_OVERRIDES: contextvars.ContextVar = contextvars.ContextVar("agz_param_overrides", default=None)


def H(key):
    ov = _OVERRIDES.get()
    if ov and key in ov:
        return ov[key]
    return PARAMS[key]["value"]


L = H  # literature constants are read the same way (kept for older imports)


def validate_overrides(overrides: dict | None) -> dict:
    """Keep known keys, clip to the documented range. Unknown keys raise ValueError."""
    out = {}
    for k, v in (overrides or {}).items():
        if k not in PARAMS:
            raise ValueError(f"Unknown model parameter: {k}")
        p = PARAMS[k]
        if v is None:
            continue
        v = float(v)
        if not (p["min"] <= v <= p["max"]):
            raise ValueError(f"{k}={v} is outside the allowed range [{p['min']}, {p['max']}]")
        out[k] = int(round(v)) if isinstance(p["value"], int) and not isinstance(p["value"], bool) else v
    return out


@contextlib.contextmanager
def param_overrides(overrides: dict | None):
    """Apply Expert-mode parameter values for the duration of one request (thread-safe, per context)."""
    token = _OVERRIDES.set(validate_overrides(overrides) or None)
    try:
        yield
    finally:
        _OVERRIDES.reset(token)


def params_table():
    """Registry with the current (possibly overridden) values, for the API / UI."""
    return {k: {**p, "value": H(k), "default": DEFAULTS[k]} for k, p in PARAMS.items()}


# Fixed formula constants (not editable; changing them would change the method itself)
LITERATURE_CONSTANTS = {
    "icbm_k1": (0.8, "Andrén & Kätterer, 1997 (young pool decay, 1/yr)"),
    "icbm_k2": (0.006, "Andrén & Kätterer, 1997 (old pool decay, 1/yr)"),
    "icbm_h": (0.125, "Andrén & Kätterer, 1997 (humification of crop residues)"),
    "c_tillage": ({"conventional": 1.0, "reduced": 0.35, "no_till": 0.25}, "Panagos et al., 2015, eq. 4"),
    "c_residues": (0.88, "Panagos et al., 2015, eq. 5 (residues left on surface)"),
    "c_cover": (0.80, "Panagos et al., 2015, eq. 6 (winter/spring cover crop)"),
}


def C(key):
    return LITERATURE_CONSTANTS[key][0]


# Backwards-compatible view: {key: (value, note)} of the HEURISTIC entries.
HEURISTICS = {k: (p["value"], p["source"]) for k, p in PARAMS.items() if p["kind"] == "HEURISTIC"}


DAYS = 365
_MONTH_START = np.cumsum([0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30])


def doy0(month: int, day: int) -> int:
    """0-based day of a non-leap year."""
    return int(_MONTH_START[month - 1] + day - 1)


MONTH_OF_DOY = np.repeat(np.arange(12), [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])


# --------------------------------------------------------------------------------------------
# FAO-56 reference evapotranspiration, vectorised
# --------------------------------------------------------------------------------------------
def sat_vp(t):
    return 0.6108 * np.exp(17.27 * t / (t + 237.3))  # eq. 11


def eto_fao56(tmax, tmin, rs_mj, rh_mean, u2, lat_deg, doy1, z_m, ea=None):
    """Daily ETo, mm/day (FAO-56 eq. 6). doy1 = 1..365. Arrays broadcast."""
    tmean = (tmax + tmin) / 2.0
    p = 101.3 * ((293.0 - 0.0065 * z_m) / 293.0) ** 5.26  # eq. 7
    gamma = 0.665e-3 * p  # eq. 8
    es = (sat_vp(tmax) + sat_vp(tmin)) / 2.0  # eq. 12
    if ea is None:
        ea = rh_mean / 100.0 * es  # eq. 19
    delta = 4098.0 * sat_vp(tmean) / (tmean + 237.3) ** 2  # eq. 13
    phi = math.radians(lat_deg)
    dr = 1 + 0.033 * np.cos(2 * np.pi / 365 * doy1)  # eq. 23
    dec = 0.409 * np.sin(2 * np.pi / 365 * doy1 - 1.39)  # eq. 24
    ws = np.arccos(np.clip(-np.tan(phi) * np.tan(dec), -1, 1))  # eq. 25
    ra = 24 * 60 / np.pi * 0.0820 * dr * (ws * np.sin(phi) * np.sin(dec) + np.cos(phi) * np.cos(dec) * np.sin(ws))  # eq. 21
    rso = (0.75 + 2e-5 * z_m) * ra  # eq. 37
    rns = 0.77 * rs_mj  # eq. 38, albedo 0.23
    ratio = np.clip(np.where(rso > 0, rs_mj / np.maximum(rso, 1e-6), 0.5), 0.25, 1.0)
    rnl = (
        4.903e-9
        * (((tmax + 273.16) ** 4 + (tmin + 273.16) ** 4) / 2)
        * (0.34 - 0.14 * np.sqrt(np.maximum(ea, 0)))
        * (1.35 * ratio - 0.35)
    )  # eq. 39
    rn = rns - rnl
    num = 0.408 * delta * rn + gamma * 900.0 / (tmean + 273.0) * u2 * (es - ea)
    den = delta + gamma * (1 + 0.34 * u2)
    return np.maximum(0.0, num / den)


# --------------------------------------------------------------------------------------------
# Climate container
# --------------------------------------------------------------------------------------------
@dataclass
class Climate:
    years: np.ndarray  # (Y,)
    tmax: np.ndarray  # (Y, 365)
    tmin: np.ndarray
    precip: np.ndarray
    rs: np.ndarray  # MJ m-2 d-1
    rh: np.ndarray
    u2: np.ndarray
    eto: np.ndarray
    lat: float
    elevation_m: float
    precip_scale: float = 1.0
    temp_delta: float = 0.0
    source: str = "NASA POWER"
    filled_fraction: float = 0.0

    @property
    def tmean(self):
        return (self.tmax + self.tmin) / 2.0

    def flat(self, name):
        return getattr(self, name).reshape(-1)

    def with_scenario(self, precip_delta_pct=0.0, temp_delta_c=0.0) -> Climate:
        tmax = self.tmax + temp_delta_c
        tmin = self.tmin + temp_delta_c
        precip = self.precip * (1.0 + precip_delta_pct / 100.0)
        doy1 = np.arange(1, DAYS + 1)[None, :]
        # relative humidity is kept constant (common assumption), so ea rises with T
        eto = eto_fao56(tmax, tmin, self.rs, self.rh, self.u2, self.lat, doy1, self.elevation_m)
        return Climate(
            self.years,
            tmax,
            tmin,
            precip,
            self.rs,
            self.rh,
            self.u2,
            eto,
            self.lat,
            self.elevation_m,
            1.0 + precip_delta_pct / 100.0,
            temp_delta_c,
            self.source,
            self.filled_fraction,
        )


def _fill_nan(a2d):
    """Fill NaNs with the day-of-year climatology (then 0) — returns array and filled count."""
    a = a2d.copy()
    bad = ~np.isfinite(a)
    if bad.any():
        clim = np.nanmean(a, axis=0)
        clim = np.where(np.isfinite(clim), clim, 0.0)
        a[bad] = np.broadcast_to(clim, a.shape)[bad]
    return a, int(bad.sum())


def climate_from_power(power: dict, lat: float, elevation_m: float | None = None, min_valid_fraction=0.95) -> Climate:
    """
    Turns a NASA POWER daily dict (from DataSources.nasa_power_series) into complete 365-day years.
    Feb 29 is dropped; years with < 95 % valid days are dropped; remaining gaps are filled with
    the day-of-year climatology (the fraction is reported).
    """
    dates = power["dates"]
    keep = [i for i, d in enumerate(dates) if not (d.month == 2 and d.day == 29)]
    yrs = np.array([dates[i].year for i in keep])
    names = {"tmax": "T2M_MAX", "tmin": "T2M_MIN", "precip": "PRECTOTCORR", "rs": "ALLSKY_SFC_SW_DWN", "rh": "RH2M", "u2": "WS2M"}
    arr = {k: np.asarray(power[v], dtype=float)[keep] for k, v in names.items()}
    units = (power.get("units") or {}).get("ALLSKY_SFC_SW_DWN", "MJ/m^2/day")
    if "kW" in units or "kw" in units:
        arr["rs"] = arr["rs"] * 3.6  # kWh m-2 d-1 → MJ m-2 d-1
    good_years = []
    for y in np.unique(yrs):
        m = yrs == y
        if m.sum() != DAYS:
            continue
        valid = np.mean([np.isfinite(arr[k][m]).mean() for k in arr])
        if valid >= min_valid_fraction:
            good_years.append(y)
    if len(good_years) < 10:
        raise ValueError(f"Too few complete years in the climate record ({len(good_years)}); need ≥ 10")
    good_years = np.array(good_years)
    sel = np.isin(yrs, good_years)
    shaped = {}
    filled = 0
    for k, a in arr.items():
        a2, n = _fill_nan(a[sel].reshape(len(good_years), DAYS))
        shaped[k] = a2
        filled += n
    shaped["precip"] = np.maximum(shaped["precip"], 0.0)
    shaped["rh"] = np.clip(shaped["rh"], 5, 100)
    shaped["u2"] = np.clip(shaped["u2"], 0.3, 15)
    z = elevation_m if elevation_m is not None else (power.get("elevation_m") or 150.0)
    doy1 = np.arange(1, DAYS + 1)[None, :]
    eto = eto_fao56(shaped["tmax"], shaped["tmin"], shaped["rs"], shaped["rh"], shaped["u2"], lat, doy1, z)
    total = sum(v.size for v in shaped.values() if v is not None)
    return Climate(
        good_years,
        shaped["tmax"],
        shaped["tmin"],
        shaped["precip"],
        shaped["rs"],
        shaped["rh"],
        shaped["u2"],
        eto,
        lat,
        float(z),
        filled_fraction=filled / max(total, 1),
        source=power.get("source", "NASA POWER"),
    )


# --------------------------------------------------------------------------------------------
# Soil
# --------------------------------------------------------------------------------------------
@dataclass
class Soil:
    sand: float
    clay: float
    om: float  # organic matter, %
    bd: float = 1.3
    depth_m: float = 1.5
    source: str = "manual"
    theta_fc: float = 0.0
    theta_wp: float = 0.0
    ksat_mm_h: float = 0.0
    note: str = ""
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        if not self.theta_fc:
            sr = saxton_rawls(self.sand, self.clay, self.om, bd=self.bd)
            self.theta_fc, self.theta_wp, self.ksat_mm_h = sr["theta_fc"], sr["theta_wp"], sr["ksat_mm_h"]
        elif not self.ksat_mm_h:
            self.ksat_mm_h = saxton_rawls(self.sand, self.clay, self.om, bd=self.bd)["ksat_mm_h"]

    @property
    def silt(self):
        return max(0.0, 100.0 - self.sand - self.clay)

    @property
    def awc_mm_per_m(self):
        return max(20.0, (self.theta_fc - self.theta_wp) * 1000.0)

    @property
    def soc_pct(self):
        return self.om / 1.724  # van Bemmelen factor

    @property
    def soc_stock_t_ha(self):
        return self.soc_pct * self.bd * H("soc_depth_cm")  # % × g/cm³ × cm = t/ha

    @property
    def hsg(self):
        return hydrologic_group(self.ksat_mm_h, depth_to_restrictive_m=self.depth_m)


def k_factor_williams(sand, silt, clay, oc_pct):
    """
    RUSLE soil erodibility K, t·ha·h / (ha·MJ·mm), EPIC equation (Williams, 1995;
    Sharpley & Williams, 1990). The US-unit result is converted with 0.1317.
    """
    sn1 = 1 - sand / 100.0
    f_csand = 0.2 + 0.3 * math.exp(-0.256 * sand * (1 - silt / 100.0))
    f_clsi = (silt / max(clay + silt, 1e-6)) ** 0.3
    f_orgc = 1 - 0.25 * oc_pct / (oc_pct + math.exp(3.72 - 2.95 * oc_pct))
    f_hisand = 1 - 0.7 * sn1 / (sn1 + math.exp(-5.51 + 22.9 * sn1))
    return f_csand * f_clsi * f_orgc * f_hisand * 0.1317


def ls_factor(slope_pct, slope_length_m):
    """RUSLE LS: Wischmeier & Smith (1978) steepness with the McCool et al. (1989) m-exponent table."""
    theta = math.atan(max(slope_pct, 0.0) / 100.0)
    s = math.sin(theta)
    if slope_pct < 1:
        m = 0.2
    elif slope_pct < 3.5:
        m = 0.3
    elif slope_pct < 4.5:
        m = 0.4
    else:
        m = 0.5
    return (slope_length_m / 22.13) ** m * (65.41 * s * s + 4.56 * s + 0.065)


def r_factor_renard_freimund(p_annual_mm):
    """RUSLE R from annual precipitation, MJ·mm/(ha·h·yr) — Renard & Freimund (1994), eq. 11-12."""
    p = np.asarray(p_annual_mm, dtype=float)
    return np.where(p <= 850.0, 0.0483 * p**1.61, 587.8 - 1.219 * p + 0.004105 * p**2)


# --------------------------------------------------------------------------------------------
# Trends
# --------------------------------------------------------------------------------------------
def theil_sen_mk(years, values):
    """Theil-Sen slope (Sen, 1968) and Mann-Kendall p-value (Kendall's tau vs time)."""
    x = np.asarray(years, dtype=float)
    y = np.asarray(values, dtype=float)
    ok = np.isfinite(y)
    x, y = x[ok], y[ok]
    if len(x) < 8:
        return dict(slope_per_decade=float("nan"), p_value=float("nan"), intercept=float("nan"), n=len(x))
    slope, intercept, lo, hi = stats.theilslopes(y, x)
    tau, p = stats.kendalltau(x, y)
    return dict(
        slope_per_decade=float(slope * 10),
        intercept=float(intercept),
        p_value=float(p),
        tau=float(tau),
        slope_ci_per_decade=[float(lo * 10), float(hi * 10)],
        n=int(len(x)),
    )


def climate_indicators(cl: Climate, gs_months=(3, 8)):
    """Annual indicators for the trend chart (growing season = April..September)."""
    m0, m1 = gs_months
    gs = (m0 <= MONTH_OF_DOY) & (m1 >= MONTH_OF_DOY)
    p_minus_eto = (cl.precip[:, gs] - cl.eto[:, gs]).sum(axis=1)
    tmax_gs = cl.tmax[:, gs].mean(axis=1)
    hot_days = (cl.tmax[:, gs] > H("heat_day_c")).sum(axis=1)
    precip_annual = cl.precip.sum(axis=1)
    # last spring frost (Tmin < 0 before 1 July) and first autumn frost (after 1 July)
    jul1 = doy0(7, 1)
    last_spring, first_autumn = [], []
    for y in range(len(cl.years)):
        sp = np.nonzero(cl.tmin[y, :jul1] < 0)[0]
        au = np.nonzero(cl.tmin[y, jul1:] < 0)[0]
        last_spring.append(sp[-1] + 1 if len(sp) else np.nan)
        first_autumn.append(jul1 + au[0] + 1 if len(au) else np.nan)
    ind = dict(
        years=cl.years.tolist(),
        p_minus_eto_gs=p_minus_eto.tolist(),
        tmax_gs=tmax_gs.tolist(),
        hot_days_gs=hot_days.tolist(),
        precip_annual=precip_annual.tolist(),
        eto_annual=cl.eto.sum(axis=1).tolist(),
        last_spring_frost_doy=last_spring,
        first_autumn_frost_doy=first_autumn,
    )
    trends = {
        k: theil_sen_mk(cl.years, ind[k])
        for k in ("p_minus_eto_gs", "tmax_gs", "hot_days_gs", "precip_annual", "last_spring_frost_doy", "first_autumn_frost_doy")
    }
    return ind, trends


# --------------------------------------------------------------------------------------------
# Crop calendar → per-day arrays for many tracks
# --------------------------------------------------------------------------------------------
def kc_curve(kc_ini, kc_mid, kc_end, stages):
    """FAO-56 piece-wise linear Kc curve (Fig. 25 / eq. 66)."""
    i, d, m, late = [int(s) for s in stages]
    parts = [np.full(i, kc_ini)]
    if d:
        parts.append(np.linspace(kc_ini, kc_mid, d, endpoint=False))
    parts.append(np.full(m, kc_mid))
    if late:
        parts.append(np.linspace(kc_mid, kc_end, late))
    return np.concatenate(parts)


def root_curve(zmax, stages, z0):
    i, d, m, late = [int(s) for s in stages]
    n = i + d + m + late
    z = np.full(n, zmax)
    grow = max(i + d, 1)
    z[:grow] = np.linspace(min(z0, zmax), zmax, grow)
    return z


def cover_fraction(kc, kc_mid, h):
    """Ground cover from Kc, adapted from FAO-56 eq. 76 (Kc used in place of Kcb) — HEURISTIC adaptation."""
    base = np.clip((kc - 0.15) / max(kc_mid + 0.05 - 0.15, 0.1), 0.0, 1.0)
    return base ** (1 + 0.5 * h)


@dataclass
class Season:
    track: int
    crop: str
    harvest_year_idx: int
    sow_t: int
    harv_t: int
    mid_start: int
    mid_end: int
    is_cover: bool
    delay_days: int = 0
    end_t: int = 0  # for covers: termination day


HORTICULTURAL = ("vegetable", "melon")


def mulch_kc_factor(mulch):
    """Organic mulch: soil evaporation −5 % per 10 % of surface covered (FAO-56 Ch. 10) → applied to bare Kc and Kc ini."""
    if mulch == "organic":
        return max(0.0, 1.0 - H("mulch_evap_per_10pct") * 10.0 * H("mulch_cover_frac"))
    return 1.0


def crop_kc(c, mulch="none"):
    """Kc ini / mid / end of a crop after mulch adjustments (FAO-56 Ch. 10)."""
    wp = c["water_phenology"]
    ki, km, ke = wp["kc_ini"], wp["kc_mid"], wp["kc_end"]
    if mulch == "organic":
        ki *= mulch_kc_factor(mulch)
    elif mulch == "plastic" and c.get("category") in HORTICULTURAL:
        ki = min(ki, H("plastic_kc_ini"))
        km *= 1.0 - H("plastic_kc_reduction")
        ke *= 1.0 - H("plastic_kc_reduction")
    return ki, km, ke


def build_calendar(tracks, crops, n_years, soil: Soil, mulch="none"):
    """
    tracks: list of dict(slots=[{'crop': id, 'cover': id|None}, ...], offset=int).
    mulch: none | organic | plastic (management option, FAO-56 Ch. 10).
    Returns per-day arrays (T, N) and the season table.
    """
    T, N = n_years * DAYS, len(tracks)
    kc = np.full((T, N), H("kc_bare") * mulch_kc_factor(mulch))
    gap, est_d = int(H("sowing_gap_days")), int(H("establish_days"))
    zr = np.full((T, N), H("zr_bare_m"))
    pp = np.full((T, N), H("p_bare"))
    fc = np.zeros((T, N))
    main = np.zeros((T, N), dtype=bool)
    sidx = np.full((T, N), -1, dtype=np.int32)
    kill = np.full((T, N), np.nan)
    cn_cls = np.full((T, N), "fallow", dtype=object)
    seasons: list[Season] = []
    zp = max(soil.depth_m, 0.5)

    for n, tr in enumerate(tracks):
        slots, off = tr["slots"], tr["offset"]
        L_ = len(slots)
        prev_harv = -(10**9)
        plan = []
        for y in range(n_years + 1):  # +1 so a winter crop sown in the last year is ignored cleanly
            slot = slots[(y + off) % L_]
            c = crops[slot["crop"]]
            st = c["water_phenology"]["stage_days"]
            total = int(sum(st))
            sd = doy0(c["sowing"]["month"], c["sowing"]["day"])
            sow = (y - 1) * DAYS + sd if c["season_class"] == "winter" else y * DAYS + sd
            delay = 0
            if sow < prev_harv + gap:
                delay = prev_harv + gap - sow
                sow = prev_harv + gap
            harv = sow + total
            plan.append((y, slot, c, sow, harv, delay))
            prev_harv = harv
        for k, (y, slot, c, sow, harv, delay) in enumerate(plan):
            if y >= n_years:
                break
            wp = c["water_phenology"]
            st = wp["stage_days"]
            kcs = kc_curve(*crop_kc(c, mulch), st)
            zrs = np.minimum(root_curve(wp["root_depth_m"], st, H("zr_initial_m")), zp)
            fcs = cover_fraction(kcs, wp["kc_mid"], wp["height_m"])
            if c["season_class"] == "winter":
                est = np.arange(len(fcs)) >= est_d
                fcs = np.where(est, np.maximum(fcs, H("establish_cover_floor")), fcs)
            a, b = max(sow, 0), min(harv, T)
            if b > a:
                o = a - sow
                kc[a:b, n] = kcs[o : o + b - a]
                zr[a:b, n] = zrs[o : o + b - a]
                pp[a:b, n] = wp["depletion_p"]
                fc[a:b, n] = fcs[o : o + b - a]
                main[a:b, n] = True
                cn_cls[a:b, n] = c["erosion_cover"]["cn_cover"]
                sidx[a:b, n] = len(seasons)
            mid0 = sow + st[0] + st[1]
            seasons.append(Season(n, c["crop_id"], y, sow, harv, mid0, mid0 + st[2], False, delay, harv))
            # ---- cover crop in the gap after this crop
            cov_id = slot.get("cover")
            if cov_id and k + 1 < len(plan):
                cc = crops[cov_id]
                nxt_sow = plan[k + 1][3]
                ci = cc["cover"]
                cs = harv + int(H("cover_gap_days"))
                latest = (harv // DAYS) * DAYS + doy0(*ci["latest_sowing"])
                end = nxt_sow - int(ci["terminate_days_before_sowing"])
                if end - cs >= H("cover_min_days") and cs <= latest and cs < T:
                    wpc = cc["water_phenology"]
                    stc = wpc["stage_days"]
                    n_days = end - cs
                    kcc = kc_curve(wpc["kc_ini"], wpc["kc_mid"], wpc["kc_end"], stc)
                    kcc = np.concatenate([kcc, np.full(max(0, n_days - len(kcc)), wpc["kc_end"])])[:n_days]
                    zrc = np.minimum(root_curve(wpc["root_depth_m"], stc, H("zr_initial_m")), zp)
                    zrc = np.concatenate([zrc, np.full(max(0, n_days - len(zrc)), zrc[-1])])[:n_days]
                    fcc = cover_fraction(kcc, wpc["kc_mid"], wpc["height_m"])
                    fcc = np.where(np.arange(n_days) >= est_d, np.maximum(fcc, H("establish_cover_floor")), fcc)
                    a, b = cs, min(end, T)
                    kc[a:b, n] = kcc[: b - a]
                    zr[a:b, n] = zrc[: b - a]
                    pp[a:b, n] = wpc["depletion_p"]
                    fc[a:b, n] = fcc[: b - a]
                    cn_cls[a:b, n] = cc["erosion_cover"]["cn_cover"]
                    sidx[a:b, n] = len(seasons)
                    if cc["season_class"] == "cover_frostkilled":
                        kill[a:b, n] = ci["frost_kill_c"]
                    seasons.append(Season(n, cov_id, y, cs, end, cs, end, True, 0, end))
    return dict(kc=kc, zr=zr, p=pp, fc=fc, main=main, sidx=sidx, kill=kill, cn_cls=cn_cls), seasons


# --------------------------------------------------------------------------------------------
# Snow (weather only — shared by all tracks)
# --------------------------------------------------------------------------------------------
def snow_model(cl: Climate):
    tm = cl.tmean.reshape(-1)
    pr = cl.precip.reshape(-1)
    swe = np.zeros_like(pr)
    water_in = np.zeros_like(pr)
    s = 0.0
    thr, base, ddf = H("snow_threshold_c"), H("snow_melt_base_c"), H("snow_ddf_mm_per_c")
    for t in range(len(pr)):
        rain = 0.0
        if tm[t] < thr:
            s += pr[t]  # snowfall (SWAT: SFTMP)
        else:
            rain = pr[t]
        melt = min(s, ddf * (tm[t] - base)) if tm[t] > base else 0.0  # degree-day melt (SWAT: SMTMP, SMFMX)
        s -= melt
        water_in[t] = rain + melt
        swe[t] = s
    return water_in, swe


# --------------------------------------------------------------------------------------------
# Daily two-zone water balance for all tracks at once
# --------------------------------------------------------------------------------------------
IRR_EFF_KEY = {"surface": "eff_surface", "sprinkler": "eff_sprinkler", "drip": "eff_drip"}


def run_water_balance(
    cal, seasons, cl: Climate, soil: Soil, irrigation="rainfed", quota_mm=0.0, slope_pct=1.0, method="sprinkler"
):
    """
    Daily two-zone bucket. Irrigation refills the root zone to field capacity when it falls below RAW
    (main crops only). The quota and the reported irrigation are GROSS water (what the farmer pumps);
    only gross × efficiency reaches the roots (FAO field application efficiency).
    """
    kc, zr, pp, main, sidx = cal["kc"], cal["zr"], cal["p"], cal["main"], cal["sidx"]
    T, N = kc.shape
    eto = cl.eto.reshape(-1)
    tmin = cl.tmin.reshape(-1)
    water_in, swe = snow_model(cl)
    snow_cover = swe > H("snow_cover_swe_mm")
    awc = soil.awc_mm_per_m
    zp = max(soil.depth_m, 0.5)
    # SCS curve numbers per cover class (slope-adjusted), then a (T, N) array
    hsg = soil.hsg
    from rotation.soil import cn_slope_adjust

    cn_map = {cls: cn_slope_adjust(cn_base(cls, hsg), slope_pct / 100.0) for cls in set(cal["cn_cls"].reshape(-1).tolist())}
    cn2 = np.vectorize(cn_map.get)(cal["cn_cls"]).astype(float)

    z = zr[0].copy()
    s_r = awc * z * H("start_fill")  # spin-up year is discarded
    s_b = awc * (zp - z) * H("start_fill")
    killed = np.zeros(N, dtype=bool)
    prev_s = np.full(N, -2, dtype=np.int32)
    kc_bare, zr_bare, p_bare = H("kc_bare"), H("zr_bare_m"), H("p_bare")
    irr_on = irrigation != "rainfed"
    eff = H(IRR_EFF_KEY.get(method, "eff_sprinkler"))
    quota = np.inf if irrigation == "full" else float(quota_mm)
    quota_left = np.full(N, quota)

    ks_out = np.full((T, N), np.nan, dtype=np.float32)
    fc_out = cal["fc"].astype(np.float32).copy()
    nseas = len(seasons)
    etc_s = np.zeros(nseas)
    eta_s = np.zeros(nseas)
    irr_s = np.zeros(nseas)
    perc_y = np.zeros((T // DAYS, N))
    runoff_y = np.zeros((T // DAYS, N))
    kill_thr = cal["kill"]
    w0 = np.zeros(T, dtype=np.float32)  # profile wetness of track 0

    for t in range(T):
        if t % DAYS == 0:
            quota_left[:] = quota
        si = sidx[t]
        new = si != prev_s
        killed[new] = False
        prev_s = si
        kt = kill_thr[t]
        hit = np.isfinite(kt) & (tmin[t] < kt)
        killed |= hit
        kc_t = np.where(killed, kc_bare, kc[t])
        z_new = np.where(killed, zr_bare, zr[t])
        p_t = np.where(killed, p_bare, pp[t])
        # roots move: water follows the boundary between the zones
        dz = z_new - z
        grow = dz > 0
        conc_b = s_b / np.maximum(zp - z, 1e-6)
        conc_r = s_r / np.maximum(z, 1e-6)
        move = np.where(grow, conc_b * dz, conc_r * dz)  # dz<0 → negative move
        s_r = s_r + move
        s_b = s_b - move
        z = z_new
        taw_r = awc * z
        taw_b = awc * np.maximum(zp - z, 0.0)
        # infiltration with curve-number runoff
        w = water_in[t]
        if w > 0:
            cn = cn_effective(cn2[t], s_r / np.maximum(taw_r, 1e-6))
            q = runoff_cn(w, cn)
        else:
            q = np.zeros(N)
        s_r = s_r + (w - q)
        excess = np.maximum(s_r - taw_r, 0.0)
        s_r -= excess
        s_b += excess
        perc = np.maximum(s_b - taw_b, 0.0)
        s_b -= perc
        yi = t // DAYS
        perc_y[yi] += perc
        runoff_y[yi] += q
        # evapotranspiration
        etc = kc_t * eto[t] * (0.0 if snow_cover[t] else 1.0)
        ks = np.clip(s_r / np.maximum((1.0 - p_t) * taw_r, 1e-6), 0.0, 1.0)
        eta = np.minimum(ks * etc, s_r)
        s_r -= eta
        # irrigation (main crops only): refill the root zone when it falls below RAW
        irr = np.zeros(N)
        if irr_on:
            need = main[t] & (s_r < (1.0 - p_t) * taw_r)
            if need.any():
                net = np.where(need, np.minimum(taw_r - s_r, quota_left * eff), 0.0)
                s_r += net
                irr = net / eff  # gross water taken from the source
                quota_left -= irr
        m = main[t]
        w0[t] = (s_r[0] + s_b[0]) / (awc * zp)
        ks_out[t] = np.where(m, ks, np.nan)
        fc_out[t] = np.where(killed, H("mulch_cover"), fc_out[t])
        ok = si >= 0
        if ok.any():
            idx = si[ok]
            np.add.at(etc_s, idx, etc[ok])
            np.add.at(eta_s, idx, eta[ok])
            np.add.at(irr_s, idx, irr[ok])
    return dict(etc=etc_s, eta=eta_s, irr=irr_s, ks=ks_out, fc=fc_out, swe=swe, perc_y=perc_y, runoff_y=runoff_y, w0=w0)


# --------------------------------------------------------------------------------------------
# Season outcomes: FAO-33 yield, heat / frost penalties
# --------------------------------------------------------------------------------------------
def season_outcomes(seasons, wb, cl: Climate, crops):
    """Per-season yield factors. Also returns the stress features used by the reality check (ML)."""
    late_d, est_d = H("late_days"), int(H("establish_days"))
    fw0, fw1 = int(H("frost_window_start")), int(H("frost_window_end"))
    tmax = cl.tmax.reshape(-1)
    tmin = cl.tmin.reshape(-1)
    swe = wb["swe"]
    T = len(tmax)
    out = []
    for k, s in enumerate(seasons):
        c = crops[s.crop]
        if s.is_cover:
            dur = max(0, min(s.end_t, T) - s.sow_t)
            out.append(
                dict(
                    ry=float("nan"),
                    deficit=0.0,
                    irr=0.0,
                    heat_days=0,
                    frost=False,
                    winterkill=False,
                    late=False,
                    cover_days=dur,
                    etc=wb["etc"][k],
                    eta=wb["eta"][k],
                )
            )
            continue
        etc, eta = wb["etc"][k], wb["eta"][k]
        ky = c["water_phenology"]["ky"]
        ry_w = 1.0 - ky * (1.0 - (eta / etc if etc > 0 else 1.0))
        th = c["thermal_thresholds"]
        a, b = max(s.mid_start, 0), min(s.mid_end, T)
        heat = int((tmax[a:b] > th["t_heat_stress_c"]).sum()) if b > a else 0
        phi_h = max(H("heat_floor"), 1.0 - H("heat_loss_per_day") * heat)
        frost = winterkill = False
        if c["season_class"] == "winter":
            a, b = max(s.sow_t + est_d, 0), min(s.harv_t, T)
            if b > a:
                cold = (tmin[a:b] < th["t_frost_damage_c"]) & (swe[a:b] < H("snow_protect_mm"))
                winterkill = bool(cold.any())
        else:
            a, b = max(s.sow_t + fw0, 0), min(s.sow_t + fw1, T)
            if b > a:
                frost = bool((tmin[a:b] < th["t_frost_damage_c"]).any())
        phi_f = (H("winterkill_factor") if winterkill else 1.0) * (H("spring_frost_factor") if frost else 1.0)
        late = s.delay_days > late_d
        ry = max(H("ry_floor"), ry_w) * phi_h * phi_f * (H("late_sowing_factor") if late else 1.0)
        out.append(
            dict(
                ry=float(max(H("ry_floor"), min(1.0, ry))),
                ry_water=float(max(0.0, ry_w)),
                deficit=float(max(etc - eta, 0.0)),
                irr=float(wb["irr"][k]),
                heat_days=heat,
                mid_days=int(max(s.mid_end - s.mid_start, 1)),
                frost=frost,
                winterkill=winterkill,
                late=late,
                etc=float(etc),
                eta=float(eta),
            )
        )
    return out


# --------------------------------------------------------------------------------------------
# Soil carbon — ICBM (Andrén & Kätterer, 1997)
# --------------------------------------------------------------------------------------------
def icbm(c_input_t_ha_yr, soc0_t_ha, r_e, years=10, young0=None, dt=0.05, manure_c=0.0):
    """
    ICBM (Andrén & Kätterer, 1997): young pool Y (fresh residues) → old pool O (humus) with humification h.
    Manure has its own young pool with h_manure (ICBM/2 idea), started at its steady state.
    Returns the change of total soil carbon after `years`, t C/ha.
    """
    k1, k2, h, hm = C("icbm_k1"), C("icbm_k2"), C("icbm_h"), H("icbm_h_manure")
    y = young0 if young0 is not None else c_input_t_ha_yr / (k1 * r_e)
    ym = manure_c / (k1 * r_e)
    o = max(soc0_t_ha - y - ym, 0.0)
    total0 = y + ym + o
    for _ in range(int(years / dt)):
        dy = c_input_t_ha_yr - k1 * r_e * y
        dym = manure_c - k1 * r_e * ym
        do = h * k1 * r_e * y + hm * k1 * r_e * ym - k2 * r_e * o
        y += dy * dt
        ym += dym * dt
        o += do * dt
    return (y + ym + o) - total0


def icbm_re(cl: Climate):
    t_annual = float(((cl.tmax + cl.tmin) / 2).mean())
    return H("icbm_q10") ** ((t_annual - H("icbm_tref_c")) / 10.0), t_annual


def crop_carbon_input(c, ry, residues_retained=True):
    """t C/ha from residues + roots for one harvested season (IPCC 2006 Table 11.2 equations)."""
    cr = c["carbon_residue"]
    econ = c.get("economics") or {}
    y_dm = econ.get("ref_yield_t_ha", 0.0) * ry * cr["dry_matter_fraction"]
    ag = cr["ag_slope"] * y_dm + cr["ag_intercept"] * ry
    bg = (y_dm + ag) * cr["r_bg"]
    ag_left = ag if residues_retained else ag * H("stubble_fraction")  # stubble & chaff stay when straw is baled
    return (ag_left + bg) * cr["carbon_fraction"]


def shoot_dry_matter(c, ry):
    """Above-ground dry matter, t/ha = harvested DM + residue DM (IPCC 2006 Table 11.2 equation)."""
    cr = c["carbon_residue"]
    econ = c.get("economics") or {}
    y_dm = econ.get("ref_yield_t_ha", 0.0) * ry * cr["dry_matter_fraction"]
    return y_dm + cr["ag_slope"] * y_dm + cr["ag_intercept"] * ry


def legume_n_fixation(c, ry):
    """kg N/ha fixed by a legume crop (Peoples et al., 2009: kg N per t shoot DM, whole plant)."""
    if not c.get("is_legume"):
        return 0.0
    return H("legume_n_fix_kg_per_t") * shoot_dry_matter(c, ry)


def cover_biomass(c, days):
    return c["cover"]["biomass_t_dm_ha"] * min(1.0, days / H("cover_full_days"))


def cover_carbon_input(c, days):
    bm = cover_biomass(c, days)
    return bm * (1 + c["carbon_residue"]["r_bg"]) * c["carbon_residue"]["carbon_fraction"]
