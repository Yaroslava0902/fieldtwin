"""Аналіз сівозміни без HTTP: перевірка запиту, дані поля (клімат, ґрунт, рельєф), прогін моделі, сценарії.

Помилки — доменні винятки (InvalidRequest, AnalysisNotFound, DataUnavailable); HTTP-коди призначає застосунок.
Цей модуль використовують і маршрути /api/rotation, і двійник (сівозміна конкретної ділянки).
"""

from __future__ import annotations

import time

from agrozone.settings import get_settings

from . import calibration as cal
from . import engine as eng
from . import field_data as nc
from . import physics as ap
from .analysis_store import AnalysisStore
from .schemas import AnalyzeIn
from .serialization import to_jsonable
from .soil_catalog import NAMES_EN as SOIL_NAMES_EN
from .soil_catalog import SOILS_UA


class InvalidRequest(ValueError):
    """Некоректний запит аналізу (HTTP 400)."""


class AnalysisNotFound(LookupError):
    """Аналіз застарів або не існує (HTTP 404)."""


class DataUnavailable(RuntimeError):
    """Немає даних поля: мережа недоступна й кешу немає (HTTP 503)."""


settings = get_settings()
CACHE_DIR = str(settings.cache_dir)
OFFLINE = settings.offline

client = nc.NasaClient(CACHE_DIR, offline=OFFLINE)
MAX_STORE = 24
_STORE = AnalysisStore(MAX_STORE)
clean = to_jsonable


def _remember(state):
    return _STORE.remember(state)


def _get(aid):
    st = _STORE.get(aid)
    if st is None:
        raise AnalysisNotFound("Analysis expired — please run it again")
    return st


def _validate(body: AnalyzeIn, crops):
    if not body.rotation or not (1 <= len(body.rotation) <= 6):
        raise InvalidRequest("Current rotation: 1-6 crops")
    for s in body.rotation:
        if s.crop not in crops or crops[s.crop]["is_cover_crop"]:
            raise InvalidRequest(f"Unknown main crop: {s.crop}")
        if s.cover and (s.cover not in crops or not crops[s.cover]["is_cover_crop"]):
            raise InvalidRequest(f"Unknown cover crop: {s.cover}")
    if body.constraints.irrigation not in ("rainfed", "limited", "full"):
        raise InvalidRequest("irrigation must be rainfed | limited | full")
    c = body.constraints
    if c.tillage not in ("conventional", "reduced", "no_till"):
        raise InvalidRequest("tillage must be conventional | reduced | no_till")
    if c.irrigation_method not in ("surface", "sprinkler", "drip"):
        raise InvalidRequest("irrigation_method must be surface | sprinkler | drip")
    if c.mulch not in ("none", "organic", "plastic"):
        raise InvalidRequest("mulch must be none | organic | plastic")
    if c.cover_policy not in ("none", "slopes", "gap"):
        raise InvalidRequest("cover_policy must be none | slopes | gap")
    if c.min_income_ratio is not None and not (0.3 <= c.min_income_ratio <= 1.5):
        raise InvalidRequest("min_income_ratio must be within 0.3-1.5")
    for cid in list(c.must_include) + list(c.excluded):
        if cid not in crops or crops[cid]["is_cover_crop"]:
            raise InvalidRequest(f"Unknown main crop: {cid}")
    if set(c.must_include) & set(c.excluded):
        raise InvalidRequest("A crop cannot be both required and excluded")
    if len(c.must_include) > 3:
        raise InvalidRequest("At most 3 required crops")
    for o in body.observations:
        if o.crop not in crops or crops[o.crop]["is_cover_crop"]:
            raise InvalidRequest(f"Unknown crop in your yields: {o.crop}")
    if body.ranking and any(k not in eng.CRITERIA for k in body.ranking):
        raise InvalidRequest(f"ranking may contain only {eng.CRITERIA}")


def _location(body: AnalyzeIn):
    area = None
    if body.polygon and len(body.polygon) >= 3:
        lat, lon = nc.centroid(body.polygon)
        area = nc.polygon_area_ha(body.polygon)
    elif body.lat is not None and body.lon is not None:
        lat, lon = body.lat, body.lon
    else:
        raise InvalidRequest("Give a point (lat, lon) or a polygon")
    if not (-60 <= lat <= 75 and -180 <= lon <= 180):
        raise InvalidRequest("Coordinates out of range")
    return round(lat, 5), round(lon, 5), area


def _build_ctx(body: AnalyzeIn, lat, lon, area):
    try:
        crops = eng.crops_dict(body.econ_overrides, body.crop_overrides)
    except ValueError as e:
        raise InvalidRequest(str(e)) from e
    _validate(body, crops)
    started = time.time()
    try:
        climate, climate_info = client.climate(lat, lon)
    except Exception as error:
        raise DataUnavailable(f"NASA POWER is unavailable and nothing is cached for this field: {error}") from error
    soil, soil_info = client.soil(lat, lon, body.soil)
    slope_pct, slope_source, slope_info = client.slope(lat, lon, body.slope)
    weights = eng.roc_weights(body.ranking) if body.ranking else eng.normalize_weights(body.weights)
    return eng.FieldContext(
        climate=climate,
        soil=soil,
        slope_pct=slope_pct,
        slope_source=slope_source,
        constraints=_model_constraints(body.constraints),
        weights=weights,
        crops=crops,
        lat=lat,
        lon=lon,
        area_ha=area,
        sources={
            "climate": climate_info,
            "soil": soil_info,
            "slope": slope_info,
            "data_seconds": round(time.time() - started, 1),
        },
        satellite=client.cached_satellite(lat, lon),
    )


