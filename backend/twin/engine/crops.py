"""Єдиний каталог культур: HydroBrain (рушій поливу) + порівняння з базою FieldTwin + «середня рослина».

Рушій поливу бере значення з hydrobrain.databases.CROPS. Значення FieldTwin (rotation/data/crops_db.json)
показуються поруч: де вони розходяться, це видно, а не ховається. Культури користувача реєструються в CROPS
під ключем custom_<slug> і зберігаються в SQLite.
"""

from __future__ import annotations

import json
import re
import statistics
import uuid
from pathlib import Path

from hydrobrain import databases
from hydrobrain import params as hb_params

GROUPS = {
    "dacha": ["tomato", "cucumber", "potato", "lawn"],
    "field": ["winter_wheat", "maize", "sunflower"],
    "orchard": ["apple", "cherry", "grape"],
}
GENERIC_ID = "generic_average"
# Культури, яких немає в HydroBrain, але які двійник додає до каталогу. Фізика та сама (FAO-56): це лише нові рядки
# довідника. Вишня у FAO-56 (табл. 11, 12, 17, 22) згрупована разом із яблунею і грушею — значення ті самі.
EXTRA = {
    "cherry": dict(
        name_uk="Вишня / черешня (сад)",
        kc_ini=0.45,
        kc_mid=0.95,
        kc_end=0.70,
        kcb_ini=0.35,
        kcb_mid=0.90,
        kcb_end=0.65,
        h=4.0,
        zr=(1.00, 1.80),
        p=0.50,
        stages=(20, 70, 90, 30),
        ece_thr=1.0,
        b=18.0,
        ky=1.0,
        t_card=(5.0, 23.0, 33.0),
        t_typ=16.0,
        ph_opt=(6.0, 7.5),
        sensitive=(0.25, 0.50),
        cover="orchard",
        season="cool",
        winter=False,
    )
}
# джерело параметрів (код; текст — в інтерфейсі): вишня — FAO-56 табл. 11/12/17/22, група «яблуні, вишні, груші»
EXTRA_SOURCE = {"cherry": "fao56_pome_group"}
_AGRO_DB = Path(__file__).resolve().parents[2] / "rotation" / "data" / "crops_db.json"

# ключі Hydro, які користувач може змінювати, і межі (мін, макс)
EDITABLE = {
    "kc_ini": (0.1, 1.3),
    "kc_mid": (0.4, 1.5),
    "kc_end": (0.1, 1.3),
    "kcb_ini": (0.05, 1.2),
    "kcb_mid": (0.3, 1.4),
    "kcb_end": (0.05, 1.2),
    "h": (0.05, 6.0),
    "p": (0.1, 0.9),
    "ky": (0.2, 1.8),
    "ece_thr": (0.5, 10.0),
    "zr": None,
    "stages": None,
}
# відповідність ключів Hydro → FieldTwin для порівняння
_PAIRS = {"kc_ini": "kc_ini", "kc_mid": "kc_mid", "kc_end": "kc_end", "p": "depletion_p", "ky": "ky", "h": "height_m"}


def _agro_db() -> dict:
    try:
        return {c["crop_id"]: c for c in json.loads(_AGRO_DB.read_text(encoding="utf-8"))["crops"]}
    except (OSError, ValueError, KeyError):
        return {}


def generic_params() -> dict:
    """«Середня рослина»: медіана числових параметрів усіх вбудованих культур (шаблон, не вимір)."""
    base = {k: v for k, v in databases.CROPS.items() if not k.startswith("custom_") and k != GENERIC_ID and k not in EXTRA}
    out = {}
    for key in next(iter(base.values())):
        vals = [c[key] for c in base.values() if key in c]
        if all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in vals):
            out[key] = round(statistics.median(vals), 3)
        elif all(isinstance(v, (tuple, list)) for v in vals):
            out[key] = tuple(round(statistics.median(x), 3) for x in zip(*vals))
        else:  # текстові ознаки: нейтральний вибір для «середньої» просапної культури
            out[key] = {"cover": "row", "season": "warm"}.get(key, statistics.mode(vals))
    out["name_uk"] = "Середня рослина (шаблон)"
    return out


def _offer_in_form(cid: str, name_uk: str) -> None:
    """Список культур у схемі параметрів HydroBrain збирається при імпорті — додаємо нову культуру й туди."""
    for spec in hb_params.CATALOG:
        if spec.key == "crop":
            spec.options[cid] = name_uk


# Англійські назви культур HydroBrain (у його довіднику лише українські) — для перемикача мови інтерфейсу.
NAMES_EN = {
    "maize": "Grain maize",
    "sunflower": "Sunflower",
    "winter_wheat": "Winter wheat",
    "spring_barley": "Spring barley",
    "soybean": "Soybean",
    "winter_rapeseed": "Winter rapeseed",
    "sugar_beet": "Sugar beet",
    "potato": "Potato",
    "tomato": "Tomato",
    "cucumber": "Cucumber",
    "pepper": "Sweet pepper",
    "onion": "Onion",
    "cabbage": "Cabbage",
    "carrot": "Carrot",
    "strawberry": "Strawberry",
    "peas": "Peas",
    "green_beans": "Green beans",
    "watermelon": "Watermelon",
    "grape": "Grapevine",
    "apple": "Apple orchard",
    "lawn": "Lawn (cool-season grass)",
    "cherry": "Cherry orchard",
    GENERIC_ID: "Average plant (template)",
}


def name_en(cid: str) -> str:
    return NAMES_EN.get(cid) or databases.CROPS.get(cid, {}).get("name_uk", cid)


