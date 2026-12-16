"""HTTP-маршрути сівозмін. Уся логіка — у rotation.service; помилки перекладає на HTTP застосунок (agrozone.app)."""

from fastapi import APIRouter

from . import service
from .schemas import AnalyzeIn, SatIn, ScenarioIn

router = APIRouter(tags=["rotation"])


@router.get("/health")
def health():
    return service.health()


@router.get("/params")
def params():
    return service.params()


@router.get("/crops")
def crops():
    return service.crops()


@router.get("/soils")
def soils():
    return service.soils()


@router.post("/analyze")
def analyze(body: AnalyzeIn):
    return service.analyze(body)


@router.post("/scenario")
def scenario(body: ScenarioIn):
    return service.scenario(body.analysis_id, body.precip_delta_pct, body.temp_delta_c)


@router.post("/satellite/start")
def satellite_start(body: SatIn):
    return service.satellite(body.analysis_id, start=True)


@router.post("/satellite/status")
def satellite_status(body: SatIn):
    return service.satellite(body.analysis_id, start=False)
