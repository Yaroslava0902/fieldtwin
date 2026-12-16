"""
Builds rotation/data/crops_db.json — the crop knowledge base for Field Shift.

Every value is tagged:
  LITERATURE — copied from a named table (checked against the source in Nov 2026);
  HEURISTIC  — our own estimate / regional assumption / analog of another crop.
The tag and the source go into parallel dicts `provenance` and `sources` in each block,
so the API and the UI can show a [LITERATURE] or [HEURISTIC] pill next to every number.

Run:  python -m rotation.data.build_crops_db
"""

from __future__ import annotations

import json
from pathlib import Path

T12 = "FAO-56 (Allen et al., 1998), Table 12"
T12G = "FAO-56 (Allen et al., 1998), Table 12, crop-group Kc ini"
T11 = "FAO-56 (Allen et al., 1998), Table 11"
T22 = "FAO-56 (Allen et al., 1998), Table 22"
KY = "FAO-33 (Doorenbos & Kassam, 1979), seasonal Ky, as tabulated in FAO-66 (Steduto et al., 2012)"
PAN = "Panagos et al., 2015, Land Use Policy 48:38-50, Table 1"
IPCC = "IPCC 2006 Guidelines, Vol. 4, Ch. 11, Table 11.2"
PG = "Porter & Gawith, 1999, Eur. J. Agron. 10:23-36"
CFRAC = "Common default 0.45 g C per g dry matter (e.g. Bolinder et al., 2007)"
DUV = "DüV 2020 (German Fertiliser Ordinance) Annex 7, N content of the harvested product (kg N/dt FM × 10)"
PROT = "Derived: protein of the harvested product (USDA FoodData Central) ÷ 6.25 (Jones factor), per t fresh product"
USDAW = "Derived: 1 − water content of the product (USDA FoodData Central)"
LUO = "Luo 2011, Climatic Change 109:583-598 (review of crop temperature thresholds)"
MSU_TENDER = "Phillips 2014, Michigan State Univ. Extension: light-frost-susceptible crop, damaged at −2.2…0 °C (midpoint used)"
MSU_HARDY = "Phillips 2014, Michigan State Univ. Extension: light-frost-hardy crop, tolerates −2.2…0 °C, damaged below −2.2 °C"
UA_DATE = "Typical sowing / planting date for central Ukraine (team estimate; adjust to your calendar)"
VEG_ECON = (
    "Indicative 2025/26 open-field values (team estimate; Ukrstat oblast averages for open-ground vegetables "
    "are ~19-21 t/ha). Edit in the UI"
)
HI_NOTE = "Residue from an assumed harvest index HI: slope = (1−HI)/HI (team estimate)"
FAM_ROT = (
    "Family-based rotation guidance (Mohler & Johnson 2009, Crop Rotation on Organic Farms); exact interval is a team estimate"
)


def L(v, src):
    return (v, "LITERATURE", src)


def H(v, note):
    return (v, "HEURISTIC", note)


def block(**kw):
    out, prov, src = {}, {}, {}
    for k, (v, p, s) in kw.items():
        out[k], prov[k], src[k] = v, p, s
    out["provenance"], out["sources"] = prov, src
    return out


UA_CAL = "Adapted to the Ukrainian Forest-Steppe calendar (team estimate)"
ANALOG = "Analog of {} (no crop-specific table value)"
ECON = "Indicative Ukrainian 2025/26 values, editable in the UI (team estimate)"
NREM = "Typical N concentration of the harvested product (team estimate)"
NFIX = "Within ranges reviewed by Herridge et al., 2008 and Peoples et al., 2009; point value is ours"


EQUIP = {"basic": ["grain"], "row": ["row"], "root": ["root"], "forage": ["forage"]}


def crop(
    cid,
    en,
    uk,
    cat,
    fam,
    *,
    cover=False,
    perennial=False,
    legume=False,
    equip="basic",
    sow=(4, 1),
    season="spring",
    ret=2,
    water,
    thermal,
    nitro,
    carbon,
    erosion,
    econ=None,
    cover_info=None,
    notes_en="",
    notes_uk="",
):
    d = dict(
        crop_id=cid,
        name_en=en,
        name_uk=uk,
        category=cat,
        botanical_family=fam,
        is_cover_crop=cover,
        is_perennial=perennial,
        is_legume=legume,
        equipment=EQUIP[equip] if isinstance(equip, str) else list(equip),
        sowing=dict(month=sow[0], day=sow[1]),
        season_class=season,
        min_return_interval_years=ret,
        water_phenology=water,
        thermal_thresholds=thermal,
        nitrogen_balance=nitro,
        carbon_residue=carbon,
        erosion_cover=erosion,
        notes_en=notes_en,
        notes_uk=notes_uk,
    )
    if econ:
        d["economics"] = econ
    if cover_info:
        d["cover"] = cover_info
    return d


def water(kc, stages, root, p, ky, h):
    return block(kc_ini=kc[0], kc_mid=kc[1], kc_end=kc[2], stage_days=stages, root_depth_m=root, depletion_p=p, ky=ky, height_m=h)


def thermal(tb, gdd, frost, heat):
    return block(t_base_c=tb, gdd_maturity=gdd, t_frost_damage_c=frost, t_heat_stress_c=heat)


def nitro(fix, rem):
    """N fixation is no longer a fixed number: it is computed from the simulated legume biomass
    (Peoples et al., 2009). `fix` is kept only as documentation of the older point value."""
    return block(n_removal_kg_per_t=rem)


def carbon(dry, slope, icpt, rbg, cf=None):
    return block(dry_matter_fraction=dry, ag_slope=slope, ag_intercept=icpt, r_bg=rbg, carbon_fraction=cf or L(0.45, CFRAC))


def erosion(c, cn):
    return block(rusle_c=c, cn_cover=cn)


def econ(y, price, cost, note=ECON):
    return block(ref_yield_t_ha=H(y, note), price_uah_t=H(price, note), cost_uah_ha=H(cost, note))


def D(v, src):
    return (v, "DERIVED", src)


CEREAL_KC_INI = L(0.3, T12G + " (cereals)")
LEG_KC_INI = L(0.4, T12G + " (legumes)")
OIL_KC_INI = L(0.35, T12G + " (oil crops)")
CN_ROW = H("row", "SCS/NEH-630 cover class chosen by us")
CN_GRAIN = H("small_grain", "SCS/NEH-630 cover class chosen by us")
CN_LEG = H("legume", "SCS/NEH-630 cover class chosen by us")