def _model_constraints(constraints):
    """Convert API lists to the tuples used by the rotation model."""
    return eng.Constraints(
        irrigation=constraints.irrigation,
        quota_mm=constraints.quota_mm,
        tillage=constraints.tillage,
        residues_retained=constraints.residues_retained,
        equipment=tuple(constraints.equipment),
        allow_legumes=constraints.allow_legumes,
        allow_covers=constraints.allow_covers,
        allow_perennials=constraints.allow_perennials,
        excluded=tuple(constraints.excluded),
        slope_length_m=constraints.slope_length_m,
        irrigation_method=constraints.irrigation_method,
        mulch=constraints.mulch,
        cover_policy=constraints.cover_policy,
        must_include=tuple(constraints.must_include),
        min_income_ratio=constraints.min_income_ratio,
        risk_not_worse=constraints.risk_not_worse,
        manure_t_ha=constraints.manure_t_ha,
    )


def _overrides(body: AnalyzeIn):
    try:
        ap.validate_overrides(body.params)
    except ValueError as e:
        raise InvalidRequest(str(e)) from e
    return ap.param_overrides(body.params)


def _run_analysis(body: AnalyzeIn, ctx):
    """Калібрування за врожаями користувача (якщо є), прогін моделі, стан для подальших сценаріїв."""
    slots = [s.model_dump() for s in body.rotation]
    calib = None
    if body.observations:
        corr, calib = cal.fit_for_context(ctx, slots, [o.model_dump() for o in body.observations])
        ctx.correction = corr
    t0 = time.time()
    out, state = eng.analyze(ctx, slots)
    out["sources"]["model_seconds"] = round(time.time() - t0, 1)
    out["calibration"] = calib
    state.update(ctx=ctx, body=body, calibration=calib)
    return out, state


# ---------------------------------------------------------------------------- публічні операції
def analyze(body: AnalyzeIn) -> dict:
    lat, lon, area = _location(body)
    with _overrides(body):
        ctx = _build_ctx(body, lat, lon, area)
        out, state = _run_analysis(body, ctx)
    out["satellite"] = ctx.satellite
    out["analysis_id"] = _remember(state)
    return clean(out)


def scenario(analysis_id: str, precip_delta_pct: float, temp_delta_c: float) -> dict:
    st = _get(analysis_id)
    if not (-50 <= precip_delta_pct <= 50 and -2 <= temp_delta_c <= 6):
        raise InvalidRequest("Scenario out of range")
    ctx = st["ctx"]
    with _overrides(st["body"]):
        climate = ctx.climate.with_scenario(precip_delta_pct, temp_delta_c)
        t0 = time.time()
        out = eng.rerun(st, ctx, climate=climate)
    out["sources"]["model_seconds"] = round(time.time() - t0, 2)
    out.update(
        calibration=st.get("calibration"),
        analysis_id=analysis_id,
        satellite=ctx.satellite,
        scenario=dict(precip_delta_pct=precip_delta_pct, temp_delta_c=temp_delta_c),
    )
    return clean(out)


def satellite(analysis_id: str, start: bool) -> dict:
    context = _get(analysis_id)["ctx"]
    fetch = client.start_satellite if start else client.poll_satellite
    try:
        response = fetch(context.lat, context.lon)
    except Exception as error:  # noqa: BLE001 — будь-яка відмова ORNL означає «дані недоступні»
        raise DataUnavailable(f"NASA ORNL: {error}") from error
    if response.get("status") == "done":
        context.satellite = response["result"]
    return clean(response)


def health() -> dict:
    return dict(ok=True, offline=OFFLINE, cached_analyses=len(_STORE))


def params() -> dict:
    """Реєстр параметрів моделі (типові значення) і поля культур, які може змінити експерт."""
    return clean(
        dict(params=ap.params_table(), crop_editable={k: list(v) for k, v in eng.CROP_EDITABLE.items()}, criteria=eng.CRITERIA)
    )


def crops() -> dict:
    db = eng.load_db()
    return dict(meta=db["meta"], crops=db["crops"])


def soils() -> list[dict]:
    return [
        dict(
            key=k,
            name_uk=v["name_uk"],
            name_en=SOIL_NAMES_EN.get(k, v["name_uk"]),
            zone=v.get("zone", ""),
            sand=v["sand"],
            clay=v["clay"],
            om=v["om"],
        )
        for k, v in SOILS_UA.items()
    ]


def clear_cache() -> None:
    _STORE.clear()
