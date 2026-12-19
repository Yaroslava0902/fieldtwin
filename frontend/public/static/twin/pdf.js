/* PDF будь-якої вкладки і повний звіт по полю — у браузері, без сервера (pdfmake з кириличним шрифтом Roboto).
   Вкладка перетворюється на документ: заголовки, текст, таблиці, графіки (Chart.js → зображення), схеми й діаграми
   (SVG → зображення зі стилями), плитки показників, параметри (назва — значення — джерело).
   У темній темі вкладку на час експорту перемальовуємо у світлій: на білому аркуші графіки мають бути читабельними. */
"use strict";
(function () {
  const { $, t, state } = T;

  T.L({
    "pdf.tab": ["⤓ PDF цієї вкладки", "⤓ PDF of this tab"], "pdf.page": ["⤓ PDF сторінки", "⤓ PDF of the page"], "pdf.report": ["⤓ Звіт по полю (PDF)", "⤓ Field report (PDF)"],
    "pdf.busy": ["Готую PDF…", "Preparing the PDF…"], "pdf.busy_tab": ["Звіт: {tab} ({i} з {n})…", "Report: {tab} ({i} of {n})…"],
    "pdf.done": ["PDF збережено: {file}", "PDF saved: {file}"], "pdf.fail": ["PDF не зібрався: {e}", "Could not build the PDF: {e}"],
    "pdf.field": ["Поле", "Field"], "pdf.season": ["Сезон", "Season"], "pdf.made": ["Сформовано", "Generated"],
    "pdf.footer": ["FieldTwin · цифровий двійник поля", "FieldTwin · digital field twin"],
    "pdf.map_note": ["Карта з підкладкою OpenStreetMap — у застосунку (у PDF не вбудовується).", "The map with the OpenStreetMap base layer is in the app (not embedded in the PDF)."],
    "pdf.report_title": ["Звіт по полю", "Field report"], "pdf.summary": ["Підсумок", "Summary"],
    "pdf.path": ["Шлях поля", "Field path"], "pdf.param": ["Параметр", "Parameter"], "pdf.value": ["Значення", "Value"], "pdf.source": ["Джерело", "Source"],
    "pdf.contents": ["Зміст", "Contents"], "pdf.done_step": ["зроблено", "done"], "pdf.todo_step": ["ще ні", "not yet"],
  });

  /* ------------------------------------------------------------ бібліотека */
  let lib = null;
  const script = (src) => new Promise((ok, fail) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => fail(new Error(src)); document.head.append(s); });
  async function load() {
    if (!lib) lib = (async () => { if (!window.pdfMake) await script("/vendor/pdfmake/pdfmake.min.js"); if (!window.pdfMake.vfs || !Object.keys(window.pdfMake.vfs).length) await script("/vendor/pdfmake/vfs_fonts.js"); })().catch((e) => { lib = null; throw e; });
    return lib;
  }

  /* ------------------------------------------------------------ DOM → pdfmake */
  const SKIP = "button, input, select, textarea, nav, dialog, script, style, .btns, .next-card, .fs-bar, .fs-pal, .cad-tools, .fs-help, .fs-zhandle, .leaflet-control-container, .pr-tools, .pr-bar, .pr-legend, .pr-mode button, .seg, .chart-actions, .empty-state img";
  const BLOCK = "div, p, section, table, canvas, svg, ul, ol, h1, h2, h3, h4, details, form, img, pre, blockquote";
  // символи, яких немає в шрифті Roboto, — словами/знаками, що є
  // символи, яких немає у шрифті PDF (Roboto): емодзі, стрілки, декоративні значки
  const GLYPH = [[/[✓✔]/g, "+"], [/⚠/g, "!"], [/[◆⛶⤓○●▾▭◯╱✏↶⌖]/g, ""], [/[→⟶]/g, "»"], [/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, ""]];
  const clean = (s) => GLYPH.reduce((a, [re, to]) => a.replace(re, to), s);
  /* LaTeX → Unicode для PDF (KaTeX у PDF не переноситься) */
  const GREEK = { alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ", epsilon: "ε", theta: "θ", Theta: "Θ", lambda: "λ", mu: "μ", rho: "ρ", sigma: "σ", Sigma: "Σ",
    tau: "τ", phi: "φ", psi: "ψ", omega: "ω", eta: "η", kappa: "κ", pi: "π", cdot: "·", times: "×", le: "≤", leq: "≤", ge: "≥", geq: "≥", approx: "≈", infty: "∞",
    sum: "Σ", prod: "∏", partial: "∂", pm: "±", to: "→", rightarrow: "→", ldots: "…", dots: "…", circ: "°", min: "min", max: "max", exp: "exp", ln: "ln", log: "log", sqrt: "√" };
  const SUB = { 0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉", "+": "₊", "-": "₋", a: "ₐ", e: "ₑ", o: "ₒ", x: "ₓ", i: "ᵢ", r: "ᵣ", u: "ᵤ", v: "ᵥ", k: "ₖ", m: "ₘ", n: "ₙ", p: "ₚ", s: "ₛ", t: "ₜ", h: "ₕ", l: "ₗ", j: "ⱼ" };
  const SUP = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹", "+": "⁺", "-": "⁻", n: "ⁿ", i: "ⁱ", T: "ᵀ", x: "ˣ" };
  function texPrep(tex) {
    let s = tex;
    for (let k = 0; k < 6; k++) s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, (m, a, b) => `(${a})/(${b})`).replace(/\\sqrt\{([^{}]*)\}/g, "√($1)")
      .replace(/\\(?:text|mathrm|mathit|mathbf|operatorname)\{([^{}]*)\}/g, "$1");
    s = s.replace(/\\left|\\right|\\big|\\Big/g, "").replace(/\\[,;:!]/g, " ").replace(/\\q?quad/g, "   ").replace(/\\\\/g, " ");
    return s.replace(/\\([A-Za-z]+)/g, (m, w) => (GREEK[w] ?? w).replace("→", "->"));
  }
  const IDX = /(_|\^)(?:\{([^{}]*)\}|([A-Za-z0-9+\-]))/g;
  /* формула як рядок (у тексті абзацу): цифрові індекси — Unicode, літерні — просто поруч (Ksat) */
  function texText(tex) {
    const s = texPrep(tex).replace(IDX, (m, kind, a, b) => {
      const v = a ?? b, tbl = kind === "_" ? SUB : SUP;
      return /^[0-9+-]+$/.test(v) && [...v].every((c) => tbl[c]) ? [...v].map((c) => tbl[c]).join("") : (kind === "^" ? "^" : "") + v;
    });
    return s.replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
  }
  /* формула окремим рядком: справжні нижні/верхні індекси засобами PDF */
  function texRuns(tex) {
    const s = texPrep(tex), runs = [];
    let last = 0;
    for (const m of s.matchAll(IDX)) {
      if (m.index > last) runs.push({ text: s.slice(last, m.index).replace(/[{}]/g, "") });
      runs.push({ text: (m[2] ?? m[3]).replace(/[{}]/g, ""), [m[1] === "_" ? "sub" : "sup"]: true, fontSize: 8 });
      last = m.index + m[0].length;
    }
    if (last < s.length) runs.push({ text: s.slice(last).replace(/[{}]/g, "") });
    return runs.filter((r) => r.text);
  }
  function plain(e) {
    if (!e.querySelector || !e.querySelector("[data-tex]")) return e.innerText || e.textContent || "";
    const c = e.cloneNode(true);
    c.querySelectorAll("[data-tex]").forEach((m) => m.replaceWith(document.createTextNode(texText(m.dataset.tex))));
    c.style.position = "absolute"; c.style.left = "-99999px"; document.body.append(c);
    const out = c.innerText || c.textContent || ""; c.remove();
    return out;
  }
  const txt = (e) => clean(plain(e).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim());
  /* обгортка поля форми (підпис + значення) → «Підпис: значення» */
  function fieldValue(e) {
    const ctl = e.querySelector("input:not([type=hidden]):not([type=checkbox]):not([type=file]), select, textarea"), lab = e.querySelector("label");
    if (!ctl || !lab || e.querySelector(BLOCK)) return null;
    const v = ctl.tagName === "SELECT" ? ((ctl.selectedOptions[0] || {}).textContent || "") : ctl.value;
    return v ? `${txt(lab)}: ${v}` : null;
  }
  const visible = (e) => { if (e.hidden) return false; const cs = getComputedStyle(e); return cs.display !== "none" && cs.visibility !== "hidden"; };
  const PAGE_W = 515;

  function styleOf(e) {
    if (e.matches(".err, .hb-warn, .warn-list, .bad")) return "warn";
    if (e.matches(".hint, .source, small, .fs-res, .legend")) return "note";
    return "p";
  }
  function table(tbl) {
    const rows = [...tbl.rows].filter((r) => visible(r)).map((r) => [...r.cells].map((c) => ({ text: txt(c), style: c.tagName === "TH" ? "th" : "td" })));
    if (!rows.length) return null;
    const n = Math.max(...rows.map((r) => r.length));
    for (const r of rows) while (r.length < n) r.push({ text: "" });
    return { table: { headerRows: rows[0].every((c) => c.style === "th") ? 1 : 0, widths: Array(n).fill("*"), body: rows }, layout: "lightHorizontalLines", margin: [0, 4, 0, 8] };
  }
  function canvasImg(c) {
    if (!c.width || !c.height) return null;
    try {
      const w = Math.min(PAGE_W, c.getBoundingClientRect().width || c.width);
      // прозоре тло → біле, щоб на будь-якому переглядачі PDF графік був на білому
      const tmp = document.createElement("canvas"); tmp.width = c.width; tmp.height = c.height;
      const g = tmp.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, tmp.width, tmp.height); g.drawImage(c, 0, 0);
      return { image: tmp.toDataURL("image/png"), width: w, margin: [0, 4, 0, 8] };
    } catch (_) { return null; }  // полотно з чужими зображеннями (підкладка карти) — пропускаємо
  }
  const SVG_PROPS = ["fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "opacity", "fill-opacity", "stroke-opacity",
    "font-size", "font-family", "font-weight", "text-anchor", "dominant-baseline", "display", "visibility", "paint-order"];
  async function svgImg(svg) {
    const r = svg.getBoundingClientRect(); if (!r.width || !r.height) return null;
    const clone = svg.cloneNode(true);
    const src = [svg, ...svg.querySelectorAll("*")], dst = [clone, ...clone.querySelectorAll("*")];
    src.forEach((s, i) => { const cs = getComputedStyle(s); dst[i].setAttribute("style", SVG_PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(";")); });
    let vw = r.width, vh = r.height;
    if (svg.id === "cadSvg") {           // схема мережі: уся схема, а не лише видима частина полотна
      const g = svg.querySelector(":scope > g"), bb = g.getBBox();
      const pad = 30; clone.querySelector(":scope > g").removeAttribute("transform");
      clone.querySelectorAll(".fs-bg, pattern").forEach((x) => x.remove());
      clone.setAttribute("viewBox", `${bb.x - pad} ${bb.y - pad} ${bb.width + 2 * pad} ${bb.height + 2 * pad}`);
      vw = bb.width + 2 * pad; vh = bb.height + 2 * pad;
    } else if (!clone.getAttribute("viewBox")) clone.setAttribute("viewBox", `0 0 ${r.width} ${r.height}`);
    clone.setAttribute("width", vw); clone.setAttribute("height", vh); clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }));
    try {
      const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; });
      const k = Math.min(2, 2400 / vw), c = document.createElement("canvas"); c.width = Math.round(vw * k); c.height = Math.round(vh * k);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      return { image: c.toDataURL("image/png"), width: Math.min(PAGE_W, vw), margin: [0, 4, 0, 8] };
    } catch (_) { return null; } finally { URL.revokeObjectURL(url); }
  }
  async function imgImg(im) {
    try {
      im.loading = "eager";
      if (!im.complete) await Promise.race([new Promise((ok) => { im.addEventListener("load", ok, { once: true }); im.addEventListener("error", ok, { once: true }); }),
        new Promise((ok) => setTimeout(ok, 8000))]);
      if (!im.naturalWidth) return null;
      const k = Math.min(1, 1600 / im.naturalWidth), c = document.createElement("canvas");
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      return { image: c.toDataURL("image/jpeg", 0.85), width: Math.min(PAGE_W, im.getBoundingClientRect().width || PAGE_W), margin: [0, 4, 0, 8] };
    } catch (_) { return null; }
  }
  function tiles(box) {
    const cells = [...box.children].filter(visible).map((c) => { const b = c.querySelector("b"); const rest = txt(c).replace(b ? txt(b) : "", "").trim();
      return { stack: [{ text: b ? txt(b) : txt(c), bold: true, fontSize: 11 }, rest ? { text: rest, style: "note" } : null].filter(Boolean), margin: [2, 3, 2, 3] }; });
    const rows = []; for (let i = 0; i < cells.length; i += 3) { const r = cells.slice(i, i + 3); while (r.length < 3) r.push({ text: "" }); rows.push(r); }
    return rows.length ? { table: { widths: ["*", "*", "*"], body: rows }, layout: "noBorders", margin: [0, 4, 0, 8] } : null;
  }
  function params(list) {
    const body = [[{ text: t("pdf.param"), style: "th" }, { text: t("pdf.value"), style: "th" }, { text: t("pdf.source"), style: "th" }]];
    for (const row of list.querySelectorAll(".pr-row")) {
      if (!visible(row)) continue;
      const label = row.querySelector("label b"), ctl = row.querySelector("input, select"), src = row.querySelector(".pr-src");
      let v = ctl ? (ctl.tagName === "SELECT" ? (ctl.selectedOptions[0] || {}).textContent : ctl.value) : "";
      const unit = row.querySelector("label small"); if (v && unit) v += " " + txt(unit).replace(/^,\s*/, "");
      body.push([label ? txt(label) : "", v || "—", src ? txt(src) : ""]);
    }
    return body.length > 1 ? { table: { headerRows: 1, widths: ["*", 140, 90], body }, layout: "lightHorizontalLines", fontSize: 8.5, margin: [0, 2, 0, 8] } : null;
  }
  async function walk(node, out) {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { const s = clean(n.textContent.trim()); if (s) out.push({ text: s, style: "p" }); continue; }
      if (n.nodeType !== 1) continue;
      const e = n;
      if (e.matches(SKIP) || !visible(e)) continue;
      const tag = e.tagName.toLowerCase();
      if (/^h[1-4]$/.test(tag)) { const s = txt(e); if (s) out.push({ text: s, style: tag === "h1" ? "h2" : tag }); continue; }
      if (tag === "table") { const x = table(e); if (x) out.push(x); continue; }
      if (tag === "canvas") { const x = canvasImg(e); if (x) out.push(x); continue; }
      if (tag === "svg") { const x = await svgImg(e); if (x) out.push(x); continue; }
      if (tag === "img") { const x = await imgImg(e); if (x) out.push(x); continue; }
      if (e.classList && e.classList.contains("md-math")) { out.push({ text: texRuns(e.dataset.tex), style: "formula" }); continue; }
      if (tag === "pre") { out.push({ text: e.textContent.replace(/\s+$/, ""), style: "code" }); continue; }
      if (tag === "blockquote") { const s = txt(e); if (s) out.push({ text: s, style: "quote" }); continue; }
      if (tag === "ul" || tag === "ol") { const items = [...e.children].filter(visible).map(txt).filter(Boolean); if (items.length) out.push({ [tag]: items, style: styleOf(e), margin: [0, 2, 0, 6] }); continue; }
      if (e.matches(".pr-list")) { const x = params(e); if (x) out.push(x); continue; }
      if (e.matches(".tiles, .kpis, .cards")) { const x = tiles(e); if (x) out.push(x); continue; }
      if (e.matches(".leaflet-container")) { out.push({ text: t("pdf.map_note"), style: "note" }); continue; }
      if (tag === "details") { const sm = e.querySelector(":scope > summary"); if (sm) out.push({ text: txt(sm), style: "h4" });
        const was = e.open; e.open = true; for (const c of e.children) if (c.tagName !== "SUMMARY") await walk({ childNodes: [c] }, out); e.open = was; continue; }
      if (e.matches(".verdict")) { out.push({ text: txt(e), style: "verdict" }); continue; }
      if (e.matches(".gauge")) { out.push({ text: [...e.querySelectorAll(".g-lbl")].map(txt).join("  ·  ") + `  ·  ${e.getAttribute("aria-label") || ""}`, style: "note" }); continue; }
      const fv = fieldValue(e); if (fv) { out.push({ text: fv, style: "p" }); continue; }
      if (e.querySelector("input, select, textarea") && !e.querySelector(BLOCK)) continue;    // порожнє поле форми
      if (!e.querySelector(BLOCK)) { const s = txt(e); if (s) out.push({ text: s, style: styleOf(e) }); continue; }
      await walk(e, out);
    }
  }

  /* ------------------------------------------------------------ документ */
  function fieldLine() {
    const sel = $("seasonSel"); const o = sel && sel.selectedOptions[0];
    if (!o) return "";
    const grp = o.parentElement && o.parentElement.tagName === "OPTGROUP" ? o.parentElement.label + " · " : "";
    return grp + o.textContent;
  }
  const stamp = () => new Date().toLocaleString(T.lang() === "uk" ? "uk-UA" : "en-GB", { dateStyle: "medium", timeStyle: "short" });
  const safe = (s) => String(s).replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  function doc(title, content) {
    return {
      pageSize: "A4", pageMargins: [40, 58, 40, 46], info: { title: `FieldTwin — ${title}`, creator: "FieldTwin" },
      defaultStyle: { font: "Roboto", fontSize: 9.5, color: "#1f2a24", lineHeight: 1.15 },
      header: () => ({ margin: [40, 22, 40, 0], columns: [{ text: `FieldTwin · ${title}`, bold: true, color: "#2f6b3a", fontSize: 9 }, { text: fieldLine(), alignment: "right", color: "#667", fontSize: 8 }] }),
      footer: (p, n) => ({ margin: [40, 12, 40, 0], columns: [{ text: t("pdf.footer"), fontSize: 7, color: "#889" }, { text: `${p} / ${n}`, alignment: "right", fontSize: 8, color: "#889" }] }),
      content,
      styles: {
        code: { fontSize: 8, color: "#223", background: "#f2f4f2", margin: [0, 2, 0, 6], preserveLeadingSpaces: true },
        formula: { fontSize: 11, italics: true, alignment: "center", margin: [0, 4, 0, 8], color: "#18321f" },
        quote: { fontSize: 9.5, italics: true, color: "#2f4b35", margin: [10, 2, 0, 6] },
        h1: { fontSize: 20, bold: true, margin: [0, 0, 0, 4], color: "#18321f" }, lead: { fontSize: 10.5, color: "#445", margin: [0, 0, 0, 8] },
        h2: { fontSize: 13.5, bold: true, color: "#2f6b3a", margin: [0, 12, 0, 4] }, h3: { fontSize: 11, bold: true, margin: [0, 8, 0, 3] },
        h4: { fontSize: 10, bold: true, margin: [0, 6, 0, 2] }, p: { margin: [0, 1, 0, 3] }, note: { fontSize: 8.5, color: "#5b6b62", margin: [0, 1, 0, 3] },
        warn: { color: "#8a5200", margin: [0, 2, 0, 4] }, th: { bold: true, fillColor: "#eef3ee", fontSize: 8.5 }, td: { fontSize: 8.5 },
        verdict: { fontSize: 13, bold: true, color: "#1d4f7a", margin: [0, 4, 0, 6] }, meta: { fontSize: 8.5, color: "#556", margin: [0, 0, 0, 10] },
      },
    };
  }
  function cover(title) {
    return [{ text: title, style: "h1" }, { text: t("lead." + state.tab) || "", style: "lead" },
      { text: `${t("pdf.field")}: ${fieldLine()}   ·   ${t("pdf.made")}: ${stamp()}`, style: "meta" }];
  }

  /* світла тема на час експорту (графіки беруть кольори теми при побудові) */
  async function withLight(fn) {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    const rebuild = async () => { for (const tab of Object.values(T.tabs)) tab.built = false; await T.openTab(state.tab); await new Promise((r) => setTimeout(r, 400)); };
    if (dark) { document.documentElement.setAttribute("data-theme", "light"); await rebuild(); }
    try { return await fn(); } finally { if (dark) { document.documentElement.setAttribute("data-theme", "dark"); await rebuild(); } }
  }
  async function capture(name) {
    const main = T.tabs[name] && T.tabs[name].main; if (!main) return [];
    const out = []; await walk(main, out);
    return out;
  }

  T.L({
    "rp.main": ["Головне", "Summary"], "rp.water": ["Вода", "Water"], "rp.plant": ["Рослина і врожай", "Plant and yield"], "rp.gh": ["Теплиця", "Greenhouse"], "rp.journal": ["Журнал", "Journal"], "rp.limits": ["Наскільки цьому вірити", "How far to trust this"],
    "rp.crop": ["Культура", "Crop"], "rp.place": ["Місце", "Place"], "rp.area": ["Площа", "Area"], "rp.sow": ["Сівба / висадка", "Sowing / planting"], "rp.method": ["Полив", "Irrigation"], "rp.weather": ["Погода", "Weather"],
    "rp.harvest": ["Збирання за моделлю", "Modelled harvest"], "rp.yield": ["Урожай, ймовірний діапазон", "Yield, likely range"], "rp.yield_fact": ["Записаний урожай", "Recorded yield"], "rp.stage": ["Фаза", "Stage"], "rp.stress": ["Днів браку води", "Days short of water"], "rp.tr": ["Отримано води від потреби", "Water received of the need"], "rp.frost": ["Мороз", "Frost"], "rp.frost_no": ["шкідливих заморозків не було", "no damaging frosts"],
    "rp.rain": ["Дощ", "Rain"], "rp.irr": ["Полив за журналом", "Irrigation from the journal"], "rp.et": ["Випарувалося", "Evaporated"], "rp.loss": ["Стік і дренаж", "Runoff and drainage"], "rp.aw": ["Доступна вода, %", "Available water, %"], "rp.thr": ["межа стресу, %", "stress limit, %"], "rp.mm": ["мм за добу", "mm per day"], "rp.cover": ["Землі вкрито листям, %", "Ground covered by leaves, %"], "rp.cover0": ["без браку води, %", "without water shortage, %"],
    "rp.no_entries": ["Записів немає: усе в звіті пораховано без вимірів із поля.", "No records: everything here is computed without field measurements."], "rp.more": ["Показано останні {n} із {m}.", "Showing the last {n} of {m}."], "rp.when": ["Коли", "When"], "rp.what": ["Що", "What"], "rp.val": ["Значення", "Value"],
    "rp.lim.sensor": ["Вологість ґрунту не вимірювали, тому запас води — розрахунок, а не факт.", "Soil moisture was not measured, so the water store is calculated, not observed."], "rp.lim.ask": ["Типові значення замість ваших: {list}.", "Typical values instead of yours: {list}."],
    "rp.lim.demo": ["Погода: типовий клімат найближчої точки, а не погода цього поля. Дати й суми орієнтовні.", "Weather: typical climate of the nearest point, not this field. Dates and totals are indicative."], "rp.lim.yield": ["Урожай — модельна оцінка. Вона враховує воду, тепло й мороз, але не хвороби, бур'яни та живлення.", "Yield is a model estimate. It accounts for water, warmth and frost, but not for disease, weeds or nutrition."],
    "rp.lim.agro": ["Звіт допомагає вирішити, але не замінює огляд поля.", "The report supports a decision but does not replace looking at the field."], "rp.gh.week": ["Тиждень від {d}", "Week from {d}"],
  });
  /* графік поза екраном: світлі кольори незалежно від теми, розмір — під аркуш */
  function offChart(config, w = 1030, h = 340) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const o = config.options = Object.assign({ responsive: false, animation: false, devicePixelRatio: 2 }, config.options);
    o.plugins = { legend: { position: "bottom", labels: { color: "#1f2a24", boxWidth: 16, font: { size: 15 } } } };
    for (const ax of Object.values(o.scales)) { ax.ticks = { color: "#445", font: { size: 14 }, maxRotation: 0, ...(ax.ticks || {}) }; ax.grid = { color: "#e3e6e1", ...(ax.grid || {}) }; if (ax.title) ax.title = { font: { size: 14 }, color: "#445", ...ax.title }; }
    config.plugins = [{ id: "white", beforeDraw: (ch) => { const g = ch.ctx; g.save(); g.fillStyle = "#fff"; g.fillRect(0, 0, ch.width, ch.height); g.restore(); } }];
    const ch = new window.Chart(c, config), url = c.toDataURL("image/png"); ch.destroy();
    return { image: url, width: PAGE_W, margin: [0, 4, 0, 8] };
  }
  const facts = (rows) => ({ table: { headerRows: 0, widths: [150, "*"], body: rows.filter((r) => r && r[1] != null && r[1] !== "").map(([k, v]) => [{ text: k.charAt(0).toUpperCase() + k.slice(1), style: "note" }, { text: clean(String(v)), style: "td" }]) }, layout: { hLineWidth: (i, n) => (i === 0 || i === n.table.body.length ? 0 : 0.5), vLineWidth: () => 0, hLineColor: () => "#dde3da", paddingLeft: () => 0, paddingRight: () => 6, paddingTop: () => 3, paddingBottom: () => 3 }, margin: [0, 2, 0, 8] });
  const keep = (...stack) => ({ stack, unbreakable: true });
  const h2 = (key) => ({ text: t(key), style: "h2" });

  async function reportContent() {
    const { api, post, fmt } = T, fid = state.fid;
    const [S, info, entries, par] = await Promise.all([T.season(), api(`/seasons/${fid}`), api(`/seasons/${fid}/journal`), api(`/seasons/${fid}/params`)]);
    const ins = await api(`/seasons/${fid}/insights`).catch(() => null);
    const w = S.water, sm = S.plant.summary, tot = S.totals, plot = info.plot, mm = (v) => `${fmt(v, 0)} ${t("unit.mm")}`, active = entries.filter((e) => e.status === "active");
    const y = ins && ins.yield && ins.yield.status === "ok" && !sm.perennial ? ins.yield.hybrid : null, fact = active.filter((e) => e.kind === "yield").slice(-1)[0];
    const range = y ? (y.fresh_t_ha != null ? `${fmt(y.fresh_low, 0)}–${fmt(y.fresh_high, 0)} ${t("unit.tha")}` : `${fmt(y.low, 1)}–${fmt(y.high, 1)} ${t("unit.tha")}`) : null;
    const out = [{ text: `${T.cropName(info.crop)}, ${plot.name}`, style: "h1" }, { text: `${info.year} · ${t("ov.st." + S.status)} · ${t("pdf.made")} ${stamp()}`, style: "meta" }];
    // головне
    out.push(h2("rp.main"));
    if (S.status === "running") {
      try { state.advice = state.advice && state.advice.field_id === fid ? state.advice : await post(`/seasons/${fid}/advice`, {}); } catch (_) { /* без поради */ }
      const r = state.advice;
      if (r) { const am = r.amount || {}; out.push({ text: t("ov.act." + r.action) + (am.gross_mm ? ": " + t("ov.mm", { mm: fmt(am.gross_mm, 0), l: T.litres(am.gross_mm, info.area_m2 || 0) }) : ""), style: "verdict" }, { ul: (r.reasons || []).slice(0, 3).map((x) => clean(T.reasonText(x))), style: "p" }); }
    } else if (S.status === "finished") out.push({ text: sm.frost && sm.frost.killed_on ? t("ov.les.frost", { d: T.dateFull(sm.frost.killed_on) }) : t(sm.t_ratio < 0.85 ? "ov.les.dry" : "ov.les.ok", { p: fmt(100 * sm.t_ratio, 0) }), style: "p" });
    else out.push({ text: t("ov.pro.p"), style: "p" });
    out.push(facts([[t("rp.crop"), T.cropName(info.crop)], [t("rp.place"), `${plot.lat.toFixed(3)}, ${plot.lon.toFixed(3)}`], [t("rp.area"), info.area_m2 ? `${fmt(info.area_m2, 0)} м²` : null], [t("rp.sow"), T.dateFull(info.sowing_date)], [t("rp.method"), t("method." + info.method)], [t("rp.weather"), T.sourceText(S.weather_source)]]));
    // вода
    const labels = w.date.map(T.date), line = (label, data, color, extra = {}) => ({ type: "line", label, data, borderColor: color, backgroundColor: color, borderWidth: 2.2, pointRadius: 0, ...extra });
    out.push(keep(h2("rp.water"), offChart({ type: "bar", data: { labels, datasets: [line(t("rp.aw"), w.aw_pct.map((v) => Math.min(100, v)), "#2c6e8f"), line(t("rp.thr"), w.taw.map((v, i) => 100 * (1 - w.raw[i] / Math.max(v, 1e-6))), "#b5412f", { borderDash: [6, 5], borderWidth: 1.4 }),
      { label: t("rp.rain") + ", " + t("unit.mm"), data: w.rain, backgroundColor: "#9fc3d4", yAxisID: "y2" }, { label: t("kind.irrigation") + ", " + t("unit.mm"), data: w.irr, backgroundColor: "#3d8b4a", yAxisID: "y2" }] },
      options: { scales: { x: { ticks: { maxTicksLimit: 10 }, grid: { display: false } }, y: { min: 0, max: 100 }, y2: { position: "right", min: 0, grid: { display: false }, title: { display: true, text: t("rp.mm") } } } } })),
      facts([[t("rp.rain"), mm(tot.rain)], [t("rp.irr"), mm(tot.irr) + (tot.irr && info.area_m2 ? ` (${T.litres(tot.irr, info.area_m2)})` : "")], [t("rp.et"), mm(tot.et)], [t("rp.loss"), mm(tot.dp + tot.ro)], [t("rp.stress"), String(sm.stress_days)], [t("rp.tr"), fmt(100 * sm.t_ratio, 0) + "%"]]));
    // рослина
    const fr = sm.frost || {};
    out.push(keep(h2("rp.plant"), offChart({ type: "line", data: { labels, datasets: [line(t("rp.cover"), S.plant.daily.cc.map((v) => 100 * v), "#3d8b4a"), line(t("rp.cover0"), S.plant.daily.cc_pot.map((v) => 100 * v), "#3d8b4a", { borderDash: [6, 5], borderWidth: 1.3 })] },
      options: { scales: { x: { ticks: { maxTicksLimit: 10 }, grid: { display: false } }, y: { min: 0, max: 100 } } } }, 1030, 280)),
      facts([[t("rp.stage"), t("stage." + sm.stage)], [t("rp.harvest"), S.harvest_date ? T.dateFull(S.harvest_date) : null], [t("rp.yield"), range], [t("rp.yield_fact"), fact ? `${fmt(fact.payload.t_ha, 1)} ${t("unit.tha")}` : null],
        [t("rp.frost"), fr.killed_on ? t("ov.al.frost_killed", { d: T.dateFull(fr.killed_on) }) : fr.days ? t("ov.al.frost", { n: String(fr.days) }) : t("rp.frost_no")]]));
    // теплиця
    if (S.greenhouse) {
      const mid = S.status === "running" ? null : w.date[Math.floor(w.date.length / 2)];
      const g = await post(`/plots/${plot.id}/greenhouse/simulate`, { start: mid, days: 7, field_id: fid }), q = g.summary, c = g.config;
      out.push(h2("rp.gh"), { text: t("rp.gh.week", { d: T.dateFull(g.start) }), style: "note" },
        offChart({ type: "line", data: { labels: g.hourly.time.map((x) => T.dateTime(x).slice(0, 5)), datasets: [line(t("gh.ch.in") + ", °C", g.hourly.t, "#b5412f"), line(t("gh.ch.out") + ", °C", g.hourly.t_out, "#8a938f", { borderDash: [6, 5], borderWidth: 1.4 })] }, options: { scales: { x: { ticks: { maxTicksLimit: 8 }, grid: { display: false } }, y: {} } } }, 1030, 280),
        facts([[t("gh.g.size"), `${fmt(c.length_m, 1)} × ${fmt(c.width_m, 1)} м, ${t("gh.c." + c.cover)}`], [t("gh.ch.t"), `${fmt(q.t_min, 0)}…${fmt(q.t_max, 0)} (${t("gh.k.day")} ${fmt(q.t_day, 0)}, ${t("gh.k.night")} ${fmt(q.t_night, 0)})`], [t("gh.k.rh"), fmt(q.rh_mean, 0) + "%"], [t("gh.k.water"), `${fmt(q.water_l_day, 0)} ${t("unit.l")}`], [t("gh.k.heat"), c.heating ? `${fmt(q.heat_kwh, 0)} ${t("unit.kwh")}` : null]]),
        g.advice.length ? { ul: g.advice.map((a) => t("gh.a." + a.code, Object.fromEntries(Object.entries(a).map(([k, v]) => [k, typeof v === "number" ? fmt(v, 1) : v])))), style: "p" } : { text: t("gh.a.none"), style: "p" });
    }
    // журнал
    const last = active.slice().sort((a, b) => (a.time < b.time ? 1 : -1)).slice(0, 40);
    out.push(h2("rp.journal"), last.length ? { table: { headerRows: 1, widths: [90, 110, "*"], body: [["rp.when", "rp.what", "rp.val"].map((k) => ({ text: t(k), style: "th" })), ...last.map((e) => [T.dateTime(e.time), t("kind." + e.kind), clean(T.describeEntry ? T.describeEntry(e) : "")].map((x) => ({ text: x, style: "td" })))] }, layout: "lightHorizontalLines", margin: [0, 2, 0, 6] } : { text: t("rp.no_entries"), style: "p" });
    if (active.length > last.length) out.push({ text: t("rp.more", { n: String(last.length), m: String(active.length) }), style: "note" });
    // межі
    const ask = par.params.filter((p) => p.category === "ask" && (par.mode === "expert" || p.beginner)).map((p) => (T.lang() === "en" ? p.label_en || p.name_en || p.name_uk || p.key : p.name_uk || p.label_uk || p.key)).slice(0, 8);
    out.push(h2("rp.limits"), { ul: [S.weather_source.kind === "analog" ? T.sourceText(S.weather_source) : S.weather_source.kind !== "live" ? t("rp.lim.demo") : null, active.some((e) => e.kind === "sensor") ? null : t("rp.lim.sensor"), ask.length ? t("rp.lim.ask", { list: ask.map((x) => x.charAt(0).toLowerCase() + x.slice(1)).join(", ") }) : null, t("rp.lim.yield"), t("rp.lim.agro")].filter(Boolean), style: "p" });
    return out;
  }

  T.pdf = {
    async tab(name) {
      name = name || state.tab;
      try {
        await T.busy("pdf.busy", async () => {
          await load();
          const title = (T.pdfTitle && T.pdfTitle[name] ? T.pdfTitle[name]() : "") || t("tab." + name);
          const content = await withLight(async () => { if (state.tab !== name) await T.openTab(name); await new Promise((r) => setTimeout(r, name === "network" ? 1500 : 400)); return [...cover(title), ...(await capture(name))]; });
          const file = safe(`FieldTwin ${title} ${fieldLine()}`) + ".pdf";
          window.pdfMake.createPdf(doc(title, content)).download(file);
          T.say(t("pdf.done", { file }), true);
        });
      } catch (e) { T.say(t("pdf.fail", { e: e.message || e })); }
    },
    /* будь-який блок сторінки (напр. «Мої дані поливу») */
    async element(node, title) {
      try {
        await T.busy("pdf.busy", async () => {
          await load();
          const out = [{ text: title, style: "h1" }, { text: `${t("pdf.field")}: ${fieldLine()}   ·   ${t("pdf.made")}: ${stamp()}`, style: "meta" }];
          await walk(node, out);
          const file = safe(`FieldTwin ${title} ${fieldLine()}`) + ".pdf";
          window.pdfMake.createPdf(doc(title, out)).download(file);
          T.say(t("pdf.done", { file }), true);
        });
      } catch (e) { T.say(t("pdf.fail", { e: e.message || e })); }
    },
    /* Звіт по полю складається з даних сезону, а не з копії екрана: висновок, вода, рослина, теплиця, журнал, межі моделі. */
    async report() {
      if (!state.fid) return T.say(t("empty.title"));
      try {
        await T.busy("pdf.busy", async () => {
          await load();
          const content = await reportContent(), sel = $("seasonSel").selectedOptions[0], file = safe(`FieldTwin звіт ${sel ? fieldLine() : ""}`) + ".pdf";
          window.pdfMake.createPdf(doc(t("pdf.report_title"), content)).download(file);
          T.say(t("pdf.done", { file }), true);
        });
      } catch (e) { T.say(t("pdf.fail", { e: T.errText(e) })); }
    },
  };
})();