CROPS = [
    # ------------------------------------------------------------------ cereals
    crop(
        "winter_wheat",
        "Winter wheat",
        "Пшениця озима",
        "cereal",
        "Poaceae",
        sow=(9, 25),
        season="winter",
        ret=2,
        water=water(
            (L(0.4, T12 + " (frozen soils)"), L(1.15, T12), L(0.30, T12 + " (0.25-0.40)")),
            H([165, 60, 45, 23], UA_CAL + "; FAO-56 Table 11 lists 160/75/75/25 for Idaho, Oct"),
            L(1.5, T22 + " (1.5-1.8)"),
            L(0.55, T22),
            L(1.05, KY),
            L(1.0, T12),
        ),
        thermal=thermal(
            L(0.0, PG),
            H(2000, "Typical value, team estimate"),
            L(-17.0, PG + " (lethal minimum ~-17.2 °C, hardened)"),
            L(31.0, PG + " (anthesis upper threshold)"),
        ),
        nitro=nitro(L(0, "Non-legume"), L(18.1, DUV + ", wheat 12 % protein")),
        carbon=carbon(L(0.89, IPCC + " (winter wheat)"), L(1.61, IPCC), L(0.40, IPCC), L(0.23, IPCC)),
        erosion=erosion(L(0.20, PAN + " (common wheat)"), CN_GRAIN),
        econ=econ(5.0, 8000, 22000),
        notes_en="After maize: high Fusarium head blight / mycotoxin risk; after a late harvest sowing is delayed.",
        notes_uk="Після кукурудзи — високий ризик фузаріозу колоса й мікотоксинів; після пізнього збирання сівба запізнюється.",
    ),
    crop(
        "spring_barley",
        "Spring barley",
        "Ячмінь ярий",
        "cereal",
        "Poaceae",
        sow=(4, 1),
        ret=2,
        water=water(
            (CEREAL_KC_INI, L(1.15, T12), L(0.25, T12)),
            H([15, 25, 40, 20], UA_CAL),
            L(1.0, T22 + " (1.0-1.5)"),
            L(0.55, T22),
            H(1.0, ANALOG.format("winter wheat")),
            L(1.0, T12),
        ),
        thermal=thermal(H(0.0, "As wheat"), H(1400, "Team estimate"), H(-4.0, "Team estimate"), H(30.0, "Team estimate")),
        nitro=nitro(L(0, "Non-legume"), L(16.5, DUV + ", spring feed barley 12 % protein")),
        carbon=carbon(L(0.89, IPCC), L(0.98, IPCC), L(0.59, IPCC), L(0.22, IPCC)),
        erosion=erosion(L(0.21, PAN), CN_GRAIN),
        econ=econ(3.5, 7000, 17000),
    ),
    crop(
        "maize",
        "Grain maize",
        "Кукурудза на зерно",
        "cereal",
        "Poaceae",
        equip="row",
        sow=(4, 25),
        ret=2,
        water=water(
            (CEREAL_KC_INI, L(1.20, T12), L(0.35, T12 + " (0.60-0.35, dry harvest)")),
            L([30, 40, 50, 30], T11 + " (April, Spain/California)"),
            L(1.5, T22 + " (1.0-1.7)"),
            L(0.55, T22),
            L(1.25, KY),
            L(2.0, T12),
        ),
        thermal=thermal(
            H(10.0, "Common base temperature, team choice"),
            H(1500, "Mid-early hybrid, team estimate"),
            H(-2.0, "Team estimate"),
            L(35.0, LUO + ": maize pollen viability is lost above 35 °C"),
        ),
        nitro=nitro(L(0, "Non-legume"), L(13.8, DUV + ", grain maize 10 % protein")),
        carbon=carbon(L(0.87, IPCC), L(1.03, IPCC), L(0.61, IPCC), L(0.22, IPCC)),
        erosion=erosion(L(0.38, PAN), CN_ROW),
        econ=econ(7.0, 7500, 32000),
        notes_en="Late harvest leaves little time to sow a winter crop; residues carry Fusarium into wheat.",
        notes_uk="Пізнє збирання майже не лишає часу на озимі; рештки переносять фузаріоз на пшеницю.",
    ),
    crop(
        "winter_rye",
        "Winter rye",
        "Жито озиме",
        "cereal",
        "Poaceae",
        sow=(9, 20),
        season="winter",
        ret=2,
        water=water(
            (
                H(0.4, ANALOG.format("winter wheat")),
                H(1.15, ANALOG.format("winter wheat")),
                H(0.30, ANALOG.format("winter wheat")),
            ),
            H([165, 55, 45, 20], UA_CAL),
            H(1.5, ANALOG.format("wheat")),
            H(0.55, ANALOG.format("wheat")),
            H(1.05, ANALOG.format("winter wheat")),
            H(1.3, "Team estimate"),
        ),
        thermal=thermal(
            H(0.0, "As wheat"),
            H(1800, "Team estimate"),
            H(-25.0, "Team estimate (very winter-hardy)"),
            H(31.0, ANALOG.format("wheat")),
        ),
        nitro=nitro(L(0, "Non-legume"), L(15.1, DUV + ", rye 11 % protein")),
        carbon=carbon(
            L(0.88, IPCC),
            L(1.09, IPCC + " (all-grain default)"),
            L(0.88, IPCC),
            H(0.23, ANALOG.format("winter wheat") + "; IPCC gives NA"),
        ),
        erosion=erosion(L(0.20, PAN), CN_GRAIN),
        econ=econ(3.5, 6500, 15000),
    ),
    crop(
        "sorghum",
        "Grain sorghum",
        "Сорго зернове",
        "cereal",
        "Poaceae",
        equip="row",
        sow=(5, 10),
        ret=2,
        water=water(
            (CEREAL_KC_INI, L(1.05, T12 + " (1.00-1.10)"), L(0.55, T12)),
            L([20, 35, 40, 30], T11 + " (May/June)"),
            L(1.5, T22 + " (1.0-2.0)"),
            L(0.55, T22),
            L(0.9, KY),
            L(1.5, T12),
        ),
        thermal=thermal(
            H(10.0, "Team choice"),
            H(1500, "Team estimate"),
            H(-1.0, "Team estimate"),
            L(40.0, LUO + ": sorghum yield failure point 40/30 °C (Prasad et al. 2006)"),
        ),
        nitro=nitro(L(0, "Non-legume"), D(17.0, PROT + " (sorghum grain 10.6 % protein)")),
        carbon=carbon(L(0.89, IPCC), L(0.88, IPCC), L(1.33, IPCC), H(0.22, ANALOG.format("maize") + "; IPCC gives NA")),
        erosion=erosion(H(0.38, ANALOG.format("grain maize") + " (Panagos has no sorghum row)"), CN_ROW),
        econ=econ(5.0, 6000, 24000),
        notes_en="Drought-tolerant; needs warm soil at sowing; market outlets are thinner than for maize.",
        notes_uk="Посухостійке; потребує теплого ґрунту під час сівби; ринок вужчий, ніж для кукурудзи.",
    ),
    crop(
        "oats",
        "Oats",
        "Овес",
        "cereal",
        "Poaceae",
        sow=(4, 1),
        ret=2,
        water=water(
            (CEREAL_KC_INI, L(1.15, T12), L(0.25, T12)),
            H([15, 25, 45, 20], UA_CAL),
            L(1.0, T22 + " (1.0-1.5)"),
            L(0.55, T22),
            H(1.0, ANALOG.format("winter wheat")),
            L(1.0, T12),
        ),
        thermal=thermal(H(0.0, "As wheat"), H(1400, "Team estimate"), H(-4.0, "Team estimate"), H(30.0, "Team estimate")),
        nitro=nitro(L(0, "Non-legume"), L(15.1, DUV + ", oats 11 % protein")),
        carbon=carbon(L(0.89, IPCC), L(0.91, IPCC), L(0.89, IPCC), L(0.25, IPCC)),
        erosion=erosion(H(0.20, ANALOG.format("wheat/rye") + " (Panagos has no oats row)"), CN_GRAIN),
        econ=econ(3.0, 6000, 14000),
    ),
    # ------------------------------------------------------------------ grain legumes
    crop(
        "soybean",
        "Soybean",
        "Соя",
        "legume",
        "Fabaceae",
        legume=True,
        equip="row",
        sow=(5, 5),
        ret=3,
        water=water(
            (LEG_KC_INI, L(1.15, T12), L(0.50, T12)),
            L([20, 35, 60, 25], T11 + " (May, Central USA)"),
            L(1.0, T22 + " (0.6-1.3)"),
            L(0.50, T22),
            L(0.85, KY),
            L(0.8, T12 + " (0.5-1.0)"),
        ),
        thermal=thermal(H(10.0, "Team choice"), H(1300, "Team estimate"), H(-2.0, "Team estimate"), H(35.0, "Team estimate")),
        nitro=nitro(H(120, NFIX), L(44.0, DUV + ", soybean 32 % protein")),
        carbon=carbon(L(0.91, IPCC), L(0.93, IPCC), L(1.35, IPCC), L(0.19, IPCC)),
        erosion=erosion(L(0.28, PAN), CN_ROW),
        econ=econ(2.6, 15000, 22000),
        notes_en="Shares Sclerotinia (white mould) with sunflower and rapeseed — keep them apart in time.",
        notes_uk="Має спільну склеротинію з соняшником і ріпаком — розводьте їх у часі.",
    ),
    crop(
        "field_pea",
        "Field pea",
        "Горох",
        "legume",
        "Fabaceae",
        legume=True,
        sow=(3, 25),
        ret=5,
        water=water(
            (LEG_KC_INI, L(1.15, T12 + " (dry/seed)"), L(0.30, T12)),
            L([15, 25, 35, 15], T11 + " (May, Europe)"),
            L(0.8, T22 + " (0.6-1.0)"),
            L(0.40, T22 + " (dry/seed)"),
            L(1.15, KY),
            L(0.5, T12),
        ),
        thermal=thermal(H(4.0, "Team estimate"), H(1100, "Team estimate"), H(-4.0, "Team estimate"), H(30.0, "Team estimate")),
        nitro=nitro(H(90, NFIX), L(36.0, DUV + ", pea 26 % protein")),
        carbon=carbon(L(0.91, IPCC + " (beans & pulses)"), L(1.13, IPCC), L(0.85, IPCC), L(0.19, IPCC)),
        erosion=erosion(L(0.32, PAN + " (dried pulses)"), CN_LEG),
        econ=econ(2.5, 9000, 15000),
        notes_en="Root rots (Fusarium, Aphanomyces) build up if peas return sooner than every 5-6 years.",
        notes_uk="Кореневі гнилі накопичуються, якщо горох повертається частіше ніж раз на 5–6 років.",
    ),
    crop(
        "chickpea",
        "Chickpea",
        "Нут",
        "legume",
        "Fabaceae",
        legume=True,
        sow=(4, 5),
        ret=4,
        water=water(
            (LEG_KC_INI, L(1.00, T12), L(0.35, T12)),
            H([20, 30, 45, 20], UA_CAL),
            L(0.8, T22 + " (0.6-1.0)"),
            L(0.50, T22),
            H(1.15, ANALOG.format("beans/peas")),
            L(0.4, T12),
        ),
        thermal=thermal(H(3.0, "Team estimate"), H(1300, "Team estimate"), H(-4.0, "Team estimate"), H(33.0, "Team estimate")),
        nitro=nitro(H(60, NFIX), H(35, NREM)),
        carbon=carbon(L(0.91, IPCC + " (beans & pulses)"), L(1.13, IPCC), L(0.85, IPCC), L(0.19, IPCC)),
        erosion=erosion(L(0.32, PAN + " (dried pulses)"), CN_LEG),
        econ=econ(1.8, 18000, 15000),
        notes_en="Drought-tolerant pulse for the South; Ascochyta blight in wet springs.",
        notes_uk="Посухостійка зернобобова для Півдня; аскохітоз у вологі весни.",
    ),
    crop(
        "lentil",
        "Lentil",
        "Сочевиця",
        "legume",
        "Fabaceae",
        legume=True,
        sow=(4, 1),
        ret=4,
        water=water(
            (LEG_KC_INI, L(1.10, T12), L(0.30, T12)),
            H([15, 25, 40, 20], UA_CAL + "; FAO-56 Table 11 lists 150 days for Europe"),
            L(0.7, T22 + " (0.6-0.8)"),
            L(0.50, T22),
            H(1.15, ANALOG.format("beans/peas")),
            L(0.5, T12),
        ),
        thermal=thermal(H(3.0, "Team estimate"), H(1100, "Team estimate"), H(-4.0, "Team estimate"), H(32.0, "Team estimate")),
        nitro=nitro(H(60, NFIX), H(40, NREM)),
        carbon=carbon(L(0.91, IPCC + " (beans & pulses)"), L(1.13, IPCC), L(0.85, IPCC), L(0.19, IPCC)),
        erosion=erosion(L(0.32, PAN + " (dried pulses)"), CN_LEG),
        econ=econ(1.5, 20000, 14000),
    ),
    crop(
        "faba_bean",
        "Faba bean",
        "Боби кормові",
        "legume",
        "Fabaceae",
        legume=True,
        sow=(3, 25),
        ret=4,
        water=water(
            (L(0.5, T12), L(1.15, T12 + " (dry/seed)"), L(0.30, T12)),
            H([20, 30, 40, 25], UA_CAL),
            L(0.8, T22 + " (0.6-1.0)"),
            L(0.40, T22 + " (dry/seed)"),
            H(1.15, ANALOG.format("beans")),
            L(0.8, T12),
        ),
        thermal=thermal(H(3.0, "Team estimate"), H(1300, "Team estimate"), H(-5.0, "Team estimate"), H(30.0, "Team estimate")),
        nitro=nitro(H(100, NFIX), L(41.0, DUV + ", faba bean 30 % protein")),
        carbon=carbon(L(0.91, IPCC + " (beans & pulses)"), L(1.13, IPCC), L(0.85, IPCC), L(0.19, IPCC)),
        erosion=erosion(L(0.32, PAN + " (dried pulses)"), CN_LEG),
        econ=econ(3.0, 10000, 16000),
    ),
    # ------------------------------------------------------------------ oilseeds & industrial
    crop(
        "sunflower",
        "Sunflower",
        "Соняшник",
        "oilseed",
        "Asteraceae",
        equip="row",
        sow=(4, 25),
        ret=6,
        water=water(
            (OIL_KC_INI, L(1.10, T12 + " (1.0-1.15)"), L(0.35, T12)),
            L([25, 35, 45, 25], T11 + " (April/May, Mediterranean)"),
            L(1.5, T22 + " (0.8-1.5)"),
            L(0.45, T22),
            L(0.95, KY),
            L(2.0, T12),
        ),
        thermal=thermal(H(6.0, "Team estimate"), H(1600, "Team estimate"), H(-3.0, "Team estimate"), H(35.0, "Team estimate")),
        nitro=nitro(L(0, "Non-legume"), L(29.1, DUV + ", sunflower 20 % protein")),
        carbon=carbon(
            H(0.91, "Team estimate"), H(2.0, "Team estimate; no IPCC row"), H(0.0, "Team estimate"), H(0.20, "Team estimate")
        ),
        erosion=erosion(L(0.32, PAN), CN_ROW),
        econ=econ(2.5, 18000, 23000),
        notes_en="Deep roots dry out the subsoil for the next crop; Sclerotinia and broomrape need 6-7-year breaks.",
        notes_uk="Глибоке коріння висушує підґрунтя для наступника; склеротинія і вовчок потребують перерви 6–7 років.",
    ),
    crop(
        "winter_rapeseed",
        "Winter rapeseed",
        "Ріпак озимий",
        "oilseed",
        "Brassicaceae",
        sow=(8, 25),
        season="winter",
        ret=4,
        water=water(
            (OIL_KC_INI, L(1.10, T12 + " (1.0-1.15)"), L(0.35, T12)),
            H([200, 40, 50, 20], UA_CAL),
            L(1.2, T22 + " (1.0-1.5)"),
            L(0.60, T22),
            H(1.0, "Team estimate (not in FAO-33)"),
            L(0.6, T12),
        ),
        thermal=thermal(
            H(0.0, "Team estimate"), H(1700, "Team estimate"), H(-15.0, "Team estimate (hardened)"), H(30.0, "Team estimate")
        ),
        nitro=nitro(L(0, "Non-legume"), L(33.5, DUV + ", rapeseed 23 % protein")),
        carbon=carbon(
            H(0.91, "Team estimate"), H(1.8, "Team estimate; no IPCC row"), H(0.0, "Team estimate"), H(0.20, "Team estimate")
        ),
        erosion=erosion(L(0.30, PAN + " (rape and turnip rape)"), CN_GRAIN),
        econ=econ(2.8, 19000, 30000),
        notes_en="Needs an early-harvested predecessor and autumn rain to establish; clubroot with other brassicas.",
        notes_uk="Потребує рано зібраного попередника й осінніх дощів для сходів; кила з іншими хрестоцвітими.",
    ),
    crop(
        "linseed",
        "Linseed (flax)",
        "Льон олійний",
        "oilseed",
        "Linaceae",
        sow=(4, 15),
        ret=5,
        water=water(
            (OIL_KC_INI, L(1.10, T12 + " (flax)"), L(0.25, T12)),
            H([20, 30, 40, 25], UA_CAL),
            L(1.2, T22 + " (1.0-1.5)"),
            L(0.50, T22),
            H(1.0, "Team estimate (not in FAO-33)"),
            L(1.2, T12),
        ),
        thermal=thermal(H(3.0, "Team estimate"), H(1300, "Team estimate"), H(-3.0, "Team estimate"), H(32.0, "Team estimate")),
        nitro=nitro(L(0, "Non-legume"), L(35.0, DUV + ", linseed")),
        carbon=carbon(
            H(0.91, "Team estimate"), H(1.5, "Team estimate; no IPCC row"), H(0.0, "Team estimate"), H(0.20, "Team estimate")
        ),
        erosion=erosion(L(0.25, PAN), CN_GRAIN),
        econ=econ(1.5, 17000, 13000),
    ),
    crop(
        "safflower",
        "Safflower",
        "Сафлор",
        "oilseed",
        "Asteraceae",
        sow=(4, 15),
        ret=5,
        water=water(
            (OIL_KC_INI, L(1.10, T12 + " (1.0-1.15)"), L(0.25, T12)),
            H([20, 35, 45, 25], UA_CAL),
            L(1.6, T22 + " (1.0-2.0)"),
            L(0.60, T22),
            L(0.8, KY),
            L(0.8, T12),
        ),
        thermal=thermal(
            H(5.0, "Team estimate"), H(1500, "Team estimate"), H(-3.0, "Team estimate"), H(37.0, "Team estimate (heat-tolerant)")
        ),
        nitro=nitro(L(0, "Non-legume"), H(25, NREM)),
        carbon=carbon(
            H(0.91, "Team estimate"), H(1.8, "Team estimate; no IPCC row"), H(0.0, "Team estimate"), H(0.20, "Team estimate")
        ),
        erosion=erosion(L(0.28, PAN + " (oilseeds)"), CN_ROW),
        econ=econ(1.5, 14000, 12000),
        notes_en="Same family as sunflower (Asteraceae): do not follow sunflower directly.",
        notes_uk="Та сама родина, що й соняшник (айстрові): не сіяти одразу після соняшнику.",
    ),
    # ------------------------------------------------------------------ roots & tubers
    crop(
        "sugar_beet",
        "Sugar beet",
        "Буряк цукровий",
        "root",
        "Amaranthaceae",
        equip="root",
        sow=(4, 5),
        ret=4,
        water=water(
            (L(0.35, T12), L(1.20, T12), L(0.70, T12)),
            L([50, 40, 50, 40], T11 + " (April, Idaho)"),
            L(1.0, T22 + " (0.7-1.2)"),
            L(0.55, T22),
            L(1.0, KY),
            L(0.5, T12),
        ),
        thermal=thermal(H(3.0, "Team estimate"), H(2400, "Team estimate"), H(-3.0, "Team estimate"), H(35.0, "Team estimate")),
        nitro=nitro(L(0, "Non-legume"), L(1.8, DUV + ", sugar beet root")),
        carbon=carbon(
            H(0.22, "Team estimate"),
            H(0.30, "Team estimate (leaves left on field)"),
            H(1.0, "Team estimate"),
            L(0.20, IPCC + " (root crops)"),
        ),
        erosion=erosion(L(0.34, PAN), CN_ROW),
        econ=econ(45.0, 1600, 55000),
        notes_en="Needs a sugar factory contract within hauling distance and beet harvesters.",
        notes_uk="Потрібен контракт із цукровим заводом поблизу і бурякозбиральна техніка.",
    ),
    crop(
        "potato",
        "Potato",
        "Картопля",
        "root",
        "Solanaceae",
        equip=["root", "hand"],
        sow=(4, 20),
        ret=4,
        water=water(
            (L(0.5, T12), L(1.15, T12), L(0.75, T12)),
            L([30, 35, 50, 30], T11 + " (April, Europe)"),
            L(0.5, T22 + " (0.4-0.6)"),
            L(0.35, T22),
            L(1.1, KY),
            L(0.6, T12),
        ),
        thermal=thermal(
            H(7.0, "Team estimate"), H(1500, "Team estimate"), H(-2.0, "Team estimate"), H(30.0, "Team estimate (tuber set)")
        ),
        nitro=nitro(L(0, "Non-legume"), L(3.5, DUV + ", potato tuber")),
        carbon=carbon(L(0.22, IPCC), L(0.10, IPCC), L(1.06, IPCC), L(0.20, IPCC)),
        erosion=erosion(L(0.34, PAN), CN_ROW),
        econ=econ(25.0, 8000, 120000),
        notes_en="Shallow roots: most sensitive to dry spells; usually needs irrigation for stable yields.",
        notes_uk="Неглибоке коріння: найчутливіша до посушливих періодів; для стабільного врожаю зазвичай потрібен полив.",
    ),
    # ------------------------------------------------------------------ more field crops (v1.14)
    crop(
        "spring_wheat",
        "Spring wheat",
        "Пшениця яра",
        "cereal",
        "Poaceae",
        sow=(4, 5),
        ret=2,
        water=water(
            (CEREAL_KC_INI, L(1.15, T12), L(0.30, T12 + " (0.25-0.40)")),
            L([20, 25, 60, 30], T11 + " (barley/oats/wheat, March/April, 35-45° lat.)"),
            L(1.5, T22 + " (1.0-1.5, larger value for rainfed)"),
            L(0.55, T22),
            L(1.15, KY),
            L(1.0, T12),
        ),
        thermal=thermal(
            L(0.0, PG),
            H(1500, "Team estimate"),
            H(-4.0, ANALOG.format("spring barley")),
            L(31.0, PG + " (anthesis upper threshold, as winter wheat)"),
        ),
        nitro=nitro(L(0, "Non-legume"), L(21.1, DUV + ", wheat 14 % protein")),
        carbon=carbon(L(0.89, IPCC + " (spring wheat)"), L(1.29, IPCC), L(0.75, IPCC), L(0.28, IPCC)),
        erosion=erosion(L(0.20, PAN + " (common wheat)"), CN_GRAIN),
        econ=econ(3.5, 8000, 18000),
        notes_en="Spring wheat yields less than winter wheat but fits after late predecessors (maize, sunflower).",
        notes_uk="Ярова пшениця дає менше за озиму, але підходить після пізніх попередників (кукурудза, соняшник).",
    ),
    crop(
        "winter_barley",
        "Winter barley",
        "Ячмінь озимий",
        "cereal",
        "Poaceae",
        sow=(9, 25),
        season="winter",
        ret=2,
        water=water(
            (L(0.4, T12 + " (winter wheat, frozen soils)"), L(1.15, T12 + " (barley)"), L(0.25, T12 + " (barley)")),
            H([160, 55, 40, 20], UA_CAL),
            L(1.5, T22 + " (barley 1.0-1.5)"),
            L(0.55, T22),
            H(1.05, ANALOG.format("winter wheat")),
            L(1.0, T12),
        ),
        thermal=thermal(
            L(0.0, PG),
            H(1800, "Team estimate"),
            D(-15.0, LUO + ": barley lethal minimum (50 % kill) −12.9…−17.3 °C, Prasil et al. 2007; midpoint"),
            H(31.0, ANALOG.format("wheat")),
        ),
        nitro=nitro(L(0, "Non-legume"), L(16.5, DUV + ", winter barley 12 % protein")),
        carbon=carbon(L(0.89, IPCC + " (barley)"), L(0.98, IPCC), L(0.59, IPCC), L(0.22, IPCC)),
        erosion=erosion(L(0.21, PAN + " (barley)"), CN_GRAIN),
        econ=econ(4.5, 7000, 20000),
        notes_en="Less winter-hardy than wheat; harvested ~10 days earlier — a good slot for rapeseed or a cover crop.",
        notes_uk="Менш зимостійкий за пшеницю; збирають на ~10 днів раніше — добре вікно для ріпаку чи покривної.",
    ),
    crop(
        "millet",
        "Proso millet",
        "Просо",
        "cereal",
        "Poaceae",
        sow=(5, 15),
        ret=2,
        water=water(
            (CEREAL_KC_INI, L(1.00, T12), L(0.30, T12)),
            L([15, 25, 40, 25], T11 + " (June, Pakistan)"),
            L(2.0, T22 + " (1.0-2.0)"),
            L(0.55, T22),
            H(0.9, ANALOG.format("sorghum")),
            L(1.5, T12),
        ),
        thermal=thermal(
            H(10.0, "Warm-season C4 cereal, team choice"),
            H(1300, "Team estimate"),
            H(-1.0, "Team estimate (frost-tender)"),
            H(38.0, ANALOG.format("sorghum")),
        ),
        nitro=nitro(L(0, "Non-legume"), D(17.6, PROT + " (millet 11.0 % protein)")),
        carbon=carbon(
            H(0.89, ANALOG.format("sorghum")),
            H(0.88, ANALOG.format("sorghum")),
            H(1.33, ANALOG.format("sorghum")),
            H(0.22, ANALOG.format("cereals")),
        ),
        erosion=erosion(H(0.21, ANALOG.format("barley") + " (Panagos has no millet row)"), CN_GRAIN),
        econ=econ(2.5, 7000, 13000),
        notes_en="Short, drought-tolerant summer cereal; a classic catch-up crop after a failed winter crop.",
        notes_uk="Коротка посухостійка літня культура; класичний страховий посів після загибелі озимих.",
    ),
    crop(
        "buckwheat",
        "Buckwheat",
        "Гречка",
        "cereal",
        "Polygonaceae",
        sow=(5, 15),
        ret=2,
        water=water(
            (H(0.3, "Cereal group Kc ini, team choice"), H(1.0, "Team estimate (not in FAO-56)"), H(0.3, "Team estimate")),
            H([15, 25, 30, 20], UA_CAL),
            H(0.8, "Team estimate"),
            H(0.55, ANALOG.format("cereals")),
            H(1.0, "Team estimate (not in FAO-33)"),
            H(0.8, "Team estimate"),
        ),
        thermal=thermal(
            H(7.0, "Team estimate"),
            H(1100, "Team estimate"),
            H(-1.0, "Team estimate (frost-tender)"),
            H(30.0, "Team estimate (flower abortion in heat)"),
        ),
        nitro=nitro(L(0, "Non-legume"), D(21.2, PROT + " (buckwheat 13.3 % protein)")),
        carbon=carbon(
            H(0.89, ANALOG.format("oats")),
            H(0.91, ANALOG.format("oats")),
            H(0.89, ANALOG.format("oats")),
            H(0.25, ANALOG.format("oats")),
        ),
        erosion=erosion(H(0.25, "Team estimate (Panagos has no buckwheat row)"), CN_GRAIN),
        econ=econ(1.5, 16000, 14000),
        notes_en="Short season, good for bees and weed suppression; not related to any other crop here.",
        notes_uk="Короткий сезон, медонос, пригнічує бур'яни; не споріднена з іншими культурами списку.",
    ),
    crop(
        "dry_bean",
        "Dry bean",
        "Квасоля (зерно)",
        "legume",
        "Fabaceae",
        legume=True,
        equip=["row", "hand"],
        sow=(5, 10),
        ret=3,
        water=water(
            (L(0.4, T12 + " (beans, dry)"), L(1.15, T12 + " (beans, dry)"), L(0.35, T12 + " (beans, dry)")),
            L([20, 30, 40, 20], T11 + " (May/June, continental climates)"),
            L(0.9, T22 + " (0.6-0.9)"),
            L(0.45, T22),
            L(1.15, KY + " (beans)"),
            L(0.4, T12),
        ),
        thermal=thermal(
            H(10.0, "Team estimate"),
            H(1200, "Team estimate"),
            D(-1.0, MSU_TENDER),
            L(32.0, LUO + ": common bean yield failure point 32 °C (Prasad et al. 2002)"),
        ),
        nitro=nitro(H(60, NFIX), D(37.7, PROT + " (kidney bean 23.6 % protein)")),
        carbon=carbon(L(0.91, IPCC + " (beans & pulses)"), L(1.13, IPCC), L(0.85, IPCC), L(0.19, IPCC)),
        erosion=erosion(L(0.32, PAN + " (dried pulses)"), CN_LEG),
        econ=econ(1.8, 35000, 25000),
        notes_en="Frost-tender: sow after the last frost. Bacterial blight and anthracnose carry over on seed and residue.",
        notes_uk="Боїться заморозків: сіяти після останніх приморозків. Бактеріоз і антракноз передаються з насінням і рештками.",
    ),
    # ------------------------------------------------------------------ melons / баштанні (v1.14)
    crop(
        "watermelon",
        "Watermelon",
        "Кавун",
        "melon",
        "Cucurbitaceae",
        equip=["veg", "hand"],
        sow=(5, 10),
        ret=5,
        water=water(
            (L(0.4, T12), L(1.00, T12), L(0.75, T12)),
            L([20, 30, 30, 30], T11 + " (April, Italy)"),
            L(1.5, T22 + " (0.8-1.5, larger value for rainfed)"),
            L(0.40, T22),
            L(1.1, KY),
            L(0.4, T12),
        ),
        thermal=thermal(
            H(12.0, "Team estimate"),
            H(1200, "Team estimate"),
            D(-1.0, MSU_TENDER),
            L(35.0, "FAO Land & Water crop information, watermelon: maximum temperature for growth ≈35 °C"),
        ),
        nitro=nitro(L(0, "Non-legume"), D(1.0, PROT + " (watermelon 0.61 % protein)")),
        carbon=carbon(
            D(0.085, USDAW + " (91.5 % water)"),
            H(1.0, HI_NOTE + ", HI 0.5"),
            H(0.0, "Team estimate"),
            H(0.20, ANALOG.format("root crops (IPCC)")),
        ),
        erosion=erosion(H(0.34, ANALOG.format("potatoes / sugar beet") + " (wide-row crop; Panagos has no melon row)"), CN_ROW),
        econ=econ(25.0, 6000, 80000, VEG_ECON),
        notes_en="Fusarium wilt survives in soil for years: keep watermelons 5-7 years apart and away from other cucurbits.",
        notes_uk="Фузаріозне в'янення роками живе в ґрунті: повертати кавуни через 5–7 років, не після інших гарбузових.",
    ),
    crop(
        "melon",
        "Melon",
        "Диня",
        "melon",
        "Cucurbitaceae",
        equip=["veg", "hand"],
        sow=(5, 10),
        ret=4,
        water=water(
            (L(0.5, T12 + " (cucumber-family group)"), L(1.05, T12 + " (sweet melons)"), L(0.75, T12)),
            L([25, 35, 40, 20], T11 + " (May, Mediterranean)"),
            L(1.5, T22 + " (sweet melons 0.8-1.5)"),
            L(0.40, T22),
            H(1.1, ANALOG.format("watermelon")),
            L(0.4, T12),
        ),
        thermal=thermal(
            H(12.0, "Team estimate"), H(1300, "Team estimate"), D(-1.0, MSU_TENDER), H(35.0, ANALOG.format("watermelon"))
        ),
        nitro=nitro(L(0, "Non-legume"), D(1.3, PROT + " (cantaloupe 0.84 % protein)")),
        carbon=carbon(
            D(0.098, USDAW + " (90.2 % water)"),
            H(1.0, HI_NOTE + ", HI 0.5"),
            H(0.0, "Team estimate"),
            H(0.20, ANALOG.format("root crops (IPCC)")),
        ),
        erosion=erosion(H(0.34, ANALOG.format("potatoes / sugar beet") + " (wide-row crop)"), CN_ROW),
        econ=econ(18.0, 12000, 90000, VEG_ECON),
        notes_en="Needs warm, light soil; shares Fusarium and powdery mildew with all cucurbits.",
        notes_uk="Потребує теплого легкого ґрунту; спільні фузаріоз і борошниста роса з усіма гарбузовими.",
    ),
    crop(
        "pumpkin",
        "Pumpkin",
        "Гарбуз",
        "melon",
        "Cucurbitaceae",
        equip=["veg", "hand"],
        sow=(5, 10),
        ret=3,
        water=water(
            (L(0.5, T12 + " (cucumber-family group)"), L(1.00, T12), L(0.80, T12)),
            L([25, 35, 35, 25], T11 + " (June, Europe)"),
            L(1.5, T22 + " (1.0-1.5)"),
            L(0.35, T22),
            H(1.1, ANALOG.format("watermelon")),
            L(0.4, T12),
        ),
        thermal=thermal(
            H(10.0, "Team estimate"), H(1300, "Team estimate"), D(-1.0, MSU_TENDER), H(35.0, ANALOG.format("watermelon"))
        ),
        nitro=nitro(L(0, "Non-legume"), L(2.5, DUV + ", pumpkin")),
        carbon=carbon(
            D(0.084, USDAW + " (91.6 % water)"),
            H(1.0, HI_NOTE + ", HI 0.5"),
            H(0.0, "Team estimate"),
            H(0.20, ANALOG.format("root crops (IPCC)")),
        ),
        erosion=erosion(H(0.34, ANALOG.format("potatoes / sugar beet") + " (wide-row crop)"), CN_ROW),
        econ=econ(25.0, 5000, 60000, VEG_ECON),
    ),
    crop(
        "zucchini",
        "Zucchini",
        "Кабачок",
        "vegetable",
        "Cucurbitaceae",
        equip=["veg", "hand"],
        sow=(5, 15),
        ret=3,
        water=water(
            (L(0.5, T12 + " (cucumber-family group)"), L(0.95, T12), L(0.75, T12)),
            L([20, 30, 25, 15], T11 + " (May/June, Mediterranean / Europe)"),
            L(1.0, T22 + " (0.6-1.0)"),
            L(0.50, T22),
            H(1.1, ANALOG.format("watermelon")),
            L(0.3, T12),
        ),
        thermal=thermal(
            H(10.0, "Team estimate"), H(900, "Team estimate"), D(-1.0, MSU_TENDER), H(35.0, ANALOG.format("watermelon"))
        ),
        nitro=nitro(L(0, "Non-legume"), L(1.6, DUV + ", zucchini")),
        carbon=carbon(
            D(0.052, USDAW + " (94.8 % water)"),
            H(1.0, HI_NOTE + ", HI 0.5"),
            H(0.0, "Team estimate"),
            H(0.20, ANALOG.format("root crops (IPCC)")),
        ),
        erosion=erosion(H(0.34, ANALOG.format("potatoes / sugar beet") + " (wide-row crop)"), CN_ROW),
        econ=econ(30.0, 8000, 90000, VEG_ECON),
    ),
    crop(
        "cucumber",
        "Cucumber (open field)",
        "Огірок (відкритий ґрунт)",
        "vegetable",
        "Cucurbitaceae",
        equip=["veg", "hand"],
        sow=(5, 20),
        ret=3,
        water=water(
            (L(0.6, T12 + " (fresh market)"), L(1.00, T12), L(0.75, T12)),
            L([20, 30, 40, 15], T11 + " (June/Aug, arid region)"),
            L(1.2, T22 + " (0.7-1.2)"),
            L(0.50, T22),
            H(1.1, ANALOG.format("watermelon")),
            L(0.3, T12),
        ),
        thermal=thermal(
            H(12.0, "Team estimate"), H(900, "Team estimate"), D(-1.0, MSU_TENDER), H(35.0, ANALOG.format("watermelon"))
        ),
        nitro=nitro(L(0, "Non-legume"), L(1.5, DUV + ", pickling cucumber")),
        carbon=carbon(
            D(0.048, USDAW + " (95.2 % water)"),
            H(1.0, HI_NOTE + ", HI 0.5"),
            H(0.0, "Team estimate"),
            H(0.20, ANALOG.format("root crops (IPCC)")),
        ),
        erosion=erosion(H(0.34, ANALOG.format("potatoes / sugar beet") + " (wide-row crop)"), CN_ROW),
        econ=econ(25.0, 15000, 150000, VEG_ECON),
        notes_en="Very water-hungry and shallow-rooted: without watering the yield is unstable.",
        notes_uk="Дуже вологолюбний, неглибоке коріння: без поливу врожай нестабільний.",
    ),
    # ------------------------------------------------------------------ garden vegetables (v1.14)
    crop(
        "tomato",
        "Tomato (open field)",
        "Томат (відкритий ґрунт)",
        "vegetable",
        "Solanaceae",
        equip=["veg", "hand"],
        sow=(5, 15),
        ret=3,
        water=water(
            (L(0.6, T12 + " (Solanum group)"), L(1.15, T12), L(0.80, T12 + " (0.70-0.90)")),
            L([30, 40, 45, 30], T11 + " (April/May, Mediterranean; from transplanting)"),
            L(1.5, T22 + " (0.7-1.5)"),
            L(0.40, T22),
            L(1.05, KY),
            L(0.6, T12),
        ),
        thermal=thermal(
            L(7.0, LUO + " (Adams et al. 2001)"),
            H(1400, "Team estimate"),
            D(-1.0, MSU_TENDER),
            L(32.0, LUO + ": fruit number at 32/26 °C ≈ 10 % of 28/22 °C (Peat et al. 1998)"),
        ),
        nitro=nitro(L(0, "Non-legume"), D(1.4, PROT + " (tomato 0.88 % protein)")),
        carbon=carbon(
            D(0.055, USDAW + " (94.5 % water)"),
            H(0.67, HI_NOTE + ", HI 0.6"),
            H(0.0, "Team estimate"),
            H(0.20, ANALOG.format("root crops (IPCC)")),
        ),
        erosion=erosion(H(0.34, ANALOG.format("potatoes") + " (wide-row crop)"), CN_ROW),
        econ=econ(35.0, 15000, 180000, VEG_ECON),
        notes_en="Same family as potato, pepper and eggplant: late blight and wilts are shared — keep them apart.",
        notes_uk="Та сама родина, що картопля, перець, баклажан: спільні фітофтороз і в'янення — розводьте їх.",
    ),
    crop(
        "sweet_pepper",
        "Sweet pepper",
        "Перець солодкий",
        "vegetable",
        "Solanaceae",
        equip=["veg", "hand"],
        sow=(5, 20),
        ret=3,
        water=water(
            (L(0.6, T12 + " (Solanum group)"), L(1.05, T12), L(0.90, T12)),
            L([25, 35, 40, 20], T11 + " (April/June, Europe and Mediterranean)"),
            L(1.0, T22 + " (0.5-1.0)"),
            L(0.30, T22),
            L(1.1, KY),
            L(0.7, T12),
        ),
        thermal=thermal(
            H(10.0, "Team estimate"), H(1300, "Team estimate"), D(-1.0, MSU_TENDER), H(32.0, ANALOG.format("tomato"))
        ),
        nitro=nitro(L(0, "Non-legume"), D(1.6, PROT + " (sweet pepper 0.99 % protein)")),
        carbon=carbon(
            D(0.078, USDAW + " (92.2 % water)"),
            H(1.0, HI_NOTE + ", HI 0.5"),
            H(0.0, "Team estimate"),
            H(0.20, ANALOG.format("root crops (IPCC)")),
        ),
        erosion=erosion(H(0.34, ANALOG.format("potatoes") + " (wide-row crop)"), CN_ROW),
        econ=econ(20.0, 25000, 170000, VEG_ECON),
    ),
    crop(
        "eggplant",
        "Eggplant",
        "Баклажан",
        "vegetable",
        "Solanaceae",
        equip=["veg", "hand"],
        sow=(5, 25),
        ret=3,
        water=water(
            (L(0.6, T12 + " (Solanum group)"), L(1.05, T12), L(0.90, T12)),
            L([30, 45, 40, 25], T11 + " (May/June, Mediterranean)"),
            L(1.2, T22 + " (0.7-1.2)"),
            L(0.45, T22),
            H(1.1, ANALOG.format("pepper")),
            L(0.8, T12),
        ),
        thermal=thermal(
            H(12.0, "Team estimate"),
            H(1400, "Team estimate"),
            D(-1.0, MSU_TENDER),
            H(35.0, "Team estimate (more heat-tolerant than tomato)"),
        ),
        nitro=nitro(L(0, "Non-legume"), D(1.6, PROT + " (eggplant 0.98 % protein)")),
        carbon=carbon(
            D(0.077, USDAW + " (92.3 % water)"),
            H(1.0, HI_NOTE + ", HI 0.5"),
            H(0.0, "Team estimate"),
            H(0.20, ANALOG.format("root crops (IPCC)")),
        ),
        erosion=erosion(H(0.34, ANALOG.format("potatoes") + " (wide-row crop)"), CN_ROW),
        econ=econ(20.0, 20000, 160000, VEG_ECON),
    ),
    crop(
        "cabbage",
        "White cabbage (late)",
        "Капуста білоголова (пізня)",
        "vegetable",
        "Brassicaceae",
        equip=["veg", "hand"],
        sow=(5, 20),
        ret=4,
        water=water(
            (L(0.7, T12 + " (small-vegetables group)"), L(1.05, T12), L(0.95, T12)),
            L([40, 60, 50, 15], T11 + " (Sept, California desert; used for the late cabbage cycle)"),
            L(0.8, T22 + " (0.5-0.8)"),
            L(0.45, T22),
            L(0.95, KY),
            L(0.4, T12),
        ),
        thermal=thermal(
            H(4.0, "Team estimate"), H(1500, "Team estimate"), D(-2.2, MSU_HARDY), H(30.0, "Team estimate (cool-season crop)")
        ),
        nitro=nitro(L(0, "Non-legume"), L(2.0, DUV + ", white cabbage")),
        carbon=carbon(
            D(0.078, USDAW + " (92.2 % water)"),
            H(0.67, HI_NOTE + ", HI 0.6"),
            H(0.0, "Team estimate"),
            H(0.20, ANALOG.format("root crops (IPCC)")),
        ),
        erosion=erosion(H(0.34, ANALOG.format("potatoes / sugar beet") + " (wide-row crop)"), CN_ROW),
        econ=econ(40.0, 6000, 90000, VEG_ECON),
        notes_en="Brassica: clubroot persists in soil — do not follow rapeseed or mustard.",
        notes_uk="Хрестоцвіта: кила роками живе в ґрунті — не садити після ріпаку чи гірчиці.",
    ),
    crop(
        "carrot",
        "Carrot",
        "Морква",
        "vegetable",
        "Apiaceae",
        equip=["veg", "hand"],
        sow=(4, 25),
        ret=3,
        water=water(
            (L(0.7, T12 + " (small-vegetables group)"), L(1.05, T12), L(0.95, T12)),
            L([30, 40, 60, 20], T11 + " (Feb/Mar, Mediterranean)"),
            L(1.0, T22 + " (0.5-1.0)"),
            L(0.35, T22),
            H(1.0, "Team estimate (not in FAO-33)"),
            L(0.3, T12),
        ),
        thermal=thermal(H(4.0, "Team estimate"), H(1300, "Team estimate"), D(-2.2, MSU_HARDY), H(30.0, "Team estimate")),
        nitro=nitro(L(0, "Non-legume"), L(1.3, DUV + ", carrot (industry / washed)")),
        carbon=carbon(
            D(0.117, USDAW + " (88.3 % water)"),
            H(0.67, HI_NOTE + ", HI 0.6"),
            H(0.0, "Team estimate"),
            L(0.20, IPCC + " (root crops)"),
        ),
        erosion=erosion(H(0.34, ANALOG.format("sugar beet") + " (root crop)"), CN_ROW),
        econ=econ(35.0, 8000, 110000, VEG_ECON),
    ),
    crop(
        "table_beet",
        "Table beet",
        "Буряк столовий",
        "vegetable",
        "Amaranthaceae",
        equip=["veg", "hand"],
        sow=(5, 5),
        ret=3,
        water=water(
            (L(0.5, T12 + " (roots & tubers group)"), L(1.05, T12), L(0.95, T12)),
            L([25, 30, 25, 10], T11 + " (Feb/Mar, Mediterranean & arid)"),
            L(1.0, T22 + " (0.6-1.0)"),
            L(0.50, T22),
            H(1.0, ANALOG.format("sugar beet")),
            L(0.4, T12),
        ),
        thermal=thermal(H(4.0, "Team estimate"), H(1200, "Team estimate"), D(-2.2, MSU_HARDY), H(30.0, "Team estimate")),
        nitro=nitro(L(0, "Non-legume"), L(2.8, DUV + ", red beet")),
        carbon=carbon(
            D(0.124, USDAW + " (87.6 % water)"),
            H(0.67, HI_NOTE + ", HI 0.6"),
            H(0.0, "Team estimate"),
            L(0.20, IPCC + " (root crops)"),
        ),
        erosion=erosion(H(0.34, ANALOG.format("sugar beet")), CN_ROW),
        econ=econ(35.0, 6000, 90000, VEG_ECON),
        notes_en="Same family as sugar beet: beet nematode and Cercospora are shared.",
        notes_uk="Та сама родина, що цукровий буряк: спільні нематода й церкоспороз.",
    ),
    crop(
        "onion",
        "Onion (dry bulbs)",
        "Цибуля ріпчаста",
        "vegetable",
        "Amaryllidaceae",
        equip=["veg", "hand"],
        sow=(4, 20),
        ret=3,
        water=water(
            (L(0.7, T12 + " (small-vegetables group)"), L(1.05, T12), L(0.75, T12)),
            L([15, 25, 70, 40], T11 + " (April, Mediterranean)"),
            L(0.6, T22 + " (0.3-0.6)"),
            L(0.30, T22),
            L(1.1, KY),
            L(0.4, T12),
        ),
        thermal=thermal(
            H(5.0, "Team estimate"), H(1400, "Team estimate"), D(-2.2, MSU_HARDY + " (onion plants)"), H(32.0, "Team estimate")
        ),
        nitro=nitro(L(0, "Non-legume"), L(1.8, DUV + ", dry onion")),
        carbon=carbon(
            D(0.109, USDAW + " (89.1 % water)"),
            H(0.25, HI_NOTE + ", HI 0.8"),
            H(0.0, "Team estimate"),
            H(0.20, ANALOG.format("root crops (IPCC)")),
        ),
        erosion=erosion(H(0.34, ANALOG.format("potatoes / sugar beet")), CN_ROW),
        econ=econ(30.0, 9000, 130000, VEG_ECON),
        notes_en="Shallow roots and a weak canopy: needs weed control and even moisture.",
        notes_uk="Неглибоке коріння і слабке листя: потребує боротьби з бур'янами й рівної вологи.",
    ),
    crop(
        "garlic",
        "Winter garlic",
        "Часник озимий",
        "vegetable",
        "Amaryllidaceae",
        equip=["veg", "hand"],
        sow=(10, 5),
        season="winter",
        ret=3,
        water=water(
            (L(0.7, T12 + " (small-vegetables group)"), L(1.00, T12), L(0.70, T12)),
            H([160, 40, 45, 25], UA_CAL + " (no FAO-56 Table 11 row)"),
            L(0.5, T22 + " (0.3-0.5)"),
            L(0.30, T22),
            H(1.1, ANALOG.format("onion")),
            L(0.3, T12),
        ),
        thermal=thermal(
            H(0.0, "Team estimate"),
            H(1500, "Team estimate"),
            H(-18.0, "Team estimate (cloves in soil, hardened)"),
            H(32.0, ANALOG.format("onion")),
        ),
        nitro=nitro(L(0, "Non-legume"), D(10.2, PROT + " (garlic 6.4 % protein)")),
        carbon=carbon(
            D(0.414, USDAW + " (58.6 % water)"),
            H(0.43, HI_NOTE + ", HI 0.7"),
            H(0.0, "Team estimate"),
            H(0.20, ANALOG.format("root crops (IPCC)")),
        ),
        erosion=erosion(H(0.30, "Team estimate (overwinters, partial winter cover)"), CN_ROW),
        econ=econ(6.0, 80000, 200000, VEG_ECON),
        notes_en="Planted in autumn, harvested in July — leaves the plot free for a cover crop or late cabbage.",
        notes_uk="Садять восени, збирають у липні — ділянка звільняється для покривної чи пізньої капусти.",
    ),
    crop(
        "sweet_corn",
        "Sweet corn",
        "Кукурудза цукрова",
        "vegetable",
        "Poaceae",
        equip=["veg", "hand"],
        sow=(5, 5),
        ret=2,
        water=water(
            (CEREAL_KC_INI, L(1.15, T12 + " (maize, sweet)"), L(1.05, T12 + " (harvested fresh)")),
            L([20, 25, 25, 10], T11 + " (May/June, Mediterranean)"),
            L(1.2, T22 + " (0.8-1.2)"),
            L(0.50, T22),
            H(1.25, ANALOG.format("grain maize")),
            L(1.5, T12),
        ),
        thermal=thermal(
            H(10.0, "Common maize base temperature"),
            H(1000, "Team estimate"),
            D(-1.0, MSU_TENDER),
            L(35.0, LUO + ": maize pollen viability is lost above 35 °C"),
        ),
        nitro=nitro(L(0, "Non-legume"), L(3.5, DUV + ", sweet corn")),
        carbon=carbon(
            D(0.24, USDAW + " (76 % water)"),
            H(2.0, "Team estimate (stover ≈ 2 × ear DM)"),
            H(0.0, "Team estimate"),
            H(0.22, ANALOG.format("maize")),
        ),
        erosion=erosion(L(0.38, PAN + " (grain maize)"), CN_ROW),
        econ=econ(10.0, 12000, 70000, VEG_ECON),
    ),
    # ------------------------------------------------------------------ forage & perennials
    crop(
        "alfalfa",
        "Alfalfa (lucerne)",
        "Люцерна",
        "forage",
        "Fabaceae",
        perennial=True,
        legume=True,
        equip="forage",
        sow=(4, 10),
        ret=4,
        water=water(
            (L(0.40, T12 + " (hay, averaged cutting)"), L(0.95, T12), L(0.90, T12)),
            H([25, 35, 120, 20], "Season window for a cut stand, team estimate"),
            L(1.8, T22 + " (1.0-2.0)"),
            L(0.55, T22),
            L(1.1, KY),
            L(0.7, T12),
        ),
        thermal=thermal(
            H(5.0, "Team estimate"),
            H(1200, "Team estimate"),
            H(-25.0, "Team estimate (established stand)"),
            H(35.0, "Team estimate"),
        ),
        nitro=nitro(H(200, NFIX), D(28.0, DUV + ": lucerne 0.65 kg N/dt FM at 20 % DM → per t hay at 86 % DM")),
        carbon=carbon(L(0.90, IPCC), L(0.29, IPCC), L(0.0, IPCC), L(0.40, IPCC)),
        erosion=erosion(
            H(0.05, "Team estimate (dense perennial cover; Panagos Table 1 has no forage row)"),
            H("legume", "SCS/NEH-630 cover class chosen by us"),
        ),
        econ=econ(8.0, 4500, 18000),
        notes_en="Perennial: occupies the field for 2+ years; worth it only with livestock or a hay buyer. Dries deep soil.",
        notes_uk="Багаторічна: займає поле 2+ роки; має сенс лише за наявності худоби чи покупця сіна. Висушує глибокі шари.",
    ),
    crop(
        "sainfoin",
        "Sainfoin",
        "Еспарцет",
        "forage",
        "Fabaceae",
        perennial=True,
        legume=True,
        equip="forage",
        sow=(4, 10),
        ret=4,
        water=water(
            (H(0.40, ANALOG.format("alfalfa")), H(0.95, ANALOG.format("alfalfa")), H(0.90, ANALOG.format("alfalfa"))),
            H([25, 35, 110, 20], "Team estimate"),
            H(1.8, ANALOG.format("alfalfa")),
            H(0.55, ANALOG.format("alfalfa")),
            H(1.1, ANALOG.format("alfalfa")),
            H(0.7, "Team estimate"),
        ),
        thermal=thermal(H(5.0, "Team estimate"), H(1100, "Team estimate"), H(-25.0, "Team estimate"), H(35.0, "Team estimate")),
        nitro=nitro(H(120, NFIX), H(28.0, ANALOG.format("alfalfa") + " (DüV-derived)")),
        carbon=carbon(L(0.90, IPCC + " (N-fixing forages)"), L(0.3, IPCC), L(0.0, IPCC), L(0.40, IPCC)),
        erosion=erosion(H(0.05, "Team estimate (dense perennial cover)"), H("legume", "SCS/NEH-630 cover class chosen by us")),
        econ=econ(5.0, 4000, 12000),
        notes_en="Drought-tolerant perennial for calcareous soils; lower yield than alfalfa.",
        notes_uk="Посухостійка багаторічна культура для карбонатних ґрунтів; урожай нижчий, ніж у люцерни.",
    ),
    crop(
        "sorghum_sudangrass",
        "Sorghum-sudangrass",
        "Сорго-суданковий гібрид",
        "forage",
        "Poaceae",
        equip="forage",
        sow=(5, 15),
        ret=2,
        water=water(
            (L(0.50, T12 + " (Sudan grass hay, averaged)"), L(0.90, T12), L(0.85, T12)),
            H([20, 30, 60, 20], "Team estimate"),
            L(1.3, T22 + " (Sudan grass, 1.0-1.5)"),
            L(0.55, T22),
            H(0.9, ANALOG.format("sorghum")),
            L(1.2, T12),
        ),
        thermal=thermal(H(10.0, "Team estimate"), H(1300, "Team estimate"), H(-1.0, "Team estimate"), H(38.0, "Team estimate")),
        nitro=nitro(L(0, "Non-legume"), H(15, NREM + " (per t DM)")),
        carbon=carbon(L(0.90, IPCC + " (non-N-fixing forages)"), L(0.3, IPCC), L(0.0, IPCC), L(0.54, IPCC)),
        erosion=erosion(H(0.25, "Team estimate"), CN_GRAIN),
        econ=econ(10.0, 2500, 15000),
    ),
    # ------------------------------------------------------------------ cover / catch crops
    crop(
        "cover_winter_rye",
        "Winter rye (cover)",
        "Жито озиме (покривна)",
        "cover",
        "Poaceae",
        cover=True,
        sow=(9, 1),
        season="cover_overwinter",
        ret=1,
        water=water(
            (H(0.4, ANALOG.format("winter wheat")), H(1.0, "Team estimate (terminated before heading)"), H(1.0, "Team estimate")),
            H([60, 60, 60, 0], "Team estimate"),
            H(0.8, "Team estimate"),
            H(0.55, ANALOG.format("wheat")),
            H(0.0, "No harvest"),
            H(0.5, "Team estimate"),
        ),
        thermal=thermal(H(0.0, "As rye"), H(0, "n/a"), H(-25.0, "Team estimate"), H(35.0, "n/a")),
        nitro=nitro(L(0, "Non-legume"), H(0, "Not harvested")),
        carbon=carbon(H(1.0, "Biomass given as dry matter"), H(0.0, "n/a"), H(0.0, "n/a"), H(0.30, "Team estimate")),
        erosion=erosion(H(0.20, "Not used for covers (Panagos cover-crop factor applies instead)"), CN_GRAIN),
        cover_info=block(
            biomass_t_dm_ha=H(3.0, "Team estimate"),
            frost_kill_c=H(-25.0, "Team estimate"),
            latest_sowing=H([10, 15], "Team estimate (month, day)"),
            terminate_days_before_sowing=H(14, "Team estimate"),
        ),
        notes_en="Overwinters; terminate 2 weeks before the spring crop or it competes for water.",
        notes_uk="Зимує; знищувати за 2 тижні до сівби ярої культури, інакше конкурує за воду.",
    ),
    crop(
        "cover_crimson_clover",
        "Crimson clover (cover)",
        "Конюшина інкарнатна (покривна)",
        "cover",
        "Fabaceae",
        cover=True,
        legume=True,
        sow=(8, 15),
        season="cover_overwinter",
        ret=3,
        water=water(
            (H(0.4, "Team estimate"), H(0.95, "Team estimate"), H(0.9, "Team estimate")),
            H([60, 60, 60, 0], "Team estimate"),
            H(0.6, T22 + " clover 0.6-0.9, team choice"),
            H(0.50, "Team estimate"),
            H(0.0, "No harvest"),
            H(0.4, "Team estimate"),
        ),
        thermal=thermal(
            H(3.0, "Team estimate"), H(0, "n/a"), H(-12.0, "Team estimate (often winter-killed in UA)"), H(35.0, "n/a")
        ),
        nitro=nitro(H(60, NFIX), H(0, "Not harvested")),
        carbon=carbon(H(1.0, "Biomass given as dry matter"), H(0.0, "n/a"), H(0.0, "n/a"), H(0.40, "Team estimate")),
        erosion=erosion(H(0.20, "Not used for covers"), CN_LEG),
        cover_info=block(
            biomass_t_dm_ha=H(2.5, "Team estimate"),
            frost_kill_c=H(-12.0, "Team estimate"),
            latest_sowing=H([9, 1], "Team estimate (month, day)"),
            terminate_days_before_sowing=H(14, "Team estimate"),
        ),
        notes_en="Adds nitrogen, but often winter-kills in continental winters; sow early.",
        notes_uk="Додає азот, але в континентальні зими часто вимерзає; сіяти рано.",
    ),
    crop(
        "cover_phacelia",
        "Phacelia (cover)",
        "Фацелія (покривна)",
        "cover",
        "Boraginaceae",
        cover=True,
        sow=(8, 10),
        season="cover_frostkilled",
        ret=1,
        water=water(
            (H(0.4, "Team estimate"), H(1.0, "Team estimate"), H(0.9, "Team estimate")),
            H([20, 30, 60, 0], "Team estimate"),
            H(0.6, "Team estimate"),
            H(0.50, "Team estimate"),
            H(0.0, "No harvest"),
            H(0.6, "Team estimate"),
        ),
        thermal=thermal(H(3.0, "Team estimate"), H(0, "n/a"), H(-7.0, "Team estimate"), H(35.0, "n/a")),
        nitro=nitro(L(0, "Non-legume"), H(0, "Not harvested")),
        carbon=carbon(H(1.0, "Biomass given as dry matter"), H(0.0, "n/a"), H(0.0, "n/a"), H(0.30, "Team estimate")),
        erosion=erosion(H(0.20, "Not used for covers"), CN_GRAIN),
        cover_info=block(
            biomass_t_dm_ha=H(3.0, "Team estimate"),
            frost_kill_c=H(-7.0, "Team estimate"),
            latest_sowing=H([9, 15], "Team estimate (month, day)"),
            terminate_days_before_sowing=H(7, "Team estimate"),
        ),
        notes_en="Frost-killed; leaves a mulch over winter. Not related to any main crop — safe in most rotations.",
        notes_uk="Вимерзає й лишає мульчу на зиму. Не споріднена з основними культурами — безпечна в більшості сівозмін.",
    ),
    crop(
        "cover_white_mustard",
        "White mustard (cover)",
        "Гірчиця біла (покривна)",
        "cover",
        "Brassicaceae",
        cover=True,
        sow=(8, 10),
        season="cover_frostkilled",
        ret=1,
        water=water(
            (H(0.4, "Team estimate"), H(1.0, "Team estimate"), H(0.9, "Team estimate")),
            H([20, 30, 60, 0], "Team estimate"),
            H(0.7, "Team estimate"),
            H(0.50, "Team estimate"),
            H(0.0, "No harvest"),
            H(0.8, "Team estimate"),
        ),
        thermal=thermal(H(3.0, "Team estimate"), H(0, "n/a"), H(-6.0, "Team estimate"), H(35.0, "n/a")),
        nitro=nitro(L(0, "Non-legume"), H(0, "Not harvested")),
        carbon=carbon(H(1.0, "Biomass given as dry matter"), H(0.0, "n/a"), H(0.0, "n/a"), H(0.30, "Team estimate")),
        erosion=erosion(H(0.20, "Not used for covers"), CN_GRAIN),
        cover_info=block(
            biomass_t_dm_ha=H(3.0, "Team estimate"),
            frost_kill_c=H(-6.0, "Team estimate"),
            latest_sowing=H([9, 15], "Team estimate (month, day)"),
            terminate_days_before_sowing=H(7, "Team estimate"),
        ),
        notes_en="Brassica: avoid in rotations with rapeseed (clubroot, shared pests).",
        notes_uk="Хрестоцвіта: уникати в сівозмінах із ріпаком (кила, спільні шкідники).",
    ),
]

