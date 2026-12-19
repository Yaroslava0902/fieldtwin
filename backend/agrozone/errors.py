"""Помилки, які бачить користувач, і їх переклад на HTTP — в одному місці для всього застосунку.

Сервіси кидають звичайні доменні винятки:
  ValueError (зокрема UserError) → 400, LookupError → 404, FileNotFoundError → 404 (немає файлу сезону),
  джерела даних недоступні → 503.
UserError несе код повідомлення і параметри: інтерфейс складає текст мовою користувача (UA/EN) за кодом;
необов'язковий текст винятку — лише для журналів і тестів.
"""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse


class UserError(ValueError):
    """Помилка вводу з кодом для перекладу: UserError("crop_unknown", crop="x")."""

    def __init__(self, code: str, message: str | None = None, **params):
        super().__init__(message or " ".join([code, *(f"{k}={v}" for k, v in params.items())]))
        self.code, self.params = code, params


class NotFound(LookupError):
    """Об'єкт не знайдено (ділянка, сезон, запис, схема…)."""

    def __init__(self, what: str, key: str):
        super().__init__(f"{what}: {key}")
        self.what, self.key = what, key


def _body(message: str, code: str | None = None, **params) -> dict:
    out = {"detail": message}
    if code:
        out.update(code=code, params=params)
    return out


def register(app: FastAPI, unavailable: tuple[type[Exception], ...], need_browser: type[Exception] | None = None) -> None:
    @app.exception_handler(UserError)
    async def user_error(_: Request, exc: UserError):
        return JSONResponse(_body(str(exc), exc.code, **exc.params), status_code=400)

    @app.exception_handler(ValueError)
    async def bad_request(_: Request, exc: ValueError):
        return JSONResponse(_body(str(exc)), status_code=400)

    @app.exception_handler(NotFound)
    async def not_found(_: Request, exc: NotFound):
        return JSONResponse(_body(str(exc), "not_found", what=exc.what, key=exc.key), status_code=404)

    @app.exception_handler(LookupError)
    async def lookup(_: Request, exc: LookupError):
        return JSONResponse(_body(str(exc), "not_found"), status_code=404)

    @app.exception_handler(FileNotFoundError)
    async def missing_file(_: Request, exc: FileNotFoundError):
        return JSONResponse(_body("Сезон не знайдено", "not_found", what="season"), status_code=404)

    if need_browser is not None:

        @app.exception_handler(need_browser)
        async def weather_needed(_: Request, exc: Exception):
            # нова сторінка цього тексту не показує: вона приносить погоду (GET /weather/pending) і повторює запит;
            # побачить його лише той, у кого відкрито сторінку з попередньої версії
            body = _body("Сайт оновився, а ця сторінка ще стара. Оновіть її (Ctrl+F5 або потягніть вниз на телефоні).",
                         "weather_needed")
            return JSONResponse(body, status_code=425)

    for exc_type in unavailable:

        @app.exception_handler(exc_type)
        async def data_unavailable(_: Request, exc: Exception):
            return JSONResponse(_body(f"Джерело даних недоступне: {exc}", "data_unavailable"), status_code=503)
