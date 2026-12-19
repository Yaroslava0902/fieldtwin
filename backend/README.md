# Backend

Сервер FieldTwin (FastAPI). Запуск із кореня: `python run.py`; лише сервер: `cd backend && python -m uvicorn app:app`.

* `agrozone/` — збирання застосунку, cookie сесії, помилки, налаштування;
* `twin/` — двійник: `api/` (HTTP), `services/` (сценарії), `engine/` (обчислення), `sessions.py` (приватні сесії та копія);
* `hydrobrain/` — ядро поливу; `rotation/` — сівозміна AgroZone;
* `tests/` — `python -m pytest -q`, стиль — `ruff check .`.

Погода: сервер не звертається до Open-Meteo сам. Він відповідає `425 weather_needed`, сторінка бере запити з `/api/twin/weather/pending`,
виконує їх зі своєї IP-адреси, повертає відповіді в `/api/twin/weather/relay` і повторює запит. Клієнт, який цього не робить
(скрипт, curl), має виставити `FIELDTWIN_SERVER_METEO=1`.

Сторінки сервер роздає з `../frontend/public`, якщо тека є поруч (`FIELDTWIN_FRONTEND` — інший шлях).