META = dict(
    version="1.14",
    note=(
        "Values tagged LITERATURE were checked against the cited tables in Nov 2026. "
        "Values tagged HEURISTIC are team estimates, analogs or regional assumptions and must be "
        "reviewed by a local agronomist."
    ),
    citations={
        "FAO-56": "Allen R.G., Pereira L.S., Raes D., Smith M. (1998). Crop evapotranspiration. FAO Irrigation and Drainage Paper 56.",
        "FAO-33": "Doorenbos J., Kassam A.H. (1979). Yield response to water. FAO Irrigation and Drainage Paper 33.",
        "FAO-66": "Steduto P., Hsiao T.C., Fereres E., Raes D. (2012). Crop yield response to water. FAO Irrigation and Drainage Paper 66.",
        "Panagos 2015": "Panagos P. et al. (2015). Estimating the soil erosion cover-management factor at the European scale. Land Use Policy 48:38-50.",
        "IPCC 2006": "IPCC (2006). Guidelines for National Greenhouse Gas Inventories, Vol. 4, Ch. 11, Table 11.2.",
        "Porter & Gawith 1999": "Porter J.R., Gawith M. (1999). Temperatures and the growth and development of wheat: a review. Eur. J. Agron. 10:23-36.",
        "Luo 2011": "Luo Q. (2011). Temperature thresholds and crop production: a review. Climatic Change 109:583-598.",
        "DüV 2020": "Düngeverordnung (2017, amended 2020), Anlage 7: Nährstoffgehalte pflanzlicher Erzeugnisse. BGBl. I 2020, 855-860.",
        "Peoples 2009": "Peoples M.B. et al. (2009). The contributions of nitrogen-fixing crop legumes to the productivity of agricultural systems. Symbiosis 48:1-17.",
        "MSU 2014": "Phillips B. (2014). Identifying and preventing freeze damage in fall vegetables. Michigan State University Extension.",
        "USDA FDC": "USDA FoodData Central (SR Legacy): water and protein content of raw products.",
        "Mohler & Johnson 2009": "Mohler C.L., Johnson S.E. (2009). Crop Rotation on Organic Farms: A Planning Manual. NRAES-177.",
    },
)


def main():
    out = Path(__file__).with_name("crops_db.json")
    ids = [c["crop_id"] for c in CROPS]
    assert len(ids) == len(set(ids)) == 43, len(ids)
    out.write_text(json.dumps(dict(meta=META, crops=CROPS), ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"wrote {out} ({len(CROPS)} crops)")


if __name__ == "__main__":
    main()
