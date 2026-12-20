/* Двійник поля — ядро інтерфейсу: переклад (UA/EN), запити до сервера, стан, вибір ділянки й сезону, вкладки.
   Кожна вкладка — модуль T.tab(name, {build(main), show()}): build малює розмітку мовою користувача,
   show підвантажує дані. При зміні мови вкладки перебудовуються. Без збирачів — звичайні скрипти. */
"use strict";
const T = (window.T = { API: "/api/twin", state: { tree: [], fid: null, plotId: null, crops: [], season: null, charts: {} } });

/* ---------------------------------------------------------------- переклад */
const I18N = { lang: document.documentElement.lang === "en" ? "en" : "uk", dict: {} };
/* T.L({ key: ["українською", "English"] }) — обидві мови поруч; значення може бути функцією (p) => рядок */
T.L = (entries) => Object.assign(I18N.dict, entries);
T.lang = () => I18N.lang;
T.useLang = (lang) => { I18N.lang = lang === "en" ? "en" : "uk"; };
T.t = function (key, p = {}) {
  const entry = I18N.dict[key];
  if (!entry) return key;
  const v = entry[I18N.lang === "en" ? 1 : 0];
  if (typeof v === "function") return v(p);
  return v.replace(/\{(\w+)\}/g, (m, k) => (p[k] == null ? m : typeof p[k] === "number" ? T.fmt(p[k], 2) : p[k]));
};
/* повідомлення сервера {code, ...params} → текст мовою користувача */
T.msg = function (m) {
  if (m == null) return "";
  if (typeof m === "string") return I18N.dict["msg." + m] ? T.t("msg." + m) : m;
  return I18N.dict["msg." + m.code] ? T.t("msg." + m.code, m) : m.code;
};
T.locale = () => (I18N.lang === "en" ? "en-GB" : "uk-UA");
T.fmt = (x, d = 1) => (x == null || Number.isNaN(Number(x)) ? "—" : (Math.abs(Number(x)) < 0.5 * 10 ** -d ? 0 : Number(x)).toLocaleString(T.locale(), { maximumFractionDigits: d, minimumFractionDigits: 0 }));
T.date = (iso) => new Date(iso.length <= 10 ? iso + "T12:00:00" : iso).toLocaleDateString(T.locale(), { day: "2-digit", month: "2-digit" });
T.dateLong = (iso) => new Date(iso.length <= 10 ? iso + "T12:00:00" : iso).toLocaleDateString(T.locale(), { weekday: "short", day: "numeric", month: "short" });
T.dateFull = (iso) => (iso ? new Date(String(iso).length <= 10 ? iso + "T12:00:00" : iso).toLocaleDateString(T.locale(), { day: "numeric", month: "long" }) : "—");
T.dateTime = (iso) => new Date(iso).toLocaleString(T.locale(), { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
T.hhmm = (h) => `${String(Math.floor(h) % 24).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
/* «зараз» обраного сезону: ділянка-приклад має власну дату */
T.asOf = () => { for (const p of T.state.tree) for (const s of p.seasons) if (s.field_id === T.state.fid) return (s.meta || {}).as_of || null; return null; };
T.now = () => (T.asOf() ? new Date(T.asOf()) : new Date());
T.localInput = function (d = T.now()) { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

/* ---------------------------------------------------------------- DOM */
T.$ = (id) => document.getElementById(id);
/* умовні діти (cond ? el : null) просто пропускаються */
T.el = function el(tag, attrs = {}, ...kids) {
  const svg = ["svg", "g", "path", "rect", "circle", "line", "polyline", "polygon", "text", "ellipse", "title", "defs", "marker", "pattern", "tspan", "use", "foreignObject"].includes(tag);
  const n = svg ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
    else if (k === "value" && !svg) n.value = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(String(k)));
  return n;
};
T.fill = (node, ...kids) => { node.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false)); return node; };
T.css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
T.days = (n) => { if (T.lang() === "en") return `${n} ${+n === 1 ? "day" : "days"}`; const a = Math.abs(n) % 100, b = a % 10; return `${n} ${a > 10 && a < 20 ? "днів" : b === 1 ? "день" : b > 1 && b < 5 ? "дні" : "днів"}`; };
T.kpi = (value, label) => T.el("div", { class: "kpi" }, T.el("b", {}, value), T.el("span", {}, label));
T.field = (id, label, input) => T.el("div", {}, T.el("label", { for: id }, label), input);
/* вибір файлу мовою застосунку (рідний <input type=file> показує мову браузера, напр. російську) */
T.L({ "file.pick": ["Обрати файл", "Choose file"], "file.none": ["Файл не обрано", "No file chosen"] });
T.fileInput = function (id, accept, onFile) {
  const name = T.el("span", { class: "file-name" }, T.t("file.none"));
  const input = T.el("input", { id, type: "file", accept, class: "file-hidden", tabindex: "-1",
    onchange: (e) => { const f = e.target.files[0]; name.textContent = f ? f.name : T.t("file.none"); if (f && onFile) onFile(f); } });
  const btn = T.el("button", { type: "button", class: "file-btn", onclick: () => input.click() }, T.t("file.pick"));
  const box = T.el("div", { class: "file-pick" }, btn, name, input);
  box.input = input;
  return box;
};
/* пояснення колонок таблиці імпорту + кнопки «шаблон» і «приклад» (спільне для журналу і «Моїх даних») */
T.L({
  "csv.tpl": ["⤓ Порожній шаблон", "⤓ Empty template"], "csv.example": ["⤓ Приклад сезону (85 рядків)", "⤓ Example season (85 rows)"],
  "csv.cols": ["Які колонки є в таблиці", "Which columns the table has"],
  "csv.c.col": ["Колонка", "Column"], "csv.c.what": ["Що означає", "Meaning"], "csv.c.ex": ["Приклад", "Example"],
  "csv.c.time": ["дата і час (обов'язково)", "date and time (required)"],
  "csv.c.theta": ["вологість ґрунту з датчика, %", "soil moisture from the sensor, %"],
  "csv.c.depth_cm": ["глибина датчика, см", "sensor depth, cm"],
  "csv.c.amount_mm": ["полив, мм (= л/м²)", "irrigation, mm (= l/m²)"],
  "csv.c.rain_mm": ["дощ за дощоміром, мм", "rain from a gauge, mm"],
  "csv.c.ndvi": ["індекс рослинності 0…1 (супутник/прилад)", "vegetation index 0…1 (satellite/device)"],
  "csv.c.cover_pct": ["покрив ґрунту листям, %", "canopy cover, %"],
  "csv.c.height_cm": ["висота рослин, см", "plant height, cm"],
  "csv.c.phenology": ["фаза: sowing, emergence, leaves, flowering, full, ripening, harvest", "stage: sowing, emergence, leaves, flowering, full, ripening, harvest"],
  "csv.c.yield_t_ha": ["урожай, т/га (свіжої маси)", "yield, t/ha (fresh)"],
  "csv.c.note": ["нотатка", "note"],
  "csv.how": ["Один рядок — одна подія; заповнюйте лише потрібні клітинки. Роздільник «;» або «,»; десяткова кома чи крапка. Файл з Excel: «Зберегти як → CSV UTF-8».",
    "One row — one event; fill only the cells you need. Separator «;» or «,»; decimal comma or point. From Excel: «Save as → CSV UTF-8»."],
});
T.csvHelp = function () {
  const ex = { time: "01.06.2025 08:00", theta: "27,5", depth_cm: "20", amount_mm: "15", rain_mm: "12", ndvi: "0,62", cover_pct: "45", height_cm: "60", phenology: "flowering", yield_t_ha: "62,5", note: "…" };
  const get = (path, name) => async () => { try { await T.ready(); const r = await fetch(T.API + path); T.download(await r.text(), name); } catch (e) { T.fail(e); } };
  return T.el("div", { class: "csv-help" },
    T.el("div", { class: "btns" },
      T.el("button", { type: "button", onclick: get("/csv-template", "fieldtwin_template.csv") }, T.t("csv.tpl")),
      T.el("button", { type: "button", onclick: get("/csv-example", "fieldtwin_example_season.csv") }, T.t("csv.example"))),
    T.el("details", {}, T.el("summary", {}, T.t("csv.cols")), T.el("p", { class: "hint" }, T.t("csv.how")),
      T.el("div", { class: "md-table" }, T.el("table", { class: "tbl" },
        T.el("thead", {}, T.el("tr", {}, ["col", "what", "ex"].map((k) => T.el("th", {}, T.t("csv.c." + k))))),
        T.el("tbody", {}, Object.keys(ex).map((k) => T.el("tr", {}, T.el("td", {}, T.el("code", {}, k)), T.el("td", {}, T.t("csv.c." + k)), T.el("td", {}, ex[k]))))))));
};
/* завантажити текст як файл */
T.download = (text, filename, type = "text/csv;charset=utf-8") => {
  const a = T.el("a", { href: URL.createObjectURL(new Blob([(type.startsWith("text/csv") ? "\ufeff" : "") + text], { type })), download: filename });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
};
T.select = (id, options, value) => T.el("select", { id }, options.map(([v, text]) => T.el("option", { value: v, selected: v === value }, text)));

/* ---------------------------------------------------------------- статус і очікування */
T.say = function (msg, ok = false) {
  const s = T.$("status"); s.textContent = msg || ""; s.className = ok ? "ok" : "";
  clearTimeout(T._sayTimer);
  if (msg) T._sayTimer = setTimeout(() => { if (s.textContent === msg) s.textContent = ""; }, ok ? 5000 : 15000);
};
T.fail = (e) => T.say(T.errText(e));
/* Індикатор очікування без миготіння: з'являється лише якщо дія триває довше 0,4 с, а показаний — не зникає
   раніше ніж за 0,5 с. Кілька одночасних дій — один індикатор (текст останньої). */
let busyCount = 0, busyTimer = null, busyShownAt = 0;
T.busy = async function (key, fn) {
  busyCount++; T.$("busyText").textContent = T.t(key);
  if (T.$("busy").hidden && !busyTimer) busyTimer = setTimeout(() => { busyTimer = null; if (busyCount > 0) { T.$("busy").hidden = false; busyShownAt = Date.now(); } }, 400);
  try { return await fn(); } finally {
    if (--busyCount <= 0) {
      busyCount = 0; clearTimeout(busyTimer); busyTimer = null;
      const left = 500 - (Date.now() - busyShownAt);
      if (!T.$("busy").hidden && left > 0) setTimeout(() => { if (busyCount === 0) T.$("busy").hidden = true; }, left);
      else T.$("busy").hidden = true;
    }
  }
};

/* ---------------------------------------------------------------- сервер */
T.VERSION = "2.6.0";   // та сама, що __version__ сервера (звіряє тест)
/* Сервер уже новий, а сторінку відкрито до оновлення: одна смуга з кнопкою, без втрати введеного. */
function checkVersion(r) {
  const v = r.headers && r.headers.get && r.headers.get("X-FieldTwin");
  if (!v || v === T.VERSION || !document.body || T.$("updateBar")) return;
  const seen = "ft-reloaded-" + v; let tried = false; try { tried = !!sessionStorage.getItem(seen); } catch (_) { /* без сховища */ }
  if (tried) return;      // уже оновлювали: нові сторінки ще не розійшлися, не набридаємо
  document.body.prepend(T.el("div", { id: "updateBar", role: "status" }, T.el("span", {}, T.t("upd.text")), T.el("button", { type: "button", onclick: () => { try { sessionStorage.setItem(seen, "1"); } catch (_) { /* ok */ } location.reload(); } }, T.t("upd.go"))));
}
/* Один запит без повторів. Мережеві й доменні помилки — винятком із кодом для перекладу. */
async function call(path, opts = {}) {
  let r;
  try { r = await fetch(T.API + path, { headers: { "Content-Type": "application/json" }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined }); }
  catch (_) { const err = new Error("server_unreachable"); err.code = "server_unreachable"; throw err; }   // мережа/сервер недоступні
  checkVersion(r);
  let data = null; try { data = await r.json(); } catch (_) { /* порожня відповідь */ }
  if (!r.ok) {
    const err = new Error((data && typeof data.detail === "string" && data.detail) || "HTTP " + r.status);
    err.code = data && data.code; err.params = (data && data.params) || {}; err.status = r.status;
    if (data && Array.isArray(data.detail)) { err.code = "request_invalid"; err.params = { fields: data.detail.map((x) => (x.loc || []).slice(-1)[0]).join(", ") }; }
    throw err;
  }
  return { data, weather: !!(r.headers && r.headers.get && r.headers.get("X-Weather-Needed")) };
}
/* Що змінює дані користувача: після такого запиту оновлюємо копію сесії в браузері. */
const CALC = /\/(advice|irrigation-plan|scenarios|simulate|analyze|effect|elevation|layout|fit|experiment|quick-advice)$/;
T.api = async function (path, opts = {}) {
  await T.ready();
  const get = !opts.method || opts.method === "GET", calc = !get && CALC.test(path.split("?")[0]);
  let restored = false;
  for (let round = 0; ; round++) {
    try {
      const r = await call(path, opts);
      /* відповідь є, але частину погоди сервер ще чекає від нас: приносимо й читаємо повторно (лише запити без змін) */
      if (r.weather && (get || calc) && round < 5 && (await T.relay())) continue;
      if (!get && !calc) T.backup.later();
      return r.data;
    } catch (e) {
      if (e.status === 425 && round < 5) { await T.relay(); continue; }   // 425 іде раніше за будь-який запис — повтор безпечний
      if (e.status === 404 && e.code === "not_found" && !restored && (await T.backup.restoreIfLost())) { restored = true; continue; }
      throw e;
    }
  }
};

/* ---------------------------------------------------------------- погода з вашої IP-адреси
   Безкоштовний ліміт Open-Meteo — на IP-адресу, а в хмари вона спільна з чужими застосунками. Тому сервер туди не звертається:
   він дає точні запити, сторінка виконує їх звідси й повертає відповідь, а сервер перевіряє її й кладе в кеш вашої сесії.
   Якщо відповіді немає і тут, сервер на 10 хв переходить на MET Norway та NASA POWER. */
const METEO = /^https:\/\/(api|archive-api|ensemble-api)\.open-meteo\.com\//;
async function fetchMeteo(url, ms = 20000) {
  if (!METEO.test(url)) return null;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, credentials: "omit", referrerPolicy: "no-referrer" });
    return r.ok ? await r.json() : null;
  } catch (_) { return null; } finally { clearTimeout(timer); }
}
let relaying = null;
T.relay = function () {          // кілька вкладок чи запитів одразу — одна спільна черга
  relaying = relaying || (async () => {
    const { requests } = (await call("/weather/pending")).data;
    await Promise.all(requests.map(async (q) => call("/weather/relay", { method: "POST", body: { id: q.id, data: await fetchMeteo(q.url) } })));
    return requests.length;
  })().finally(() => { relaying = null; });
  return relaying;
};

/* ---------------------------------------------------------------- ваша сесія і її копія
   Сервер упізнає вас за cookie, облікового запису немає. Диск безкоштовного сервера тимчасовий, тому копія ділянок і журналу
   лежить у цьому браузері (IndexedDB) і повертається на сервер, якщо він перезапустився. */
const idb = (mode, fn) => new Promise((resolve, reject) => {
  if (!window.indexedDB) return resolve(null);
  const open = window.indexedDB.open("fieldtwin", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("session");
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const tx = open.result.transaction("session", mode), q = fn(tx.objectStore("session")); tx.oncomplete = () => { open.result.close(); resolve(q && q.result); }; tx.onerror = () => { open.result.close(); reject(tx.error); }; };
});
const hasData = (c) => !!(c && c.tables && ((c.tables.plots || []).length || (c.tables.networks || []).length));
let backupTimer = null;
T.backup = {
  later(ms = 500) { if (!window.indexedDB) return; clearTimeout(backupTimer); backupTimer = setTimeout(() => T.backup.now().catch(() => {}), ms); },
  async now() { const copy = (await call("/session/export")).data; await idb("readwrite", (s) => s.put(copy, "copy")); return copy; },
  async restoreIfLost() {
    try {
      if (!(await call("/session")).data.empty) return false;
      const copy = await idb("readonly", (s) => s.get("copy"));
      if (!hasData(copy)) return false;
      await call("/session/import", { method: "POST", body: copy });
      return true;
    } catch (_) { return false; }   // без копії просто починаємо з чистого аркуша
  },
};
let readyOnce = null;
T.ready = () => (readyOnce = readyOnce || (async () => { if (!(await T.backup.restoreIfLost())) T.backup.later(4000); })());
T.post = (path, body) => T.api(path, { method: "POST", body: body || {} });
T.errText = (e) => (e && e.code && I18N.dict["msg." + e.code] ? T.msg({ code: e.code, ...e.params }) : (e && e.message) || String(e));

/* ---------------------------------------------------------------- графіки */
T.chart = function (id, cfg) {
  if (!window.Chart) return null;
  if (T.state.charts[id]) T.state.charts[id].destroy();
  const c = T.css;
  cfg.options = Object.assign({ responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false } }, cfg.options || {});
  const o = cfg.options; o.plugins = o.plugins || {};
  o.plugins.legend = Object.assign({ labels: { color: c("--text"), boxWidth: 14 } }, o.plugins.legend || {});
  for (const ax of Object.values(o.scales || {})) {
    ax.ticks = Object.assign({ color: c("--muted") }, ax.ticks || {});
    ax.grid = Object.assign({ color: c("--line") }, ax.grid || {});
    if (ax.title) ax.title.color = c("--muted");
  }
  T.state.charts[id] = new Chart(T.$(id), cfg);
  return T.state.charts[id];
};
/* колір за шкалою 0..1: сухо (пісок) → волого (вода) */
T.ramp = function (t, stops) {
  t = Math.max(0, Math.min(1, t));
  const s = stops || [[0, [196, 82, 42]], [0.35, [222, 186, 104]], [0.65, [120, 180, 160]], [1, [31, 110, 140]]];
  for (let i = 1; i < s.length; i++) if (t <= s[i][0]) {
    const [a, ca] = s[i - 1], [b, cb] = s[i], k = (t - a) / (b - a || 1);
    return `rgb(${ca.map((v, j) => Math.round(v + (cb[j] - v) * k)).join(",")})`;
  }
  return `rgb(${s[s.length - 1][1].join(",")})`;
};

/* ---------------------------------------------------------------- культури, сезон, джерело погоди */
T.PLOT_KINDS = ["field", "orchard", "greenhouse"];
/* стан рослин 1–5: словами, а не числом 0…1 (параметр plant_health — частка нормальної транспірації) */
T.L({
  "health.5": ["5 — здорові, без ознак ураження", "5 — healthy, no visible damage"],
  "health.4": ["4 — поодинокі плями (до 10 % листя)", "4 — a few spots (up to 10 % of leaves)"],
  "health.3": ["3 — помітне ураження (10–30 % листя)", "3 — noticeable damage (10–30 % of leaves)"],
  "health.2": ["2 — сильне ураження (30–60 %), в'яне", "2 — heavy damage (30–60 %), wilting"],
  "health.1": ["1 — дуже сильне (понад 60 %), гине", "1 — severe (over 60 %), dying"],
});
T.HEALTH = { 5: 1.0, 4: 0.9, 3: 0.75, 2: 0.55, 1: 0.35 };
T.healthLabel = (l) => T.t("health." + l);
T.healthLevel = (v) => { let best = 5, d = 9; for (const [l, x] of Object.entries(T.HEALTH)) { if (Math.abs(x - v) < d) { d = Math.abs(x - v); best = +l; } } return best; };
T.KIND_ICON = { field: "🌾", orchard: "🍇", greenhouse: "🏠" };
T.seasonLabel = (s) => `${s.year} · ${T.cropName(s.crop)}` + (s.meta && s.meta.name ? ` · ${s.meta.name}` : "");
T.cropName = (id) => { const c = T.state.crops.find((x) => x.id === id); return c ? (T.lang() === "en" ? c.name_en || c.name_uk : c.name_uk) : id || "—"; };
T.loadCrops = async () => { T.state.crops = await T.api("/crops"); };
T.season = async function (force = false) {
  if (!T.state.fid) return null;
  if (!force && T.state.season && T.state.season.field_id === T.state.fid) return T.state.season;
  T.state.season = await T.busy("busy.season", () => T.api(`/seasons/${T.state.fid}/simulation`));
  return T.state.season;
};
T.invalidate = () => { T.state.season = null; T.state.insights = null; };
T.sourceText = function (src) {
  if (!src) return "";
  if (src.kind === "live") return T.t(String(src.provider || "").startsWith("met-norway") ? "src.met" : src.provider === "nasa-power" ? "src.power" : "src.live");
  if (src.kind === "climate_members") return T.t("src.members", { years: src.years.join(", ") });
  if (src.kind === "analog") return T.t("src.analog", { year: String(src.year), by: src.provider === "open-meteo" ? "Open-Meteo, ERA5" : "NASA POWER" });
  return T.t("src.demo", { site: T.t("site." + src.site), km: Math.round(src.distance_km), years: (src.years || []).join(", ") });
};
T.sourceBox = (box, src, extra = "") => { box.textContent = [T.sourceText(src), extra].filter(Boolean).join(" "); box.className = "source" + (src && !["live", "analog"].includes(src.kind) ? " demo" : ""); box.hidden = !box.textContent; };

/* ---------------------------------------------------------------- діалог */
/* Закритий діалог лишається в сторінці, доки не відкриється наступний: код після `await T.dialog(...)` читає значення полів
   (document.getElementById), а видалення діалогу в самому обробнику «close» робило ці поля недосяжними (null.value). */
T.dialog = function (title, body, okKey = "ok") {
  document.querySelectorAll("dialog[data-stale]").forEach((d) => d.remove());
  return new Promise((resolve) => {
    const dlg = T.el("dialog", {}, T.el("form", { method: "dialog" }, T.el("h2", {}, title), body,
      T.el("div", { class: "btns end" }, T.el("button", { value: "cancel", formnovalidate: true }, T.t("cancel")), T.el("button", { class: "primary", value: "ok" }, T.t(okKey)))));
    document.body.append(dlg);
    dlg.addEventListener("close", () => { dlg.setAttribute("data-stale", "1"); resolve(dlg.returnValue === "ok"); });
    dlg.showModal();
  });
};

/* ---------------------------------------------------------------- вкладки */
/* П'ять розділів, кожен відповідає на одне питання; споріднені вкладки — другим рядком. Мікроклімат — лише для теплиці. */
const GROUPS = [["overview"], ["climate"], ["irrigation", "water", "network"], ["plant", "twin3d"], ["journal", "rotation"], ["params", "map", "calib", "ml"], ["guide"]];
const GROUP_KEY = { overview: "now", climate: "climate", irrigation: "water", plant: "plant", journal: "journal", params: "setup", guide: "guide" };
T.L({
  "grp.now": ["Сьогодні", "Today"], "grp.climate": ["Мікроклімат", "Microclimate"], "grp.water": ["Полив", "Irrigation"], "grp.plant": ["Рослина", "Plant"],
  "grp.journal": ["Журнал і план", "Journal & plan"], "grp.setup": ["Налаштування", "Settings"], "grp.guide": ["Довідка", "Guide"],
  "tab.overview": ["Сьогодні", "Today"], "lead.overview": ["Що робити на полі зараз і чи все гаразд?", "What should I do now, and is everything fine?"],
  "tab.climate": ["Мікроклімат теплиці", "Greenhouse microclimate"], "lead.climate": ["Чи добре рослинам усередині і що змінити в теплиці?", "Are the plants comfortable inside, and what should change?"],
});
T.tabs = {};
/* needs: "season" — потрібен обраний сезон (типово), "plot" — досить ділянки, null — нічого */
T.tab = (name, spec) => { T.tabs[name] = Object.assign({ layout: "", built: false, needs: "season" }, spec); if (T._ready) T.renderNav(); };
T.currentPlot = () => T.state.tree.find((p) => p.id === T.state.plotId) || null;
T.isGreenhouse = () => (T.currentPlot() || {}).kind === "greenhouse";
T.renderNav = function () {
  const group = GROUPS.find((g) => g.includes(T.state.tab)) || GROUPS[0];
  const btn = (n, label, on) => T.el("button", { role: "tab", "aria-selected": String(on), onclick: () => T.openTab(n) }, label);
  const any = T.state.tree.length > 0;
  const shown = GROUPS.filter((g) => (g[0] === "climate" ? T.isGreenhouse() : true) && (any || ["overview", "guide"].includes(g[0])));
  T.fill(T.$("tabNav"), shown.map((g) => btn(g[0], T.t("grp." + GROUP_KEY[g[0]]), g === group)));
  const sub = T.$("subNav"); if (!sub) return;
  const items = group.filter((n) => T.tabs[n]);
  sub.hidden = items.length < 2 || !any;
  T.fill(sub, items.map((n) => btn(n, T.t("sub." + n), n === T.state.tab)));
  const pdf = T.$("pdfBtn");
  if (pdf) { pdf.hidden = T.state.tab !== "guide" && !T.state.fid; pdf.textContent = T.t("pdf.btn." + (["network", "guide"].includes(T.state.tab) ? T.state.tab : "report")); }
  if (T.$("newSeasonBtn")) T.$("newSeasonBtn").hidden = T.$("fieldsLink").hidden = !any;
  document.querySelector(".seasonbar label").hidden = T.$("seasonSel").hidden = !any;
};
T.L({
  "sub.irrigation": ["Порада і план", "Advice & plan"], "sub.water": ["Вода за сезон, сценарії", "Season water, scenarios"], "sub.network": ["Схема поливу", "Irrigation network"],
  "sub.plant": ["Ріст і врожай", "Growth & yield"], "sub.twin3d": ["3D-модель", "3D model"], "sub.journal": ["Журнал", "Journal"], "sub.rotation": ["Наступна культура", "Next crop"],
  "sub.params": ["Параметри", "Parameters"], "sub.map": ["Контур на карті", "Outline on the map"], "sub.calib": ["Перевірка моделі", "Model check"], "sub.ml": ["Машинне навчання", "Machine learning"],
  "pdf.btn.report": ["⤓ Звіт (PDF)", "⤓ Report (PDF)"], "pdf.btn.network": ["⤓ Схема (PDF)", "⤓ Network (PDF)"], "pdf.btn.guide": ["⤓ Довідка (PDF)", "⤓ Guide (PDF)"],
});
T.afterShow = {};   // додаткові блоки інших модулів у вкладці (напр. ML поряд із фізикою)
T.onShow = (name, fn) => { (T.afterShow[name] = T.afterShow[name] || []).push(fn); };
T.openTab = async function (name) {
  if (!T.tabs[name] || (name === "climate" && !T.isGreenhouse()) || (!T.state.tree.length && name !== "guide")) name = "overview";
  T.state.tab = name; T.renderNav();
  try { localStorage.setItem("twin-tab", name); } catch (_) { /* без сховища */ }
  const tab = T.tabs[name];
  for (const [n, t] of Object.entries(T.tabs)) if (t.main) t.main.hidden = n !== name;
  T.heroFor(name);
  if (!tab.built) {
    tab.main = tab.main || T.$("tabs").appendChild(T.el("main", { class: "tab " + tab.layout, id: "tab-" + name }));
    T.fill(tab.main);
    try { await tab.build(tab.main); tab.built = true; } catch (e) { return T.fail(e); }
  }
  if ((tab.needs === "season" && !T.state.fid) || (tab.needs === "plot" && !T.state.plotId)) { T.fill(tab.main, T.emptyState ? T.emptyState() : null); tab.built = false; return; }
  if (tab.show) await tab.show().catch(T.fail);
  for (const fn of T.afterShow[name] || []) { try { await fn(tab.main); } catch (e) { console.warn(e); } }
};

/* банер шаблону: заголовок і короткий опис поточної вкладки */
T.heroFor = function (name) {
  const h = T.$("heroTitle"), l = T.$("heroLead");
  if (h) h.textContent = T.t("tab." + name);
  if (l) l.textContent = T.t("lead." + name);
};

/* ---------------------------------------------------------------- спільні рядки */
T.L({
  "brand.twin": ["Цифровий двійник поля", "Digital field twin"], "nav.twin": ["Цифровий двійник", "Digital twin"], "upd.text": ["Сайт оновився, а ця сторінка ще стара.", "The site was updated but this page is still the old one."], "upd.go": ["Оновити сторінку", "Reload the page"], "nav.greenhouse": ["Теплиця", "Greenhouse"], "nav.ml": ["Фізика + дані", "Physics + data"], "nav.agrozone": ["Сівозміна · AgroZone", "Crop rotation · AgroZone"], "f.projects": ["Три проєкти", "Three projects"],
  "nav.rotation": ["Аналіз сівозміни", "Crop-rotation analysis"], theme: ["Тема", "Theme"],
  ok: ["Гаразд", "OK"], cancel: ["Скасувати", "Cancel"], save: ["Зберегти", "Save"], delete: ["Видалити", "Delete"], create: ["Створити", "Create"],
  "tab.journal": ["Журнал", "Journal"], "tab.irrigation": ["Полив", "Irrigation"], "tab.water": ["Вода і сценарії", "Water & scenarios"],
  "tab.plant": ["Рослина", "Plant"], "tab.rotation": ["Сівозміна", "Rotation"], "tab.twin3d": ["3D-двійник", "3D twin"],
  "tab.network": ["Схема поливу", "Irrigation network"], "tab.map": ["Карта", "Map"], "tab.calib": ["Калібрування", "Calibration"],
  "tab.ml": ["ML", "ML"], "tab.guide": ["Довідка", "Guide"], "tab.params": ["Параметри", "Parameters"],
  "season.pick": ["Ділянка і сезон", "Plot and season"], "plot.new": ["+ Ділянка", "+ Plot"], "season.new": ["+ Сезон", "+ Season"],
  "season.none": ["Ділянок ще немає — створіть першу", "No plots yet — create the first one"], "season.no_seasons": ["немає сезонів", "no seasons"],
  "empty.title": ["Оберіть або створіть сезон", "Pick or create a season"],
  "empty.hint": ["Ділянка — місце (координати, площа); сезон — одна культура в одному році. Кнопки «+ Ділянка» і «+ Сезон» — угорі.", "A plot is a place (coordinates, area); a season is one crop in one year. Use “+ Plot” and “+ Season” above."],
  footer: ["FieldTwin · фізика поливу HydroBrain (FAO-56) · сівозміна FieldTwin · некомерційний університетський проєкт", "FieldTwin · HydroBrain irrigation physics (FAO-56) · FieldTwin crop rotation · non-commercial university project"],
  "busy.season": ["Прокручую сезон: вода + рослина…", "Replaying the season: water + plant…"],
  "src.live": ["Погода: Open-Meteo (прогноз та архів ERA5).", "Weather: Open-Meteo (forecast and ERA5 archive)."],
  "src.met": ["Погода: прогноз MET Norway та історія NASA POWER (резерв: Open-Meteo не відповів). Сонце оцінено за хмарністю.", "Weather: MET Norway forecast and NASA POWER history (backup: Open-Meteo did not respond). Sunshine is estimated from cloud cover."],
  "src.power": ["Погода: NASA POWER (резерв: Open-Meteo не відповів).", "Weather: NASA POWER (backup: Open-Meteo did not respond)."],
  "src.analog": ["Сезон ще не настав, тому взято погоду вашої ділянки за ті самі дати {year} року ({by}).", "The season is still ahead, so the weather of your own plot on the same dates of {year} is used ({by})."],
  "src.demo": ["Open-Meteo і запасні джерела не відповіли, тому це типовий клімат, а не погода вашого поля: ERA5-Land за {years}, «{site}», {km} км звідси. Оновіть сторінку за кілька хвилин.", "Open-Meteo and the backup sources did not respond, so this is typical climate, not your field's weather: ERA5-Land {years}, “{site}”, {km} km away. Reload the page in a few minutes."],
  "src.members": ["Майбутні дні — за минулими роками клімату ({years}). Розкид показує невизначеність.", "Coming days are based on past climate years ({years}). The spread shows uncertainty."],
  "unit.mm": ["мм", "mm"], "unit.m3": ["м³", "m³"], "unit.kwh": ["кВт·год", "kWh"], "unit.uah": ["грн", "UAH"], "unit.min": ["хв", "min"], "unit.h": ["год", "h"],
  "unit.days": ["діб", "days"], "unit.tha": ["т/га", "t/ha"], "unit.m": ["м", "m"], "unit.bar": ["бар", "bar"], "unit.m3h": ["м³/год", "m³/h"],
  "unit.lh": ["л/год", "l/h"], "unit.cm": ["см", "cm"], "unit.kgha": ["кг/га", "kg/ha"], "unit.l": ["л", "l"], "unit.pcs": ["шт", "pcs"], "unit.mmh": ["мм/год", "mm/h"], "unit.kw": ["кВт", "kW"],
});
for (const [id, uk, en] of [["kherson", "Херсонщина", "Kherson"], ["mykolaiv", "Миколаївщина", "Mykolaiv"], ["odesa", "Одещина", "Odesa"],
  ["zaporizhzhia", "Запоріжжя", "Zaporizhzhia"], ["dnipro", "Дніпропетровщина", "Dnipro"], ["kropyvnytskyi", "Кіровоградщина", "Kropyvnytskyi"],
  ["poltava", "Полтавщина", "Poltava"], ["kharkiv", "Харківщина", "Kharkiv"], ["cherkasy", "Черкащина", "Cherkasy"], ["vinnytsia", "Вінниччина", "Vinnytsia"],
  ["kyiv", "Київщина", "Kyiv"], ["zhytomyr", "Житомирщина", "Zhytomyr"], ["ternopil", "Тернопільщина", "Ternopil"], ["sumy", "Сумщина", "Sumy"]]) T.L({ ["site." + id]: [uk, en] });

T.L({
  "msg.server_unreachable": [
    "Немає зв'язку із сервером. Якщо ви запускали його самі, перевірте, що python run.py працює, а сторінку відкрито за адресою, яку він надрукував, а не як файл. Якщо це сайт, спробуйте за хвилину: сервер міг саме прокидатися.",
    "Cannot reach the server. If you run it yourself, check that python run.py is running and the page is opened at the address it printed, not as a file. If this is the website, try again in a minute: the server may be waking up.",
  ],
  "hero.eyebrow": ["FieldTwin · цифровий двійник поля", "FieldTwin · digital field twin"],
  "lead.journal": ["Що відбувалося на полі? Кожен запис одразу уточнює модель.", "What happened on the field? Every record refines the model at once."],
  "lead.params": ["Що модель знає про ваше поле? Уточніть позначене, решту визначено автоматично.", "What does the model know about your field? Refine what is flagged; the rest is automatic."],
  "lead.irrigation": ["Чи поливати, коли і скільки?", "Should I irrigate, when and how much?"],
  "lead.water": ["Куди пішла вода за сезон і що дав би інший режим поливу?", "Where did the water go, and what would another irrigation regime give?"],
  "lead.plant": ["На якій фазі культура, що їй заважає і якого врожаю чекати?", "What stage is the crop at, what limits it and what yield to expect?"],
  "lead.rotation": ["Що посіяти на цій ділянці після цієї культури?", "What to plant here after this crop?"],
  "lead.twin3d": ["Як виглядає ділянка за даними моделі сьогодні?", "What does the plot look like according to the model?"],
  "lead.network": ["Чи вистачить тиску на всі зони і що схема змінює для поля?", "Is there enough pressure for every zone, and what does the network change for the field?"],
  "lead.map": ["Де ділянка і яка її площа?", "Where is the plot and how large is it?"],
  "lead.calib": ["Наскільки модель збігається з вашими вимірами?", "How well does the model match your measurements?"],
  "lead.ml": ["Чи точніше машинне навчання за фізику?", "Is machine learning more accurate than physics?"],
  "lead.guide": ["Як користуватися і як це рахується?", "How to use it and how it is computed?"],
  "f.tagline": ["Цифровий двійник поля: полив, рослина і сівозміна в одному місці.", "A digital field twin: irrigation, plant and crop rotation in one place."],
  "f.badge": ["Некомерційний університетський проєкт", "Non-commercial university project"],
  "f.hb": ["Ядро поливу HydroBrain створено на Lviv Data Science Summer School 2026.", "The HydroBrain irrigation core was built at the Lviv Data Science Summer School 2026."],
  "f.project": ["Про проєкт", "About the project"], "f.author": ["Автор:", "Author:"],
  "f.disclaimer": ["Інструмент підтримує, але не замінює рішення фермера, огляд поля чи консультацію агронома.", "The tool supports — and does not replace — farmer judgment, field scouting or agronomic advice."],
  "f.sources": ["Джерела даних", "Data sources"], "f.src_weather": ["прогноз погоди", "weather forecast"],
  "f.src_era5": ["архів клімату", "climate archive"], "f.src_soil": ["властивості ґрунту", "soil properties"], "f.src_modis": ["NDVI рослинності", "vegetation NDVI"],
  "conn.title": ["Не вдалося завантажити дані", "Could not load the data"], "conn.retry": ["Спробувати ще раз", "Try again"],
  "nav.data": ["Мої дані поливу", "My irrigation data"], "nav.fields": ["Мої поля", "My fields"],
});
