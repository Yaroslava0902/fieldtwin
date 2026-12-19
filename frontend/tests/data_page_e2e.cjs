// Мінімальний DOM + сценарій користувача для frontend/public/static/twin/data.js. Це не браузер: перевіряє логіку сторінки, а не вигляд.
const fs = require("fs"), vm = require("vm");
// Запуск: свіжий сервер із порожнім каталогом даних, потім  node frontend/tests/data_page_e2e.cjs [http://127.0.0.1:8000]
//   AGROZONE_DATA=$(mktemp -d) python run.py --offline --no-browser --port 8000
const BASE = process.argv[2] || "http://127.0.0.1:8000";
/* cookie сесії — як у браузері: без нього сервер щоразу відкривав би нову порожню сесію */
let cookie = "";
const webFetch = async (url, opts = {}) => {
  const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), ...(cookie ? { cookie } : {}) } });
  const set = r.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
  return r;
};
const ROOT = require("path").join(__dirname, "..", "public", "static", "twin") + "/";
class Text { constructor(t) { this.nodeType = 3; this.data = String(t); this.parent = null; } get textContent() { return this.data; } }
class El {
  constructor(tag) { this.nodeType = 1; this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.listeners = {}; this.style = {}; this.dataset = {};
    this._value = ""; this._checked = undefined; this.parent = null; this.hidden = false; this.disabled = false; this.files = []; this.returnValue = ""; this.className = "";
    const self = this; this.classList = { toggle(c, on) { const s = new Set(self.className.split(" ").filter(Boolean)); (on === undefined ? !s.has(c) : on) ? s.add(c) : s.delete(c); self.className = [...s].join(" "); }, contains(c) { return self.className.split(" ").includes(c); } }; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === "class") this.className = String(v); if (k.startsWith("data-")) this.dataset[k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = String(v); if (k === "value") this._value = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  append(...ks) { for (const k of ks.flat(Infinity)) { if (k == null) continue; const n = k.nodeType ? k : new Text(k); if (n.parent) n.remove(); n.parent = this; this.children.push(n); } }
  appendChild(n) { this.append(n); return n; }
  replaceChildren(...ks) { this.children.forEach((c) => (c.parent = null)); this.children = []; this.append(...ks); }
  remove() { if (this.parent) { this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; } }
  addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
  dispatch(t) { for (const f of this.listeners[t] || []) f({ target: this, preventDefault() {} }); }
  click() { if (this.disabled) return; this.dispatch("click"); }
  showModal() { global.__dialog && global.__dialog(this); }
  get id() { return this.attrs.id; }
  get value() { if (this.tagName === "SELECT") { const o = this.all().filter((x) => x.tagName === "OPTION"); const s = o.find((x) => "selected" in x.attrs) || o[0]; return s ? s._value : ""; } return this._value; }
  set value(v) { if (this.tagName === "SELECT") { this.all().filter((x) => x.tagName === "OPTION").forEach((o) => { delete o.attrs.selected; if (o._value === String(v)) o.attrs.selected = ""; }); } this._value = String(v); }
  get checked() { return this._checked !== undefined ? this._checked : "checked" in this.attrs; } set checked(v) { this._checked = !!v; }
  get textContent() { return this.children.map((c) => c.textContent).join(""); } set textContent(v) { this.replaceChildren(String(v)); }
  all() { const out = []; const walk = (n) => n.children && n.children.forEach((c) => { if (c.nodeType === 1) { out.push(c); walk(c); } }); walk(this); return out; }
  querySelectorAll(sel) { return sel.split(",").flatMap((p) => { p = p.trim(); let m;
    if ((m = p.match(/^\[([\w-]+)\]$/))) return this.all().filter((e) => m[1] in e.attrs);
    if ((m = p.match(/^(\w+)\[([\w-]+)\]$/))) return this.all().filter((e) => e.tagName === m[1].toUpperCase() && m[2] in e.attrs);
    if ((m = p.match(/^#(\w+) (\w+)$/))) { const root = this.all().find((e) => e.attrs.id === m[1]); return root ? root.all().filter((e) => e.tagName === m[2].toUpperCase()) : []; }
    return this.all().filter((e) => e.tagName === p.toUpperCase()); }); }
  find(fn) { return this.all().find(fn); }
}
const documentElement = new El("html"), body = new El("body"); documentElement.append(body);
Object.defineProperty(documentElement, "lang", { get() { return this.attrs.lang || "uk"; }, set(v) { this.attrs.lang = v; } });
const document = { documentElement, body, title: "", createElement: (t) => new El(t), createElementNS: (_, t) => new El(t), createTextNode: (t) => new Text(t),
  getElementById: (id) => documentElement.all().find((e) => e.attrs.id === id) || null, querySelectorAll: (s) => documentElement.querySelectorAll(s), getAttribute() { return null; } };
const mk = (tag, attrs = {}, kids = []) => { const e = new El(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };
// каркас data.html
const lang = mk("div", { id: "langSeg" }, [mk("button", { "data-lang": "uk" }), mk("button", { "data-lang": "en" })]);
for (const [tag, id] of [["button", "themeBtn"], ["select", "seasonSel"], ["button", "newBtn"], ["span", "seasonInfo"], ["div", "status"], ["div", "busy"], ["span", "busyText"], ["main", "page"]]) body.append(mk(tag, { id }));
body.append(lang); documentElement.attrs["data-theme"] = "light";
const store = {}; const charts = [];
const sandbox = { document, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => (store[k] = String(v)) }, location: { href: "" },
  getComputedStyle: () => ({ getPropertyValue: () => "#123" }), Chart: class { constructor(c, cfg) { charts.push(cfg); } destroy() {} }, fetch: webFetch, AbortController, console, setTimeout, clearTimeout, Blob: class {}, URL: { createObjectURL: () => "blob:x" }, Promise, JSON, Date, Math };
const winListeners = {}; sandbox.window = sandbox; sandbox.addEventListener = (t, f) => (winListeners[t] ||= []).push(f); sandbox.confirm = () => true;
vm.createContext(sandbox);
const run = (f) => vm.runInContext(fs.readFileSync(ROOT + f, "utf8"), sandbox, { filename: f });
run("core.js"); run("messages.js"); sandbox.T.API = BASE + "/api/twin"; run("data.js");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = fn(); if (v) return v; } catch (_) {} await sleep(20); } throw new Error("TIMEOUT: " + what + "\nSTATUS: " + document.getElementById("status").textContent); };
const $ = (id) => document.getElementById(id);
const fill = (root, values) => { for (const [id, v] of Object.entries(values)) { const n = root.find((e) => e.attrs.id === id); if (!n) throw new Error("no field " + id); n.value = v; n.dispatch("input"); } };
const btn = (root, text) => root.find((e) => e.tagName === "BUTTON" && e.textContent.trim() === text);
let dialogValues = null; global.__dialog = (dlg) => { if (!dialogValues) throw new Error("unexpected dialog"); fill(dlg, dialogValues); dlg.returnValue = "ok"; dialogValues = null; setTimeout(() => dlg.dispatch("close"), 0); };
const results = []; const check = (ok, name) => { results.push([ok, name]); console.log((ok ? "  ok   " : "  FAIL ") + name); };
process.on("unhandledRejection", (e) => { console.log("UNHANDLED", e); process.exit(2); });

(async () => {
  for (const f of winListeners.DOMContentLoaded) f();
  await until(() => $("page").textContent.includes("Ділянок ще немає"), "порожній стан");
  check(true, "порожній стан: підказка створити ділянку");
  dialogValues = { qName: "Город", qLat: "49.23", qLon: "28.47", qArea: "200", qCrop: "tomato", qSow: "2026-04-25", qMethod: "drip" };
  $("newBtn").click();
  await until(() => $("iAmount"), "форма поливу після створення ділянки і сезону");
  check($("seasonInfo").textContent.includes("200"), "створено ділянку й сезон; площа 200 м² показана");
  fill($("page"), { iAmount: "12" }); await sleep(10);
  check($("iPreview").textContent.includes("2,4") || $("iPreview").textContent.includes("2.4"), "підказка «≈ 2,4 м³» для 12 мм на 200 м²: " + $("iPreview").textContent);
  $("iAmount").find ? 0 : 0;
  const form = (id) => { let n = $(id); while (n && n.tagName !== "FORM") n = n.parent; return n; };
  form("iAmount").dispatch("submit");
  await until(() => $("entries").children.length === 1 && $("entries").textContent.includes("12"), "запис поливу 12 мм у списку");
  check(true, "полив 12 мм записано й показано");
  btn($("page"), "Час × витрата").click(); await until(() => $("iMin"), "режим час × витрата");
  fill($("page"), { iMin: "30", iFlow: "2", iUnit: "m3h" }); await sleep(10);
  check($("iPreview").textContent.includes("5"), "30 хв × 2 м³/год = 1 м³ = 5 мм: " + $("iPreview").textContent);
  form("iMin").dispatch("submit");
  await until(() => $("entries").children.length === 2, "другий запис");
  check($("entries").textContent.includes("1 м³") && $("entries").textContent.includes("30 хв"), "обсяг 1 м³ і примітка «30 хв × 2 м³/год» збережено");
  check($("kpis").textContent.includes("17"), "підсумок усього: 12 + 5 = 17 мм: " + $("kpis").textContent);
  // видалення
  const delBtn = btn($("entries"), "Видалити"); dialogValues = { vReason: "помилка вводу" }; delBtn.click();
  await until(() => $("entries").find((e) => e.className.includes("voided")), "видалений запис позначено");
  check($("kpis").textContent.includes("Поливів") && !$("kpis").textContent.includes("17"), "після видалення підсумок змінився: " + $("kpis").textContent.slice(0, 60));
  check($("entries").textContent.includes("Причина: помилка вводу"), "причина видалення показана");
  btn($("entries"), "Відновити").click();
  await until(() => !$("entries").find((e) => e.className.includes("voided")), "відновлення");
  check($("kpis").textContent.includes("17"), "після відновлення підсумок знову 17 мм");
  // редагування
  dialogValues = null; const editBtn = btn($("entries"), "Змінити"); dialogValues = { e_volume_m3: "2" }; editBtn.click();
  await until(() => $("entries").textContent.includes("(2 м³)") && $("entries").textContent.includes("змінено"), "редагування");
  check($("entries").textContent.includes("10,0") || $("entries").textContent.includes("10 мм"), "обсяг змінено на 2 м³ → 10 мм, позначку «змінено» показано");
  // імпорт
  const csv = "time;amount_mm;theta;note\n01.06.2026 06:30;15;;тест\n02.06.2026 08:00;;28,5;\nпомилка;7;;\n";
  fill($("page"), { csvText: csv });
  btn($("page"), "Перевірити").click();
  await until(() => $("impResult").textContent.includes("Розпізнано записів: 3"), "перевірка CSV");
  check($("impResult").textContent.includes("рядок 4"), "помилковий рядок 4 показано: " + $("impResult").textContent.slice(0, 120));
  check(!$("impRun").disabled, "кнопку «Імпортувати» розблоковано після перевірки");
  const before = $("entries").children.length; btn($("page"), "Імпортувати").click();
  await until(() => $("entries").children.length > before, "імпорт");
  check(true, "імпортовано (полив із CSV з'явився у списку)");
  // мова
  $("langSeg").children[1].click();
  await until(() => $("page").textContent.includes("Log an irrigation"), "англійська мова");
  check(charts.length > 0 && charts[charts.length - 1].type === "bar", "графік поливу за днями побудовано (" + charts.length + " разів)");
  const bad = results.filter((r) => !r[0]); console.log(bad.length ? "FAILED: " + bad.length : "ALL OK (" + results.length + ")"); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.log("ERROR:", e.message); console.log(String(e.stack).split("\n").slice(0, 6).join("\n")); process.exit(1); });
