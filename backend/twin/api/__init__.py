"""HTTP-шар двійника: лише маршрути, перевірка форми запиту (pydantic) і виклик сервісу.
Помилки перекладає на HTTP agrozone.errors (UserError → 400, NotFound → 404, джерело даних → 503)."""

from fastapi import APIRouter

from . import greenhouse, insights, irrigation, journal, ml, network, plots, rotation, season, session

router = APIRouter()
for module in (session, plots, journal, season, irrigation, network, rotation, ml, insights, greenhouse):
    router.include_router(module.router)
