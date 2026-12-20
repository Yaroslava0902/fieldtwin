/* Сторінка «Фізика + дані» (/ml): результати backend/twin/engine/ml_hybrid.py. Усі числа — зі збереженого розрахунку;
   повзунки читають сітку відповідей тих самих навчених моделей (інтерполяція між вузлами). */
"use strict";
(function () {
  const { $, el, t, fmt } = T;
  const IDS = ["physics", "physics_cal", "data", "feature", "residual", "guided", "fusion"];
  T.L({
    "x.title": ["Фізика + дані", "Physics + data"], "x.lead": ["Скільки води в ґрунті буде завтра? Водний баланс ФАО-56 знає закони, машинне навчання бачить закономірності в даних. Тут видно, що дає кожен підхід і що виходить разом.",
      "How much water will the soil hold tomorrow? The FAO-56 water balance knows the laws, machine learning sees patterns in data. This page shows what each brings and what they do together."],
    "x.by": ["14 точок України, сезони 2016–2025. Навчання 2016–2021, інтервали та пороги 2022, тест 2023–2025 ({n} діб). Похибка — у міліметрах води в метровому шарі: 1 мм = 1 л на м².",
      "14 Ukrainian sites, seasons 2016–2025. Training 2016–2021, intervals and thresholds 2022, test 2023–2025 ({n} days). Errors are in millimetres of water in the top metre: 1 mm = 1 l per m²."],
    "x.m.physics": ["Лише фізика", "Physics only"], "x.m.physics_cal": ["Фізика + калібрування", "Physics + calibration"], "x.m.data": ["Лише дані", "Data only"], "x.m.feature": ["Дані + фізика як ознака", "Data + physics as a feature"],
    "x.m.residual": ["Фізика + ML-поправка", "Physics + ML correction"], "x.m.guided": ["ML з фізичними обмеженнями", "ML with physical constraints"], "x.m.fusion": ["Об'єднана модель", "Combined model"],
    "x.m.now": ["Лише вологість зараз", "Current moisture only"], "x.m.classifier": ["Окремий класифікатор", "Separate classifier"],
    "x.d.physics": ["Водний баланс ФАО-56: дощ мінус випаровування, стік і дренаж.", "The FAO-56 water balance: rain minus evaporation, runoff and drainage."],
    "x.d.physics_cal": ["Дані виправляють лише два числа для кожної точки: масштаб і зсув.", "Data corrects just two numbers per site: scale and offset."],
    "x.d.data": ["Градієнтний бустинг бачить стан ґрунту й погоду, але не знає жодного закону.", "Gradient boosting sees the soil state and weather but knows no laws."],
    "x.d.feature": ["Той самий бустинг отримує прогноз фізики як ще одну ознаку.", "The same boosting gets the physics forecast as one more feature."],
    "x.d.residual": ["Основа — фізика, а бустинг вчиться лише на її помилках.", "Physics is the base; boosting learns only its errors."],
    "x.d.guided": ["У модель вбудовано закони: дощ не сушить, спека не зволожує, води не прибуде більше, ніж випало.", "Laws are built in: rain never dries, heat never wets, and no more water arrives than fell."],
    "x.d.fusion": ["У звичайні дні — ML з обмеженнями, у сильний дощ плавно переходить до фізики з поправкою.", "Constrained ML on ordinary days, shifting smoothly to corrected physics in heavy rain."],
    "x.play": ["Покрутіть день самі", "Try a day yourself"], "x.play.p": ["Типова липнева доба, ґрунт Вінниччини. Змініть погоду й подивіться, що прогнозує кожна модель. Найцікавіше — сильний дощ.", "A typical July day on Vinnytsia soil. Change the weather and see what each model predicts. Heavy rain is the interesting part."],
    "x.rain": ["Дощ за добу, мм", "Rain per day, mm"], "x.eto": ["Випаровування ETo, мм", "Evaporation ETo, mm"], "x.wet": ["Вологість ґрунту зараз, %", "Soil moisture now, %"], "x.wet.p": ["0% — найсухіше за всі сезони, 100% — найвологіше", "0% is the driest in all seasons, 100% the wettest"],
    "x.play.y": ["зміна запасу води за добу, мм", "change of soil water in a day, mm"], "x.play.gap": ["Випало {p} мм. Чисте ML каже «{a}», об'єднана модель — «{b}». Дерева рішень не вміють виходити за межі дощів, які бачили часто, а водний баланс уміє.",
      "{p} mm of rain fell. Data-only ML says “{a}”, the combined model says “{b}”. Decision trees cannot go beyond the rain they saw often; the water balance can."], "x.play.same": ["За такої погоди моделі здебільшого згодні.", "In this weather the models mostly agree."],
    "x.why": ["Чому об'єднана модель так каже", "Why the combined model says so"], "x.why.base": ["Точка відліку: липнева доба без дощу, ETo 4 мм, вологість 50%", "Starting point: a July day with no rain, ETo 4 mm, moisture 50%"], "x.why.sum": ["Прогноз", "Forecast"],
    "x.g.rain": ["Дощ", "Rain"], "x.g.heat": ["Спека й вітер", "Heat and wind"], "x.g.soil": ["Вологість ґрунту", "Soil moisture"], "x.g.past": ["Погода попередніх днів", "Weather of past days"], "x.g.place": ["Місце і пора року", "Place and season"],
    "x.ex": ["Що вплинуло на прогноз", "What drove the forecast"], "x.ex.p": ["Шість справжніх діб із тесту. Відлік іде від середнього прогнозу для {n} випадкових діб навчання ({b} мм), кожен чинник додає або віднімає воду, а разом вони точно дають прогноз.",
      "Six real days from the test. We start from the average forecast for {n} random training days ({b} mm); each factor adds or removes water, and together they give exactly the forecast."],
    "x.ex.storm": ["Злива", "Storm"], "x.ex.hot": ["Спека, ґрунт вологий", "Heat, moist soil"], "x.ex.hot_dry": ["Спека, ґрунт сухий", "Heat, dry soil"], "x.ex.rain": ["Дощ на сухий ґрунт", "Rain on dry soil"], "x.ex.cool": ["Прохолодна доба", "Cool day"], "x.ex.miss": ["Найбільший промах", "Largest miss"],
    "x.ex.day": ["{s}, {d}. Дощ {r} мм, ETo {e} мм, вологість {w}%.", "{s}, {d}. Rain {r} mm, ETo {e} mm, moisture {w}%."], "x.ex.truth": ["Насправді", "Actual"], "x.ex.y": ["внесок у прогноз, мм", "contribution to the forecast, mm"],
    "x.ex.t.storm": ["Тут працює фізика. Обидві моделі бачать, що головне — дощ, але «лише дані» зараховує йому приблизно половину води, бо таких злив у навчанні майже не було.", "Physics is at work here. Both models see that rain matters most, but data-only credits it with about half the water, because training had almost no such storms."],
    "x.ex.t.hot": ["Воду забирає спека. Внесок дощу від'ємний, бо його не було, а у середню добу трохи падає.", "Heat takes the water. Rain's contribution is negative because there was none, while an average day has a little."],
    "x.ex.t.hot_dry": ["Спека ще сильніша, але сухий ґрунт віддає воду неохоче, тому вологість стримує втрату. Саме це каже й фізика ФАО-56.", "The heat is even stronger, but dry soil gives up water reluctantly, so moisture holds the loss back. FAO-56 physics says the same."],
    "x.ex.t.rain": ["Майже весь прогноз пояснює дощ. Тут «лише дані» ближче до правди: перехід до фізики не завжди виграє.", "Rain explains almost the whole forecast. Here data-only is closer to the truth: switching to physics does not always win."],
    "x.ex.t.cool": ["Дощу не було, але й випаровування майже нульове. Два внески гасять один одного, і запас води не змінюється.", "There was no rain, but almost no evaporation either. The two cancel out and the soil water stays the same."],
    "x.ex.t.miss": ["У даних води прибуло більше, ніж випало. Схоже, дощ і вологість у реаналізі тут не узгоджені, тому помилилися обидві моделі.", "In the data more water arrived than fell. Rain and moisture in the reanalysis seem inconsistent here, so both models missed."],
    "x.ex.mean": ["Що важить найбільше загалом", "What matters most overall"], "x.ex.mean.p": ["Середня сила впливу на прогноз об'єднаної моделі на {n} випадкових добах тесту. У дощову добу майже все вирішує дощ. У суху помітні також спека й вологість ґрунту.", "Average strength of influence on the combined model's forecast over {n} random test days. On a wet day rain decides almost everything. On a dry day heat and soil moisture matter too."],
    "x.ex.dry": ["без дощу (до 1 мм)", "no rain (up to 1 mm)"], "x.ex.wet": ["дощ понад 5 мм", "rain over 5 mm"], "x.ex.abs": ["середній вплив, мм", "average influence, mm"],
    "x.ex.how": ["Як це пораховано", "How it is calculated"], "x.ex.how.p": ["Внески Шеплі. Ознаки зібрано в п'ять груп, перебрано всі 32 комбінації «група з цього дня чи зі звичайного» й усереднено, скільки додає кожна. Прогноз фізики не рахується окремим чинником: його щоразу складено заново з дощу, випаровування та втрат. Внесок показує, що вплинуло на модель, а не доводить причину в природі.",
      "Shapley values. Features are grouped into five, all 32 combinations of “group from this day or from a usual one” are tried, and what each adds is averaged. The physics forecast is not a separate factor: it is rebuilt each time from rain, evaporation and losses. A contribution shows what moved the model; it does not prove a cause in nature."],
    "x.ladder": ["Сім способів поєднати фізику й дані", "Seven ways to combine physics and data"], "x.mae": ["похибка на тесті, мм", "test error, mm"],
    "x.test": ["Хто точніший і де", "Who is more accurate, and where"], "x.h1": ["на добу", "1 day"], "x.h2": ["на дві доби", "2 days"],
    "x.t.temporal": ["Майбутні роки", "Future years"], "x.t.new_sites": ["Нові поля", "New fields"], "x.t.south": ["Інший клімат", "Another climate"], "x.t.storms": ["Небачені зливи", "Unseen storms"], "x.t.fcst": ["Прогноз погоди", "Weather forecast"],
    "x.e.temporal": ["Навчання 2016–2021, перевірка 2023–2025. Даних багато, погода звична, тому перевага фізики невелика, але стабільна: «об'єднана» точніша за «лише дані» на {d} мм, 95% інтервал {lo}…{hi}.",
      "Trained on 2016–2021, tested on 2023–2025. Plenty of data and familiar weather, so the gain from physics is small but stable: the combined model is {d} mm better than data-only, 95% interval {lo}…{hi}."],
    "x.e.new_sites": ["Кожну точку по черзі прибрано з навчання, як нове поле без історії. Решта тринадцять точок дають досить даних, тому всі варіанти з ML майже рівні.", "Each site in turn is left out of training, like a new field without history. The other sites give enough data, so all ML variants are nearly equal."],
    "x.e.south": ["Навчання без Херсона, Миколаєва, Одеси й Запоріжжя, перевірка лише на них.", "Trained without Kherson, Mykolaiv, Odesa and Zaporizhzhia, tested only on them."],
    "x.e.storms": ["З навчання прибрано всі доби з дощем понад 15 мм, перевірка — лише на таких ({n} діб). Тут фізика вирішує: «лише дані» помиляється на {a} мм, «об'єднана» — на {b} мм. Різниця {d} мм, 95% інтервал {lo}…{hi}.",
      "All days with more than 15 mm of rain are removed from training and only such days are tested ({n} days). Here physics decides: data-only is off by {a} mm, the combined model by {b} mm. Difference {d} mm, 95% interval {lo}…{hi}."],
    "x.e.fcst": ["Замість фактичної погоди — архівний прогноз, як у справжній роботі (2024–2025). Похибка всіх моделей помітно більша: головна невизначеність — у самому прогнозі дощу. Тут «об'єднана» не краща за «лише дані».", "An archived forecast replaces the actual weather, as in real use (2024–2025). Every model gets noticeably worse: the main uncertainty is the rain forecast itself. Here the combined model is no better than data-only."],
    "x.small": ["Скільки даних треба", "How much data is needed"], "x.small.p": ["Нове поле має один-два сезони вимірів, а не чотирнадцять точок за шість років. Беремо випадкові сезони й навчаємося лише на них, {r} повторів. З одним сезоном «об'єднана» точніша за «лише дані» у {w} випадках із {r}.",
      "A new field has one or two measured seasons, not fourteen sites over six years. We draw random seasons and train only on them, {r} repeats. With one season the combined model beats data-only in {w} of {r} cases."], "x.small.x": ["сезонів у навчанні", "seasons in training"],
    "x.law": ["Чи поводиться модель як ґрунт", "Does the model behave like soil"], "x.law.p": ["До кожної доби тесту додаємо дощ або спеку й дивимось, чи відповідь фізично можлива. Частка діб із порушенням, %.", "We add rain or heat to every test day and check whether the answer is physically possible. Share of days with a violation, %."],
    "x.law.rain": ["Більше дощу — сухіше", "More rain, drier"], "x.law.heat": ["Більше спеки — вологіше", "More heat, wetter"], "x.law.mass": ["Води більше, ніж випало", "More water than fell"],
    "x.law.n": ["У самих даних ERA5-Land води прибуває більше, ніж випало, у {v}% діб: є ще підтік знизу й роса. «ML з обмеженнями» не порушує жодного закону. В «об'єднаній» лишаються поодинокі випадки там, де вона переходить від однієї моделі до другої.", "In ERA5-Land itself more water arrives than fell on {v}% of days: there is also capillary rise and dew. “ML with constraints” breaks no law. The combined model keeps rare cases where it shifts from one model to the other."],
    "x.cls": ["Чи стане ґрунт сухим", "Will the soil turn dry"], "x.cls.p": ["Класифікація для рішення про полив. Беремо доби, коли до межі «сухо» (35% вологості) лишилося небагато, і питаємо, чи перейде її ґрунт. {n} діб, з них {e} справді стали сухими. Поріг рішення підібрано на 2022 році. У цій задачі навіть сама фізика майже не поступається складним моделям.",
      "Classification for the irrigation decision. We take days when the soil is close to the dry limit (35% moisture) and ask whether it will cross it. {n} days, {e} of which did. The decision threshold was chosen on 2022. In this task physics alone is almost as good as the complex models."],
    "x.cls.ideal": ["фактична погода", "actual weather"], "x.cls.fcst": ["прогноз погоди", "forecast weather"], "x.cls.miss": ["пропущено", "missed"], "x.cls.false": ["хибна тривога", "false alarm"], "x.cls.hit": ["вгадано «сухо»", "caught dry"], "x.cls.ok": ["вгадано «не сухо»", "caught not dry"],
    "x.cls.was": ["стало сухо", "turned dry"], "x.cls.not": ["не стало", "did not"], "x.cls.said": ["модель: сухо", "model: dry"], "x.cls.saidno": ["модель: ні", "model: no"], "x.roc.x": ["хибні тривоги", "false alarms"], "x.roc.y": ["знайдено сухих діб", "dry days found"], "x.c.model": ["Модель", "Model"],
    "x.int": ["Наскільки вірити прогнозу", "How far to trust the forecast"], "x.int.p": ["Конформні інтервали: ширину взято з похибок 2022 року окремо для сухих і дощових діб, тому припущень про форму похибки немає. Обіцяли 90%, на тесті справдилося {c}%.", "Conformal intervals: the width comes from 2022 errors, separately for dry and rainy days, so no error shape is assumed. 90% was promised; {c}% held on the test."],
    "x.int.dry": ["без дощу (до 1 мм)", "no rain (up to 1 mm)"], "x.int.light": ["невеликий дощ (1–5 мм)", "light rain (1–5 mm)"], "x.int.wet": ["дощ понад 5 мм", "rain over 5 mm"], "x.int.in": ["потрапило в інтервал", "inside the interval"],
    "x.err": ["Де модель помиляється", "Where the model is wrong"], "x.err.p": ["Доби з дощем понад 5 мм — лише {a}% тесту, але на них припадає {b}% усієї похибки об'єднаної моделі.", "Days with more than 5 mm of rain are only {a}% of the test but hold {b}% of the combined model's total error."],
    "x.by.rain": ["Дощ, мм", "Rain, mm"], "x.by.state": ["Вологість, %", "Moisture, %"], "x.by.month": ["Місяць", "Month"], "x.by.site": ["Точка", "Site"], "x.worst": ["Найбільші промахи", "Largest misses"], "x.w.date": ["Дата", "Date"], "x.w.rain": ["Дощ", "Rain"], "x.w.truth": ["Насправді", "Actual"],
    "x.tune": ["Як підбирали параметри", "How parameters were tuned"], "x.tune.p": ["Вісім наборів для кожної моделі. Навчання завжди на роках до перевірного: до 2019, до 2020, до 2021. Тест 2023–2025 у підборі не брав участі. Межу дощу для переходу до фізики підібрано так само: {r} мм.",
      "Eight settings per model. Training always uses years before the validation year: before 2019, 2020 and 2021. The 2023–2025 test took no part. The rain level at which physics takes over was tuned the same way: {r} mm."], "x.tune.it": ["дерев", "trees"], "x.tune.lv": ["листків", "leaves"], "x.tune.loss": ["функція втрат", "loss"], "x.tune.mae": ["похибка, мм", "error, mm"],
    "x.lim": ["Межі роботи", "Limits"], "x.lim.1": ["«Правда» тут — реаналіз ERA5-Land, а не датчики в полі. Він гладший за справжній ґрунт, тож на полі похибка буде більшою.", "The “truth” is ERA5-Land reanalysis, not field sensors. It is smoother than real soil, so field errors will be larger."],
    "x.lim.2": ["Зливи понад 15 мм рідкісні: {n} діб тесту. Ідею перемикання на фізику ми побачили саме на тесті, тому її варто підтвердити на нових роках; саму межу дощу підібрано лише на роках навчання.", "Storms over 15 mm are rare: {n} test days. The idea of switching to physics came from looking at the test, so it should be confirmed on new years; the rain level itself was tuned on training years only."],
    "x.lim.3": ["Перевірка «більше дощу, більше спеки» використовує спрощену відповідь фізики, а не повний перезапуск балансу.", "The “more rain, more heat” check uses a simplified physics response, not a full rerun of the balance."],
    "x.lim.4": ["Дані й водний баланс — з проєкту HydroBrain. Порівняння способів поєднання, обмеження, класифікація та інтервали — робота FieldTwin.", "The data and the water balance come from the HydroBrain project. The comparison of combinations, the constraints, classification and intervals are FieldTwin work."],
    "x.more": ["П'ять родин моделей (сусіди, регресія, ліс, бустинг, нейромережа)", "Five model families (neighbours, regression, forest, boosting, neural network)"],
  });
  let R = null, S = { h: "1", test: "temporal", by: "rain", day: "storm", cls: "classify_fcst", m: "fusion", rain: 40, eto: 4, wet: 30 };
  const name = (k) => t("x.m." + k), tone = (k) => T.css({ physics: "--soil", physics_cal: "--soil", data: "--muted", fusion: "--ok", now: "--void", classifier: "--gold" }[k] || "--water");
  const H = () => R.horizons[S.h], n1 = (v) => fmt(v, 2), sign = (v) => (v > 0.05 ? "+" : "") + fmt(v, 1);
  const seg = (key, opts, redraw) => el("div", { class: "seg seg-sm x-seg", role: "group" }, opts.map(([v, label]) => el("button", { type: "button", class: S[key] === v ? "on" : "", "aria-pressed": String(S[key] === v), onclick: () => { S[key] = v; redraw(); } }, label)));
  const canvas = (id, label, tall) => el("div", { class: "chart-box" + (tall ? " tall" : "") }, el("canvas", { id, role: "img", "aria-label": label }));
  const tbl = (head, rows) => el("div", { class: "tbl-wrap" }, el("table", { class: "tbl x-tbl" }, el("thead", {}, el("tr", {}, head.map((x, i) => el("th", { class: i ? "num" : "" }, x)))), el("tbody", {}, rows.map((r) => el("tr", { class: r.cls || "" }, r.map((x, i) => el("td", { class: i ? "num" : "" }, x)))))));
  const legend = { position: "bottom", labels: { boxWidth: 14 } };

  /* ---- повзунки: трилінійна інтерполяція сітки ---- */
  function at(k, rain, eto, wet) {
    const P = R.play, pos = (a, v) => { let i = 0; while (i < a.length - 2 && v > a[i + 1]) i++; return [i, Math.min(1, Math.max(0, (v - a[i]) / (a[i + 1] - a[i])))]; };
    const [a, x] = pos(P.wet, wet / 100), [b, y] = pos(P.eto, eto), [c, z] = pos(P.rain, rain), g = (i, j, q) => P.pred[k][(i * P.eto.length + j) * P.rain.length + q];
    let s = 0; for (const [i, u] of [[a, 1 - x], [a + 1, x]]) for (const [j, v] of [[b, 1 - y], [b + 1, y]]) for (const [q, w] of [[c, 1 - z], [c + 1, z]]) s += u * v * w * g(i, j, q);
    return s;
  }
  /* внески трьох повзунків за Шеплі відносно звичайної доби: ті самі 8 комбінацій, лише на сітці відповідей */
  const REF = { rain: 0, eto: 4, wet: 50 }, KNOBS = ["rain", "eto", "wet"];
  function knobs(k) {
    const f = (bits) => at(k, ...KNOBS.map((n, i) => ((bits >> i) & 1 ? S[n] : REF[n]))), W = [1 / 3, 1 / 6, 1 / 3], size = (b) => (b & 1) + ((b >> 1) & 1) + ((b >> 2) & 1);
    return { base: f(0), pred: f(7), phi: KNOBS.map((_, i) => { let s = 0; for (let b = 0; b < 8; b++) if (!((b >> i) & 1)) s += W[size(b)] * (f(b | (1 << i)) - f(b)); return s; }) };
  }
  function why() {
    const q = knobs("fusion"), top = Math.max(1, ...q.phi.map(Math.abs)), row = (label, v, cls, bar = true) => el("li", { class: cls }, el("span", {}, label), bar ? el("i", {}, el("u", { class: v < 0 ? "neg" : "pos", style: `width:${(50 * Math.abs(v)) / top}%` })) : el("i", { class: "none" }), el("b", {}, `${sign(v)} ${t("unit.mm")}`));
    T.fill($("xWhy"), el("h3", {}, t("x.why")), el("ul", { class: "x-why" }, row(t("x.why.base"), q.base, "base", false), KNOBS.map((n, i) => row(t("x." + n).split(",")[0], q.phi[i], "")), row(t("x.why.sum"), q.pred, "sum", false)));
  }
  const SHOWN = ["physics_cal", "data", "residual", "fusion"];
  const cursor = { id: "xCur", afterDraw(ch) { const x = ch.scales.x, c = ch.ctx; if (ch.$at == null) return; const p = x.getPixelForValue(ch.$at); c.save(); c.strokeStyle = T.css("--text"); c.globalAlpha = 0.5; c.beginPath(); c.moveTo(p, ch.chartArea.top); c.lineTo(p, ch.chartArea.bottom); c.stroke(); c.restore(); } };
  function play() {
    const xs = Array.from({ length: 51 }, (_, i) => i), old = T.state.charts.xPlay, data = (k) => xs.map((x) => ({ x, y: at(k, x, S.eto, S.wet) }));
    T.fill($("xVals"), SHOWN.map((k) => T.kpi(`${sign(at(k, S.rain, S.eto, S.wet))} ${t("unit.mm")}`, name(k))));
    const a = at("data", S.rain, S.eto, S.wet), b = at("fusion", S.rain, S.eto, S.wet);
    $("xSay").textContent = S.rain >= 10 && Math.abs(a - b) > 2 ? t("x.play.gap", { p: fmt(S.rain, 0), a: `${sign(a)} ${t("unit.mm")}`, b: `${sign(b)} ${t("unit.mm")}` }) : t("x.play.same");
    why();
    if (old && old.canvas === $("xPlay") && old.$tone === T.css("--text")) { SHOWN.forEach((k, i) => { old.data.datasets[i].data = data(k); }); old.$at = S.rain; old.update("none"); return; }
    const ch = T.chart("xPlay", { type: "line", plugins: [cursor], data: { datasets: SHOWN.map((k) => ({ label: name(k), data: data(k), borderColor: tone(k), backgroundColor: tone(k), borderWidth: k === "fusion" ? 3.2 : 2, borderDash: k === "physics_cal" ? [6, 4] : [], pointRadius: 0 })) },
      options: { plugins: { legend }, scales: { x: { type: "linear", min: 0, max: 50, title: { display: true, text: t("x.rain") } }, y: { title: { display: true, text: t("x.play.y") } } } } });
    ch.$at = S.rain; ch.$tone = T.css("--text"); ch.draw();
  }
  function test() {
    const o = H(), k = S.test, v = (m) => (k === "fcst" ? o.forecast[m].fcst : o[k][m].mae), d = k === "storms" ? o.storms_diff : o.diff["data-fusion"];
    T.fill($("xTest"), el("div", { class: "x-bar" }, seg("test", ["temporal", "new_sites", "south", "storms", "fcst"].map((x) => [x, t("x.t." + x)]), test), seg("h", [["1", t("x.h1")], ["2", t("x.h2")]], () => { test(); cls(); })), canvas("xBars", t("x.test"), true),
      el("p", {}, t("x.e." + k, { d: fmt(d.diff, 2), lo: fmt(d.lo, 2), hi: fmt(d.hi, 2), n: String(o.storms.data.n), a: n1(o.storms.data.mae), b: n1(o.storms.fusion.mae) })));
    const sets = [{ label: t("x.mae"), data: IDS.map(v), backgroundColor: IDS.map(tone) }];
    if (k === "fcst") { sets[0].label = t("x.cls.fcst"); sets.unshift({ label: t("x.cls.ideal"), data: IDS.map((m) => o.forecast[m].ideal), backgroundColor: IDS.map((m) => tone(m) + "66") }); }
    T.chart("xBars", { type: "bar", data: { labels: IDS.map(name), datasets: sets }, options: { indexAxis: "y", interaction: { mode: "nearest", axis: "y" }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${n1(c.parsed.x)}` } } }, scales: { x: { min: 0, title: { display: true, text: t("x.mae") } }, y: { grid: { display: false } } } } });
  }
  const G5 = ["rain", "heat", "soil", "past", "place"];
  function day() {
    const E = R.explain, d = E.days.find((x) => x.key === S.day), m = d.models, mmv = (v) => `${sign(v)} ${t("unit.mm")}`;
    T.fill($("xDay"), el("p", {}, t("x.ex.p", { n: String(E.n_back), b: fmt(m.fusion.base, 1) })), seg("day", E.days.map((x) => [x.key, t("x.ex." + x.key)]), day),
      el("p", { class: "x-dayline" }, el("b", {}, t("x.ex.day", { s: t("site." + d.site), d: `${T.dateFull(d.date)} ${d.date.slice(0, 4)}`, r: fmt(d.rain, 0), e: fmt(d.eto, 1), w: fmt(d.wet, 0) }))),
      el("div", { class: "x-two" }, canvas("xDayC", t("x.ex")), el("div", {}, el("div", { class: "kpis" }, T.kpi(mmv(d.truth), t("x.ex.truth")), T.kpi(mmv(m.fusion.pred), name("fusion")), T.kpi(mmv(m.data.pred), name("data")), T.kpi(mmv(d.physics), name("physics_cal"))), el("p", {}, t("x.ex.t." + d.key)))));
    T.chart("xDayC", { type: "bar", data: { labels: G5.map((g) => t("x.g." + g)), datasets: ["data", "fusion"].map((k) => ({ label: name(k), data: G5.map((g) => m[k].phi[g]), backgroundColor: tone(k) })) },
      options: { indexAxis: "y", interaction: { mode: "nearest", axis: "y" }, plugins: { legend, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${mmv(c.parsed.x)}` } } }, scales: { x: { title: { display: true, text: t("x.ex.y") } }, y: { grid: { display: false } } } } });
  }
  function overall() {
    const E = R.explain, q = E.mean.fusion;
    T.chart("xMean", { type: "bar", data: { labels: G5.map((g) => t("x.g." + g)), datasets: [["dry", "--gold"], ["wet", "--water"]].map(([k, c]) => ({ label: t("x.ex." + k), data: G5.map((g) => q[k][g]), backgroundColor: T.css(c) })) },
      options: { indexAxis: "y", interaction: { mode: "nearest", axis: "y" }, plugins: { legend, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${n1(c.parsed.x)} ${t("unit.mm")}` } } }, scales: { x: { min: 0, title: { display: true, text: t("x.ex.abs") } }, y: { grid: { display: false } } } } });
  }
  function cls() {
    const c = H()[S.cls], ids = Object.keys(c.models), m = c.models[S.m], x = Array.from({ length: 41 }, (_, i) => i / 40);
    T.fill($("xCls"), el("p", {}, t("x.cls.p", { n: String(c.n), e: String(c.events) })), el("div", { class: "x-bar" }, seg("cls", [["classify_fcst", t("x.cls.fcst")], ["classify", t("x.cls.ideal")]], cls), seg("h", [["1", t("x.h1")], ["2", t("x.h2")]], () => { test(); cls(); }),
      T.select("xM", ids.map((k) => [k, name(k)]), S.m)),
      el("div", { class: "x-two" }, el("div", {}, el("table", { class: "x-conf" }, el("tr", {}, el("th", {}), el("th", {}, t("x.cls.said")), el("th", {}, t("x.cls.saidno"))),
        el("tr", {}, el("th", {}, t("x.cls.was")), el("td", { class: "good" }, el("b", {}, String(m.tp)), t("x.cls.hit")), el("td", { class: "bad" }, el("b", {}, String(m.fn)), t("x.cls.miss"))),
        el("tr", {}, el("th", {}, t("x.cls.not")), el("td", { class: "bad" }, el("b", {}, String(m.fp)), t("x.cls.false")), el("td", { class: "good" }, el("b", {}, String(m.tn)), t("x.cls.ok"))))), canvas("xRoc", "ROC")),
      tbl([t("x.c.model"), "ROC AUC", "PR AUC", "F1", "Precision", "Recall"], ids.map((k) => { const q = c.models[k], r = [name(k), n3(q.auc), n3(q.ap), n3(q.f1), n3(q.precision), n3(q.recall)]; r.cls = k === S.m ? "diff" : ""; return r; })));
    $("xM").setAttribute("aria-label", t("x.c.model")); $("xM").addEventListener("change", (e) => { S.m = e.target.value; cls(); });
    const show = [...new Set(["now", "physics", "data", S.m])];
    T.chart("xRoc", { type: "line", data: { datasets: show.map((k) => ({ label: name(k), data: c.models[k].roc.map((y, i) => ({ x: x[i], y })), borderColor: tone(k), backgroundColor: tone(k), borderWidth: k === S.m ? 3 : 1.6, pointRadius: 0 })) },
      options: { plugins: { legend }, scales: { x: { type: "linear", min: 0, max: 0.3, title: { display: true, text: t("x.roc.x") } }, y: { min: 0.4, max: 1, title: { display: true, text: t("x.roc.y") } } } } });
  }
  const n3 = (v) => fmt(v, 3);
  function errs() {
    const E = R.horizons["1"].errors, rows = [...E[S.by]].sort((a, b) => (S.by === "site" ? b.fusion - a.fusion : parseFloat(a.key) - parseFloat(b.key))), lab = (k) => (S.by === "site" ? t("site." + k) : S.by === "month" ? new Date(2025, k - 1, 15).toLocaleString(T.locale(), { month: "short" }) : k);
    T.fill($("xErr"), el("p", {}, t("x.err.p", { a: fmt(E.share_wet_days, 0), b: fmt(E.share_wet_error, 0) })), seg("by", ["rain", "state", "month", "site"].map((k) => [k, t("x.by." + k)]), errs), canvas("xErrC", t("x.err")),
      el("h3", {}, t("x.worst")), tbl([t("x.by.site"), t("x.w.date"), t("x.w.rain"), t("x.w.truth"), name("physics_cal"), name("data"), name("fusion")], E.worst.map((w) => [t("site." + w.site), T.date(w.date) + " " + w.date.slice(0, 4), fmt(w.rain, 0), sign(w.truth), sign(w.physics_cal), sign(w.data), sign(w.fusion)])));
    T.chart("xErrC", { type: "bar", data: { labels: rows.map((r) => lab(r.key)), datasets: ["physics_cal", "data", "fusion"].map((k) => ({ label: name(k), data: rows.map((r) => r[k]), backgroundColor: tone(k) })) }, options: { plugins: { legend }, scales: { x: { grid: { display: false } }, y: { min: 0, title: { display: true, text: t("x.mae") } } } } });
  }
  function render() {
    document.documentElement.lang = T.lang(); document.title = t("x.title") + " — FieldTwin";
    document.querySelectorAll("[data-t]").forEach((n) => { n.textContent = t(n.dataset.t); });
    document.querySelectorAll("[data-t-title]").forEach((n) => { n.title = t(n.dataset.tTitle); });
    document.querySelectorAll("#langSeg button").forEach((b) => b.classList.toggle("on", b.dataset.lang === T.lang()));
    if (!R) return;
    const o = R.horizons["1"], sm = o.small, I = o.intervals, C = o.consistency, sec = (id, title, ...kids) => el("section", { id }, el("h2", {}, t(title)), kids);
    const sl = (k, range) => T.gh.slider("x_" + k, t("x." + k), range, S[k], (v) => { S[k] = v; play(); }).node;
    T.fill($("xMain"),
      el("section", { class: "full x-play gh-form" }, el("h2", {}, t("x.play")), el("p", {}, t("x.play.p")), el("div", { class: "x-two" }, el("div", {}, sl("rain", [0, 50, 1]), sl("eto", [1, 7, 0.5]), sl("wet", [10, 90, 5]), el("p", { class: "hint" }, t("x.wet.p"))), canvas("xPlay", t("x.play"))), el("div", { class: "kpis", id: "xVals" }), el("p", { id: "xSay", class: "x-say", "aria-live": "polite" }), el("div", { id: "xWhy" })),
      R.explain ? el("section", { class: "full" }, el("h2", {}, t("x.ex")), el("div", { id: "xDay" }), el("h3", {}, t("x.ex.mean")), el("p", {}, t("x.ex.mean.p", { n: String(R.explain.n_days) })), canvas("xMean", t("x.ex.mean")), el("details", { class: "more" }, el("summary", {}, t("x.ex.how")), el("p", {}, t("x.ex.how.p")))) : null,
      el("section", { class: "full" }, el("h2", {}, t("x.ladder")), el("p", { class: "hint" }, t("x.by", { n: fmt(o.n.test, 0) })), el("div", { class: "x-ladder" }, IDS.map((k) => el("article", { class: k, style: `--tone:${tone(k)}` }, el("b", {}, name(k)), el("p", {}, t("x.d." + k)), el("span", {}, el("strong", {}, n1(o.temporal[k].mae)), " " + t("x.mae")))))),
      el("section", { class: "full" }, el("h2", {}, t("x.test")), el("div", { id: "xTest" })),
      sec("", "x.small", el("p", {}, t("x.small.p", { r: String(sm.repeats), w: String(sm.wins["1"]) })), canvas("xSmall", t("x.small"))),
      sec("", "x.law", el("p", {}, t("x.law.p")), tbl([t("x.c.model"), t("x.law.rain"), t("x.law.heat"), t("x.law.mass")], IDS.map((k) => { const r = [name(k), fmt(C[k].rain_dries, 1), fmt(C[k].heat_wets, 1), fmt(C[k].from_nowhere, 1)]; r.cls = k === "fusion" ? "diff" : ""; return r; })), el("p", { class: "hint" }, t("x.law.n", { v: fmt(C.truth.from_nowhere, 1) }))),
      el("section", { class: "full" }, el("h2", {}, t("x.cls")), el("div", { id: "xCls" })),
      sec("", "x.int", el("p", {}, t("x.int.p", { c: fmt(I.coverage, 0) })), el("div", { class: "kpis" }, ["dry", "light", "wet"].map((k) => el("div", { class: "kpi" }, el("b", {}, `± ${fmt(I.bins[k].half_mm, 1)} ${t("unit.mm")}`), el("span", {}, t("x.int." + k)), el("small", {}, `${fmt(I.bins[k].coverage, 0)}% ${t("x.int.in")}`))))),
      sec("", "x.lim", el("ul", { class: "x-lim" }, [1, 2, 3, 4].map((i) => el("li", {}, t("x.lim." + i, { n: String(o.storms.data.n) }))))),
      el("section", { class: "full" }, el("h2", {}, t("x.err")), el("div", { id: "xErr" })),
      el("section", { class: "full" }, el("details", {}, el("summary", {}, t("x.tune")), el("p", {}, t("x.tune.p", { r: String(o.best.ramp) })), ["data", "feature", "residual", "guided"].map((k) => [el("h3", {}, name(k)), tbl([t("x.tune.it"), t("x.tune.lv"), t("x.tune.loss"), t("x.tune.mae"), "2019", "2020", "2021"], o.tuning[k].map((r, i) => { const q = [String(r.max_iter), String(r.max_leaf_nodes), r.loss === "absolute_error" ? "MAE" : "MSE", n3(r.mae), ...r.folds.map(n3)]; q.cls = i ? "" : "diff"; return q; }))])),
        el("p", { style: "margin-top:1rem" }, el("a", { href: "/twin", onclick: () => { try { localStorage.setItem("twin-tab", "ml"); } catch (_) { /* ok */ } } }, t("x.more") + " →"))));
    const ks = ["physics_cal", "data", "fusion"];
    T.chart("xSmall", { type: "line", data: { labels: sm.seasons, datasets: ks.map((k) => ({ label: name(k), data: sm.mae[k].map((x) => x.mae), borderColor: tone(k), backgroundColor: tone(k), borderWidth: k === "fusion" ? 3 : 2, pointRadius: 3 })) }, options: { plugins: { legend }, scales: { x: { title: { display: true, text: t("x.small.x") }, grid: { display: false } }, y: { min: 0, title: { display: true, text: t("x.mae") } } } } });
    play(); if (R.explain) { day(); overall(); } test(); cls(); errs();
  }
  try { const l = localStorage.getItem("agz-lang"); if (l) T.useLang(l); } catch (_) { /* без сховища */ }
  document.querySelectorAll("#langSeg button").forEach((b) => b.addEventListener("click", () => { T.useLang(b.dataset.lang); try { localStorage.setItem("agz-lang", b.dataset.lang); } catch (_) { /* ok */ } render(); }));
  $("themeBtn").addEventListener("click", () => { const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"; document.documentElement.setAttribute("data-theme", next); try { localStorage.setItem("agz-theme", next); } catch (_) { /* ok */ } render(); });
  render();
  T.api("/ml/hybrid").then((r) => { R = r; render(); }).catch(T.fail);
})();
