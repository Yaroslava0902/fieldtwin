"""Збирання застосунку: API сівозмін і двійника, сесії, обробка помилок і (якщо є поруч) інтерфейс з теки frontend.

На Cloudflare інтерфейс роздає сам Cloudflare, а сюди доходять лише /api. Локально й у звичайному контейнері цей самий
сервер роздає ще й frontend/public. Запуск із теки backend: uvicorn app:app"""

import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import MutableHeaders

from hydrobrain.sources import SourceError as WeatherUnavailable
from rotation.api import router as rotation_router
from rotation.service import DataUnavailable as RotationDataUnavailable
from rotation.sources import SourceError as FieldDataUnavailable
from twin import sessions
from twin.api import deps
from twin.api import router as twin_router
from twin.engine.weather_sources import NeedBrowser

from . import __version__, errors

ROOT = Path(__file__).resolve().parents[2]
UI_DIR = Path(os.environ.get("FIELDTWIN_FRONTEND") or ROOT / "frontend" / "public")
DOCS_DIR = Path(os.environ.get("FIELDTWIN_DOCS") or ROOT / "docs")
PAGES = {"/": "index", "/twin": "twin", "/agrozone": "agrozone", "/hydrobrain": "hydrobrain", "/fields": "fields",
         "/data": "data", "/greenhouse": "greenhouse", "/ml": "ml",
         "/rotation": "agrozone"}  # /rotation — адреса з попередніх версій
MAX_BODY = 16 * 1024 * 1024


class SessionMiddleware:
    """Ключ сесії з cookie → contextvar для twin.api.deps; нового відвідувача позначає новим випадковим ключем.
    Відповідь несе заголовок X-Weather-Needed, коли браузер має принести погоду з Open-Meteo."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or not scope["path"].startswith("/api/"):
            return await self.app(scope, receive, send)
        request = Request(scope)
        size = request.headers.get("content-length", "0")
        if not size.isdigit() or int(size) > MAX_BODY:
            return await JSONResponse(dict(detail="Завеликий запит", code="too_large"), status_code=413)(scope, receive, send)
        key = request.cookies.get(sessions.COOKIE)
        fresh = not sessions.valid_key(key)
        ctx = dict(key=sessions.new_key() if fresh else key, twin=None)
        token = sessions.current.set(ctx)

        async def send_with_session(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["Cache-Control"] = "no-store"
                headers["X-FieldTwin"] = __version__  # сторінка звіряє зі своєю версією і пропонує оновитися
                twin = deps._override or ctx["twin"]
                if twin is not None and twin.brain.sources.pending():
                    headers["X-Weather-Needed"] = "1"
                if fresh and ctx["twin"] is not None:
                    secure = scope.get("scheme") == "https" or request.headers.get("x-forwarded-proto") == "https"
                    cookie = f"{sessions.COOKIE}={ctx['key']}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax"
                    headers.append("Set-Cookie", cookie + ("; Secure" if secure else ""))
            await send(message)

        try:
            await self.app(scope, receive, send_with_session)
        finally:
            sessions.current.reset(token)


def create_app() -> FastAPI:
    app = FastAPI(title="FieldTwin — цифровий двійник поля", version=__version__)
    # Доступ лише з того самого походження: окремий фронтенд на іншому домені тут не передбачено.
    app.add_middleware(CORSMiddleware, allow_origins=[], allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"])
    errors.register(app, (WeatherUnavailable, FieldDataUnavailable, RotationDataUnavailable), NeedBrowser)
    app.include_router(rotation_router, prefix="/api/rotation")
    app.include_router(twin_router, prefix="/api/twin")
    app.add_middleware(SessionMiddleware)
    if UI_DIR.is_dir():
        _serve_frontend(app)
    return app


def _serve_frontend(app: FastAPI) -> None:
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
    if DOCS_DIR.is_dir():  # markdown і знімки для вкладки «Довідка»
        app.mount("/manual", StaticFiles(directory=DOCS_DIR), name="manual")
    for url, name in PAGES.items():
        app.add_api_route(url, _page(name), include_in_schema=False)

    @app.get("/favicon.ico", include_in_schema=False)
    def favicon():
        return FileResponse(UI_DIR / "static" / "img" / "logo.svg", media_type="image/svg+xml")


def _page(name: str):
    return lambda: FileResponse(UI_DIR / f"{name}.html")
