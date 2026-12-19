/* Запуск двійника: мова й тема, вибір ділянки й сезону, нова ділянка і сезон. */
"use strict";
(function () {
  const { $, el, t, api, post, state } = T;

  T.L({
    "plot.name": ["Назва ділянки", "Plot name"], "plot.lat": ["Широта", "Latitude"], "plot.lon": ["Довгота", "Longitude"],
    "plot.area": ["Площа, м²", "Area, m²"], "plot.created": ["Ділянку створено. Тепер додайте сезон.", "Plot created. Now add a season."],
    "plot.hint": ["або торкніться карти", "or tap the map"],
    "plot.kind": ["Тип об'єкта", "Object type"], "plot.kind.field": ["Поле / город", "Field / garden"],
    "plot.kind.orchard": ["Сад / виноградник", "Orchard / vineyard"], "plot.kind.greenhouse": ["Теплиця", "Greenhouse"],
    "plot.farm": ["Господарство", "Farm"], "plot.farm_none": ["— окремо —", "— on its own —"],
    "plot.kind_n": ["ділянок: {n}", "plots: {n}"], "plot.kind_add": ["додати", "add"],
    "plot.new_title": ["Нова ділянка", "New plot"], "plot.def.field": ["Мій город", "My garden"], "plot.def.orchard": ["Мій сад", "My orchard"], "plot.def.greenhouse": ["Моя теплиця", "My greenhouse"],
    "plot.locate": ["Я зараз тут", "I am here now"], "plot.locate_no": ["Місце недоступне", "Location unavailable"],
    "plot.cal": ["Типове вікно сівби для вашої широти: {a} – {b}.", "Typical sowing window for your latitude: {a} – {b}."], "plot.cal_gh": ["У плівковій теплиці без обігріву висаджують приблизно {a} – {b}.", "In an unheated film greenhouse plant around {a} – {b}."],
    "plot.cal_per": ["Багаторічна культура: розрахунок піде від розпускання бруньок у {y} році.", "Perennial crop: the calculation starts at bud break in {y}."],
    "season.year": ["Рік сезону", "Season year"], "season.planting_year": ["Рік посадки", "Planting year"], "season.planting_ph": ["напр. 2019", "e.g. 2019"],
    "cal.title.ok": ["Календар:", "Calendar:"], "cal.title.warn": ["Увага:", "Note:"], "cal.title.error": ["Так не вийде:", "This will not work:"],
    "cal.frost_dates": ["(середні заморозки: останній весняний {a}, перший осінній {b})", "(average frosts: last spring {a}, first autumn {b})"],
    "season.plot": ["Ділянка", "Plot"], "season.crop": ["Культура", "Crop"], "season.sowing": ["Сівба / висадка", "Sowing / planting"],
    "season.method": ["Спосіб поливу", "Irrigation method"], "season.created": ["Сезон створено. Ґрунт, датчик, техніку та інші параметри можна задати у вкладці «Параметри».", "Season created. Soil, sensor, equipment and other parameters can be set on the Parameters tab."],
    "season.need_plot": ["Спершу створіть ділянку.", "Create a plot first."],
    "season.mode": ["Режим", "Mode"], "season.mode.beginner": ["Новачок", "Beginner"], "season.mode.expert": ["Експерт", "Expert"],
    "season.mode_hint.beginner": ["Кілька основних полів; ґрунт, рельєф і геологію двійник визначить за координатами ділянки. Порожнє поле — автоматично.",
      "A few main fields; soil, terrain and geology are found from the plot coordinates. An empty field means automatic."],
    "season.mode_hint.expert": ["Будь-який параметр моделі, згрупований як у HydroBrain. Порожнє поле — автоматично (з карти, розрахунку або типове з позначкою «уточніть»).",
      "Any model parameter, grouped as in HydroBrain. An empty field means automatic (from the map, calculated, or typical marked “please specify”)."],
    "busy.new_season": ["Створюю сезон: ґрунт, рельєф і геологія ділянки (до хвилини)…", "Creating the season: soil, terrain and geology of the plot (up to a minute)…"],
    "group.dacha": ["Город і дача", "Garden"], "group.field": ["Поле", "Field"], "group.orchard": ["Сад і виноградник", "Orchard & vineyard"],
    "group.template": ["Шаблон", "Template"], "group.custom": ["Мої культури", "My crops"], "group.other": ["Інші культури HydroBrain", "Other HydroBrain crops"],
    "method.drip": ["крапельний", "drip"], "method.sprinkler": ["дощування", "sprinkler"], "method.micro_sprinkler": ["мікродощування", "micro-sprinkler"],
    "method.center_pivot": ["кругова машина", "centre pivot"], "method.hose": ["шланг", "hose"], "method.furrow": ["борозни", "furrow"], "method.mixed": ["змішаний", "mixed"],
  });
  T.METHODS = ["drip", "sprinkler", "micro_sprinkler", "center_pivot", "hose", "furrow"];
  T.cropOptions = (value) => {
    const groups = ["dacha", "field", "orchard", "custom", "other", "template"];
    return groups.map((g) => {
      const items = state.crops.filter((c) => c.group === g);
      return items.length ? el("optgroup", { label: t("group." + g) }, items.map((c) => el("option", { value: c.id, selected: c.id === value }, T.cropName(c.id)))) : null;
    });
  };

  /* ---------------- мова й тема ---------------- */
  function translateShell() {
    document.documentElement.lang = T.lang();
    document.querySelectorAll("[data-t]").forEach((n) => { n.textContent = t(n.dataset.t); });
    document.querySelectorAll("[data-t-title]").forEach((n) => { n.title = t(n.dataset.tTitle); });
    document.querySelectorAll("#langSeg button").forEach((b) => b.classList.toggle("on", b.dataset.lang === T.lang()));
    document.title = "FieldTwin — " + t("brand.twin");
  }
  T.setLang = function (lang) {
    T.useLang(lang); T.say("");
    try { localStorage.setItem("agz-lang", lang); } catch (_) { /* ok */ }
    translateShell(); renderSelector();
    for (const tab of Object.values(T.tabs)) tab.built = false;
    T.openTab(state.tab);
  };
  document.querySelectorAll("#langSeg button").forEach((b) => b.addEventListener("click", () => T.setLang(b.dataset.lang)));
  $("themeBtn").addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("agz-theme", next); } catch (_) { /* ok */ }
    for (const tab of Object.values(T.tabs)) tab.built = false;      // графіки беруть кольори теми
    T.openTab(state.tab);
  });

  /* ---------------- ділянки й сезони ---------------- */
  async function loadTree(select) {
    state.tree = await api("/plots");
    let want = select; try { want = want || localStorage.getItem("twin-season"); } catch (_) { /* ok */ }
    const seasons = state.tree.flatMap((p) => p.seasons.map((s) => ({ ...s, plot: p })));
    const found = seasons.find((s) => s.field_id === want) || (want && want.startsWith("plot:") && state.tree.find((p) => "plot:" + p.id === want));
    if (found && found.field_id) { state.fid = found.field_id; state.plotId = found.plot_id; }
    else if (found) { state.fid = null; state.plotId = found.id; }
    else if (seasons.length) { const last = seasons[seasons.length - 1]; state.fid = last.field_id; state.plotId = last.plot_id; }
    else { state.fid = null; state.plotId = state.tree.length ? state.tree[0].id : null; }
    renderSelector();
  }
  /* Поле, сад чи теплиця — завжди під рукою: тип, який уже є, відкриває свою останню ділянку, якого немає — створює. */
  function renderKinds() {
    const bar = $("kindBar"), now = (T.currentPlot() || {}).kind; bar.hidden = !state.tree.length; bar.setAttribute("aria-label", t("plot.kind"));
    T.fill(bar, T.PLOT_KINDS.map((k) => {
      const mine = state.tree.filter((p) => p.kind === k), on = now === k;
      return el("button", { type: "button", "data-kind": k, class: on ? "on" : "", "aria-pressed": String(on), onclick: () => (on ? null : mine.length ? openPlot(mine[mine.length - 1]) : T.newPlot(k)) },
        el("span", { "aria-hidden": "true" }, T.KIND_ICON[k]), el("b", {}, t("plot.kind." + k)), el("small", {}, mine.length ? t("plot.kind_n", { n: String(mine.length) }) : t("plot.kind_add")));
    }));
  }
  function openPlot(p) { const s = p.seasons[p.seasons.length - 1]; $("seasonSel").value = s ? s.field_id : "plot:" + p.id; $("seasonSel").dispatchEvent(new Event("change")); }
  function renderSelector() {
    renderKinds();
    const sel = $("seasonSel");
    if (!state.tree.length) { T.fill(sel, el("option", { value: "" }, t("season.none"))); T.renderNav(); return; }
    T.fill(sel, state.tree.flatMap((p) => (p.seasons.length ? p.seasons.map((s) => el("option", { value: s.field_id, selected: s.field_id === state.fid }, `${p.name} · ${T.seasonLabel(s)}`))
      : [el("option", { value: "plot:" + p.id, selected: !state.fid && state.plotId === p.id }, `${p.name} (${t("season.no_seasons")})`)])));
    T.renderNav();
  }
  T.reloadTree = loadTree;
  $("seasonSel").addEventListener("change", () => {
    const v = $("seasonSel").value;
    try { localStorage.setItem("twin-season", v); } catch (_) { /* ok */ }
    if (v.startsWith("plot:")) { state.fid = null; state.plotId = v.slice(5); }
    else { state.fid = v; state.plotId = state.tree.find((p) => p.seasons.some((s) => s.field_id === v)).id; }
    T.invalidate(); state.advice = null;
    for (const tab of Object.values(T.tabs)) tab.built = false;
    renderSelector(); T.openTab(state.tab);
  });

  /* Нова ділянка разом із першим сезоном — одне вікно: де, що росте, коли посіяно. Дату підказує агрокалендар. */
  const DEFAULT_CROP = { field: "tomato", orchard: "apple", greenhouse: "cucumber" }, DEFAULT_AREA = { field: 500, orchard: 1000, greenhouse: 72 };
  { const d = T.gh.draft.get(); if (d) DEFAULT_AREA.greenhouse = +(d.length_m * d.width_m).toFixed(1); }   // розміри з пробної теплиці
  T.newPlot = async function (kind = "field") {
    const body = el("div", {},
      el("div", { class: "row" }, T.field("pKind", t("plot.kind"), T.select("pKind", T.PLOT_KINDS.map((k) => [k, t("plot.kind." + k)]), kind)), T.field("pName", t("plot.name"), el("input", { id: "pName", required: true, value: t("plot.def." + kind) }))),
      el("div", { class: "row" }, T.field("pLat", t("plot.lat"), el("input", { id: "pLat", type: "number", step: "any", min: -60, max: 75, value: 49.23, required: true })), T.field("pLon", t("plot.lon"), el("input", { id: "pLon", type: "number", step: "any", min: -180, max: 180, value: 28.47, required: true }))),
      el("div", { class: "btns" }, el("button", { type: "button", id: "pGeo", onclick: locate }, t("plot.locate")), el("span", { class: "hint" }, t("plot.hint"))),
      el("div", { id: "pMap", class: "pick-map" }),
      el("div", { class: "row" }, T.field("pArea", t("plot.area"), el("input", { id: "pArea", type: "number", step: "any", min: 1, value: DEFAULT_AREA[kind], required: true })),
        T.field("pCrop", t("season.crop"), el("select", { id: "pCrop" }, T.cropOptions(DEFAULT_CROP[kind]))),
        el("div", { id: "pSowBox" }, T.field("pSow", t("season.sowing"), el("input", { id: "pSow", type: "date" })))),
      el("p", { class: "cal-hint ok", id: "pCal", "aria-live": "polite" }));
    const done = T.dialog(t("plot.new_title"), body, "create");
    body.closest("dialog").classList.add("mid");
    let map = null, pin = null, per = null, touched = false;
    const suggest = async () => {
      try {
        const c = await api(`/calendar/suggest?crop=${encodeURIComponent($("pCrop").value)}&lat=${+$("pLat").value || 49}&kind=${$("pKind").value}`);
        per = c.perennial ? c.year : null; $("pSowBox").hidden = c.perennial; $("pSow").required = !c.perennial;
        if (!touched) $("pSow").value = c.sowing_date;
        $("pCal").textContent = c.perennial ? t("plot.cal_per", { y: String(c.year) }) : t($("pKind").value === "greenhouse" ? "plot.cal_gh" : "plot.cal", { a: T.dateFull(c.window[0]), b: T.dateFull(c.window[1]) });
      } catch (_) { $("pCal").textContent = ""; }
    };
    const move = () => { if (pin) { pin.setLatLng([+$("pLat").value, +$("pLon").value]); map.panTo(pin.getLatLng()); } };
    function locate() {
      if (!navigator.geolocation) return;
      $("pGeo").disabled = true;
      navigator.geolocation.getCurrentPosition((g) => { $("pLat").value = g.coords.latitude.toFixed(4); $("pLon").value = g.coords.longitude.toFixed(4); $("pGeo").disabled = false; move(); suggest(); },
        () => { $("pGeo").disabled = false; $("pGeo").textContent = t("plot.locate_no"); }, { timeout: 10000 });
    }
    if (window.L) {
      map = L.map("pMap").setView([49.23, 28.47], 6); L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      pin = L.circleMarker([49.23, 28.47], { radius: 8, color: T.css("--accent"), fillOpacity: .6 }).addTo(map);
      map.on("click", (e) => { $("pLat").value = e.latlng.lat.toFixed(4); $("pLon").value = e.latlng.wrap().lng.toFixed(4); move(); suggest(); });
      setTimeout(() => map && map.invalidateSize(), 150);
    }
    $("pSow").addEventListener("input", () => { touched = true; });
    for (const id of ["pLat", "pLon"]) $(id).addEventListener("change", () => { move(); suggest(); });
    $("pCrop").addEventListener("change", () => { touched = false; suggest(); });
    $("pKind").addEventListener("change", () => { const k = $("pKind").value; $("pArea").value = DEFAULT_AREA[k]; $("pCrop").value = DEFAULT_CROP[k]; if (T.PLOT_KINDS.some((x) => $("pName").value === t("plot.def." + x))) $("pName").value = t("plot.def." + k); touched = false; suggest(); });
    suggest();
    const ok = await done; if (map) map.remove();
    if (!ok) return;
    let p = null;
    try {
      const season = { crop: $("pCrop").value, sowing_date: per ? null : $("pSow").value, year: per, irrigation_method: "drip", mode: "beginner", inputs: {} };
      p = await post("/plots", { name: $("pName").value, lat: +$("pLat").value, lon: +$("pLon").value, area_m2: +$("pArea").value, kind: $("pKind").value });
      const s = await T.busy("busy.new_season", () => post(`/plots/${p.id}/seasons`, season));
      await loadTree(s.field_id);
    } catch (e) { T.fail(e); if (p) await loadTree("plot:" + p.id); }
    T.invalidate(); state.advice = null; for (const tab of Object.values(T.tabs)) tab.built = false;
    T.openTab(T.isGreenhouse() && state.fid ? "climate" : "overview");
  };
  $("newPlotBtn").addEventListener("click", () => T.newPlot());
  /* Новий сезон — як «Нове поле» в HydroBrain: перемикач Новачок / Експерт і форма параметрів за схемою моделі.
     Новачок вводить кілька основних полів, Експерт може задати будь-який параметр; порожнє — автоматично. */
  let schema = null, seasonMode = "beginner";
  T.newSeason = async () => {
    if (!state.tree.length) return T.say(t("season.need_plot"));
    try { schema = schema || await api("/param-schema"); } catch (e) { return T.fail(e); }
    let form = null;
    const formBox = el("div", { class: "pf-box" }), hint = el("p", { class: "hint" });
    const seg = el("div", { class: "seg seg-sm", role: "group", "aria-label": t("season.mode") },
      ["beginner", "expert"].map((m) => el("button", { type: "button", "data-mode": m, onclick: () => setMode(m) }, t("season.mode." + m))));
    const setMode = (m) => {
      seasonMode = m;
      seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
      hint.textContent = t("season.mode_hint." + m);
      form = T.paramForm(schema, m, ["crop", "sowing_date", "irrigation_method", "lat", "lon"]);
      T.fill(formBox, form.node);
      const dlg = formBox.closest("dialog"); if (dlg) dlg.classList.toggle("wide", m === "expert");
    };
    const body = el("div", {},
      el("div", { class: "pf-head" }, T.field("sPlot", t("season.plot"), T.select("sPlot", state.tree.map((p) => [p.id, p.name]), state.plotId)), seg),
      hint,
      el("div", { class: "row" }, T.field("sCrop", t("season.crop"), el("select", { id: "sCrop" }, T.cropOptions("tomato"))),
        el("div", { id: "sDateBox" }, T.field("sSow", t("season.sowing"), el("input", { id: "sSow", type: "date", required: true }))),
        el("div", { id: "sPerBox", hidden: true, class: "row" },
          T.field("sYear", t("season.year"), el("input", { id: "sYear", type: "number", min: 1990, max: 2100, value: new Date().getFullYear() })),
          T.field("sPlant", t("season.planting_year"), el("input", { id: "sPlant", type: "number", min: 1900, max: 2100, placeholder: t("season.planting_ph") }))),
        T.field("sMethod", t("season.method"), T.select("sMethod", T.METHODS.map((m) => [m, t("method." + m)]), "drip"))),
      el("div", { id: "sCal", class: "cal-hint", "aria-live": "polite" }),
      formBox);
    const done = T.dialog(t("season.new"), body, "create");
    setMode(seasonMode);
    // агрокалендар наживо: чи має сенс дата для цієї культури на цій ділянці
    const suggest = async () => {       // дата за агрокалендарем: цього року, якщо вікно не минуло, інакше наступного
      const p = state.tree.find((x) => x.id === $("sPlot").value) || {};
      try { const c = await api(`/calendar/suggest?crop=${encodeURIComponent($("sCrop").value)}&lat=${p.lat}&kind=${p.kind || "field"}`); $("sSow").value = c.sowing_date; $("sYear").value = c.year; } catch (_) { /* дату вкаже користувач */ }
      checkCal();
    };
    const perennial = (id) => (T.state.crops.find((c) => c.id === id) || {}).perennial;
    let calTimer = null;
    const checkCal = () => {
      clearTimeout(calTimer);
      calTimer = setTimeout(async () => {
        const crop = $("sCrop").value, per = perennial(crop);
        $("sDateBox").hidden = !!per; $("sPerBox").hidden = !per;
        const box = $("sCal"); if (!box) return;
        try {
          const c = per ? await api(`/calendar/${crop}?plot_id=${$("sPlot").value}&year=${+$("sYear").value}`)
            : await api(`/calendar/check?crop=${crop}&sowing_date=${$("sSow").value}&plot_id=${$("sPlot").value}`);
          const level = per ? "ok" : c.level, code = per ? "perennial" : c.code;
          box.className = "cal-hint " + level;
          const txt = level === "error" ? T.msg({ ...c, crop, code: "sowing_" + code }) : t("cal." + code, { ...c, safe_from: c.frost && c.frost.last_spring });
          T.fill(box, el("b", {}, t("cal.title." + level)), " ", txt,
            c.frost ? el("small", {}, " " + t("cal.frost_dates", { a: T.dateFull(c.frost.last_spring), b: T.dateFull(c.frost.first_autumn) })) : null);
        } catch (_) { box.textContent = ""; }
      }, 250);
    };
    for (const id of ["sCrop", "sSow", "sPlot", "sYear"]) $(id).addEventListener("input", checkCal);
    $("sCrop").addEventListener("change", suggest); $("sPlot").addEventListener("change", suggest);
    suggest();
    if (!(await done)) return;
    try {
      const per = perennial($("sCrop").value);
      const req = { crop: $("sCrop").value, sowing_date: per ? null : $("sSow").value, irrigation_method: $("sMethod").value, mode: seasonMode, inputs: form.values(),
        year: per ? +$("sYear").value : null, planting_year: per && $("sPlant").value ? +$("sPlant").value : null };
      const plotId = $("sPlot").value;
      const s = await T.busy("busy.new_season", () => post(`/plots/${plotId}/seasons`, req));
      T.say(t("season.created"), true); await loadTree(s.field_id); T.invalidate(); for (const tab of Object.values(T.tabs)) tab.built = false; T.openTab(state.tab);
    } catch (e) { T.fail(e); }
  };
  $("newSeasonBtn").addEventListener("click", T.newSeason);
  $("pdfBtn").addEventListener("click", () => (["network", "guide"].includes(state.tab) ? T.pdf.tab(state.tab) : T.pdf.report()));

  window.addEventListener("DOMContentLoaded", async () => {
    translateShell();
    T._ready = true;
    try {
      await T.loadCrops(); await loadTree();
      let tab = "overview"; try { tab = localStorage.getItem("twin-tab") || tab; } catch (_) { /* ok */ }
      T.openTab(tab);
      // прийшли зі сторінки «Мої поля» з наміром створити ділянку / сезон
      let want = null; try { want = localStorage.getItem("twin-intent"); localStorage.removeItem("twin-intent"); } catch (_) { /* ok */ }
      if (want && want.startsWith("plot")) T.newPlot(want.split(":")[1] || "field"); else if (want === "season") T.newSeason();
    } catch (e) {
      T.fail(e);
      T.fill($("tabs"), el("main", { class: "tab" }, el("section", { class: "full empty-state" }, el("h2", {}, t("conn.title")),
        el("p", { class: "hint" }, T.errText(e)), el("button", { class: "primary", onclick: () => location.reload() }, t("conn.retry")))));
    }
  });
})();
