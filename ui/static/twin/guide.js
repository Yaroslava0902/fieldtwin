/* Вкладка «Довідка»: як працює двійник — схема потоку даних із розгалуженнями і короткі пояснення методів. */
"use strict";
(function () {
  const { el, t } = T;
  T.L({
    "g.title": ["Як працює двійник поля", "How the field twin works"],
    "g.intro": ["Двійник — це модель конкретної ділянки, яку постійно звіряють із вимірами. Нижче — шлях даних від запису в журналі до поради, плану поливу й сівозміни.",
      "The twin is a model of one plot that is continually checked against measurements. Below is the data path from a journal entry to advice, an irrigation plan and a rotation."],
    "g.n.journal": ["Журнал сезону", "Season journal"], "g.n.kind": ["Тип запису?", "Entry type?"], "g.n.water": ["Вода: полив, датчик, дощомір, добрива", "Water: irrigation, sensor, rain gauge, fertiliser"],
    "g.n.plant": ["Рослина: фази, покрив, NDVI, урожай", "Plant: stages, cover, NDVI, yield"], "g.n.note": ["Нотатка — лише для вас", "Note — for you only"],
    "g.n.hb": ["HydroBrain: водний баланс FAO-56 + фільтр Калмана", "HydroBrain: FAO-56 water balance + Kalman filter"], "g.n.crop": ["Рослина (як AquaCrop): покриття, біомаса, урожай", "Plant (AquaCrop-like): cover, biomass, yield"],
    "g.n.sensor": ["Є свіжий датчик?", "Fresh sensor?"], "g.n.yes": ["так", "yes"], "g.n.no": ["ні", "no"], "g.n.assim": ["Стан поправляється вимірами", "State corrected by readings"],
    "g.n.orient": ["Орієнтовна порада (реаналіз + ML)", "Indicative advice (reanalysis + ML)"], "g.n.advice": ["Порада на 72 год", "72-hour advice"],
    "g.n.plan": ["План на тиждень", "Weekly plan"], "g.n.net": ["Схема мережі з блоків → зони", "Block flowsheet → zones"], "g.n.zones": ["Хвилини, м³, кВт·год по зонах", "Minutes, m³, kWh per zone"],
    "g.n.rot": ["Сезони ділянки → сівозміна FieldTwin", "Plot seasons → FieldTwin rotation"], "g.n.next": ["План → наступний сезон", "Plan → next season"],
    "g.s1": ["Журнал — джерело правди", "The journal is the source of truth"],
    "g.p1": ["Кожна зміна журналу (додати, змінити, видалити, відновити) перебудовує події HydroBrain із нуля, а стан води рахується від сівби. Тому видалений запис зникає з розрахунку повністю — так само, як ніколи не існував.",
      "Every journal change (add, edit, delete, restore) rebuilds the HydroBrain events from scratch, and the water state is recomputed from sowing. A deleted entry therefore disappears from the computation completely."],
    "g.s2": ["Вода: FAO-56 і фільтр Калмана", "Water: FAO-56 and the Kalman filter"],
    "g.p2": ["Щогодини рахується, скільки води прийшло (дощ, полив) і пішло (випаровування за Пенманом–Монтейтом × коефіцієнт культури, дренаж, стік). Дефіцит до порогу RAW — ще без стресу; далі рослина «закриває продихи» (Ks < 1). Показ датчика поправляє оцінку (фільтр Калмана зважує модель і вимір за їхньою невизначеністю).",
      "Each hour the model counts water in (rain, irrigation) and out (Penman–Monteith evapotranspiration × crop coefficient, drainage, runoff). A deficit below the RAW threshold causes no stress; beyond it the plant closes stomata (Ks < 1). A sensor reading corrects the estimate (the Kalman filter weighs model and measurement by their uncertainty)."],
    "g.s3": ["Схема мережі: від блоків до тиску", "Network flowsheet: from blocks to pressure"],
    "g.p3": ["Схема — це блоки (джерело, насос, фільтр, крани, регулятор, трійник, емітери, зони) і з'єднання між ними: труба з довжиною й діаметром або пряме з'єднання. Сервер перетворює схему на дерево від джерела. Втрати в трубах — формула Гейзена–Вільямса, насос — квадратична крива (з двох чисел або з точок паспорта методом найменших квадратів), емітери — q = k·pˣ (x і k — з точок паспорта в логарифмах). Невідомі — витрати груп емітерів; систему рівнянь розв'язує scipy. Кільця не підтримуються — для них потрібен EPANET.",
      "A flowsheet is blocks (source, pump, filter, valves, regulator, tee, emitters, zones) and connections between them: a pipe with length and diameter, or a direct connection. The server turns the flowsheet into a tree from the source. Pipe losses use Hazen–Williams, the pump a quadratic curve (from two numbers or least-squares fitted to datasheet points), emitters q = k·pˣ (x and k fitted to datasheet points in logs). The unknowns are the emitter group flows; scipy solves the system. Loops are not supported — they need EPANET."],
    "g.s4": ["План поливів на тиждень", "Weekly irrigation plan"],
    "g.p4": ["Двійник прокручує водний баланс на 7 діб із правилом «щоранку, якщо дефіцит дійшов до порогу, — полив до польової вологоємності». Онлайн — на прогнозі погоди, офлайн — на кількох роках клімату (тоді показано частку років, коли полив потрібен). Норма ділиться на інтенсивність кожної зони з креслення — виходять хвилини; м³ = норма × площа; кВт·год = потужність насоса × години.",
      "The twin rolls the water balance forward 7 days with the rule “each morning, if the deficit reached the threshold, refill to field capacity”. Online it uses the weather forecast, offline several climate years (then the share of years needing irrigation is shown). The depth divided by each zone’s application rate gives minutes; m³ = depth × area; kWh = pump power × hours."],
    "g.s5": ["Сівозміна поля", "Plot crop rotation"],
    "g.p5": ["Сезони ділянки за роками стають «поточною сівозміною» для FieldTwin, а урожаї з журналу — спостереженнями, за якими модель сівозміни калібрується. Обраний варіант зберігається як план; кнопка «Створити сезон» бере культуру наступного року з плану.",
      "The plot’s seasons by year become the “current rotation” for FieldTwin, and journal yields become observations that calibrate the rotation model. The chosen option is saved as a plan; “Create the season” takes next year’s crop from the plan."],
    "g.s6": ["Чесні межі", "Honest limits"],
    "g.l1": ["Без датчика порада орієнтовна; демо-клімат — це справжня погода сусідньої точки, а не прогноз для вашого поля.", "Without a sensor the advice is indicative; the demo climate is real weather of a nearby point, not a forecast for your field."],
    "g.l2": ["Параметри рослини частково евристичні (позначено в таблицях); урожай — модельна оцінка для порівняння стратегій.", "Plant parameters are partly heuristic (marked in the tables); yield is a model estimate for comparing strategies."],
    "g.l3": ["Мережа — лише деревоподібна; перекриття дощувачів — евристика; кругова машина — спрощена.", "Networks must be trees; sprinkler overlap is a heuristic; the centre pivot is simplified."],
    "g.l4": ["Нотатки, які HydroBrain генерує всередині (рідкісні службові повідомлення), лишаються українською.", "Notes generated inside HydroBrain (rare service messages) stay in Ukrainian."],
  });

  function flowchart() {
    const c = T.css, box = (x, y, w, h, key, col) => [el("rect", { x, y, width: w, height: h, rx: 10, fill: col + "22", stroke: col, "stroke-width": 1.6 }),
      el("foreignObject", { x: x + 6, y: y + 4, width: w - 12, height: h - 8 }, el("div", { style: `font:13px/1.25 var(--font);color:${c("--text")};display:flex;align-items:center;justify-content:center;height:100%;text-align:center` }, t(key)))];
    const diamond = (x, y, key) => [el("polygon", { points: `${x},${y - 30} ${x + 70},${y} ${x},${y + 30} ${x - 70},${y}`, fill: c("--gold-soft"), stroke: c("--gold"), "stroke-width": 1.6 }),
      el("text", { x, y: y + 4, "text-anchor": "middle", "font-size": 12.5, fill: c("--text") }, t(key))];
    const arrow = (x1, y1, x2, y2, label) => [el("line", { x1, y1, x2, y2, stroke: c("--muted"), "stroke-width": 1.4, "marker-end": "url(#arr)" }),
      label ? el("text", { x: (x1 + x2) / 2 + 6, y: (y1 + y2) / 2 - 4, "font-size": 11, fill: c("--muted") }, t(label)) : null];
    const W = c("--water"), G = c("--leaf"), A = c("--accent"), P = c("--pump");
    return el("svg", { class: "flowchart", viewBox: "0 0 900 560", role: "img", "aria-label": t("g.title") },
      el("defs", {}, el("marker", { id: "arr", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto" }, el("path", { d: "M0 0L10 5L0 10z", fill: c("--muted") }))),
      box(370, 10, 160, 44, "g.n.journal", A), arrow(450, 54, 450, 86), diamond(450, 116, "g.n.kind"),
      arrow(380, 116, 190, 116), box(40, 92, 150, 50, "g.n.water", W), arrow(520, 116, 700, 116), box(700, 92, 160, 50, "g.n.plant", G),
      arrow(450, 146, 450, 176), box(375, 176, 150, 36, "g.n.note", c("--muted")),
      arrow(115, 142, 115, 196), box(30, 196, 170, 54, "g.n.hb", W), arrow(780, 142, 780, 196), box(690, 196, 180, 54, "g.n.crop", G),
      arrow(200, 223, 690, 223), arrow(115, 250, 115, 290), diamond(115, 320, "g.n.sensor"),
      arrow(115, 350, 115, 390, "g.n.yes"), box(30, 390, 170, 44, "g.n.assim", W), arrow(185, 320, 280, 320, "g.n.no"), box(280, 296, 170, 50, "g.n.orient", c("--gold")),
      arrow(115, 434, 115, 470), arrow(365, 346, 200, 470), box(30, 470, 170, 44, "g.n.advice", A), arrow(200, 492, 300, 492), box(300, 470, 150, 44, "g.n.plan", A),
      box(300, 390, 170, 44, "g.n.net", P), arrow(385, 434, 385, 470), arrow(450, 492, 520, 492), box(520, 470, 170, 44, "g.n.zones", P),
      arrow(780, 250, 780, 390), box(690, 390, 180, 50, "g.n.rot", G), arrow(780, 440, 780, 470), box(700, 470, 160, 44, "g.n.next", G));
  }
  /* ---------------------------------------------------------------- документація з docs/ (markdown) */
  T.L({
    "g.doc.manual": ["Посібник користувача", "User manual"], "g.doc.model": ["Як працює модель", "How the model works"],
    "g.doc.tech": ["Технічна документація", "Technical documentation"], "g.doc.rot": ["Модель сівозміни", "Rotation model"],
    "g.toc": ["Зміст", "Contents"], "g.only_uk": ["Документація написана українською.", "The documentation is written in Ukrainian."],
    "g.load_fail": ["Не вдалося завантажити документ: {e}", "Could not load the document: {e}"],
  });
  const DOCS = { manual: "USER_MANUAL_UA.md", model: null, tech: "TECHNICAL_UA.md", rot: "fieldshift/MODEL.md" };
  let current = "manual";
  const cache = {};

  // мінімальний markdown: заголовки, абзаци, списки, таблиці, код, цитати, зображення, посилання, жирний/курсив
  function inline(s, base) {
    const out = []; let rest = s;
    const re = /(!\[([^\]]*)\]\(([^)]+)\))|(\[([^\]]+)\]\(([^)]+)\))|(\*\*([^*]+)\*\*)|(`([^`]+)`)|(\*([^*\s][^*]*)\*)|(\$([^$\n]+?)\$)/;
    while (rest) {
      const m = rest.match(re);
      if (!m) { out.push(rest); break; }
      if (m.index) out.push(rest.slice(0, m.index));
      if (m[1]) out.push(el("img", { src: url(m[3], base), alt: m[2], class: "md-img" }));
      else if (m[4]) { const href = m[6]; out.push(/^https?:/.test(href) ? el("a", { href, target: "_blank", rel: "noopener" }, m[5]) : el("span", {}, m[5])); }
      else if (m[7]) out.push(el("b", {}, m[8]));
      else if (m[9]) out.push(el("code", {}, m[10]));
      else if (m[11]) out.push(el("i", {}, m[12]));
      else out.push(math(m[14], false));
      rest = rest.slice(m.index + m[0].length);
    }
    return out;
  }
  // формула LaTeX → KaTeX; без KaTeX — як код
  function math(tex, display) {
    const box = el(display ? "div" : "span", { class: display ? "md-math" : "md-imath", "data-tex": tex });
    try { window.katex.render(tex, box, { displayMode: display, throwOnError: false, output: "htmlAndMathml" }); }
    catch (_) { box.textContent = tex; }
    return box;
  }
  const url = (u, base) => /^(https?:|\/)/.test(u) ? u : "/manual/" + (base ? base + "/" : "") + u;
  const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  function markdown(src, base) {
    const lines = src.replace(/\r/g, "").split("\n"), out = [], toc = [];
    let i = 0, n = 0;
    while (i < lines.length) {
      const L = lines[i];
      if (!L.trim()) { i++; continue; }
      if (/^```/.test(L)) { const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; out.push(el("pre", {}, el("code", {}, buf.join("\n")))); continue; }
      if (/^\$\$/.test(L.trim())) { const buf = [L.trim().replace(/^\$\$|\$\$$/g, "")]; if (!/\$\$.*\$\$/.test(L)) { i++; while (i < lines.length && !/\$\$/.test(lines[i])) buf.push(lines[i++]); } i++; out.push(math(buf.join("\n").trim(), true)); continue; }
      const h = L.match(/^(#{1,4})\s+(.*)/);
      if (h) { const lvl = h[1].length, id = "md-" + (++n); out.push(el("h" + Math.min(4, lvl + 1), { id }, inline(h[2], base))); if (lvl === 2) toc.push([id, h[2].replace(/[*`]/g, "")]); i++; continue; }
      if (/^---+\s*$/.test(L)) { out.push(el("hr")); i++; continue; }
      if (/^>/.test(L)) { const buf = []; while (i < lines.length && /^>/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, "")); out.push(el("blockquote", {}, inline(buf.join(" "), base))); continue; }
      if (/^\|/.test(L) && i + 1 < lines.length && /^\|?\s*:?-{2,}/.test(lines[i + 1])) {
        const head = cells(L); i += 2; const rows = [];
        while (i < lines.length && /^\|/.test(lines[i])) rows.push(cells(lines[i++]));
        out.push(el("div", { class: "md-table" }, el("table", { class: "tbl" }, el("thead", {}, el("tr", {}, head.map((c) => el("th", {}, inline(c, base))))),
          el("tbody", {}, rows.map((r) => el("tr", {}, r.map((c) => el("td", {}, inline(c, base)))))))));
        continue;
      }
      const li = L.match(/^(\s*)([*-]|\d+\.)\s+(.*)/);
      if (li) {
        const ordered = /\d/.test(li[2]), items = [];
        while (i < lines.length) {
          const m = lines[i].match(/^(\s*)([*-]|\d+\.)\s+(.*)/);
          if (m) { items.push([m[1].length > 0, m[3]]); i++; }
          else if (lines[i].trim() && /^\s+/.test(lines[i]) && items.length) { items[items.length - 1][1] += " " + lines[i].trim(); i++; }
          else break;
        }
        const list = el(ordered ? "ol" : "ul"); let sub = null;
        for (const [nested, text] of items) {
          if (nested && list.lastChild) { if (!sub) { sub = el("ul"); list.lastChild.append(sub); } sub.append(el("li", {}, inline(text, base))); }
          else { sub = null; list.append(el("li", {}, inline(text, base))); }
        }
        out.push(list); continue;
      }
      const buf = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\||>|\s*([*-]|\d+\.)\s|---+\s*$|\$\$)/.test(lines[i])) buf.push(lines[i++].trim());
      if (!buf.length) { buf.push(lines[i++].trim()); }
      const only = buf.length === 1 && /^!\[[^\]]*\]\([^)]+\)$/.test(buf[0]);
      out.push(el(only ? "figure" : "p", {}, inline(buf.join(" "), base)));
    }
    return { nodes: out, toc };
  }

  async function loadDoc(key) {
    if (!cache[key]) {
      const r = await fetch("/manual/" + DOCS[key], { cache: "no-cache" });
      if (!r.ok) throw new Error(r.status + " " + r.statusText);
      cache[key] = await r.text();
    }
    return cache[key];
  }
  function modelSection() {
    return el("section", { class: "guide" }, el("h2", {}, t("g.title")), el("p", {}, t("g.intro")), flowchart(),
      ["1", "2", "3", "4", "5"].map((i) => [el("h3", {}, t("g.s" + i)), el("p", {}, t("g.p" + i))]),
      el("h3", {}, t("g.s6")), el("ul", {}, ["g.l1", "g.l2", "g.l3", "g.l4"].map((k) => el("li", {}, t(k)))));
  }
  async function render(main) {
    const bar = el("div", { class: "seg guide-seg", role: "tablist" }, Object.keys(DOCS).map((k) =>
      el("button", { type: "button", class: k === current ? "on" : "", "aria-pressed": String(k === current), onclick: () => { current = k; render(main); } }, t("g.doc." + k))));
    if (!DOCS[current]) { T.fill(main, bar, modelSection()); return; }
    let md;
    try { md = await loadDoc(current); } catch (e) { T.fill(main, bar, el("section", { class: "guide" }, el("p", { class: "err" }, t("g.load_fail", { e: e.message || e })))); return; }
    const base = DOCS[current].includes("/") ? DOCS[current].split("/").slice(0, -1).join("/") : "";
    const { nodes, toc } = markdown(md, base);
    const article = el("article", { class: "guide md" }, T.lang() === "en" ? el("p", { class: "hint" }, t("g.only_uk")) : null, nodes);
    const nav = el("nav", { class: "md-toc" }, el("b", {}, t("g.toc")), el("ul", {}, toc.map(([id, text]) =>
      el("li", {}, el("a", { href: "#" + id, onclick: (ev) => { ev.preventDefault(); document.getElementById(id).scrollIntoView({ behavior: "smooth", block: "start" }); } }, text)))));
    T.fill(main, bar, el("div", { class: "md-shell" }, nav, article));
  }
  T.pdfTitle = T.pdfTitle || {};
  T.pdfTitle.guide = () => t("g.doc." + current);
  async function build(main) {
    main.className = "tab one";
    await render(main);
  }
  T.tab("guide", { build, needs: null });
})();
