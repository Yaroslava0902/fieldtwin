/* ML поряд із фізикою на вашому полі: поправка до фізики, пошук аномалій, прогноз урожаю.
   Принцип: рішення про полив приймає фізика (FAO-56 + фільтр Калмана); ML уточнює, пояснює і показує, де фізика й
   ваші дані розходяться. Дані — /api/twin/seasons/{id}/insights (twin/engine/field_ml.py).
   Блоки вбудовуються у вкладки: ML (повний розділ), Полив (коротка картка), Журнал (аномалії), Рослина (урожай). */
"use strict";
(function () {
  const { $, el, t, api, state, fmt } = T;

  T.L({
    "in.title": ["ML на вашому полі — поряд із фізикою", "ML on your field — next to the physics"],
    "in.principle": ["Рішення про полив приймає фізика (водний баланс FAO-56 + фільтр Калмана за вашим датчиком). ML тут уточнює і пояснює: вчиться на розбіжностях фізики з вашими вимірами, шукає підозрілі дані і поєднує модель урожаю з вашими минулими врожаями.",
      "Irrigation decisions follow the physics (FAO-56 water balance + Kalman filter on your sensor). ML here refines and explains: it learns from where physics disagrees with your measurements, flags suspicious data and blends the yield model with your past harvests."],
    "in.corr": ["ML-поправка до фізики", "ML correction to the physics"],
    "in.corr.how": ["Фізика рахує вологу без підтягування до датчика; гребенева регресія вчиться на її похибці за ознаками: модельна волога, дощ, ETo і поливи за 72 год, стадія, глибина датчика. Перевірка — за часом: перші ~70 % показів — навчання, решта — перевірка.",
      "Physics computes moisture without pulling it to the sensor; ridge regression learns its error from features: model moisture, rain, ETo and irrigation over 72 h, growth stage, sensor depth. Checked over time: the first ~70% of readings train, the rest test."],
    "in.corr.few": ["Потрібно щонайменше {need} показів датчика (зараз {n}). Додавайте покази в журнал — поправка ввімкнеться сама.", "At least {need} sensor readings are needed (now {n}). Add readings to the journal — the correction turns on by itself."],
    "in.corr.not_started": ["Сезон ще не почався — поправка з'явиться з першими показами датчика.", "The season has not started — the correction appears with the first sensor readings."],
    "in.corr.ok": ["Поправка вмикається: на перевірці похибка менша на {g} %.", "The correction is on: on the test it cuts the error by {g}%."],
    "in.corr.no_gain": ["Поправка не дала виграшу на перевірці — фізика і так добре збігається з вашими вимірами.", "The correction gave no gain on the test — the physics already matches your measurements well."],
    "in.m.phys": ["похибка фізики без датчика", "physics error without sensor"], "in.m.bias": ["лише сталий зсув", "constant offset only"],
    "in.m.hyb": ["фізика + ML", "physics + ML"], "in.m.n": ["показів: навчання / перевірка", "readings: train / test"],
    "in.now": ["Зараз на глибині {d} см: фізика {p} %, з ML-поправкою {h} ± {s} %.", "Now at {d} cm: physics {p}%, with ML correction {h} ± {s}%."],
    "in.now_off": ["Зараз на глибині {d} см: фізика {p} % (поправка вимкнена).", "Now at {d} cm: physics {p}% (correction off)."],
    "in.imp": ["Що важить для поправки (стандартизовані ваги)", "What drives the correction (standardised weights)"],
    "in.f.theta_phys": ["волога за фізикою", "physics moisture"], "in.f.rain_72h": ["дощ за 72 год", "rain over 72 h"], "in.f.eto_72h": ["ETo за 72 год", "ETo over 72 h"],
    "in.f.irr_72h": ["поливи за 72 год", "irrigation over 72 h"], "in.f.dvs": ["стадія розвитку", "growth stage"], "in.f.depth": ["глибина датчика", "sensor depth"],
    "in.l.phys": ["фізика (без датчика)", "physics (no sensor)"], "in.l.hyb": ["фізика + ML", "physics + ML"], "in.l.train": ["показ: навчання", "reading: train"], "in.l.test": ["показ: перевірка", "reading: test"],
    "in.anom": ["Аномалії в даних", "Data anomalies"], "in.anom.none": ["Підозрілих даних не знайдено.", "No suspicious data found."],
    "in.anom.how": ["Статистика (робастний z за медіаною й MAD) і фізичні межі водного балансу: скільки води могло прийти чи піти між вимірами.", "Statistics (robust z by median and MAD) and water-balance limits: how much water could arrive or leave between measurements."],
    "in.anom.n": ["Знайдено підозрілих місць у даних: {n}", "Suspicious spots in the data: {n}"], "in.anom.go": ["Подробиці — ML →", "Details — ML →"],
    "a.sensor_flat": ["Датчик «застиг»: {n} однакових показів поспіль ({theta} %). Перевірте живлення й контакт із ґрунтом.", "The sensor is “stuck”: {n} identical readings in a row ({theta}%). Check power and soil contact."],
    "a.sensor_jump_no_water": ["Волога зросла на {d} п.п. (≈ {need} мм води), а поливу й дощу записано {water} мм. Можливо, забули записати полив — або збій датчика.", "Moisture rose by {d} pp (≈ {need} mm of water) but only {water} mm of irrigation and rain is recorded. A forgotten irrigation entry — or a sensor glitch."],
    "a.sensor_drop_fast": ["Волога впала на {d} п.п. (≈ {drop} мм) швидше, ніж могло випаруватися (ETo {eto} мм). Можливий витік біля датчика або збій.", "Moisture fell by {d} pp (≈ {drop} mm) faster than it could evaporate (ETo {eto} mm). A leak near the sensor or a glitch."],
    "a.sensor_outlier": ["Показ сильно відрізняється від фізики (z = {z}, різниця {residual} п.п.). Перевірте запис.", "The reading differs strongly from the physics (z = {z}, difference {residual} pp). Check the entry."],
    "a.sensor_drift": ["Датчик повільно «пливе» відносно фізики: {per_week} п.п. на тиждень (разом {total} п.п.). Можливо, потрібне калібрування.", "The sensor slowly drifts against the physics: {per_week} pp per week ({total} pp in total). It may need calibration."],
    "a.irrigation_unusual": ["Незвична норма поливу: {mm} мм (зазвичай ≈ {typical_mm} мм). Помилка вводу (×10?) або витік?", "Unusual irrigation depth: {mm} mm (typically ≈ {typical_mm} mm). A typo (×10?) or a leak?"],
    "a.irrigation_wet_soil": ["Полив {mm} мм на вологий ґрунт: дефіцит був {depletion_mm} мм із {raw_mm} мм допустимого — воду, ймовірно, втрачено в дренаж.", "{mm} mm applied to wet soil: the deficit was {depletion_mm} of {raw_mm} mm allowed — the water was probably lost to drainage."],
    "a.irrigation_wet_soil_many": ["{n} поливів на вологий ґрунт ({first} – {last}), разом {mm} мм: дефіцит щоразу був малий — частина води, ймовірно, пішла в дренаж. Можна поливати рідше.",
      "{n} irrigations on wet soil ({first} – {last}), {mm} mm in total: the deficit was small each time — part of the water probably drained away. You can irrigate less often."],
    "a.sensor_outlier_many": ["{n} показів сильно відрізняються від фізики ({first} – {last}). Перевірте датчик або записи.", "{n} readings differ strongly from the physics ({first} – {last}). Check the sensor or the entries."],
    "a.sensor_jump_no_water_many": ["{n} разів волога зростала без записаного поливу чи дощу ({first} – {last}). Можливо, поливи не записуються.", "{n} times moisture rose without recorded irrigation or rain ({first} – {last}). Irrigation may not be recorded."],
    "a.sensor_drop_fast_many": ["{n} разів волога падала швидше, ніж могло випаруватися ({first} – {last}). Перевірте датчик і можливі витоки.", "{n} times moisture fell faster than it could evaporate ({first} – {last}). Check the sensor and possible leaks."],
    "a.irrigation_unusual_many": ["{n} незвичних норм поливу ({first} – {last}), разом {mm} мм. Перевірте записи.", "{n} unusual irrigation depths ({first} – {last}), {mm} mm in total. Check the entries."],
    "in.sev.warn": ["увага", "warning"], "in.sev.info": ["до відома", "note"],
    "in.yield": ["Прогноз урожаю: фізика + ваші врожаї", "Yield forecast: physics + your harvests"],
    "in.yield.how": ["Нижня межа: звичайний для України догляд за такої кількості води (FAO-33). Верхня: якби врожай обмежували лише вода й погода. Записані врожаї звужують діапазон.", "Lower bound: typical Ukrainian practice with this much water (FAO-33). Upper bound: if only water and weather limited the yield. Recorded yields narrow the range."],
    "in.y.phys": ["фізика (суха маса)", "physics (dry matter)"], "in.y.hyb": ["з поправкою поля", "with field factor"], "in.y.fresh": ["товарний (сирий)", "marketable (fresh)"],
    "in.y.factor": ["поправка поля ×{k} з {n} сезонів", "field factor ×{k} from {n} seasons"], "in.y.no_hist": ["Минулих урожаїв ще немає — поправка поля = 1. Записуйте урожай у журнал (запис «Урожай»).", "No past harvests yet — field factor = 1. Record yields in the journal (“Yield” entry)."],
    "in.y.obs": ["Фактичний урожай цього сезону: {v} т/га ({b}).", "Actual yield this season: {v} t/ha ({b})."], "in.y.basis.fresh": ["сира маса", "fresh"], "in.y.basis.dry": ["суха маса", "dry"],
    "in.y.hist": ["Минулі сезони (факт / модель)", "Past seasons (actual / model)"], "in.y.no_model": ["Модель рослини ще не дала оцінки врожаю.", "The plant model has no yield estimate yet."],
    "in.y.actual": ["факт, т/га", "actual, t/ha"], "in.y.model": ["модель, т/га", "model, t/ha"],
    "in.short": ["ML поряд із фізикою", "ML next to the physics"],
    "in.short.yield": ["Урожай: {v} т/га сухої маси ({lo}–{hi}).", "Yield: {v} t/ha dry matter ({lo}–{hi})."],
  });

  async function get() {
    if (!state.fid) return null;
    if (state.insights && state.insights.field_id === state.fid) return state.insights;
    state.insights = await api(`/seasons/${state.fid}/insights`);
    return state.insights;
  }
  const pc = (x) => fmt(100 * x, 1);
  const pp = (x) => fmt(100 * x, 1);

  /* ------------------------------------------------------------ поправка */
  function corrBlock(c, full) {
    if (!c) return null;
    if (c.status === "not_started") return el("p", { class: "hint" }, t("in.corr.not_started"));
    if (c.status === "few") return el("p", { class: "hint" }, t("in.corr.few", { need: String(c.need), n: String(c.n) }));
    const now = c.now;
    const head = el("p", {}, el("b", {}, t(c.enabled ? "in.corr.ok" : "in.corr.no_gain", { g: fmt(100 * c.gain, 0) })), " ",
      now ? (c.enabled ? t("in.now", { d: fmt(now.depth_cm, 0), p: pc(now.theta_physics), h: pc(now.theta_hybrid), s: pc(now.sigma) }) : t("in.now_off", { d: fmt(now.depth_cm, 0), p: pc(now.theta_physics) })) : "");
    if (!full) return head;
    const id = "inCorrChart";
    const box = el("div", {}, head,
      el("div", { class: "tiles" },
        el("div", { class: "tile" }, el("b", {}, `${pp(c.mae_physics)} п.п.`), el("span", {}, t("in.m.phys"))),
        el("div", { class: "tile" }, el("b", {}, `${pp(c.mae_bias_only)} п.п.`), el("span", {}, t("in.m.bias"))),
        el("div", { class: "tile lead" }, el("b", {}, `${pp(c.mae_hybrid)} п.п.`), el("span", {}, t("in.m.hyb"))),
        el("div", { class: "tile" }, el("b", {}, `${c.n_train} / ${c.n_test}`), el("span", {}, t("in.m.n")))),
      el("div", { class: "chart-box" }, el("canvas", { id })),
      el("h3", {}, t("in.imp")),
      el("div", { class: "imp" }, (c.importance || []).map((x) => {
        const w = Math.min(100, Math.abs(x.weight) / Math.max(...c.importance.map((y) => Math.abs(y.weight)), 1e-9) * 100);
        return el("div", { class: "imp-row" }, el("span", {}, t("in.f." + x.feature)), el("i", { class: x.weight >= 0 ? "pos" : "neg", style: `width:${w}%` }), el("small", {}, fmt(100 * x.weight, 2)));
      })),
      el("p", { class: "hint" }, t("in.corr.how")));
    requestAnimationFrame(() => {
      const s = c.series || {}, css = T.css;
      T.chart(id, { type: "line", data: { labels: s.time.map((x) => x.slice(5, 10)), datasets: [
        { label: t("in.l.phys"), data: s.physics.map((v) => 100 * v), borderColor: css("--muted"), borderDash: [5, 4], pointRadius: 0, borderWidth: 1.6 },
        { label: t("in.l.hyb"), data: s.hybrid.map((v) => 100 * v), borderColor: css("--water"), pointRadius: 0, borderWidth: 2 },
        { label: t("in.l.train"), type: "scatter", data: s.obs.filter((o) => o.train).map((o) => ({ x: o.time.slice(5, 10), y: 100 * o.theta })), backgroundColor: css("--soil"), pointRadius: 4 },
        { label: t("in.l.test"), type: "scatter", data: s.obs.filter((o) => !o.train).map((o) => ({ x: o.time.slice(5, 10), y: 100 * o.theta })), backgroundColor: css("--gold"), pointRadius: 5, pointStyle: "rectRot" }] },
        options: { scales: { y: { title: { display: true, text: "θ, %" } } } } });
    });
    return box;
  }

  /* ------------------------------------------------------------ аномалії */
  function anomalyText(a) {
    const v = {};
    for (const [k, x] of Object.entries(a)) v[k] = typeof x === "number" ? (["d_theta", "theta", "residual", "per_week", "total"].includes(k) ? pp(x) : fmt(x, 1))
      : (k === "first" || k === "last") ? T.dateTime(x).slice(0, 8) : String(x);
    return t("a." + a.code, v);
  }
  function anomBlock(list, limit) {
    if (!list) return null;
    if (!list.length) return el("p", { class: "ok-note" }, t("in.anom.none"));
    return el("ul", { class: "anoms" }, list.slice(0, limit || 50).map((a) => el("li", { class: a.severity },
      el("span", { class: "sev" }, t("in.sev." + a.severity)), el("time", {}, T.dateTime(a.time)), el("span", {}, anomalyText(a)))));
  }

  /* ------------------------------------------------------------ урожай */
  T.L({ "in.y.range": ["ймовірний діапазон", "likely range"], "in.y.dry": ["у сухій масі", "as dry mass"],
    "in.y.gh": ["Оцінка за культурою відкритого ґрунту. Довгоплідні тепличні сорти дають у кілька разів більше, тож для теплиці порівнюйте лише режими між собою.", "Estimated with an open-field crop. Long-season greenhouse varieties yield several times more, so for a greenhouse only compare regimes with each other."] });
  function yieldBlock(y, full) {
    if (!y || y.status !== "ok") return el("p", { class: "hint" }, t("in.y.no_model"));
    const h = y.hybrid;
    const fresh = h.fresh_t_ha != null, v = fresh ? [h.fresh_t_ha, h.fresh_low, h.fresh_high] : [h.dry_t_ha, h.low, h.high];
    const tiles = el("div", { class: "tiles" },
      el("div", { class: "tile lead" }, el("b", {}, `${fmt(v[0], fresh ? 0 : 1)} ${t("unit.tha")}`), el("span", {}, t(fresh ? "in.y.fresh" : "in.y.hyb"))),
      el("div", { class: "tile" }, el("b", {}, `${fmt(v[1], fresh ? 0 : 1)}–${fmt(v[2], fresh ? 0 : 1)} ${t("unit.tha")}`), el("span", {}, t("in.y.range"))),
      fresh ? el("div", { class: "tile" }, el("b", {}, `${fmt(h.dry_t_ha, 1)} ${t("unit.tha")}`), el("span", {}, t("in.y.dry"))) : null,
      y.n_seasons ? el("div", { class: "tile" }, el("b", {}, `×${fmt(y.field_factor, 2)}`), el("span", {}, t("in.y.factor", { k: fmt(y.field_factor, 2), n: String(y.n_seasons) }))) : null);
    if (!full) return tiles;
    return el("div", {}, tiles, T.isGreenhouse() ? el("p", { class: "source demo" }, t("in.y.gh")) : null,
      y.observed ? el("p", { class: "ok-note" }, t("in.y.obs", { v: fmt(y.observed.t_ha, 1), b: t("in.y.basis." + y.observed.basis) })) : null,
      y.history.length ? [el("h3", {}, t("in.y.hist")), el("div", { class: "tbl-wrap" }, el("table", {},
        el("tr", {}, el("th", {}, "#"), el("th", {}, t("season.crop")), el("th", { class: "num" }, t("in.y.actual")), el("th", { class: "num" }, t("in.y.model")), el("th", { class: "num" }, "×")),
        y.history.map((x) => el("tr", {}, el("td", {}, String(x.year)), el("td", {}, T.cropName(x.crop)), el("td", { class: "num" }, fmt(x.observed_t_ha, 1)),
          el("td", { class: "num" }, fmt(x.model_t_ha, 1)), el("td", { class: "num" }, fmt(x.ratio, 2))))))] : el("p", { class: "hint" }, t("in.y.no_hist")),
      el("p", { class: "hint" }, t("in.yield.how")));
  }

  /* ------------------------------------------------------------ вбудовування у вкладки */
  function place(main, id, node, where) {
    const old = main.querySelector("#" + id); if (old) old.remove();
    if (!node) return;
    node.id = id;
    if (where === "top") main.prepend(node); else if (where && where.after) where.after.after(node); else main.append(node);
  }
  const card = (cls, ...kids) => el("section", { class: cls }, ...kids);

  T.onShow("ml", async (main) => {
    const d = await get().catch(() => null); if (!d) return;
    place(main, "inMl", card("full insights",
      el("h2", {}, t("in.title")), el("p", { class: "hb-note" }, t("in.principle")),
      el("div", { class: "in-grid" },
        el("div", {}, el("h3", {}, t("in.corr")), corrBlock(d.correction, true)),
        el("div", {}, el("h3", {}, t("in.anom")), el("p", { class: "hint" }, t("in.anom.how")), anomBlock(d.anomalies)),
        el("div", {}, el("h3", {}, t("in.yield")), yieldBlock(d.yield, true)))), "top");
  });
  T.onShow("irrigation", async (main) => {
    const d = await get().catch(() => null); if (!d) return;
    const n = (d.anomalies || []).length;
    if (!n && !(d.correction && d.correction.enabled)) return place(main, "inIrr", null);
    place(main, "inIrr", card("full insights short",
      el("h3", {}, t("in.short")), corrBlock(d.correction, false),
      n ? el("p", { class: "hb-warn" }, t("in.anom.n", { n: String(n) }), " ", el("button", { class: "link", onclick: () => T.openTab("ml") }, t("in.anom.go"))) : null,
      el("p", { class: "hint" }, t("in.principle"))), { after: $("recPanel") });
  });
  T.onShow("journal", async (main) => {
    const d = await get().catch(() => null); if (!d) return;
    const list = d.anomalies || [];
    place(main, "inJournal", list.length ? card("full insights short", el("h3", {}, t("in.anom.n", { n: String(list.length) })), anomBlock(list, 3),
      el("button", { class: "link", onclick: () => T.openTab("ml") }, t("in.anom.go"))) : null, "top");
  });
  T.onShow("plant", async (main) => {
    const d = await get().catch(() => null); if (!d) return;
    place(main, "inPlant", card("full insights", el("h2", {}, t("in.yield")), yieldBlock(d.yield, true)));
  });
})();
