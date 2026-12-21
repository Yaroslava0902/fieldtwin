# FieldTwin

Версія **2.6.1**. Некомерційний університетський проєкт. Три окремі проєкти під одним дахом:

| Сторінка | Що це | Хто |
|---|---|---|
| `/twin` | **Цифровий двійник** поля, саду чи теплиці: вода, ріст, мікроклімат, порада на сьогодні | Yaroslava Stetsenko |
| `/greenhouse` | **Теплиця наживо**, частина двійника: 3D-теплиця, повзунки, клімат усередині перераховується одразу | Yaroslava Stetsenko |
| `/ml` | **Фізика + дані**: гібридний прогноз вологості, порівняння й перевірки, повзунки | Yaroslava Stetsenko; дані й водний баланс — HydroBrain |
| `/agrozone` | **AgroZone**: порівняння сівозмін на 40+ роках погоди NASA (NASA Space Apps Challenge 2026) | Yaroslava Stetsenko, Mykhailo Ivantsov, Alina Shevchenko |
| `/hydrobrain` | **HydroBrain**: ядро поради поливу, порада однією формою (Lviv Data Science Summer School 2026) | Alina Shevchenko, Yaroslava Stetsenko, Maksym Klymenko, Yaroslav Dzuibenko, Ruslan Korytich, Maryna Bondarenko |

Двійник використовує HydroBrain для поради поливу і модель AgroZone для вибору наступної культури.
Допоміжні сторінки: `/fields` (мої поля), `/data` (введення таблицею). Старе посилання `/rotation` відкриває AgroZone.

## Що де лежить

| Тека | Що всередині |
|---|---|
| [`frontend/`](frontend/README.md) | сторінки, стилі й скрипти; збирачів немає, це звичайні файли |
| [`backend/`](backend/README.md) | сервер Python: API, HydroBrain, двійник, сівозміна, тести |
| `docs/` | посібник і технічна документація (їх же показує вкладка «Довідка») |
| `cloudflare/`, `wrangler.jsonc`, `Dockerfile` | розгортання |

Сторінки й сервер спілкуються лише через `/api`.

## Документація

Усе є у вкладці **«Довідка»** і в теці `docs/`:

