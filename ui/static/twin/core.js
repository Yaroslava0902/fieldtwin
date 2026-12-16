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
T.localInput = function (d = new Date()) { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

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
  const get = (path, name) => async () => { try { const r = await fetch(T.API + path); T.download(await r.text(), name); } catch (e) { T.fail(e); } };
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
T.api = async function (path, opts = {}) {
  let r;
  try { r = await fetch(T.API + path, { headers: { "Content-Type": "application/json" }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined }); }
  catch (_) { const err = new Error("server_unreachable"); err.code = "server_unreachable"; throw err; }   // мережа/сервер недоступні
  let data = null; try { data = await r.json(); } catch (_) { /* порожня відповідь */ }
  if (!r.ok) {
    const err = new Error((data && typeof data.detail === "string" && data.detail) || "HTTP " + r.status);
    err.code = data && data.code; err.params = (data && data.params) || {}; err.status = r.status;
    if (data && Array.isArray(data.detail)) { err.code = "request_invalid"; err.params = { fields: data.detail.map((x) => (x.loc || []).slice(-1)[0]).join(", ") }; }
    throw err;
  }
  return data;
};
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
T.invalidate = () => { T.state.season = null; T.state.insights = null; clearTimeout(T._pathTimer); T._pathTimer = setTimeout(() => T.refreshPath && T.refreshPath(), 600); };
T.sourceText = function (src) {
  if (!src) return "";
  if (src.kind === "live") return T.t("src.live");
  if (src.kind === "climate_members") return T.t("src.members", { years: src.years.join(", ") });
  return T.t("src.demo", { site: T.t("site." + src.site), km: Math.round(src.distance_km), years: (src.years || []).join(", ") });
};
T.sourceBox = (box, src, extra = "") => { box.textContent = [T.sourceText(src), extra].filter(Boolean).join(" "); box.className = "source" + (src && src.kind !== "live" ? " demo" : ""); box.hidden = !box.textContent; };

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
/* головні вкладки — завжди видно; решта — у меню «Ще» (щоб не перевантажувати) */
const ORDER = ["overview", "journal", "irrigation", "plant", "water", "network", "params"];
const MORE = ["rotation", "map", "twin3d", "calib", "ml", "guide"];
T.L({ "tab.more": ["Ще ▾", "More ▾"], "tab.overview": ["Огляд", "Overview"],
  "lead.overview": ["Головне про поле сьогодні: вода, порада, рослина і швидкий запис.", "The essentials for today: water, advice, plant and quick records."] });
T.tabs = {};
/* needs: "season" — потрібен обраний сезон (типово), "plot" — досить ділянки, null — нічого */
T.tab = (name, spec) => { T.tabs[name] = Object.assign({ layout: "", built: false, needs: "season" }, spec); if (T._ready) T.renderNav(); };
T.renderNav = function () {
  const btn = (n) => T.el("button", { role: "tab", "aria-selected": String(n === T.state.tab), onclick: () => T.openTab(n) }, T.t("tab." + n));
  const more = MORE.filter((n) => T.tabs[n]);
  const inMore = more.includes(T.state.tab);
  const menu = T.el("div", { class: "tab-more-menu", hidden: true }, more.map(btn));
  const toggle = T.el("button", { type: "button", class: "tab-more" + (inMore ? " on" : ""), "aria-haspopup": "true",
    onclick: (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; } }, inMore ? T.t("tab." + T.state.tab) + " ▾" : T.t("tab.more"));
  T.fill(T.$("tabNav"), ORDER.filter((n) => T.tabs[n]).map(btn), T.el("div", { class: "tab-more-wrap" }, toggle, menu));
};
if (document.addEventListener) document.addEventListener("click", () => document.querySelectorAll(".tab-more-menu").forEach((m) => { m.hidden = true; }));
T.afterShow = {};   // додаткові блоки інших модулів у вкладці (напр. ML поряд із фізикою)
T.onShow = (name, fn) => { (T.afterShow[name] = T.afterShow[name] || []).push(fn); };
T.openTab = async function (name) {
  if (!T.tabs[name]) name = "overview";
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
  if ((tab.needs === "season" && !T.state.fid) || (tab.needs === "plot" && !T.state.plotId)) { T.fill(tab.main, T.el("section", { class: "full empty-state" }, T.el("img", { src: "/static/img/logo.svg", alt: "" }), T.el("h2", {}, T.t("empty.title")), T.el("p", { class: "hint" }, T.t("empty.hint")))); tab.built = false; return; }
  if (tab.show) await tab.show().catch(T.fail);
  for (const fn of T.afterShow[name] || []) { try { await fn(tab.main); } catch (e) { console.warn(e); } }
  T.nextCard(name, tab.main);
  T.refreshPath();
};

/* ---------------------------------------------------------------- цілісність: «Шлях поля» і «Що далі»
   П'ять кроків сезону, які зв'язують вкладки в один процес: параметри → журнал → порада поливу → мережа → аналіз.
   Галочки рахує сервер (/seasons/{id}/progress); клік відкриває потрібну вкладку. */
const PATH = [["params", "params"], ["journal", "journal"], ["irrigation", "irrigation"], ["network", "network"], ["analysis", "rotation"]];
T.refreshPath = async function () {
  const box = T.$("fieldPath"); if (!box) return;
  if (!T.state.fid) { box.hidden = true; return; }
  let pr;
  try { pr = await T.api(`/seasons/${T.state.fid}/progress`); } catch (_) { box.hidden = true; return; }
  T.state.progress = pr;
  const step = (s, i) => {
    const tabName = PATH.find((x) => x[0] === s.key)[1];
    const extra = s.key === "params" && s.ask ? T.t("path.ask", { n: String(s.ask) }) : s.key === "journal" && s.entries ? T.t("path.entries", { n: String(s.entries) }) : "";
    return T.el("button", { type: "button", class: "path-step" + (s.done ? " done" : "") + (pr.next === s.key ? " next" : "") + (T.state.tab === tabName ? " here" : ""),
      onclick: () => T.openTab(tabName), title: T.t("path.hint." + s.key) },
      T.el("span", { class: "path-dot" }, s.done ? "✓" : String(i + 1)), T.el("span", {}, T.t("path." + s.key)), extra ? T.el("small", {}, extra) : null);
  };
  const nxt = pr.next ? PATH.find((x) => x[0] === pr.next) : null;
  T.fill(box, T.el("span", { class: "path-title" }, T.t("path.title", { d: String(pr.done), n: String(pr.total) })),
    T.el("div", { class: "path-steps" }, pr.steps.map(step)),
    nxt ? T.el("button", { type: "button", class: "btn btn-primary path-go", onclick: () => T.openTab(nxt[1]) }, T.t("path.go." + pr.next)) : T.el("span", { class: "path-done" }, T.t("path.all")));
  box.hidden = false;
};
/* внизу кожної вкладки — куди йти далі і навіщо */
const NEXT = { journal: "irrigation", params: "irrigation", irrigation: "network", network: "irrigation", water: "plant", plant: "rotation",
  rotation: "ml", twin3d: "map", map: "calib", calib: "ml", ml: "journal", guide: "journal" };
T.nextCard = function (name, main) {
  if (!main || !T.state.fid) return;
  const old = main.querySelector(":scope > .next-card"); if (old) old.remove();
  const to = NEXT[name]; if (!to) return;
  main.append(T.el("section", { class: "full next-card" },
    T.el("div", {}, T.el("b", {}, T.t("next.title")), " ", T.t("next." + name)),
    T.el("div", { class: "btns" },
      T.el("button", { type: "button", onclick: () => T.pdf && T.pdf.tab(name) }, T.t("pdf.tab")),
      T.el("button", { type: "button", class: "primary", onclick: () => { T.openTab(to); window.scrollTo({ top: T.$("tabNav").offsetTop - 80, behavior: "smooth" }); } }, T.t("next.go", { tab: T.t("tab." + to) })))));
};

/* банер шаблону: заголовок і короткий опис поточної вкладки */
T.heroFor = function (name) {
  const h = T.$("heroTitle"), l = T.$("heroLead");
  if (h) h.textContent = T.t("tab." + name);
  if (l) l.textContent = T.t("lead." + name);
};

/* ---------------------------------------------------------------- спільні рядки */
T.L({
  "brand.twin": ["Цифровий двійник поля", "Digital field twin"], "nav.twin": ["Двійник поля", "Field twin"],
  "nav.rotation": ["Аналіз сівозміни", "Crop-rotation analysis"], theme: ["Тема", "Theme"],
  ok: ["Гаразд", "OK"], cancel: ["Скасувати", "Cancel"], save: ["Зберегти", "Save"], delete: ["Видалити", "Delete"], create: ["Створити", "Create"],
  "tab.journal": ["Журнал", "Journal"], "tab.irrigation": ["Полив", "Irrigation"], "tab.water": ["Вода і сценарії", "Water & scenarios"],
  "tab.plant": ["Рослина", "Plant"], "tab.rotation": ["Сівозміна", "Rotation"], "tab.twin3d": ["3D-двійник", "3D twin"],
  "tab.network": ["Креслення мережі", "Network drawing"], "tab.map": ["Карта", "Map"], "tab.calib": ["Калібрування", "Calibration"],
  "tab.ml": ["ML", "ML"], "tab.guide": ["Довідка", "Guide"], "tab.params": ["Параметри", "Parameters"],
  "path.title": ["Шлях поля · {d}/{n}", "Field path · {d}/{n}"], "path.all": ["Усі кроки зроблено ✓", "All steps done ✓"],
  "path.params": ["Параметри", "Parameters"], "path.journal": ["Журнал", "Journal"], "path.irrigation": ["Порада поливу", "Irrigation advice"],
  "path.network": ["Мережа", "Network"], "path.analysis": ["Аналіз сівозміни", "Rotation analysis"],
  "path.ask": ["уточніть {n}", "specify {n}"], "path.entries": ["{n} записів", "{n} entries"],
  "path.hint.params": ["Уточніть ґрунт, датчик, техніку — модель стане точнішою", "Specify soil, sensor, equipment — the model gets more accurate"],
  "path.hint.journal": ["Записуйте поливи, покази датчика, дощ — двійник звіряється з ними", "Record irrigation, sensor readings, rain — the twin checks itself against them"],
  "path.hint.irrigation": ["Отримайте пораду: чи поливати, скільки і чому", "Get advice: whether to irrigate, how much and why"],
  "path.hint.network": ["Зберіть мережу з блоків і прив'яжіть зону до сезону — порада рахуватиме хвилини й кубометри", "Build the network from blocks and link a zone to the season — advice will count minutes and m³"],
  "path.hint.analysis": ["Підберіть і збережіть сівозміну для ділянки", "Find and save a crop rotation for the plot"],
  "path.go.params": ["Далі: уточнити параметри →", "Next: specify parameters →"], "path.go.journal": ["Далі: перший запис у журнал →", "Next: first journal entry →"],
  "path.go.irrigation": ["Далі: отримати пораду поливу →", "Next: get irrigation advice →"], "path.go.network": ["Далі: зібрати мережу поливу →", "Next: build the irrigation network →"],
  "path.go.analysis": ["Далі: підібрати сівозміну →", "Next: find a crop rotation →"],
  "next.title": ["Що далі?", "What next?"], "next.go": ["Перейти: {tab} →", "Go to: {tab} →"], "pdf.tab": ["⤓ PDF цієї вкладки", "⤓ PDF of this tab"],
  "next.journal": ["Записи журналу вже враховано — подивіться, що порадить HydroBrain.", "Your entries are already taken into account — see what HydroBrain advises."],
  "next.params": ["Параметри збережено — порада поливу рахує вже з ними.", "Parameters saved — irrigation advice now uses them."],
  "next.irrigation": ["Щоб порада рахувала хвилини поливу й кубометри по зонах, зберіть мережу і прив'яжіть зону до сезону.", "For advice in minutes and m³ per zone, build the network and link a zone to the season."],
  "next.network": ["Мережу прив'язано? Тоді план поливу на тиждень уже рахується по зонах.", "Network linked? The weekly plan is then computed per zone."],
  "next.water": ["Як вода вплинула на рослину і врожай — у вкладці «Рослина».", "How water affected the plant and yield — on the Plant tab."],
  "next.plant": ["Наступний рік: підберіть сівозміну з урахуванням цього сезону.", "Next year: find a rotation that takes this season into account."],
  "next.rotation": ["Подивіться, що ML бачить у даних вашого поля поряд із фізикою.", "See what ML finds in your field's data next to the physics."],
  "next.twin3d": ["Ділянки на карті — показник стану по кожній.", "Plots on the map — a state indicator for each."],
  "next.map": ["Перевірте, чи модель збігається з вашими вимірами.", "Check whether the model matches your measurements."],
  "next.calib": ["ML-поправка і пошук аномалій — у вкладці ML.", "ML correction and anomaly detection — on the ML tab."],
  "next.ml": ["Нові записи в журналі покращують і фізику, і ML.", "New journal entries improve both physics and ML."],
  "next.guide": ["Почніть з журналу: поливи, покази датчика, дощ.", "Start with the journal: irrigation, sensor readings, rain."],
  "season.pick": ["Ділянка і сезон", "Plot and season"], "plot.new": ["+ Ділянка", "+ Plot"], "season.new": ["+ Сезон", "+ Season"],
  "season.none": ["Ділянок ще немає — створіть першу", "No plots yet — create the first one"], "season.no_seasons": ["немає сезонів", "no seasons"],
  "empty.title": ["Оберіть або створіть сезон", "Pick or create a season"],
  "empty.hint": ["Ділянка — місце (координати, площа); сезон — одна культура в одному році. Кнопки «+ Ділянка» і «+ Сезон» — угорі.", "A plot is a place (coordinates, area); a season is one crop in one year. Use “+ Plot” and “+ Season” above."],
  footer: ["FieldTwin · фізика поливу HydroBrain (FAO-56) · сівозміна FieldTwin · некомерційний університетський проєкт", "FieldTwin · HydroBrain irrigation physics (FAO-56) · FieldTwin crop rotation · non-commercial university project"],
  "busy.season": ["Прокручую сезон: вода + рослина…", "Replaying the season: water + plant…"],
  "src.live": ["Погода: Open-Meteo (прогноз) + архів ERA5 (CC BY 4.0).", "Weather: Open-Meteo forecast + ERA5 archive (CC BY 4.0)."],
  "src.demo": ["ДЕМО-КЛІМАТ: справжня погода ERA5-Land ({years}) точки «{site}» за {km} км, розкладена на години. Не прогноз для вашого поля.",
    "DEMO CLIMATE: real ERA5-Land weather ({years}) of the “{site}” point {km} km away, disaggregated to hours. Not a forecast for your field."],
  "src.members": ["Погода на майбутні дні — роки клімату ERA5-Land ({years}): розкид показує невизначеність, це не прогноз.",
    "Weather for the coming days — ERA5-Land climate years ({years}): the spread shows uncertainty, it is not a forecast."],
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
    "Немає зв'язку із сервером. Перевірте, що він запущений (python run.py) і що сторінку відкрито за адресою http://127.0.0.1:8000/, а не як файл. Якщо не допомагає: python scripts/check_env.py.",
    "Cannot reach the server. Check that it is running (python run.py) and that the page is opened at http://127.0.0.1:8000/, not as a file. If that does not help: python scripts/check_env.py.",
  ],
  "hero.eyebrow": ["FieldTwin · цифровий двійник поля", "FieldTwin · digital field twin"],
  "lead.journal": ["Записуйте поливи, покази датчиків, дощ, фази й урожай — модель одразу перераховує сезон.", "Record irrigation, sensor readings, rain, growth stages and yield — the model replays the season at once."],
  "lead.params": ["Усі 71 параметр моделі: ґрунт, рельєф, рослина, полив, датчик. Задайте свої значення або залиште автоматичні.", "All 71 model parameters: soil, terrain, plant, irrigation, sensor. Enter your own values or keep the automatic ones."],
  "lead.irrigation": ["Порада HydroBrain на 72 години, план поливів на тиждень по зонах мережі та історія витрати води.", "HydroBrain advice for 72 hours, a weekly plan per network zone and the water-use history."],
  "lead.water": ["Вологість ґрунту, водний баланс і сценарії «що буде, якщо» для вашого сезону.", "Soil moisture, water balance and what-if scenarios for your season."],
  "lead.plant": ["Ріст рослини як в AquaCrop: фази, покрив листям, біомаса й очікуваний урожай.", "AquaCrop-style plant growth: stages, canopy cover, biomass and expected yield."],
  "lead.rotation": ["Історія сезонів ділянки як сівозміна і план наступних культур.", "The plot's season history as a rotation and a plan for the next crops."],
  "lead.twin3d": ["Тривимірна модель ділянки: вологість, рослини і мережа поливу.", "A 3D model of the plot: moisture, plants and the irrigation network."],
  "lead.network": ["Схема мережі з готових блоків: джерело, насос, фільтр, крани, крапельні лінії, дощувачі й зони — перетягніть і з'єднайте трубами.", "A network flowsheet from ready-made blocks: source, pump, filter, valves, drip lines, sprinklers and zones — drag them in and connect with pipes."],
  "lead.map": ["Контур ділянки на карті та площа, з якої рахуються обсяги води.", "The plot outline on the map and the area used for water volumes."],
  "lead.calib": ["Наскільки модель збігається з вашими вимірами і які параметри варто уточнити.", "How well the model matches your measurements and which parameters to refine."],
  "lead.ml": ["ML-ядро HydroBrain: точність прогнозу вологи та порівняння з фізикою.", "The HydroBrain ML core: moisture-forecast accuracy and comparison with physics."],
  "lead.guide": ["Як користуватися двійником: від першої ділянки до плану поливу.", "How to use the twin: from the first plot to an irrigation plan."],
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
