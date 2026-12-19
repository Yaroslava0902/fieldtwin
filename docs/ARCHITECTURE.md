# Архітектура FieldTwin 2.0

## Теки

`frontend/public` — сторінки, `backend` — сервер; спілкуються лише через `/api`. Шляхи модулів нижче — відносно `backend/`.

## Шари

```
app.py → agrozone.app.create_app()
          ├── /api/rotation  → rotation/api.py → rotation/service.py → rotation/engine.py, physics.py, calibration.py
          ├── /api/twin      → twin/api/*.py   → twin/container.py (Twin) → twin/services/* → twin/engine/*
          ├── /              → frontend/public/index.html       (три проєкти)
          ├── /twin          → frontend/public/twin.html (двійник, static/twin/*.js)
          ├── /agrozone      → frontend/public/agrozone.html (AgroZone, static/app.js; /rotation — стара адреса)
          └── /hydrobrain    → frontend/public/hydrobrain.html (HydroBrain і швидка порада)
```

* **engine** — чисті обчислення без сховища і HTTP: `season` (прогін сезону), `plant`, `weather`, `hydraulics`,
  `cad` (креслення → дерево), `catalog` (підгонка кривих), `dxf`, `irrigation_plan`, `calibration`, `ml_data`, `ml_lab`.
* **services** — сценарії використання: збирають дані з `Store` і HydroBrain, викликають engine, зберігають результат.
* **api** — лише перевірка форми запиту (pydantic) і виклик сервісу.
* **agrozone/errors.py** перекладає винятки на HTTP: `UserError` → 400 `{code, params}`, `NotFound` → 404, недоступне джерело → 503.

## Сесія і погода

```
браузер ── cookie ft_session ─► SessionMiddleware ─► Sessions.get(ключ) ─► Twin лише цієї сесії (data/sessions/<хеш ключа>/)
   ▲                                                        │ немає погоди в кеші сесії
   │ 425 weather_needed ◄───────────────────────────────────┘
   ├─ GET  /weather/pending ─► точні адреси Open-Meteo
   ├─ браузер сам питає Open-Meteo (своя IP-адреса)
   ├─ POST /weather/relay   ─► перевірка: запит виданий сервером, координати, межі значень ─► кеш сесії
   └─ повтор запиту

IndexedDB ◄─ GET /session/export після змін;   сервер утратив диск ─► POST /session/import (лише JSON, з перевіркою)
```

## Схема поливу → поле

`POST /network/effect`: гідравліка креслення → спосіб, площа, інтенсивність, рівномірність (DU → `ei_mult`) → сезон «за порадою» двічі,
з параметрами поля і зі схемою → мм, м³, години, гроші, стрес, урожай. «Передати полю» записує ті самі параметри в сезон.

## Потік даних двійника

```
Журнал (Store.entries)
   │ будь-яка зміна
   ▼
JournalService.resync ── події HydroBrain перебудовуються з нуля; стан = None
   │
   ├─► SeasonService.simulate ── вода (engine.season) ⇄ рослина (engine.plant) ──► вкладки Вода, Рослина, 3D, Карта
   │
   ├─► IrrigationService.advice ── HydroBrain.recommend (72 год) ──► коди дії й причин ──► текст UA/EN у браузері
   │
   └─► IrrigationService.weekly_plan
          ├── погода: онлайн — прогноз │ офлайн — роки клімату (ансамбль)
          ├── правило «за порадою» → поливи по днях (частка сценаріїв)
          └── зони з NetworkService.zones_for_field → хвилини, м³, кВт·год, грн (зони по черзі)
```

## Креслення мережі

```
креслення {nodes, source, links, emitters, zones}
   │ engine.cad.to_tree
   ├── обхід у ширину від джерела ── кільце? ──так──► UserError net_loop (id відрізка → підсвітка)
   │                                   └─ні─► дерево {nodes[parent], zones[area]}
   ├── довжина труби = 3D-відстань точок (або params.length)
   ├── зона емітера = явна або багатокутник, що містить лінію ── немає? ──► emitter_without_zone
   └── каталог: насос → a,b,c (МНК) · емітер → q_nom, p, x (log-log) · матеріал → C
   ▼
engine.hydraulics.solve ── scipy.root по витратах груп ──► тиски, витрати, CU/DU, насос, попередження-коди
   ├── system_curve, zone_compatibility, energy
   └── engine.dxf.export ──► DXF R12 (шари PIPES, PUMPS, FITTINGS, EMITTERS, ZONES, TEXT, RESULTS)
```

## Сівозміна поля

```
ділянка ─► сезони за роками ─► TO_ROTATION (культури двійника → культури FieldTwin; газон/сад пропускаються)
        ─► урожаї з журналу ─► observations (калібрування)
        ─► rotation.service.analyze ─► варіанти ─► збережений план (Store.rotation_plans)
                                                 └► наступний сезон: культура плану за роком
```

## Переклад

Сервер повертає коди (`{"code": "pressure_low", "element": "Крило А", "p": 2.39, "need": 3.5}`).
Інтерфейс тримає обидві мови поруч: `T.L({"msg.pressure_low": ["…", "…"]})`, а `T.msg(obj)` складає текст.
Мова й тема зберігаються в `localStorage` (`agz-lang`, `agz-theme`) і спільні для обох сторінок.

## ML на полі й цілісність

* `twin/engine/field_ml.py` — ML поряд із фізикою (numpy): поправка до фізики (гребенева регресія на залишках, перевірка за часом,
  вмикається лише з виграшем ≥ 5 %), аномалії (робастний z + межі водного балансу), прогноз урожаю (фізика + емпірично-байєсова
  поправка поля). Сервіс `twin/services/insights.py`, маршрути `GET /seasons/{id}/insights` і `/progress`.
* Інтерфейс: розділи (`GROUPS` у `core.js`), ML-блоки на вкладках (`insights.js`), PDF (`pdf.js`, pdfmake),
  «Довідка» рендерить markdown із `docs/` (змонтовано як `/manual`). Детально — `docs/TECHNICAL_UA.md`.

## Тести

`tests/rotation` (модель сівозміни, HTTP), `tests/hydrobrain` (ядро поливу), `tests/twin` (журнал, креслення,
каталоги, DXF, план поливу, сівозміна поля, HTTP). Синтетичний клімат — лише в тестах.
