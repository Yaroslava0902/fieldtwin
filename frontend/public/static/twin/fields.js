/* Сторінка «Мої поля»: усі ділянки й сезони одним списком — відкрити, перейменувати, видалити, додати наступний рік;
   господарства (кілька ділянок разом) зі спільним джерелом води і черговістю поливу. */
"use strict";
(function () {
  const { el, t, api, post, fmt } = T;
  const $ = (id) => document.getElementById(id);
  T.L({
    "fl.title": ["Мої поля і сезони", "My fields and seasons"],
    "fl.lead": ["Усі ваші ділянки, сади, теплиці та їхні сезони в одному місці. Звідси сезон відкривається у двійнику.",
      "All your plots, orchards, greenhouses and their seasons in one place. Open any season in the twin from here."],
    "fl.new_plot": ["+ Ділянка", "+ Plot"], "fl.new_farm": ["+ Господарство", "+ Farm"],
    "fl.empty": ["Ще немає жодної ділянки.", "No plots yet."], "fl.empty_hint": ["Створіть першу — у двійнику поля кнопкою «+ Ділянка».", "Create the first one in the field twin with «+ Plot»."],
    "fl.open": ["Відкрити", "Open"], "fl.rename": ["Перейменувати", "Rename"], "fl.delete": ["Видалити", "Delete"],
    "fl.next_year": ["+ Наступний рік", "+ Next year"], "fl.add_season": ["+ Сезон", "+ Season"],
    "fl.no_seasons": ["Сезонів ще немає.", "No seasons yet."], "fl.current": ["відкритий зараз", "open now"],
    "fl.season_name": ["Назва сезону (необов'язково)", "Season name (optional)"], "fl.plot_name": ["Назва ділянки", "Plot name"],
    "fl.kind": ["Тип", "Type"], "fl.farm": ["Господарство", "Farm"], "fl.farm_none": ["— окремо —", "— on its own —"],
    "fl.planting": ["Рік посадки", "Planting year"], "fl.age": ["{a}-й рік насаджень", "plantation year {a}"],
    "fl.del_season_q": ["Видалити сезон «{s}» разом із журналом? Цю дію не скасувати.", "Delete the season «{s}» with its journal? This cannot be undone."],
    "fl.del_plot_q": ["Видалити ділянку «{p}» і всі її сезони ({n})? Цю дію не скасувати.", "Delete the plot «{p}» and all its seasons ({n})? This cannot be undone."],
    "fl.deleted": ["Видалено.", "Deleted."], "fl.saved": ["Збережено.", "Saved."],
    "fl.farm_name": ["Назва господарства", "Farm name"], "fl.capacity": ["Спільне джерело води, м³/год", "Shared water source, m³/h"],
    "fl.capacity_hint": ["Скільки води може дати свердловина / насос / водогін за годину на всі ділянки разом.", "How much water the well / pump / mains can supply per hour for all plots together."],
    "fl.hours": ["Дозволені години поливу", "Allowed irrigation hours"], "fl.farm_plots": ["Ділянок: {n} · площа {a} м²", "Plots: {n} · area {a} m²"],
    "fl.schedule": ["Черговість поливу сьогодні", "Irrigation order today"], "fl.compute": ["Розрахувати", "Compute"],
    "fl.sch.plot": ["Ділянка / сезон", "Plot / season"], "fl.sch.action": ["Порада", "Advice"], "fl.sch.mm": ["Норма, мм", "Depth, mm"],
    "fl.sch.m3": ["Обсяг, м³", "Volume, m³"], "fl.sch.time": ["Коли", "When"], "fl.sch.total": ["Разом: {m3} м³, джерело зайняте {h} год.", "Total: {m3} m³, the source is busy for {h} h."],
    "fl.sch.over": ["Не вміщується в дозволені години: бракує {h} год. Поливайте частину ділянок завтра або збільште подачу.", "Does not fit the allowed hours: {h} h short. Irrigate some plots tomorrow or increase the supply."],
    "fl.sch.none": ["Сьогодні поливати не потрібно жодну ділянку.", "No plot needs irrigation today."],
    "fl.sch.hint": ["Порада HydroBrain для кожної ділянки; першими — ті, де ризик стресу найвищий. Час — послідовно, бо джерело одне.",
      "HydroBrain advice for each plot; the highest stress risk goes first. Times are sequential because there is one source."],
    "fl.del_farm_q": ["Видалити господарство «{f}»? Ділянки лишаться, лише вийдуть з нього.", "Delete the farm «{f}»? The plots stay, they just leave it."],
    "fl.farms": ["Господарства", "Farms"], "fl.plots": ["Ділянки", "Plots"],
  });
  const S = { tree: [], farms: [], cur: null };
  try { S.cur = localStorage.getItem("twin-season"); } catch (_) { /* ok */ }

  function openSeason(fid, tab) {
    try { localStorage.setItem("twin-season", fid); if (tab) localStorage.setItem("twin-tab", tab); } catch (_) { /* ok */ }
    location.href = "/twin";
  }
  async function confirmText(title, text, ok = "fl.delete") { return T.dialog(title, el("p", {}, text), ok); }
  async function ask(title, label, value, type = "text") {
    const inp = el("input", { id: "askIn", type, value: value ?? "" });
    if (!(await T.dialog(title, T.field("askIn", label, inp), "save"))) return null;
    return inp.value.trim();
  }

  async function load() {
    [S.tree, S.farms] = await Promise.all([api("/plots"), api("/farms")]);
    render();
  }

  function seasonRow(p, s) {
    const per = (T.state.crops.find((c) => c.id === s.crop) || {}).perennial;
    const age = per && s.meta && s.meta.planting_year ? s.year - s.meta.planting_year + 1 : null;
    return el("li", { class: s.field_id === S.cur ? "cur" : "" },
      el("span", { class: "lbl" }, T.seasonLabel(s), el("small", {}, [s.field_id === S.cur ? t("fl.current") : null, age ? t("fl.age", { a: String(age) }) : null].filter(Boolean).join(" · "))),
      el("span", { class: "row-actions" },
        el("button", { class: "primary", onclick: () => openSeason(s.field_id, "overview") }, t("fl.open")),
        el("button", { onclick: async () => {
          const v = await ask(t("fl.rename"), t("fl.season_name"), s.meta && s.meta.name); if (v == null) return;
          try { await api(`/seasons/${s.field_id}`, { method: "PATCH", body: { name: v } }); T.say(t("fl.saved"), true); load(); } catch (e) { T.fail(e); }
        } }, t("fl.rename")),
        per ? el("button", { onclick: async () => {
          const v = await ask(t("fl.planting"), t("fl.planting"), s.meta && s.meta.planting_year, "number"); if (!v) return;
          try { await api(`/seasons/${s.field_id}`, { method: "PATCH", body: { planting_year: +v } }); T.say(t("fl.saved"), true); load(); } catch (e) { T.fail(e); }
        } }, t("fl.planting")) : null,
        el("button", { class: "danger", onclick: async () => {
          if (!(await confirmText(t("fl.delete"), t("fl.del_season_q", { s: T.seasonLabel(s) })))) return;
          try { await api(`/seasons/${s.field_id}`, { method: "DELETE" }); T.say(t("fl.deleted"), true); load(); } catch (e) { T.fail(e); }
        } }, t("fl.delete"))));
  }

  async function nextYear(p) {
    const last = p.seasons[p.seasons.length - 1];
    try {
      const per = (T.state.crops.find((c) => c.id === last.crop) || {}).perennial;
      const body = per ? { crop: last.crop, year: last.year + 1, planting_year: last.meta && last.meta.planting_year }
        : { crop: last.crop, sowing_date: (await api(`/calendar/suggest?crop=${encodeURIComponent(last.crop)}&lat=${p.lat}&kind=${p.kind || "field"}`)).sowing_date.replace(/^\d+/, String(last.year + 1)) };
      const s = await T.busy("busy.new_season", () => post(`/plots/${p.id}/seasons`, body));
      T.say(t("fl.saved"), true); S.cur = s.field_id; load();
    } catch (e) { T.fail(e); }
  }

  function plotCard(p) {
    const farmSel = T.select("farm_" + p.id, [["", t("fl.farm_none")], ...S.farms.map((f) => [f.id, f.name])], p.farm_id || "");
    farmSel.addEventListener("change", async () => {
      try { await api(`/plots/${p.id}`, { method: "PATCH", body: { farm_id: farmSel.value || null } }); T.say(t("fl.saved"), true); load(); } catch (e) { T.fail(e); }
    });
    const kindSel = T.select("kind_" + p.id, T.PLOT_KINDS.map((k) => [k, t("plot.kind." + k)]), p.kind || "field");
    kindSel.addEventListener("change", async () => {
      try { await api(`/plots/${p.id}`, { method: "PATCH", body: { kind: kindSel.value } }); T.say(t("fl.saved"), true); load(); } catch (e) { T.fail(e); }
    });
    const per = p.seasons.length && (T.state.crops.find((c) => c.id === p.seasons[p.seasons.length - 1].crop) || {}).perennial;
    return el("article", { class: "fl-card" },
      el("h3", {}, el("span", {}, T.KIND_ICON[p.kind || "field"]), p.name),
      el("div", { class: "meta" }, `${Number(p.lat).toFixed(3)}, ${Number(p.lon).toFixed(3)}` + (p.area_m2 ? ` · ${fmt(p.area_m2, 0)} м²` : "")),
      el("div", { class: "row" }, T.field("kind_" + p.id, t("fl.kind"), kindSel), T.field("farm_" + p.id, t("fl.farm"), farmSel)),
      p.seasons.length ? el("ul", { class: "fl-seasons" }, p.seasons.slice().reverse().map((s) => seasonRow(p, s))) : el("p", { class: "hint" }, t("fl.no_seasons")),
      el("div", { class: "row-actions" },
        p.seasons.length ? el("button", { onclick: () => nextYear(p) }, t("fl.next_year")) : null,
        el("button", { onclick: () => { try { localStorage.setItem("twin-season", "plot:" + p.id); localStorage.setItem("twin-intent", "season"); } catch (_) { /* ok */ } location.href = "/twin"; } }, t("fl.add_season")),
        el("button", { onclick: async () => {
          const v = await ask(t("fl.rename"), t("fl.plot_name"), p.name); if (!v) return;
          try { await api(`/plots/${p.id}`, { method: "PATCH", body: { name: v } }); T.say(t("fl.saved"), true); load(); } catch (e) { T.fail(e); }
        } }, t("fl.rename")),
        el("button", { class: "danger", onclick: async () => {
          if (!(await confirmText(t("fl.delete"), t("fl.del_plot_q", { p: p.name, n: String(p.seasons.length) })))) return;
          try { await api(`/plots/${p.id}`, { method: "DELETE" }); T.say(t("fl.deleted"), true); load(); } catch (e) { T.fail(e); }
        } }, t("fl.delete"))));
  }

  function farmCard(f) {
    const plots = S.tree.filter((p) => p.farm_id === f.id);
    const area = plots.reduce((a, p) => a + (p.area_m2 || 0), 0);
    const d = f.data || {};
    const out = el("div", { class: "fl-sched", id: "sch_" + f.id });
    return el("section", { class: "fl-farm" },
      el("h2", {}, "🏡 " + f.name), el("p", { class: "hint" }, t("fl.farm_plots", { n: String(plots.length), a: fmt(area, 0) })),
      el("div", { class: "row" },
        T.field("cap_" + f.id, t("fl.capacity"), el("input", { id: "cap_" + f.id, type: "number", step: "any", min: 0.1, value: d.capacity_m3_h ?? 3 })),
        T.field("hrs_" + f.id, t("fl.hours"), el("input", { id: "hrs_" + f.id, type: "text", value: d.hours || "5-10, 18-22", placeholder: "5-10, 18-22" })),
        el("div", { class: "btns" }, el("button", { class: "primary", onclick: () => schedule(f) }, t("fl.compute")),
          el("button", { onclick: async () => {
            const v = await ask(t("fl.rename"), t("fl.farm_name"), f.name); if (!v) return;
            try { await api(`/farms/${f.id}`, { method: "PATCH", body: { name: v, data: d } }); load(); } catch (e) { T.fail(e); }
          } }, t("fl.rename")),
          el("button", { class: "danger", onclick: async () => {
            if (!(await confirmText(t("fl.delete"), t("fl.del_farm_q", { f: f.name })))) return;
            try { await api(`/farms/${f.id}`, { method: "DELETE" }); load(); } catch (e) { T.fail(e); }
          } }, t("fl.delete")))),
      el("p", { class: "hint" }, t("fl.capacity_hint") + " " + t("fl.sch.hint")),
      el("h3", {}, t("fl.schedule")), out);
  }

  async function schedule(f) {
    const cap = +$("cap_" + f.id).value, hours = $("hrs_" + f.id).value;
    try {
      await api(`/farms/${f.id}`, { method: "PATCH", body: { name: f.name, data: { ...(f.data || {}), capacity_m3_h: cap, hours } } });
      const r = await T.busy("busy.advice", () => api(`/farms/${f.id}/schedule`));
      const rows = r.rows || [];
      T.fill($("sch_" + f.id), rows.some((x) => x.volume_m3 > 0) ? [
        el("div", { class: "md-table" }, el("table", { class: "tbl" },
          el("thead", {}, el("tr", {}, ["plot", "action", "mm", "m3", "time"].map((k) => el("th", {}, t("fl.sch." + k))))),
          el("tbody", {}, rows.map((x) => el("tr", {},
            el("td", {}, el("button", { class: "link", onclick: () => openSeason(x.field_id, "irrigation") }, `${x.plot} · ${T.seasonLabel(x.season)}`)),
            el("td", {}, x.error ? T.msg(x.error) : t("ov.act." + x.action)), el("td", {}, x.gross_mm ? fmt(x.gross_mm, 1) : "—"),
            el("td", {}, x.volume_m3 ? fmt(x.volume_m3, 2) : "—"), el("td", {}, x.start ? `${x.start}–${x.end}` : "—")))))),
        el("p", {}, t("fl.sch.total", { m3: fmt(r.total_m3, 2), h: fmt(r.busy_h, 1) })),
        r.short_h > 0 ? el("p", { class: "err" }, t("fl.sch.over", { h: fmt(r.short_h, 1) })) : null]
        : el("p", { class: "hint" }, t("fl.sch.none")));
    } catch (e) { T.fail(e); }
  }

  /* ---- приватність і копія ---- */
  T.L({
    "fl.copy": ["Чиї це дані", "Whose data this is"],
    "fl.copy.p": ["Ці ділянки бачите лише ви. Облікового запису немає: сервер упізнає цей браузер за cookie, а копія даних лежить тут же, у браузері. Якщо очистити дані сайту, ділянки зникнуть, тому час від часу зберігайте копію у файл. Файлом можна й перенести дані на інший пристрій.",
      "Only you can see these plots. There is no account: the server recognises this browser by a cookie, and a copy of the data is kept in the browser itself. Clearing site data removes the plots, so save a copy to a file from time to time. The file also moves the data to another device."],
    "fl.copy.met": ["Погоду ваш браузер бере в Open-Meteo сам: сервіс бачить вашу IP-адресу й координати ділянки.", "Your browser gets the weather from Open-Meteo directly: the service sees your IP address and the plot coordinates."],
    "fl.copy.save": ["Зберегти копію у файл", "Save a copy to a file"], "fl.copy.load": ["Відновити з файлу", "Restore from a file"],
    "fl.copy.q": ["Копія замінить усе, що зараз є в цьому браузері (ділянок: {n}). Продовжити?", "The copy will replace everything in this browser now (plots: {n}). Continue?"],
    "fl.copy.replace": ["Замінити", "Replace"], "fl.copy.done": ["Відновлено ділянок: {p}, сезонів: {s}, записів журналу: {e}.", "Restored plots: {p}, seasons: {s}, journal entries: {e}."],
    "fl.copy.scans": ["3D-скани й донавчені моделі у файл не входять.", "3D scans and fine-tuned models are not included in the file."],
  });
  async function saveCopy() {
    try { T.download(JSON.stringify(await api("/session/export")), `fieldtwin-${new Date().toISOString().slice(0, 10)}.json`, "application/json"); } catch (e) { T.fail(e); }
  }
  async function loadCopy(input) {
    const f = input.files[0]; input.value = ""; if (!f) return;
    try {
      let copy = null; try { copy = JSON.parse(await f.text()); } catch (_) { throw Object.assign(new Error("backup"), { code: "backup_invalid" }); }
      if (S.tree.length && !(await confirmText(t("fl.copy.load"), t("fl.copy.q", { n: String(S.tree.length) }), "fl.copy.replace"))) return;
      const r = await post("/session/import", copy);
      await T.loadCrops(); await load(); T.say(t("fl.copy.done", { p: String(r.plots), s: String(r.seasons), e: String(r.entries) }), true);
    } catch (e) { T.fail(e); }
  }
  function copyCard() {
    const input = el("input", { type: "file", accept: ".json,application/json", hidden: true, id: "copyFile", onchange: (e) => loadCopy(e.target) });
    return el("section", { class: "fl-card fl-copy" }, el("h2", {}, t("fl.copy")), el("p", {}, t("fl.copy.p")), el("p", { class: "hint" }, t("fl.copy.met") + " " + t("fl.copy.scans")),
      el("div", { class: "btns" }, S.tree.length ? el("button", { onclick: saveCopy }, t("fl.copy.save")) : null, el("button", { onclick: () => input.click() }, t("fl.copy.load")), input));
  }

  function render() {
    const page = $("page");
    const bar = el("div", { class: "fl-bar" },
      el("a", { class: "btn btn-primary", href: "/twin", onclick: () => { try { localStorage.setItem("twin-intent", "plot"); } catch (_) { /* ok */ } } }, t("fl.new_plot")),
      el("button", { onclick: async () => {
        const v = await ask(t("fl.new_farm"), t("fl.farm_name"), ""); if (v == null) return;
        try { await post("/farms", { name: v, data: { capacity_m3_h: 3, hours: "5-10, 18-22" } }); load(); } catch (e) { T.fail(e); }
      } }, t("fl.new_farm")));
    if (!S.tree.length) return T.fill(page, bar, el("section", { class: "fl-card fl-empty" }, el("h2", {}, t("fl.empty")), el("p", { class: "hint" }, t("fl.empty_hint"))), copyCard());
    T.fill(page, bar,
      S.farms.length ? [el("h2", {}, t("fl.farms")), S.farms.map(farmCard)] : null,
      el("h2", {}, t("fl.plots")), el("div", { class: "fl-grid" }, S.tree.map(plotCard)), copyCard());
  }

  function translateShell() {
    document.documentElement.lang = T.lang();
    document.querySelectorAll("[data-t]").forEach((n) => { n.textContent = t(n.dataset.t); });
    document.querySelectorAll("[data-t-title]").forEach((n) => { n.title = t(n.dataset.tTitle); });
    document.querySelectorAll("#langSeg button").forEach((b) => b.classList.toggle("on", b.dataset.lang === T.lang()));
    document.title = "FieldTwin — " + t("fl.title");
  }
  document.querySelectorAll("#langSeg button").forEach((b) => b.addEventListener("click", () => {
    T.useLang(b.dataset.lang); try { localStorage.setItem("agz-lang", b.dataset.lang); } catch (_) { /* ok */ }
    translateShell(); render();
  }));
  $("themeBtn").addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("agz-theme", next); } catch (_) { /* ok */ }
  });
  window.addEventListener("DOMContentLoaded", async () => {
    translateShell();
    try { await T.loadCrops(); await load(); } catch (e) { T.fail(e); }
  });
  // підписи, яких немає на цій сторінці (визначені в main.js / overview.js двійника)
  T.L({
    "plot.kind.field": ["Поле / город", "Field / garden"], "plot.kind.orchard": ["Сад / виноградник", "Orchard / vineyard"],
    "plot.kind.greenhouse": ["Теплиця", "Greenhouse"], "busy.new_season": ["Створюю сезон…", "Creating the season…"],
    "busy.advice": ["Рахую…", "Computing…"],
    "ov.act.irrigate_now": ["Поливати зараз", "Irrigate now"], "ov.act.postpone": ["Відкласти", "Postpone"],
    "ov.act.skip": ["Не поливати", "Do not irrigate"], "ov.act.measure": ["Спершу виміряйте", "Measure first"],
  });
})();