* [`docs/USER_MANUAL_UA.md`](docs/USER_MANUAL_UA.md) — посібник користувача (зі знімками екрана);
* [`docs/TECHNICAL_UA.md`](docs/TECHNICAL_UA.md) — технічна документація: архітектура, фізика, ML і метрики, API, обмеження;
* [`docs/TESTING_UA.md`](docs/TESTING_UA.md) — протокол тестування (сценарії: `frontend/tests/qa_scenarios.py`);
* [`docs/fieldshift/MODEL.md`](docs/fieldshift/MODEL.md) — модель сівозміни; [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — шари коду.

## Запуск

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
python -m pip install -r backend/requirements.txt
python run.py                      # сам знайде вільний порт і відкриє браузер
```

`python run.py` те саме, що `python -m uvicorn app:app` у теці `backend`, але перевіряє залежності, обирає вільний порт і друкує адресу.
Адреси: `/` — головна, `/twin` — двійник, `/data` — **мої дані поливу** (окрема сторінка для введення власних поливів, вологості, опадів та імпорту таблиці),
`/agrozone` — сівозміна, `/docs` — API.

**ML-ядро HydroBrain і ML-лабораторія необов'язкові.** Для них: `python -m pip install -r backend/requirements-ml.txt` (Python 3.11+, scikit-learn 1.8.0).
Без цього все працює, а вологу прогнозує фізика (ML-ядро вимкнене, вкладка ML показує збережені результати).

### Якщо не запускається

```bash
python backend/scripts/check_env.py        # покаже версію Python, чого бракує і яку команду виконати
```

| Симптом | Причина | Що робити |
|---|---|---|
| `No matching distribution found for scikit-learn==1.8.0` | Python 3.10 або старіший | ставте `backend/requirements.txt` (без ML) або оновіть Python до 3.11+ |
| у сторінці «Немає зв'язку із сервером» | сервер не запущено, інший порт або сторінку відкрито як файл | `python run.py` і відкрийте надруковану адресу |
| `Address already in use` | порт 8000 зайнятий | `python run.py` сам візьме інший |
| «ML-ядро недоступне» у відповіді двійника | scikit-learn інакшої версії чи не встановлено | `python -m pip install scikit-learn==1.8.0` (Python 3.11+) або працюйте на фізиці |

| Змінна | Що робить |
|---|---|
| `AGROZONE_DATA` | каталог даних (поля HydroBrain, `twin.sqlite`, кеш у `cache/`); типово `agrozone_data` |
| `OPEN_METEO_API_KEY` | ключ Open-Meteo (необов'язково); з ним погоду бере сервер, а не браузер |
| `FIELDTWIN_SERVER_METEO=1` | сервер спершу сам питає Open-Meteo без ключа (для скриптів без браузера) |
| `FIELDTWIN_PUBLIC=1` | спільний сервер: лишає в ML-лабораторії тільки швидкий перерахунок (стоїть у `Dockerfile`) |
| `AGROZONE_OFFLINE=1` | без мережі: кеш джерел, а для двійника — демо-клімат ERA5-Land (завжди позначений у інтерфейсі) |

Аналіз сівозміни потребує кліматичного ряду NASA POWER (онлайн або з кешу: `python backend/scripts/prefetch_field.py 49.25 31.95`).
Без нього сервер відповідає 503 із кодом `data_unavailable`.

## Розгортання

```bash
npm ci
npm run deploy      # потрібен запущений Docker і вхід у Cloudflare (npx wrangler login)
```

Сторінки з `frontend/` роздає сам Cloudflare, контейнер із `backend/` відповідає лише на `/api`. Той самий `Dockerfile` працює і без
Cloudflare: тоді контейнер роздає й сторінки.

**Сесії.** Облікових записів немає. Кожен браузер отримує випадковий ключ у cookie, і сервер показує йому лише його ділянки, журнал,
схеми й власні культури. Хто очистить дані сайту, втратить доступ, якщо не зберіг копію («Мої поля» → «Зберегти копію у файл»).

**Диск контейнера тимчасовий.** Після 30 хв без запитів він очищується, тому сторінка тримає копію сесії у браузері та повертає її
серверу сама. 3D-скани й донавчені моделі в копію не входять. Щоб зберігати й їх, потрібен постійний диск (`FIELDTWIN_DATA`).

**Погода.** Open-Meteo рахує безкоштовний ліміт за IP-адресою, тому запити до нього виконує браузер кожного користувача зі своєї адреси.
Open-Meteo бачить цю адресу й координати ділянки. Якщо він не відповідає, сервер бере MET Norway та NASA POWER.

## Перевірка

```bash
python -m pip install -r backend/requirements-dev.txt
cd backend
python -m pytest -q        # tests/rotation, tests/hydrobrain, tests/twin
ruff check .
```

Поведінка сторінки `/data` у браузерній логіці (діалоги, форми, імпорт) перевіряється скриптом без браузера:
`AGROZONE_DATA=$(mktemp -d) python run.py --offline --no-browser` і в іншому терміналі `node frontend/tests/data_page_e2e.cjs` (потрібен Node 18+, порожній каталог даних).

«Фізика + дані»: `cd backend && python -m twin.engine.ml_hybrid` (≈ 7 хв) → `backend/twin/data/ml_hybrid.json`; ноутбук — `backend/notebooks/make_hybrid_notebook.py`.

ML-лабораторія: `cd backend && python -m twin.engine.ml_lab` (≈ 3 хв) → `backend/twin/data/ml_results_h1.json`; ноутбук — `backend/notebooks/make_notebook.py`.

## Чесні межі

* Без датчика порада орієнтовна. Демо-клімат — це справжня погода сусідньої агроточки, а не прогноз для вашого поля.
* Параметри рослини частково евристичні (у таблицях позначено джерело). Урожай — модельна оцінка для порівняння стратегій.
* Мережа має бути деревом (кільця потребують EPANET). Перекриття дощувачів — евристика.
* Службові нотатки, які HydroBrain генерує всередині, лишаються українською.
