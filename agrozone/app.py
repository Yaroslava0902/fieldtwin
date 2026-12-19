"""Збирання застосунку: API сівозмін і двійника, обробка помилок, інтерфейс. Запуск: uvicorn app:app"""

from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from hydrobrain.sources import SourceError as WeatherUnavailable
from rotation.api import router as rotation_router
from rotation.service import DataUnavailable as RotationDataUnavailable
from rotation.sources import SourceError as FieldDataUnavailable
from twin.api import router as twin_router

from . import __version__, errors

UI_DIR = Path(__file__).resolve().parent.parent / "ui"


def create_app() -> FastAPI:
    app = FastAPI(title="FieldTwin — цифровий двійник поля", version=__version__)
    # Доступ лише з того самого походження: окремий фронтенд на іншому домені тут не передбачено.
    app.add_middleware(CORSMiddleware, allow_origins=[], allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"])
    errors.register(app, (WeatherUnavailable, FieldDataUnavailable, RotationDataUnavailable))
    app.include_router(rotation_router, prefix="/api/rotation")
    app.include_router(twin_router, prefix="/api/twin")
    @app.middleware("http")
    async def revalidate_ui(request, call_next):
        """Сторінки й скрипти інтерфейсу браузер перевіряє при кожному відкритті (ETag → 304, якщо не змінились).
        Інакше після оновлення застосунку браузер міг узяти старий app.js із кешу — і сторінка зверталась до
        старих адрес API («Not Found»)."""
        response = await call_next(request)
        path = request.url.path
        if not path.startswith(("/api/", "/vendor/")):
            response.headers["Cache-Control"] = "no-cache"
        return response

    app.mount("/static", StaticFiles(directory=UI_DIR / "static"), name="static")
    app.mount("/vendor", StaticFiles(directory=UI_DIR / "vendor"), name="vendor")
    # документація (markdown + знімки екрана) для вкладки «Довідка»
    app.mount("/manual", StaticFiles(directory=UI_DIR.parent / "docs"), name="manual")

    @app.get("/", include_in_schema=False)
    def home():
        return FileResponse(UI_DIR / "home.html")

    @app.get("/twin", include_in_schema=False)
    def twin_page():
        return FileResponse(UI_DIR / "index.html")

    @app.get("/data", include_in_schema=False)
    def data_page():
        return FileResponse(UI_DIR / "data.html")

    @app.get("/agrozone", include_in_schema=False)
    @app.get("/rotation", include_in_schema=False)  # адреса з попередніх версій
    def rotation_page():
        return FileResponse(UI_DIR / "rotation.html")

    @app.get("/hydrobrain", include_in_schema=False)
    def hydrobrain_page():
        return FileResponse(UI_DIR / "hydrobrain.html")

    @app.get("/fields", include_in_schema=False)
    def fields_page():
        return FileResponse(UI_DIR / "fields.html")

    @app.get("/favicon.ico", include_in_schema=False)
    def favicon():
        return FileResponse(UI_DIR / "static" / "img" / "logo.svg", media_type="image/svg+xml")

    return app
