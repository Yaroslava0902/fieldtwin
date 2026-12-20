# Frontend

Сторінки FieldTwin: HTML, CSS і звичайні скрипти без збирача.

* `public/` — `index.html` (головна), `twin.html`, `agrozone.html`, `greenhouse.html`, `hydrobrain.html`, `fields.html`, `data.html`;
  `static/twin/*.js` — модулі двійника, `static/app.js` — AgroZone, `vendor/` — бібліотеки.
* `static/twin/core.js` — єдине місце, яке говорить із сервером (`T.api`): сесія, копія в IndexedDB, погода з Open-Meteo.
* `static/twin/effect.js` — панель «Що ця схема дає полю».
* `static/twin/gh_model.js` — модель теплиці в браузері, копія `backend/twin/engine/greenhouse.py`: змінюєте одну, змініть і другу
  (звіряє `backend/tests/twin/test_greenhouse_js.py`); `gh_ui.js` — повзунки й графіки, `gh_scene.js` — 3D, `greenhouse.js` — сторінка.
* `static/twin/mlx.js` — сторінка `/ml` «Фізика + дані».
* `build.mjs` — складає `public/` і `docs/` у `dist/` для Cloudflare (`npm run build` у корені).
* `tests/` — перевірки сторінок проти запущеного сервера.

Локально сторінки роздає сервер: `python run.py` у корені. Файл, відкритий подвійним кліком, не працюватиме: йому потрібен `/api`.
