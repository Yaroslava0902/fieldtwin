/* Сторінка «Мої дані поливу» (/data): власні поливи, вимірювання й імпорт таблиці для обраного сезону.
   Використовує ті самі запити, що й вкладка «Журнал»: усе, що тут записано, одразу видно в двійнику. */
"use strict";
(function () {
  const { $, el, t, api, post, state } = T;
  const S = { tree: [], fid: null, plotId: null, info: null, entries: [], mode: "mm", otherKind: "sensor", filter: "irrigation", voided: true, check: null };

  T.L({
    "data.title": ["Мої дані поливу", "My irrigation data"],
    "data.hero_lead": ["Вносьте власні поливи, вологість і опади або імпортуйте таблицю — двійник урахує їх у прогнозах.", "Enter your own irrigation, moisture and rain or import a table — the twin uses them in its forecasts."],
    "data.lead": ["Тут ви вносите власні поливи, вологість ґрунту й опади. Двійник і порада на вкладці «Полив» перераховуються з цих записів. Помилковий запис можна видалити й відновити.",
      "Enter your own irrigation, soil moisture and rainfall here. The twin and the advice on the Irrigation tab are recalculated from these entries. A wrong entry can be deleted and restored."],
    "data.new": ["+ Ділянка і сезон", "+ Plot and season"],
    "data.no_seasons": ["немає сезонів", "no seasons"], "data.f.kind": ["Що записати", "What to record"],
    "data.none": ["Ділянок ще немає. Створіть першу кнопкою «+ Ділянка і сезон».", "No plots yet. Create the first one with “+ Plot and season”."],
    "data.no_season": ["У цієї ділянки ще немає сезону. Створіть його кнопкою «+ Ділянка і сезон».", "This plot has no season yet. Create one with “+ Plot and season”."],
    "data.irr.title": ["Записати полив", "Log an irrigation"],
    "data.mode.mm": ["Норма, мм", "Depth, mm"], "data.mode.m3": ["Обсяг, м³", "Volume, m³"], "data.mode.flow": ["Час × витрата", "Time × flow"],
    "data.f.amount": ["Норма поливу, мм (л на м²)", "Depth, mm (l per m²)"], "data.f.volume": ["Обсяг води, м³", "Water volume, m³"],
    "data.f.minutes": ["Тривалість, хв", "Duration, min"], "data.f.flow": ["Витрата", "Flow rate"], "data.f.unit": ["Одиниця", "Unit"],
    "data.f.count": ["Однакових ліній чи дощувачів", "Identical lines or sprinklers"], "data.f.when": ["Коли", "When"], "data.f.note": ["Примітка", "Note"],
    "data.f.more": ["Додатково", "More"], "data.f.rec": ["Скільки радила модель, мм", "Model advice, mm"], "data.f.cycles": ["Поливав циклами з паузами", "Watered in cycles with pauses"],
    "data.f.theta": ["Вологість, %", "Moisture, %"], "data.f.depth": ["Глибина датчика, см", "Sensor depth, cm"], "data.f.rain": ["Опади, мм", "Rainfall, mm"],
    "data.f.dose": ["Доза, кг/га", "Dose, kg/ha"], "data.f.text": ["Текст", "Text"],
    "data.u.m3h": ["м³/год", "m³/h"], "data.u.lh": ["л/год", "l/h"], "data.u.lmin": ["л/хв", "l/min"],
    "data.prev.mm": ["≈ {m3} м³ води на {area} м²", "≈ {m3} m³ of water over {area} m²"],
    "data.prev.vol": ["≈ {mm} мм на {area} м²", "≈ {mm} mm over {area} m²"],
    "data.prev.noarea": ["Площа ділянки невідома, тому м³ у мм не перерахувати. Вкажіть норму в мм.", "The plot area is unknown, so m³ cannot be converted to mm. Enter the depth in mm."],
    "data.save.irr": ["Записати полив", "Log irrigation"], "data.save.other": ["Записати", "Save"],
    "data.saved": ["Запис додано. Двійник перерахував стан поля.", "Entry saved. The twin recalculated the field state."],
    "data.other.title": ["Інші мої вимірювання", "Other measurements"],
    "data.kind.sensor": ["Вологість ґрунту (датчик)", "Soil moisture (sensor)"], "data.kind.rain": ["Дощомір", "Rain gauge"],
    "data.kind.fertilizer": ["Добрива", "Fertilizer"], "data.kind.note": ["Нотатка", "Note"],
    "data.k.irrigation": ["Полив", "Irrigation"], "data.k.sensor": ["Датчик", "Sensor"], "data.k.rain": ["Дощомір", "Rain gauge"], "data.k.fertilizer": ["Добрива", "Fertilizer"],
    "data.k.phenology": ["Фаза", "Stage"], "data.k.ndvi": ["NDVI", "NDVI"], "data.k.cover": ["Покриття", "Cover"], "data.k.height": ["Висота", "Height"], "data.k.yield": ["Урожай", "Yield"], "data.k.note": ["Нотатка", "Note"],
    "data.imp.title": ["Імпорт із таблиці", "Import from a spreadsheet"],
    "data.imp.lead": ["Збережіть таблицю з Excel як CSV і завантажте або вставте її. Не знаєте, з чого почати, — завантажте приклад сезону, відкрийте в Excel і замініть значення своїми.",
      "Save your Excel sheet as CSV, then upload or paste it. Not sure where to start? Download the example season, open it in Excel and replace the values with yours."],
    "data.imp.template": ["Завантажити шаблон", "Download the template"], "data.imp.file": ["Файл CSV", "CSV file"], "data.imp.text": ["або вставте текст", "or paste the text"],
    "data.imp.check": ["Перевірити", "Check"], "data.imp.run": ["Імпортувати", "Import"],
    "data.imp.result": ["Розпізнано записів: {n} ({kinds}).", "Recognised entries: {n} ({kinds})."],
    "data.imp.none": ["Жодного запису не розпізнано.", "No entries were recognised."],
    "data.imp.errors": ["Рядки з помилками (їх буде пропущено):", "Rows with errors (they will be skipped):"],
    "data.imp.line": ["рядок {line}", "line {line}"], "data.imp.done": ["Імпортовано записів: {n}.", "Entries imported: {n}."],
    "data.imp.empty": ["Спершу вставте або завантажте таблицю.", "Paste or upload a table first."],
    "data.rec.title": ["Мої записи", "My entries"], "data.rec.filter.irr": ["Лише поливи", "Irrigation only"], "data.rec.filter.all": ["Усі записи", "All entries"],
    "data.rec.voided": ["Показувати видалені", "Show deleted"], "data.rec.empty": ["Записів ще немає. Додайте перший полив зліва.", "No entries yet. Add the first irrigation on the left."],
    "data.rec.edit": ["Змінити", "Edit"], "data.rec.del": ["Видалити", "Delete"], "data.rec.restore": ["Відновити", "Restore"],
    "data.rec.reason": ["Причина (можна залишити порожньою)", "Reason (optional)"], "data.rec.deleted": ["Запис видалено. Його можна відновити.", "Entry deleted. You can restore it."],
    "data.rec.restored": ["Запис відновлено.", "Entry restored."], "data.rec.edited": ["Запис змінено.", "Entry updated."], "data.rec.edit_title": ["Змінити запис", "Edit entry"],
    "data.rec.readonly": ["Цей тип запису змінюється на вкладці «Журнал».", "This entry type is edited on the Journal tab."],
    "data.rec.changed": ["змінено {n} р.", "edited {n}×"], "data.rec.reason_is": ["Причина: {r}", "Reason: {r}"],
    "data.kpi.count": ["Поливів", "Irrigations"], "data.kpi.total": ["Усього, мм", "Total, mm"], "data.kpi.week": ["За 7 діб, мм", "Last 7 days, mm"], "data.kpi.m3": ["Усього води, м³", "Total water, m³"],
    "data.chart": ["Полив за днями, мм", "Irrigation per day, mm"], "data.go": ["Подивитись пораду з урахуванням цих даних →", "See the advice based on this data →"],
    "data.q.title": ["Нова ділянка і сезон", "New plot and season"], "data.q.name": ["Назва ділянки", "Plot name"], "data.q.lat": ["Широта", "Latitude"], "data.q.lon": ["Довгота", "Longitude"],
    "data.q.area": ["Площа, м²", "Area, m²"], "data.q.crop": ["Культура", "Crop"], "data.q.sowing": ["Сівба / висадка", "Sowing / planting"], "data.q.method": ["Спосіб поливу", "Irrigation method"],
    "data.q.hint": ["Координати — центр ділянки (з карти). Площа потрібна, щоб перерахувати м³ у мм.", "Coordinates of the plot centre (from a map). The area is needed to convert m³ to mm."],
    "data.q.created": ["Ділянку й сезон створено.", "Plot and season created."],
    "data.q.busy": ["Створюю ділянку й сезон: ґрунт, рельєф і геологія (до хвилини)…", "Creating the plot and season: soil, terrain and geology (up to a minute)…"],
    "data.m.drip": ["крапельний", "drip"], "data.m.sprinkler": ["дощування", "sprinkler"], "data.m.micro_sprinkler": ["мікродощування", "micro-sprinkler"],
    "data.m.center_pivot": ["кругова машина", "centre pivot"], "data.m.hose": ["шланг", "hose"], "data.m.furrow": ["борозни", "furrow"],
    "data.g.dacha": ["Город і дача", "Garden"], "data.g.field": ["Поле", "Field"], "data.g.orchard": ["Сад і виноградник", "Orchard & vineyard"], "data.g.custom": ["Мої культури", "My crops"],
    "data.g.template": ["Шаблон", "Template"], "data.g.other": ["Інші культури", "Other crops"],
  });
  const METHODS = ["drip", "sprinkler", "micro_sprinkler", "center_pivot", "hose", "furrow"];
  const FLOW = { m3h: 1, lh: 0.001, lmin: 0.06 };                 // коефіцієнт переходу до м³/год
  const EDITABLE = { irrigation: ["amount_mm", "volume_m3", "note"], sensor: ["theta", "depth_cm"], rain: ["mm"], fertilizer: ["dose_kg_ha"], note: ["note"] };
  const FIELD_LABEL = { amount_mm: "data.f.amount", volume_m3: "data.f.volume", note: "data.f.note", theta: "data.f.theta", depth_cm: "data.f.depth", mm: "data.f.rain", dose_kg_ha: "data.f.dose" };
  const area = () => (S.info && S.info.area_m2) || null;
  const num = (id) => { const v = $(id) && $(id).value.trim().replace(",", "."); return v ? Number(v) : null; };
  const isoOf = (id) => ($(id).value ? new Date($(id).value).toISOString() : null);

  /* ---------------- шапка: мова й тема ---------------- */
  function translateShell() {
    document.documentElement.lang = T.lang();
    document.querySelectorAll("[data-t]").forEach((n) => { n.textContent = t(n.dataset.t); });
    document.querySelectorAll("[data-t-title]").forEach((n) => { n.title = t(n.dataset.tTitle); });
    document.querySelectorAll("#langSeg button").forEach((b) => b.classList.toggle("on", b.dataset.lang === T.lang()));
    document.title = "FieldTwin — " + t("data.title");
  }
  document.querySelectorAll("#langSeg button").forEach((b) => b.addEventListener("click", () => {
    T.useLang(b.dataset.lang); try { localStorage.setItem("agz-lang", b.dataset.lang); } catch (_) { /* без сховища */ }
    translateShell(); renderSelector(); build();
  }));
  $("themeBtn").addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("agz-theme", next); } catch (_) { /* ok */ }
    renderRecords();
  });

  /* ---------------- ділянки й сезони ---------------- */
  async function loadTree(select) {
    S.tree = await api("/plots");
    let want = select; try { want = want || localStorage.getItem("twin-season"); } catch (_) { /* ok */ }
    const seasons = S.tree.flatMap((p) => p.seasons);
    const bySeason = seasons.find((s) => s.field_id === want);
    const byPlot = want && String(want).startsWith("plot:") && S.tree.find((p) => "plot:" + p.id === want);
    if (bySeason) { S.fid = bySeason.field_id; S.plotId = bySeason.plot_id; }
    else if (byPlot) { S.fid = null; S.plotId = byPlot.id; }
    else if (seasons.length) { const s = seasons[seasons.length - 1]; S.fid = s.field_id; S.plotId = s.plot_id; }
    else { S.fid = null; S.plotId = S.tree.length ? S.tree[0].id : null; }
    try { localStorage.setItem("twin-season", S.fid || (S.plotId ? "plot:" + S.plotId : "")); } catch (_) { /* ok */ }
    S.info = S.fid ? await api(`/seasons/${S.fid}`) : null;
    renderSelector();
  }
  function renderSelector() {
    const sel = $("seasonSel");
    if (!S.tree.length) { T.fill(sel, el("option", { value: "" }, t("data.none"))); $("seasonInfo").textContent = ""; return; }
    T.fill(sel, S.tree.map((p) => el("optgroup", { label: p.name }, p.seasons.length
      ? p.seasons.map((s) => el("option", { value: s.field_id, selected: s.field_id === S.fid }, `${s.year} · ${T.cropName(s.crop)}`))
      : el("option", { value: "plot:" + p.id, selected: !S.fid && S.plotId === p.id }, "(" + t("data.no_seasons") + ")"))));
    const info = S.info;
    $("seasonInfo").textContent = info ? [info.method && t("data.m." + info.method), info.area_m2 && `${T.fmt(info.area_m2, 0)} м²`].filter(Boolean).join(" · ") : "";
  }
  $("seasonSel").addEventListener("change", async () => {
    const v = $("seasonSel").value; try { localStorage.setItem("twin-season", v); } catch (_) { /* ok */ }
    try { await loadTree(v); await loadEntries(); build(); } catch (e) { T.fail(e); }
  });

  const pdfBtn = $("dataPdfBtn");
  if (pdfBtn) pdfBtn.addEventListener("click", () => T.pdf && T.pdf.element($("page"), t("data.title")));
  $("newBtn").addEventListener("click", async () => {
    const lastCrop = "tomato";
    const body = el("div", {},
      T.field("qName", t("data.q.name"), el("input", { id: "qName", required: true })),
      el("div", { class: "row" }, T.field("qLat", t("data.q.lat"), el("input", { id: "qLat", type: "number", step: "any", min: -60, max: 75, value: 49.23, required: true })),
        T.field("qLon", t("data.q.lon"), el("input", { id: "qLon", type: "number", step: "any", min: -180, max: 180, value: 28.47, required: true })),
        T.field("qArea", t("data.q.area"), el("input", { id: "qArea", type: "number", step: "any", min: "1", value: 500 }))),
      T.field("qCrop", t("data.q.crop"), el("select", { id: "qCrop" }, cropOptions(lastCrop))),
      el("div", { class: "row" }, T.field("qSow", t("data.q.sowing"), el("input", { id: "qSow", type: "date", value: new Date().getFullYear() + "-04-25", required: true })),
        T.field("qMethod", t("data.q.method"), T.select("qMethod", METHODS.map((m) => [m, t("data.m." + m)]), "drip"))),
      el("p", { class: "hint" }, t("data.q.hint")));
    if (!(await T.dialog(t("data.q.title"), body, "create"))) return;
    try {
      const plotReq = { name: $("qName").value || "Ділянка", lat: num("qLat"), lon: num("qLon"), area_m2: num("qArea") };
      const seasonReq = { crop: $("qCrop").value, sowing_date: $("qSow").value, irrigation_method: $("qMethod").value };
      const s = await T.busy("data.q.busy", async () => { const p = await post("/plots", plotReq); return post(`/plots/${p.id}/seasons`, seasonReq); });
      T.say(t("data.q.created"), true); await loadTree(s.field_id); await loadEntries(); build();
    } catch (e) { T.fail(e); }
  });
  function cropOptions(value) {
    return ["dacha", "field", "orchard", "custom", "other", "template"].map((g) => {
      const items = state.crops.filter((c) => c.group === g);
      return items.length ? el("optgroup", { label: t("data.g." + g) }, items.map((c) => el("option", { value: c.id, selected: c.id === value }, T.cropName(c.id)))) : null;
    });
  }

  /* ---------------- записи ---------------- */
  async function loadEntries() { S.entries = S.fid ? await api(`/seasons/${S.fid}/journal`) : []; }
  async function refreshAfterChange(okKey, warnings) {
    await loadEntries(); S.info = S.fid ? await api(`/seasons/${S.fid}`) : null; renderSelector(); renderRecords();
    T.say(t(okKey), true);
    if (warnings && warnings.length) T.say(warnings.map((w) => T.msg(w)).join(" "));
  }
  async function addEntry(kind, payload, time) {
    try {
      const r = await post(`/seasons/${S.fid}/journal`, { kind, time, payload });
      await refreshAfterChange("data.saved", r.warnings); return true;
    } catch (e) { T.fail(e); return false; }
  }
  const describe = (e) => {
    const p = e.payload;
    switch (e.kind) {
      case "irrigation": return `${T.fmt(p.amount_mm, 1)} ${t("unit.mm")}` + (p.volume_m3 ? ` (${T.fmt(p.volume_m3, 2)} ${t("unit.m3")})` : "") + (p.note ? " · " + p.note : "");
      case "sensor": return `${T.fmt(p.theta, 1)}%` + (p.depth_cm ? ` · ${p.depth_cm} ${t("unit.cm")}` : "");
      case "rain": return `${T.fmt(p.mm, 1)} ${t("unit.mm")}`;
      case "fertilizer": return `${T.fmt(p.dose_kg_ha, 0)} ${t("unit.kgha")}`;
      case "note": return (p.note || "").slice(0, 90);
      default: return JSON.stringify(p).slice(0, 70);
    }
  };

  /* ---------------- форма поливу ---------------- */
  function irrFields() {
    const box = $("irrFields"); const m = S.mode;
    const num_ = (id, label, extra = {}) => T.field(id, label, el("input", { id, type: "number", step: "any", min: "0", inputmode: "decimal", ...extra }));
    if (m === "mm") T.fill(box, num_("iAmount", t("data.f.amount")));
    else if (m === "m3") T.fill(box, num_("iVolume", t("data.f.volume")));
    else T.fill(box, el("div", { class: "row" }, num_("iMin", t("data.f.minutes")), num_("iFlow", t("data.f.flow")),
      T.field("iUnit", t("data.f.unit"), T.select("iUnit", Object.keys(FLOW).map((u) => [u, t("data.u." + u)]), "m3h")),
      num_("iCount", t("data.f.count"), { value: 1, min: "1", step: "1" })));
    box.querySelectorAll("input,select").forEach((n) => n.addEventListener("input", preview));
    preview();
  }
  function volumeM3() {
    if (S.mode === "m3") return num("iVolume");
    if (S.mode === "flow") { const min = num("iMin"), flow = num("iFlow"), cnt = num("iCount") || 1; return min && flow ? (min / 60) * flow * FLOW[$("iUnit").value] * cnt : null; }
    return null;
  }
  function preview() {
    const box = $("iPreview"); const a = area();
    if (S.mode === "mm") { const mm = num("iAmount"); box.textContent = mm && a ? t("data.prev.mm", { m3: T.fmt((mm * a) / 1000, 2), area: T.fmt(a, 0) }) : ""; return; }
    const v = volumeM3();
    if (!a) { box.textContent = t("data.prev.noarea"); return; }
    box.textContent = v ? t("data.prev.vol", { mm: T.fmt((v * 1000) / a, 1), area: T.fmt(a, 0) }) : "";
  }
  async function submitIrrigation(ev) {
    ev.preventDefault();
    if (!S.fid) return T.say(t("data.no_season"));
    const p = {};
    if (S.mode === "mm") p.amount_mm = num("iAmount");
    else { p.volume_m3 = volumeM3(); if (p.volume_m3 != null) p.volume_m3 = Math.round(p.volume_m3 * 10000) / 10000; }
    const note = $("iNote").value.trim();
    if (note) p.note = note;
    else if (S.mode === "flow" && num("iMin")) p.note = `${num("iMin")} ${t("unit.min")} × ${num("iFlow")} ${t("data.u." + $("iUnit").value)}` + (num("iCount") > 1 ? ` × ${num("iCount")}` : "");
    if (num("iRec")) p.recommended_mm = num("iRec");
    if ($("iCycles").checked) p.cycles = true;
    if (await addEntry("irrigation", p, isoOf("iWhen"))) { $(S.mode === "mm" ? "iAmount" : S.mode === "m3" ? "iVolume" : "iMin").value = ""; $("iNote").value = ""; preview(); }
  }

  /* ---------------- інші вимірювання ---------------- */
  const OTHER = { sensor: [["theta", "data.f.theta"], ["depth_cm", "data.f.depth"]], rain: [["mm", "data.f.rain"]], fertilizer: [["dose_kg_ha", "data.f.dose"]], note: [["note", "data.f.text"]] };
  function otherFields() {
    T.fill($("oFields"), el("div", { class: "row" }, OTHER[S.otherKind].map(([k, label]) =>
      T.field("o_" + k, t(label), el("input", { id: "o_" + k, type: k === "note" ? "text" : "number", step: "any", min: k === "note" ? null : "0", inputmode: k === "note" ? "text" : "decimal" })))));
  }
  async function submitOther(ev) {
    ev.preventDefault();
    if (!S.fid) return T.say(t("data.no_season"));
    const p = {};
    for (const [k] of OTHER[S.otherKind]) { const v = $("o_" + k).value.trim().replace(",", "."); if (v !== "") p[k] = k === "note" ? $("o_" + k).value.trim() : Number(v); }
    if (await addEntry(S.otherKind, p, isoOf("oWhen"))) otherFields();
  }

  /* ---------------- імпорт CSV ---------------- */
  async function runImport(dry) {
    const text = $("csvText").value.trim();
    if (!text) return T.say(t("data.imp.empty"));
    try {
      const r = await post(`/seasons/${S.fid}/import`, { text, dry_run: dry });
      S.check = dry ? r : null;
      renderImportResult(r, dry);
      if (!dry) { await refreshAfterChange("data.saved"); T.say(t("data.imp.done", { n: r.saved }), true); $("csvText").value = ""; }
      $("impRun").disabled = !(dry && r.parsed > 0);
    } catch (e) { T.fail(e); }
  }
  function rowError(x) {                                   // «рядок 4: …» — не дублюємо номер, якщо він уже є в тексті помилки
    const text = T.msg({ code: x.code, ...x });
    return /(рядок|line)\s*\d+/i.test(text) ? text : `${t("data.imp.line", { line: x.line })}${x.column ? " · " + x.column : ""}: ${text}`;
  }
  function renderImportResult(r, dry) {
    const box = $("impResult");
    const kinds = r.kinds.map((k) => t("data.k." + k)).join(", ");
    T.fill(box,
      el("p", {}, r.parsed ? t(dry ? "data.imp.result" : "data.imp.done", { n: dry ? r.parsed : r.saved, kinds }) : t("data.imp.none")),
      r.errors.length ? el("div", { class: "bad" }, t("data.imp.errors"), el("ul", {}, r.errors.slice(0, 12).map((x) =>
        el("li", {}, rowError(x))))) : null,
      r.preview.length ? el("table", {}, el("tr", {}, el("th", {}, "time"), el("th", {}, "kind"), el("th", {}, "value")),
        r.preview.slice(0, 6).map((x) => el("tr", {}, el("td", {}, T.dateTime(x.time)), el("td", {}, t("data.k." + x.kind)), el("td", {}, describe({ kind: x.kind, payload: x.payload }))))) : null);
  }

  /* ---------------- записи: список, підсумки, графік ---------------- */
  async function voidEntry(e) {
    const inp = el("input", { id: "vReason", placeholder: t("data.rec.reason") });
    if (!(await T.dialog(t("data.rec.del"), T.field("vReason", t("data.rec.reason"), inp), "ok"))) return;
    try { const r = await post(`/journal/${e.id}/void`, { reason: inp.value.trim() || null }); await refreshAfterChange("data.rec.deleted", r.warnings); } catch (err) { T.fail(err); }
  }
  async function restoreEntry(e) {
    try { const r = await post(`/journal/${e.id}/restore`); await refreshAfterChange("data.rec.restored", r.warnings); } catch (err) { T.fail(err); }
  }
  async function editEntry(e) {
    const keys = EDITABLE[e.kind];
    if (!keys) return T.say(t("data.rec.readonly"));
    const p = e.payload, useVol = e.kind === "irrigation" && p.volume_m3;
    const fields = keys.filter((k) => !(useVol && k === "amount_mm") && !(e.kind === "irrigation" && !useVol && k === "volume_m3"));
    const body = el("div", {}, T.field("eWhen", t("data.f.when"), el("input", { id: "eWhen", type: "datetime-local", value: T.localInput(new Date(e.time)) })),
      fields.map((k) => T.field("e_" + k, t(FIELD_LABEL[k]), el("input", { id: "e_" + k, type: k === "note" ? "text" : "number", step: "any", min: k === "note" ? null : "0", value: p[k] ?? "" }))));
    if (!(await T.dialog(t("data.rec.edit_title"), body, "save"))) return;
    const payload = {};
    for (const k of fields) { const v = $("e_" + k).value.trim().replace(",", "."); if (v !== "") payload[k] = k === "note" ? $("e_" + k).value.trim() : Number(v); }
    try { const r = await api(`/journal/${e.id}`, { method: "PATCH", body: { time: isoOf("eWhen"), payload } }); await refreshAfterChange("data.rec.edited", r.warnings); } catch (err) { T.fail(err); }
  }

  const dayKey = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  function renderRecords() {
    if (!$("entries")) return;
    const active = S.entries.filter((e) => e.status === "active" && e.kind === "irrigation");
    const total = active.reduce((s, e) => s + e.payload.amount_mm, 0);
    const week = active.filter((e) => Date.now() - new Date(e.time).getTime() <= 7 * 864e5).reduce((s, e) => s + e.payload.amount_mm, 0);
    T.fill($("kpis"), T.kpi(String(active.length), t("data.kpi.count")), T.kpi(T.fmt(total, 1), t("data.kpi.total")), T.kpi(T.fmt(week, 1), t("data.kpi.week")),
      area() ? T.kpi(T.fmt((total * area()) / 1000, 1), t("data.kpi.m3")) : null);

    const rows = S.entries.filter((e) => (S.voided || e.status === "active") && (S.filter === "all" || e.kind === "irrigation")).slice().reverse();
    T.fill($("entries"), rows.length ? rows.map((e) => {
      const voided = e.status === "voided";
      return el("li", { class: "entry" + (voided ? " voided" : "") },
        el("time", { datetime: e.time, style: "font-size:.85rem;color:var(--muted);white-space:pre-line" }, T.dateTime(e.time).replace(", ", "\n")),
        el("div", {}, el("b", {}, t("data.k." + e.kind) + ": "), describe(e),
          voided && e.void_reason ? el("span", { class: "hint", style: "display:block" }, t("data.rec.reason_is", { r: e.void_reason })) : null,
          e.rev > 1 ? el("span", { class: "hint" }, " · " + t("data.rec.changed", { n: e.rev - 1 })) : null),
        el("div", {}, voided ? el("button", { class: "link", onclick: () => restoreEntry(e) }, t("data.rec.restore"))
          : [el("button", { class: "link", onclick: () => editEntry(e) }, t("data.rec.edit")), el("button", { class: "link", onclick: () => voidEntry(e) }, t("data.rec.del"))]));
    }) : el("li", { class: "hint", style: "padding:1rem" }, t("data.rec.empty")));

    const perDay = {};
    for (const e of active) perDay[dayKey(e.time)] = (perDay[dayKey(e.time)] || 0) + e.payload.amount_mm;
    const days = []; for (let i = 29; i >= 0; i--) days.push(dayKey(new Date(Date.now() - i * 864e5).toISOString()));
    T.chart("dataChart", { type: "bar", data: { labels: days.map((d) => T.date(d)), datasets: [{ label: t("data.chart"), data: days.map((d) => Math.round((perDay[d] || 0) * 10) / 10), backgroundColor: T.css("--water") }] },
      options: { scales: { y: { beginAtZero: true, title: { display: true, text: t("unit.mm") } }, x: { ticks: { maxTicksLimit: 8 } } }, plugins: { legend: { display: false } } } });
  }

  /* ---------------- побудова сторінки ---------------- */
  function build() {
    const page = $("page");
    if (!S.fid) {
      T.fill(page, el("section", { class: "full empty-state" }, el("img", { src: "/static/img/logo.svg", alt: "", width: 64, height: 64 }),
        el("h2", {}, t("data.title")), el("p", { class: "hint" }, S.tree.length ? t("data.no_season") : t("data.none")),
        el("p", {}, el("button", { class: "primary", onclick: () => $("newBtn").click() }, t("data.new")))));
      return;
    }
    const modeBtn = (m) => el("button", { type: "button", "aria-pressed": String(S.mode === m), onclick: () => { S.mode = m; build(); } }, t("data.mode." + m));
    const irr = el("section", {}, el("h2", {}, t("data.irr.title")), el("p", { class: "lead" }, t("data.lead")),
      el("form", { onsubmit: submitIrrigation, autocomplete: "off" },
        el("div", { class: "modes", role: "group" }, ["mm", "m3", "flow"].map(modeBtn)),
        el("div", { id: "irrFields" }),
        el("p", { class: "preview", id: "iPreview", "aria-live": "polite" }),
        el("div", { class: "row" }, T.field("iWhen", t("data.f.when"), el("input", { id: "iWhen", type: "datetime-local", value: T.localInput(), required: true })),
          T.field("iNote", t("data.f.note"), el("input", { id: "iNote", maxlength: 300 }))),
        el("details", {}, el("summary", {}, t("data.f.more")),
          T.field("iRec", t("data.f.rec"), el("input", { id: "iRec", type: "number", step: "any", min: "0", inputmode: "decimal" })),
          el("label", { style: "display:flex;gap:.5rem;align-items:center" }, el("input", { id: "iCycles", type: "checkbox", style: "width:auto" }), t("data.f.cycles"))),
        el("p", {}, el("button", { class: "primary", type: "submit" }, t("data.save.irr")))));
    const other = el("section", {}, el("h2", {}, t("data.other.title")),
      el("form", { onsubmit: submitOther, autocomplete: "off" },
        el("div", { class: "row" }, T.field("oKind", t("data.f.kind"), T.select("oKind", Object.keys(OTHER).map((k) => [k, t("data.kind." + k)]), S.otherKind)),
          T.field("oWhen", t("data.f.when"), el("input", { id: "oWhen", type: "datetime-local", value: T.localInput(), required: true }))),
        el("div", { id: "oFields" }), el("p", {}, el("button", { type: "submit" }, t("data.save.other")))));
    const imp = el("section", {}, el("h2", {}, t("data.imp.title")), el("p", { class: "lead" }, t("data.imp.lead")),
      T.csvHelp(),
      T.field("csvFile", t("data.imp.file"), T.fileInput("csvFile", ".csv,.txt,text/csv")),
      T.field("csvText", t("data.imp.text"), el("textarea", { id: "csvText", spellcheck: "false" })),
      el("div", { class: "btns", style: "margin-top:.5rem" }, el("button", { type: "button", onclick: () => runImport(true) }, t("data.imp.check")),
        el("button", { type: "button", class: "primary", id: "impRun", disabled: true, onclick: () => runImport(false) }, t("data.imp.run"))),
      el("div", { class: "result", id: "impResult", "aria-live": "polite" }));
    const records = el("section", {}, el("h2", {}, t("data.rec.title")), el("div", { class: "kpis", id: "kpis" }),
      el("div", { class: "chart-box" }, el("canvas", { id: "dataChart", "aria-label": t("data.chart") })),
      el("div", { class: "btns", style: "margin:.7rem 0 .4rem" },
        T.select("fFilter", [["irrigation", t("data.rec.filter.irr")], ["all", t("data.rec.filter.all")]], S.filter),
        el("label", { style: "display:flex;gap:.4rem;align-items:center;margin:0" }, el("input", { id: "fVoided", type: "checkbox", style: "width:auto", checked: S.voided }), t("data.rec.voided"))),
      el("ul", { class: "entries", id: "entries" }),
      el("p", { style: "margin-top:.8rem" }, el("button", { class: "primary", onclick: () => { try { localStorage.setItem("twin-tab", "irrigation"); } catch (_) { /* ok */ } location.href = "/twin"; } }, t("data.go"))));
    T.fill(page, el("div", { class: "col" }, irr, other, imp), el("div", { class: "col" }, records));
    irrFields(); otherFields(); renderRecords();
    $("oKind").addEventListener("change", () => { S.otherKind = $("oKind").value; otherFields(); });
    $("fFilter").addEventListener("change", () => { S.filter = $("fFilter").value; renderRecords(); });
    $("fVoided").addEventListener("change", () => { S.voided = $("fVoided").checked; renderRecords(); });
    $("csvFile").addEventListener("change", async () => {
      const f = $("csvFile").files[0]; if (!f) return;
      $("csvText").value = (await f.text()).replace(/^\ufeff/, ""); $("impRun").disabled = true; T.fill($("impResult"));
    });
    $("csvText").addEventListener("input", () => { $("impRun").disabled = true; });
  }

  window.addEventListener("DOMContentLoaded", async () => {
    translateShell();
    try { await T.loadCrops(); await loadTree(); await loadEntries(); build(); }
    catch (e) {
      T.fail(e);
      T.fill($("page"), el("section", { class: "full empty-state" }, el("h2", {}, t("conn.title")), el("p", { class: "hint" }, T.errText(e)),
        el("button", { class: "primary", onclick: () => location.reload() }, t("conn.retry"))));
    }
  });
})();