def known_ids(store=None) -> set[str]:
    _ensure_generic()
    if store is not None:
        load_custom(store)
    own = {c["id"] for c in store.custom_crops()} if store is not None else set()
    return {c for c in databases.CROPS if not c.startswith("custom_")} | own  # чужі власні культури не показуємо


def register_generic() -> None:
    databases.CROPS[GENERIC_ID] = generic_params()
    _offer_in_form(GENERIC_ID, databases.CROPS[GENERIC_ID]["name_uk"])
    for cid, c in EXTRA.items():
        databases.CROPS.setdefault(cid, dict(c))
        _offer_in_form(cid, c["name_uk"])


def _ensure_generic() -> None:
    if GENERIC_ID not in databases.CROPS:
        register_generic()


def register_custom(entry: dict) -> None:
    databases.CROPS[entry["id"]] = dict(databases.CROPS[entry["base"]], name_uk=entry["name_uk"], **entry["params"])


def form_options(store) -> dict:
    """Культури для форми параметрів: вбудовані й власні цієї сесії."""
    names = {c: p["name_uk"] for c, p in databases.CROPS.items() if not c.startswith("custom_")}
    return {**names, **{c["id"]: c["name_uk"] for c in store.custom_crops()}}


def _clean(params: dict) -> dict:
    out = {}
    for k, v in params.items():
        if k not in EDITABLE:
            raise ValueError(f"Параметр {k!r} не можна змінювати. Дозволено: {', '.join(EDITABLE)}")
        if k == "stages":
            if len(v) != 4 or any(int(x) <= 0 for x in v):
                raise ValueError("stages: потрібні 4 додатні числа (діб у фазах)")
            out[k] = tuple(int(x) for x in v)
        elif k == "zr":
            if len(v) != 2 or not (0.05 <= float(v[0]) <= float(v[1]) <= 3.0):
                raise ValueError("zr: потрібні [мін, макс] глибини коренів у метрах, 0.05 ≤ мін ≤ макс ≤ 3")
            out[k] = (float(v[0]), float(v[1]))
        else:
            lo, hi = EDITABLE[k]
            if not lo <= float(v) <= hi:
                raise ValueError(f"{k}: значення має бути в межах {lo}…{hi}")
            out[k] = float(v)
    return out


def create_custom(store, name_uk: str, base: str, params: dict) -> dict:
    if base not in databases.CROPS:
        raise ValueError(f"Невідома базова культура: {base!r}")
    name_uk = (name_uk or "").strip()
    if not name_uk:
        raise ValueError("Потрібна назва культури")
    clean = _clean(params or {})
    slug = re.sub(r"[^a-z0-9]+", "_", name_uk.lower().encode("ascii", "ignore").decode()).strip("_")
    entry = dict(id=f"custom_{(slug or 'crop')[:24]}_{uuid.uuid4().hex[:10]}", name_uk=name_uk, base=base, params=clean)
    store.save_crop(
        entry["id"], name_uk, base, {k: list(v) if isinstance(v, tuple) else v for k, v in clean.items()}, sorted(clean)
    )
    register_custom(entry)
    return describe(entry["id"], store)


def load_custom(store) -> None:
    for c in store.custom_crops():
        register_custom(dict(c, params={k: tuple(v) if isinstance(v, list) else v for k, v in c["params"].items()}))


def describe(cid: str, store=None) -> dict:
    """Параметри культури, що їх використовує рушій, + порівняння з FieldTwin і список розбіжностей."""
    _ensure_generic()
    if cid not in databases.CROPS:
        raise KeyError(cid)
    h = databases.CROPS[cid]
    grp = next(
        (g for g, ids in GROUPS.items() if cid in ids),
        "custom" if cid.startswith("custom_") else "template" if cid == GENERIC_ID else "other",
    )
    used = {k: (list(v) if isinstance(v, tuple) else v) for k, v in h.items()}
    a = _agro_db().get(cid)
    agro, diffs = None, []
    if a:
        w = a.get("water_phenology", {})
        agro = {k: w.get(src) for k, src in _PAIRS.items()}
        agro["stages"], agro["zr_max"] = w.get("stage_days"), w.get("root_depth_m")
        for k in _PAIRS:
            if agro[k] is not None and k in h and abs(float(h[k]) - float(agro[k])) > 1e-9:
                diffs.append(dict(param=k, used=h[k], agrozone=agro[k]))
        if agro["stages"] and list(agro["stages"]) != list(h["stages"]):
            diffs.append(dict(param="stages", used=list(h["stages"]), agrozone=list(agro["stages"])))
    out = dict(
        id=cid,
        name_uk=h["name_uk"],
        name_en=name_en(cid),
        group=grp,
        params=used,
        agrozone=agro,
        differences=diffs,
        in_agrozone=bool(a),
        source=EXTRA_SOURCE.get(cid) or ("fao56" if grp not in ("custom", "template") else grp),
    )
    if cid.startswith("custom_") and store:
        c = next((x for x in store.custom_crops() if x["id"] == cid), None)
        if c:
            out.update(base=c["base"], changed=c["changed"])
    from . import calendar as cal

    ci = cal.info(out.get("base") or cid)
    out.update(perennial=ci["kind"] == "perennial", season_kind=ci["kind"], transplant=bool(ci.get("transplant")))
    return out


def catalog(store=None) -> list[dict]:
    _ensure_generic()
    ids = [i for ids in GROUPS.values() for i in ids] + [GENERIC_ID]
    ids += [k for k in databases.CROPS if k not in ids and not k.startswith("custom_")]  # інші культури HydroBrain
    ids += [c["id"] for c in (store.custom_crops() if store else [])]
    return [describe(i, store) for i in ids]
