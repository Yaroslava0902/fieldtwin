/* Вкладка «Журнал»: записи сезону (додати / змінити / видалити / відновити) і імпорт (CSV, NDVI MODIS).
   Журнал — джерело правди: після кожної зміни сервер перебудовує події HydroBrain із журналу. */
"use strict";
(function () {
  const { $, el, t, api, post, state } = T;
  T.PHENO = ["sowing", "emergence", "leaves", "flowering", "full", "ripening", "harvest"];
  const KINDS = {
    irrigation: { fields: [["amount_mm", "number"], ["volume_m3", "number"], ["note", "text"]], model: "water" },
    sensor: { fields: [["theta", "number"], ["depth_cm", "number"]], model: "water" },
    rain: { fields: [["mm", "number"]], model: "water" },
    fertilizer: { fields: [["dose_kg_ha", "number"]], model: "water" },
    phenology: { fields: [["code", "pheno"], ["note", "text"]], model: "plant" },
    cover: { fields: [["cover_pct", "number"]], model: "plant" },
    ndvi: { fields: [["ndvi", "number"]], model: "plant" },
    height: { fields: [["height_cm", "number"]], model: "plant" },
    yield: { fields: [["t_ha", "number"], ["kg", "number"], ["basis", "basis"]], model: "plant" },
    health: { fields: [["level", "health"], ["note", "text"]], model: "plant" },
    frost: { fields: [["tmin_c", "number"], ["note", "text"]], model: "plant" },
    note: { fields: [["note", "text"]], model: null },
  };
  T.L({
    "j.add": ["Додати запис", "Add an entry"], "j.what": ["Що сталося", "What happened"], "j.when": ["Коли", "When"], "j.submit": ["Записати", "Record"],
    "j.group.water": ["Вода", "Water"], "j.group.plant": ["Рослина", "Plant"],
    "j.data_page": ["Ввести багато записів таблицею", "Enter many records as a table"],
    "kind.irrigation": ["Полив", "Irrigation"], "kind.sensor": ["Датчик вологості", "Moisture sensor"], "kind.rain": ["Дощомір", "Rain gauge"],
    "kind.fertilizer": ["Добрива", "Fertiliser"], "kind.phenology": ["Фаза розвитку", "Growth stage"], "kind.cover": ["Покрив листям", "Leaf cover"],
    "kind.ndvi": ["NDVI", "NDVI"], "kind.height": ["Висота рослин", "Plant height"], "kind.yield": ["Урожай", "Yield"], "kind.note": ["Нотатка", "Note"],
    "jf.amount_mm": ["Норма, мм (л/м²)", "Depth, mm (l/m²)"], "jf.volume_m3": ["або обсяг, м³", "or volume, m³"], "jf.note": ["Примітка", "Note"],
    "jf.theta": ["Вологість, % об.", "Moisture, % vol."], "jf.depth_cm": ["Глибина, см", "Depth, cm"], "jf.mm": ["Опади за 24 год, мм", "Rain over 24 h, mm"],
    "jf.dose_kg_ha": ["Доза, кг/га", "Dose, kg/ha"], "jf.code": ["Фаза", "Stage"], "jf.cover_pct": ["Частка землі під листям, %", "Ground under leaves, %"],
    "jf.ndvi": ["NDVI (−0.2…1)", "NDVI (−0.2…1)"], "jf.height_cm": ["Середня висота, см", "Mean height, cm"], "jf.t_ha": ["т/га", "t/ha"],
    "jf.kg": ["або кг з ділянки", "or kg from the plot"], "jf.basis": ["Маса", "Mass"], "basis.fresh": ["сира (як зібрано)", "fresh (as harvested)"], "basis.dry": ["суха", "dry"],
    "jh.irrigation": ["Норма в мм або обсяг у м³ — друге модель перерахує за площею. Полив навчає HydroBrain вашим правкам до поради.", "Depth in mm or volume in m³ — the model converts using the area. Irrigation teaches HydroBrain your corrections to its advice."],
    "jh.sensor": ["Показ датчика поправляє оцінку вологи (фільтр Калмана) і дає дані для калібрування.", "A sensor reading corrects the moisture estimate (Kalman filter) and feeds calibration."],
    "jh.rain": ["Замінює модельні опади за добу перед записом — і в пораді, і в сезоні.", "Replaces the modelled rain over the day before — in the advice and in the season."],
    "jh.fertilizer": ["Комплексне NPK за замовчуванням (впливає на засолення).", "Complex NPK by default (affects salinity)."],
    "jh.phenology": ["Фази калібрують швидкість розвитку рослини (вкладка «Рослина»).", "Stages calibrate the development speed (Plant tab)."],
    "jh.cover": ["Сфотографуйте ділянку згори й оцініть частку зеленого (або Canopeo). Калібрує покриття.", "Photograph the plot from above and estimate the green share (or use Canopeo). Calibrates cover."],
    "jh.ndvi": ["З Sentinel-2/Landsat чи ручного приладу; MODIS — кнопкою нижче.", "From Sentinel-2/Landsat or a handheld meter; MODIS — button below."],
    "jh.height": ["Для порівняння з моделлю висоти.", "To compare with the modelled height."],
    "jh.yield": ["Сира або суха маса. Калібрує водопродуктивність і стає спостереженням для сівозміни.", "Fresh or dry mass. Calibrates water productivity and becomes an observation for the rotation."],
    "kind.health": ["Стан рослин (огляд)", "Plant condition (scouting)"], "kind.frost": ["Заморозок / мороз", "Frost"],
    "jf.level": ["Як виглядають рослини", "How the plants look"], "jf.tmin_c": ["Мінімальна температура, °C", "Minimum temperature, °C"],
    "jh.health": ["Оцініть на око, яка частка листя уражена (хвороби, шкідники, град). Модель зменшить транспірацію і ріст пропорційно — так порада поливу не «переливає» хворі рослини. Діє останній огляд.",
      "Estimate by eye what share of the leaves is damaged (disease, pests, hail). The model reduces transpiration and growth accordingly, so the advice does not over-water sick plants. The latest scouting applies."],
    "jh.frost": ["Мінімум з термометра біля рослин (вночі/на світанку). Модель врахує пошкодження листя; для саду й винограду — і втрату квітів, а запис узимку — пошкодження бруньок.",
      "Minimum from a thermometer near the plants (night/dawn). The model applies leaf damage; for orchards and vineyards also flower loss, and a winter record — bud damage."],
    "jh.note": ["Лише для вас — на розрахунок не впливає.", "Just for you — does not affect the computation."],
    "pheno.sowing": ["сівба / висадка", "sowing / planting"], "pheno.emergence": ["сходи / приживлення", "emergence / establishment"],
    "pheno.leaves": ["розвиток листя", "leaf development"], "pheno.flowering": ["цвітіння / колосіння", "flowering / heading"],
    "pheno.full": ["повний розвиток (змикання рядів)", "full canopy (rows closed)"], "pheno.ripening": ["дозрівання", "ripening"], "pheno.harvest": ["збирання", "harvest"],
    "j.list": ["Журнал сезону", "Season journal"], "j.show_voided": ["показувати видалені", "show deleted"], "j.all_kinds": ["усі типи", "all types"],
    "j.empty": ["Записів ще немає. Додайте полив, показ датчика чи фазу — модель одразу перерахує сезон.", "No entries yet. Add irrigation, a sensor reading or a stage — the model recomputes the season at once."],
    "j.restore": ["Відновити", "Restore"], "j.edit": ["Змінити", "Edit"], "j.void": ["Видалити", "Delete"],
    "j.reason": ["Причина: {r}", "Reason: {r}"], "j.not_model": [" · не впливає на модель", " · does not affect the model"], "j.plant": [" · рослина", " · plant"],
    "j.revised": [" · змінено {n} р.", " · edited {n}×"], "j.void_prompt": ["Чому видаляєте? (можна залишити порожнім)", "Why delete? (may be left empty)"],
    "j.void_default": ["помилка вводу", "input error"], "j.added": ["Запис додано, сезон перераховано.", "Entry added, season recomputed."],
    "j.voided": ["Запис видалено — його можна відновити.", "Entry deleted — it can be restored."], "j.restored": ["Запис відновлено.", "Entry restored."],
    "j.edited": ["Запис змінено.", "Entry edited."], "j.edit_title": ["Змінити запис", "Edit the entry"],
    "src.csv": ["CSV", "CSV"], "src.modis": ["MODIS", "MODIS"], "src.synthetic": ["синтетичний", "synthetic"], "src.network": ["креслення", "drawing"],
    "src.calibration": ["калібрування", "calibration"], "src.scan": ["скан", "scan"],
    "j.import": ["Імпорт спостережень", "Import observations"],
    "j.csv_hint": ["Колонки: time; theta; depth_cm; amount_mm; rain_mm; ndvi; cover_pct; height_cm; phenology; yield_t_ha; note. Роздільник «;» або «,», дата — 01.06.2025 08:00 або 2025-06-01.", "Columns: time; theta; depth_cm; amount_mm; rain_mm; ndvi; cover_pct; height_cm; phenology; yield_t_ha; note. Separator “;” or “,”, date — 01.06.2025 08:00 or 2025-06-01."],
    "j.csv_template": ["шаблон CSV", "CSV template"], "j.csv_check": ["Перевірити", "Check"], "j.csv_import": ["Імпортувати", "Import"],
    "j.csv_need": ["Вставте CSV або оберіть файл.", "Paste a CSV or pick a file."], "j.csv_result": ["Розпізнано записів: {n} ({kinds}).", "Entries recognised: {n} ({kinds})."],
    "j.csv_saved": [" Збережено: {n}.", " Saved: {n}."], "j.csv_dry": [" Ще не збережено.", " Not saved yet."],
    "j.modis": ["Додати NDVI MODIS (250 м)", "Add MODIS NDVI (250 m)"], "busy.modis": ["NASA ORNL готує NDVI MODIS (зазвичай 1–5 хв)…", "NASA ORNL is preparing MODIS NDVI (usually 1–5 min)…"],
    "j.modis_prog": ["частин {d} з {n} ·", "parts {d} of {n} ·"], "j.modis_wait": ["Завантажую MODIS…", "Loading MODIS…"],
    "j.modis_done": ["Додано записів NDVI: {n}.", "NDVI entries added: {n}."], "j.modis_mixed": [" Піксель MODIS ≈ 6 га: для меншої ділянки NDVI змішаний із сусідами.", " A MODIS pixel ≈ 6 ha: for a smaller plot NDVI mixes in the neighbours."],
    "j.modis_slow": ["NASA ORNL відповідає дуже довго. Завантаження триває у фоні — натисніть кнопку ще раз за кілька хвилин, вже завантажене не втратиться.", "NASA ORNL is very slow. The download continues in the background — press the button again in a few minutes; what is loaded is kept."],
    "busy.csv": ["Імпортую…", "Importing…"], "busy.save": ["Зберігаю…", "Saving…"],
    "j.saved_q": ["Записано: {k}. Сезон перераховано.", "Recorded: {k}. The season was recomputed."],
  });

  function describe(e) {
    const p = e.payload, f = T.fmt;
    switch (e.kind) {
      case "irrigation": return `${f(p.amount_mm, 1)} ${t("unit.mm")}` + (p.volume_m3 ? ` (${f(p.volume_m3, 2)} ${t("unit.m3")})` : "") + (p.note ? ` · ${p.note}` : "");
      case "sensor": return `${f(p.theta, 1)}%` + (p.depth_cm ? ` · ${f(p.depth_cm, 0)} ${t("unit.cm")}` : "");
      case "fertilizer": return `${f(p.dose_kg_ha, 0)} ${t("unit.kgha")}`;
      case "rain": return `${f(p.mm, 1)} ${t("unit.mm")}`;
      case "phenology": return t("pheno." + p.code) + (p.note ? ` · ${p.note}` : "");
      case "cover": return `${f(p.cover_pct, 0)}%`;
      case "ndvi": return `NDVI ${f(p.ndvi, 3)}`;
      case "height": return `${f(p.height_cm, 0)} ${t("unit.cm")}`;
      case "health": return T.healthLabel(p.level) + (p.note ? ` · ${p.note}` : "");
      case "frost": return `${f(p.tmin_c, 1)} °C` + (p.note ? ` · ${p.note}` : "");
      case "yield": return `${f(p.t_ha, 2)} ${t("unit.tha")} (${t("basis." + (p.basis || "fresh"))})`;
      default: return p.event ? T.msg(p.event) : (p.note || "").slice(0, 160);
    }
  }
  T.describeEntry = describe;
  function input(prefix, key, type, value) {
    const id = prefix + key;
    let inp;
    if (type === "pheno") inp = T.select(id, T.PHENO.map((c) => [c, t("pheno." + c)]), value);
    else if (type === "health") inp = T.select(id, [5, 4, 3, 2, 1].map((l) => [String(l), T.healthLabel(l)]), value != null ? String(value) : "5");
    else if (type === "basis") inp = T.select(id, [["fresh", t("basis.fresh")], ["dry", t("basis.dry")]], value);
    else inp = el("input", { id, type, step: type === "number" ? "any" : null, value: value ?? null });
    return T.field(id, t("jf." + key), inp);
  }
  const fieldsFor = (kind, values = {}, prefix = "f_") => el("div", { class: "row" }, KINDS[kind].fields.map(([k, ty]) => input(prefix, k, ty, values[k])));
  function readFields(kind, prefix = "f_") {
    const out = {};
    for (const [key, type] of KINDS[kind].fields) {
      const v = $(prefix + key).value.trim();
      if (v !== "") out[key] = type === "number" || type === "health" ? Number(v.replace(",", ".")) : v;
    }
    return out;
  }

  function build(main) {
    const kindSel = el("select", { id: "kind" },
      el("optgroup", { label: t("j.group.water") }, ["irrigation", "sensor", "rain", "fertilizer"].map((k) => el("option", { value: k }, t("kind." + k)))),
      el("optgroup", { label: t("j.group.plant") }, ["health", "frost", "phenology", "cover", "ndvi", "height", "yield"].map((k) => el("option", { value: k }, t("kind." + k)))),
      el("option", { value: "note" }, t("kind.note")));
    const box = el("div", { id: "kindFields" }), hint = el("p", { class: "hint", id: "kindHint" });
    const sync = () => { T.fill(box, fieldsFor(kindSel.value)); hint.textContent = t("jh." + kindSel.value); };
    kindSel.addEventListener("change", sync);
    const form = el("form", { autocomplete: "off", onsubmit: async (ev) => {
      ev.preventDefault();
      try {
        const kind = kindSel.value;
        const payload = readFields(kind);
        // як в HydroBrain: остання порада йде разом із поливом — різниця між ними навчає систему вашим правкам
        const adv = state.advice && state.advice.field_id === state.fid && state.advice.amount;
        if (kind === "irrigation" && adv && adv.gross_mm && payload.recommended_mm == null) payload.recommended_mm = adv.gross_mm;
        await post(`/seasons/${state.fid}/journal`, { kind, time: new Date($("when").value).toISOString(), payload });
        T.say(t("j.added"), true); changed(); sync();
      } catch (e) { T.fail(e); }
    } }, el("div", { class: "row" }, T.field("kind", t("j.what"), kindSel), T.field("when", t("j.when"), el("input", { id: "when", type: "datetime-local", value: T.localInput(), required: true }))),
      box, hint, el("button", { class: "primary", type: "submit" }, t("j.submit")));
    sync();
    const csvText = el("textarea", { id: "csvText", rows: 6, class: "points-in" });
    main.append(
      el("div", { class: "stack" },
        el("section", {}, el("h2", {}, t("j.add")), form),
        el("section", {}, el("h2", {}, t("j.import")), el("p", {}, el("a", { href: "/data" }, t("j.data_page"))), T.csvHelp(),
          T.fileInput("jCsvFile", ".csv,.txt,text/csv", async (f) => { csvText.value = await f.text(); }), csvText,
          el("div", { class: "btns" }, el("button", { onclick: () => csv(true) }, t("j.csv_check")), el("button", { class: "primary", onclick: () => csv(false) }, t("j.csv_import")),
            el("button", { onclick: modis }, t("j.modis"))),
          el("div", { id: "csvOut" }))),
      el("section", {}, el("h2", {}, t("j.list")),
        el("div", { class: "filters" }, el("label", {}, el("input", { type: "checkbox", id: "showVoided", onchange: render }), t("j.show_voided")),
          el("select", { id: "kindFilter", onchange: render }, el("option", { value: "" }, t("j.all_kinds")), Object.keys(KINDS).map((k) => el("option", { value: k }, t("kind." + k))))),
        el("ul", { class: "entries", id: "entries" })));
  }

  function render() {
    const ul = $("entries"); if (!ul) return;
    const show = $("showVoided").checked, kf = $("kindFilter").value;
    const rows = (state.entries || []).filter((e) => (show || e.status === "active") && (!kf || e.kind === kf)).slice().reverse();
    if (!rows.length) return T.fill(ul, el("li", { class: "empty" }, t("j.empty")));
    T.fill(ul, rows.map((e) => {
      const voided = e.status === "voided", src = e.source !== "manual" ? t("src." + e.source) : null;
      const what = el("div", { class: "what" }, el("span", { class: "kind" }, t("kind." + e.kind) + ": "), describe(e),
        src ? el("span", { class: "badge " + e.source }, src) : null,
        voided && e.void_reason ? el("span", { class: "note" }, t("j.reason", { r: e.void_reason })) : null,
        el("span", { class: "flag" }, !e.used_by_model ? t("j.not_model") : e.model === "plant" ? t("j.plant") : ""),
        e.rev > 1 ? el("span", { class: "flag" }, t("j.revised", { n: e.rev - 1 })) : null);
      const acts = el("div", {}, voided ? el("button", { class: "link", onclick: () => act(e.id, "restore") }, t("j.restore"))
        : [el("button", { class: "link", onclick: () => edit(e) }, t("j.edit")), el("button", { class: "link", onclick: () => voidEntry(e) }, t("j.void"))]);
      const d = new Date(e.time);
      return el("li", { class: "entry" + (voided ? " voided" : "") },
        el("time", { datetime: e.time }, d.toLocaleDateString(T.locale(), { day: "2-digit", month: "2-digit", year: "2-digit" }) + "\n" + d.toLocaleTimeString(T.locale(), { hour: "2-digit", minute: "2-digit" })), what, acts);
    }));
  }
  async function load() { state.entries = await api(`/seasons/${state.fid}/journal`); render(); }
  /* Одне вікно швидкого запису для всього застосунку (Огляд, Полив, Журнал): дані вносяться однаково,
     а не трьома різними формами. extra — службові поля (напр. recommended_mm для навчання на правках). */
  T.quickEntry = async function (kind, values = {}, extra = {}) {
    if (!state.fid) return T.say(t("empty.title"));
    const body = el("div", {}, T.field("q_when", t("j.when"), el("input", { id: "q_when", type: "datetime-local", value: T.localInput(), required: true })),
      fieldsFor(kind, values, "q_"), el("p", { class: "hint" }, t("jh." + kind)));
    if (!(await T.dialog(t("kind." + kind), body, "j.submit"))) return null;
    try {
      const payload = { ...readFields(kind, "q_"), ...extra };
      const r = await T.busy("busy.save", () => post(`/seasons/${state.fid}/journal`, { kind, time: new Date($("q_when").value).toISOString(), payload }));
      T.say(r && r.learned ? t("hb.i.learned") : t("j.saved_q", { k: t("kind." + kind) }), true);
      T.invalidate(); state.advice = null;
      for (const tab of Object.values(T.tabs)) tab.built = false;
      T.openTab(state.tab);
      return r;
    } catch (e) { T.fail(e); return null; }
  };
  T.loadJournal = load;
  function changed() { T.invalidate(); state.advice = null; return load(); }
  async function voidEntry(e) {
    // діалог застосунку замість window.prompt (системне вікно блокує сторінку і не має теми)
    const body = T.field("voidReason", t("j.void_prompt"), el("input", { id: "voidReason", value: t("j.void_default") }));
    if (!(await T.dialog(t("j.void"), body, "j.void"))) return;
    await act(e.id, "void", { reason: $("voidReason").value.trim() || null });
  }
  async function act(id, what, body) {
    try {
      const r = await post(`/journal/${id}/${what}`, body);
      T.say(t(what === "void" ? "j.voided" : "j.restored") + " " + (r.warnings || []).map(T.msg).join(" "), true); changed();
    } catch (e) { T.fail(e); }
  }
  async function edit(e) {
    const vals = { ...e.payload }; if (e.kind === "irrigation" && vals.volume_m3) delete vals.amount_mm;
    const when = el("input", { id: "e_when", type: "datetime-local", value: T.localInput(new Date(e.time)) });
    if (!(await T.dialog(t("j.edit_title"), el("div", {}, T.field("e_when", t("j.when"), when), fieldsFor(e.kind, vals, "e_f_")), "save"))) return;
    try {
      await api(`/journal/${e.id}`, { method: "PATCH", body: { time: new Date(when.value).toISOString(), payload: readFields(e.kind, "e_f_") } });
      T.say(t("j.edited"), true); changed();
    } catch (err) { T.fail(err); }
  }
  async function csv(dry) {
    const text = $("csvText").value.trim(); if (!text) return T.say(t("j.csv_need"));
    try {
      const r = await T.busy("busy.csv", () => post(`/seasons/${state.fid}/import`, { text, dry_run: dry }));
      T.fill($("csvOut"), el("p", {}, t("j.csv_result", { n: r.parsed, kinds: r.kinds.map((k) => t("kind." + k)).join(", ") }) + (dry ? t("j.csv_dry") : t("j.csv_saved", { n: r.saved }))),
        r.errors.length ? el("ul", { class: "warn-list" }, r.errors.map((x) => el("li", {}, (x.column ? `${x.line}, ${x.column}: ` : "") + T.msg(x)))) : null);
      if (!dry && r.saved) changed();
    } catch (e) { T.fail(e); }
  }
  /* NDVI MODIS: NASA ORNL готує вибірку у фоні (кілька хвилин для 3 років, ~14 запитів). Поки триває —
     один безперервний індикатор з часом і прогресом, кнопка заблокована; запит-опитування — раз на 4 с. */
  let modisBusy = false;
  async function modis(ev) {
    if (modisBusy) return;
    const btn = ev && ev.currentTarget, label = btn ? btn.textContent : "", t0 = Date.now();
    const busy = $("busy"), text = $("busyText");
    const show = (p) => {
      const sec = Math.round((Date.now() - t0) / 1000), mm = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
      const prog = p && p.total ? t("j.modis_prog", { d: String(p.done), n: String(p.total) }) : "";
      text.textContent = `${t("busy.modis")} ${prog} ${mm}`.replace(/\s+/g, " ").trim();
      if (btn) btn.textContent = `${t("j.modis_wait")} ${mm}`;
    };
    modisBusy = true; if (btn) btn.disabled = true; busy.hidden = false; show();
    let last = null;
    const tick = setInterval(() => show(last), 1000);
    try {
      while (Date.now() - t0 < 8 * 60 * 1000) {
        const r = await post(`/seasons/${state.fid}/modis`);
        if (r.status === "done") { T.say(t("j.modis_done", { n: r.added }) + (r.mixed_pixel ? t("j.modis_mixed") : ""), true); changed(); return; }
        last = r; show(last);
        await new Promise((ok) => setTimeout(ok, 4000));
      }
      T.say(t("j.modis_slow"));
    } catch (e) { T.fail(e); }
    finally { clearInterval(tick); modisBusy = false; busy.hidden = true; if (btn) { btn.disabled = false; btn.textContent = label; } }
  }

  T.tab("journal", { build, show: load });
})();
