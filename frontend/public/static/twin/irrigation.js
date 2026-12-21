/* Вкладка «Полив» — як інтерфейс HydroBrain 1.11.2 у шаблоні FieldTwin: картка поля, «Отримати рекомендацію» (рішення, норма,
   «Як система рахує це поле», стан ґрунту і ядро прогнозу, плитки, шкала вологості, «Чому так», прогноз дефіциту, погода,
   технічні деталі), показ датчика з калібруванням ґрунту, запис поливу з навчанням на правках, журнал поля.
   Додатково з двійника: «станом на» для завершених сезонів, план на тиждень по зонах мережі, історія і витрата води.
   Українською показуються тексти HydroBrain дослівно; англійською — складаються тут за кодами причин. */
"use strict";
(function () {
  const { $, el, t, post, api, state, fmt } = T;
  const H = (h) => (h == null ? "—" : h < 1.5 ? t("adv.h1") : h < 36 ? t("adv.hours", { n: Math.round(h) }) : t("adv.days", { n: fmt(h / 24, 1) }));
  const P = (p) => `${Math.round(100 * p)}%`;
  T.L({
    "adv.h1": ["~1 год", "~1 h"], "adv.hours": ["~{n} год", "~{n} h"], "adv.days": ["~{n} доби", "~{n} days"],
    "act.irrigate_now": ["Поливати зараз", "Irrigate now"], "act.postpone": ["Відкласти полив", "Postpone irrigation"], "act.skip": ["Не поливати", "Do not irrigate"],
    "act.measure": ["Потрібен вимір вологості", "A moisture measurement is needed"],
    "acto.irrigate_now": ["Ймовірно, потрібен полив", "Irrigation is probably needed"], "acto.postpone": ["Ймовірно, полив знадобиться згодом", "Irrigation will probably be needed later"],
    "acto.skip": ["Ймовірно, полив поки не потрібен", "Irrigation is probably not needed yet"],
    "r.off_season": ["Культура поза вегетацією (до сходів або після збирання) — полив не потрібен.", "The crop is out of season (before emergence or after harvest) — no irrigation needed."],
    "r.critical_deficit": [(r) => `Критичний дефіцит: бракує ${fmt(r.dr, 0)} мм із ${fmt(r.taw, 0)} мм доступної води, рослина вже сповільнює випаровування (Ks=${fmt(r.ks, 2)}).`,
      (r) => `Critical deficit: ${fmt(r.dr, 0)} mm missing of ${fmt(r.taw, 0)} mm available water; the plant is already slowing transpiration (Ks=${fmt(r.ks, 2)}).`],
    "r.stress_started": [(r) => `Легкодоступну воду вичерпано: дефіцит ${fmt(r.dr, 0)} мм ≥ порогу ${fmt(r.raw, 0)} мм (Ks=${fmt(r.ks, 2)}).`, (r) => `Readily available water is used up: deficit ${fmt(r.dr, 0)} mm ≥ threshold ${fmt(r.raw, 0)} mm (Ks=${fmt(r.ks, 2)}).`],
    "r.rain_rescue": [(r) => `Протягом ${H(r.hours)} очікується ~${fmt(r.mm, 0)} мм дощу, що з імовірністю ${P(r.p)} покриє дефіцит.`, (r) => `Within ${H(r.hours)} ~${fmt(r.mm, 0)} mm of rain is expected, covering the deficit with probability ${P(r.p)}.`],
    "r.rain_decisive": [(r) => `Саме дощ знімає потребу: ~${fmt(r.mm, 0)} мм за 48 год; без нього ймовірність стресу була б ${P(r.p_dry)}.`, (r) => `Rain removes the need: ~${fmt(r.mm, 0)} mm within 48 h; without it the stress probability would be ${P(r.p_dry)}.`],
    "r.rain_expected": [(r) => `За прогнозом ~${fmt(r.mm, 0)} мм опадів (макс. імовірність ${P(r.p)}).`, (r) => `~${fmt(r.mm, 0)} mm of rain forecast (max probability ${P(r.p)}).`],
    "r.enough_water": [(r) => `Запасу вологи достатньо: дефіцит ${fmt(r.dr, 0)} мм < порогу ${fmt(r.raw, 0)} мм` + (r.hours != null ? `, поріг — приблизно через ${H(r.hours)}.` : ", у межах прогнозу поріг не буде досягнуто."),
      (r) => `Enough water stored: deficit ${fmt(r.dr, 0)} mm < threshold ${fmt(r.raw, 0)} mm` + (r.hours != null ? `; the threshold in about ${H(r.hours)}.` : "; the threshold is not reached within the forecast.")],
    "r.will_need_soon": [(r) => `Поріг стресу (${fmt(r.raw, 0)} мм) буде перетнуто приблизно через ${H(r.hours)} (імовірність ${P(r.p)}).`, (r) => `The stress threshold (${fmt(r.raw, 0)} mm) will be crossed in about ${H(r.hours)} (probability ${P(r.p)}).`],
    "r.better_window": [(r) => `Краще вікно для поливу — через ${H(r.hours)} (менше випаровування й вітру).`, (r) => `A better irrigation window is in ${H(r.hours)} (less evaporation and wind).`],
    "r.wind_high": [(r) => `Сильний вітер ${fmt(r.wind, 1)} м/с зносить краплі — полив перенесено на ${H(r.hours)}.`, (r) => `Strong wind ${fmt(r.wind, 1)} m/s drifts droplets — irrigation moved by ${H(r.hours)}.`],
    "r.heat": [(r) => `Спека до ${fmt(r.tmax, 0)}°C — поливати рано вранці або ввечері.`, (r) => `Heat up to ${fmt(r.tmax, 0)}°C — irrigate early morning or evening.`],
    "r.salinity": [(r) => `Засолення ECe ${fmt(r.ece, 1)} дСм/м близьке до порогу ${fmt(r.thr, 1)} — додано промивання ${Math.round(100 * r.lr)}%.`, (r) => `Salinity ECe ${fmt(r.ece, 1)} dS/m is near the crop threshold ${fmt(r.thr, 1)} — ${Math.round(100 * r.lr)}% leaching added.`],
    "r.sensitive_stage": ["Культура в чутливій до нестачі води фазі — поріг поливу знижено.", "The crop is in a water-sensitive stage — the irrigation threshold is lowered."],
    "r.reduced_for_rain": [(r) => `Норму зменшено (×${fmt(r.factor, 2)}), щоб не втрачати воду на дренаж після дощу.`, (r) => `Depth reduced (×${fmt(r.factor, 2)}) to avoid drainage losses after rain.`],
    "r.watch": [(r) => `Ситуація прикордонна (імовірність стресу ${P(r.p)}) — перевірити знову через ${H(r.hours)}.`, (r) => `Borderline (stress probability ${P(r.p)}) — check again in ${H(r.hours)}.`],
    "r.rain_wait_limit": [(r) => `Дощ уже обіцяли ${r.n} рази поспіль, а стрес триває — більше не чекаємо.`, (r) => `Rain has been promised ${r.n} times in a row while stress continues — no more waiting.`],
    "r.recheck_after_rain": [(r) => `Перевірити знову через ${H(r.hours)}, після дощу.`, (r) => `Check again in ${H(r.hours)}, after the rain.`],
    "r.rain_insufficient": [(r) => `Очікуваних ~${fmt(r.mm, 0)} мм дощу недостатньо — їх враховано в нормі.`, (r) => `The expected ~${fmt(r.mm, 0)} mm of rain is not enough — it is counted in the depth.`],
    "r.wind_losses": [(r) => `Вітер ${fmt(r.wind, 1)} м/с: втрати на знос ~${Math.round(100 * r.loss)}% — враховано в нормі.`, (r) => `Wind ${fmt(r.wind, 1)} m/s: drift losses ~${Math.round(100 * r.loss)}% — counted in the depth.`],
    "r.split": [(r) => `Дефіцит великий (${fmt(r.total, 0)} мм нетто) — зараз ${fmt(r.now, 0)} мм, решту наступними поливами.`, (r) => `Large deficit (${fmt(r.total, 0)} mm net) — ${fmt(r.now, 0)} mm now, the rest in later irrigations.`],
    "r.learned_adjust": [(r) => `Норму скориговано на ваші попередні правки (×${fmt(r.mult, 2)}).`, (r) => `Depth adjusted to your previous corrections (×${fmt(r.mult, 2)}).`],
    "r.user_overwater": [(r) => `Ви зазвичай поливаєте більше за модель; норму збільшено лише до ×${fmt(r.mult, 2)}, бо надлишок іде в дренаж.`, (r) => `You usually apply more than the model; the depth is raised only to ×${fmt(r.mult, 2)} because the excess drains away.`],
    "r.sensor_fault": ["Показ датчика сильно відрізняється від моделі — можливий збій датчика.", "The sensor reading differs strongly from the model — possible sensor fault."],
    "r.infiltration_cycles": [(r) => `Інтенсивність ${fmt(r.rate_mm_h, 0)} мм/год більша за вбирання ґрунту (${fmt(r.ksat_mm_h, 1)} мм/год): поливайте ${r.cycles} циклами до ≈${r.on_min} хв із паузами ≈${r.soak_min} хв.`,
      (r) => `Application ${fmt(r.rate_mm_h, 0)} mm/h exceeds soil intake (${fmt(r.ksat_mm_h, 1)} mm/h): irrigate in ${r.cycles} cycles of ≈${r.on_min} min with ≈${r.soak_min} min pauses.`],
    "r.infiltration_limited": [(r) => `Ґрунт вбирає повільно: за добу вбереться лише ≈${fmt(r.now, 0)} мм із ${fmt(r.total, 0)} мм.`, (r) => `Slow intake: only ≈${fmt(r.now, 0)} mm of ${fmt(r.total, 0)} mm can soak in per day.`],
    "r.reduced_for_drainage": [(r) => `Повна норма частково пішла б глибше за корені (≈${fmt(r.waste, 0)} мм) — норму зменшено до ${Math.round(100 * r.factor)}%.`, (r) => `A full depth would partly drain below the roots (≈${fmt(r.waste, 0)} mm) — depth reduced to ${Math.round(100 * r.factor)}%.`],
    "r.state_reanalysis": ["Датчика немає: стан ґрунту оцінено з реаналізу ERA5-Land і прокручено до сьогодні ML-моделлю.", "No sensor: soil state estimated from ERA5-Land reanalysis and rolled forward with the ML model."],
    "r.state_stale_sensor": [(r) => `Останній показ датчика був ≈${fmt(r.lag, 0)} діб тому — стан прокручено ML-моделлю.`, (r) => `The last sensor reading was ≈${fmt(r.lag, 0)} days ago — state rolled forward with the ML model.`],
    "r.orientative_no_sensor": ["Орієнтовна порада без датчика: на перевірці така оцінка правильно визначала «сухо/волого» приблизно в 3 випадках із 4. Перевірте вологість перед поливом.",
      "Indicative advice without a sensor: in validation it got “dry/wet” right in about 3 cases out of 4. Check the moisture before irrigating."],
    "r.measurement_required": ["Рекомендації без вимірювання вимкнено — додайте показ датчика.", "Advice without measurement is disabled — add a sensor reading."],
    "r.no_sensor": ["Немає свіжих показів датчика — вологість оцінена лише моделлю.", "No fresh sensor readings — moisture is estimated by the model only."],
    "conf.high": ["висока", "high"], "conf.medium": ["середня", "medium"], "conf.low": ["низька", "low"],
    "ir.advice": ["Порада на 72 години", "Advice for 72 hours"], "ir.asof": ["Станом на", "As of"], "ir.now": ["зараз", "now"], "ir.recompute": ["Порахувати", "Compute"],
    "ir.finished": ["Сезон завершено — двійник показує, що він порадив би обраного дня (машина часу).", "The season is over — the twin shows what it would have advised on the chosen day (time machine)."],
    "ir.amount": ["{mm} мм ({l} л/м²)", "{mm} mm ({l} l/m²)"], "ir.water": ["Доступної води", "Available water"],
    "ir.deficit": ["{pct}% (дефіцит {dr} мм із {taw})", "{pct}% (deficit {dr} mm of {taw})"], "ir.duration": ["≈ {min} хв", "≈ {min} min"], "ir.duration_label": ["Тривалість", "Duration"],
    "ir.conf": ["Упевненість", "Confidence"], "ir.risk": ["Ризик стресу за 48 год", "Stress risk within 48 h"], "ir.core": ["Ядро прогнозу", "Forecast core"],
    "ir.core.ml": ["фізика + ML-ядро", "physics + ML core"], "ir.core.physics": ["фізика", "physics"], "ir.core.ml_local": ["фізика + локальне ML", "physics + local ML"],
    "ir.why": ["Чому так", "Why"], "ir.hb_notes": ["Нотатки HydroBrain", "HydroBrain notes"],
    "ir.traj": ["Дефіцит води на 72 год (медіана і розкид сценаріїв)", "Water deficit over 72 h (median and scenario spread)"],
    "ir.dr": ["Дефіцит, мм", "Deficit, mm"], "ir.raw": ["Поріг стресу", "Stress threshold"], "ir.best": ["Найкращий сценарій", "Best case"], "ir.worst": ["Найгірший сценарій", "Worst case"],
    "ir.plan": ["План поливів на тиждень", "Irrigation plan for the week"], "ir.start": ["Початок поливу", "Start time"], "ir.members": ["Скільки минулих років узяти", "Past years to use"],
    "ir.plan_hint": ["Правило як у сценарії «за порадою»: щоранку, коли дефіцит дійшов до порогу, — полив до польової вологоємності. Зони вмикаються по черзі.", "Same rule as the “follow advice” scenario: each morning, once the deficit reaches the threshold, refill to field capacity. Zones run one after another."],
    "ir.planned": ["полив", "irrigate"], "ir.possible": ["можливо ({p} років)", "maybe ({p} of years)"], "ir.none": ["без поливу", "no irrigation"],
    "ir.zone_run": ["{zone}: {start}, {min} хв, {m3} м³", "{zone}: {start}, {min} min, {m3} m³"], "ir.field": ["усе поле", "whole field"],
    "ir.totals": ["За тиждень: поливів {n}, {mm} мм, {m3} м³", "This week: {n} irrigations, {mm} mm, {m3} m³"], "ir.energy": [", {kwh} кВт·год ≈ {cost} грн", ", {kwh} kWh ≈ {cost} UAH"],
    "ir.no_zones": ["Мережу ще не прив'язано: у вкладці «Схема поливу» прив'яжіть зону до цього сезону — тоді план покаже хвилини, м³ і енергію по зонах.",
      "No network is linked yet: on the Irrigation network tab link a zone to this season — then the plan shows minutes, m³ and energy per zone."],
    "ir.min10": ["10 мм за {m} хв", "10 mm in {m} min"], "ir.to_net": ["Як схема впливає на полив →", "How the network affects irrigation →"],
    "ir.zones": ["Зони: {list}", "Zones: {list}"], "ir.from_params": ["(за витратою з параметрів поля)", "(from the field’s flow rate)"],
    "ir.history": ["Історія поливів і витрата води", "Irrigation history and water use"], "ir.hist_empty": ["Поливів у журналі ще немає.", "No irrigation in the journal yet."],
    "ir.h_date": ["Дата", "Date"], "ir.h_mm": ["Норма, мм", "Depth, mm"], "ir.h_rec": ["Порада, мм", "Advised, mm"], "ir.h_m3": ["Обсяг, м³", "Volume, m³"],
    "ir.cum": ["Наростаючим підсумком за сезон", "Cumulative over the season"], "ir.c_irr": ["Полив, мм", "Irrigation, mm"], "ir.c_rain": ["Опади, мм", "Rain, mm"],
    "ir.c_et": ["Випаровування (ET), мм", "Evapotranspiration (ET), mm"], "ir.season_tot": ["Сезон: полив {irr} мм, опади {rain} мм, ET {et} мм, втрати {loss} мм", "Season: irrigation {irr} mm, rain {rain} mm, ET {et} mm, losses {loss} mm"],
    "ir.followed": ["з них за порадою: {n}", "following advice: {n}"],
    "busy.advice": ["Рахую пораду…", "Computing the advice…"], "busy.plan": ["Складаю план на тиждень…", "Building the weekly plan…"],
  });

  /* ---- як у HydroBrain 1.11.2: картка поля, рекомендація, датчик, полив, журнал; плюс план на тиждень та історія ---- */
  T.L({
    "hb.allpar": ["Усі параметри поля ({n}) →", "All field parameters ({n}) →"], "hb.get": ["Отримати рекомендацію", "Get a recommendation"], "hb.computing": ["Рахую…", "Computing…"],
    "ir.notyet": ["Сезон ще не почався. Порада з'явиться після сівби; план нижче показує типовий перший тиждень.", "The season has not started. Advice appears after sowing; the plan below shows a typical first week."],
    "hb.hint": ["Рахую пораду за погодою на 72 години…", "Working out the advice from the 72-hour weather…"],
    "hb.f.sowing": ["сівба", "sowing"], "hb.f.method": ["полив", "irrigation"], "hb.f.soil": ["ґрунт", "soil"], "hb.f.geo": ["порода", "rock"], "hb.f.slope": ["ухил", "slope"],
    "hb.f.area": ["площа", "area"], "hb.f.mmm": ["мм/м", "mm/m"], "hb.warn": ["Зауваження до параметрів поля ({n})", "Notes on the field parameters ({n})"],
    "hb.when.now": ["зараз", "now"], "hb.when.at": ["полити ≈ {t}", "irrigate ≈ {t}"], "hb.when.check": ["перевірити знову через ~{h} год", "check again in ~{h} h"],
    "hb.conf": ["впевненість {c}", "confidence {c}"],
    "hb.orient": ["Орієнтовна рекомендація без датчика.", "Indicative recommendation without a sensor."],
    "hb.orient2": ["Норму наведено діапазоном; перед поливом перевірте вологість ґрунту.", "The depth is given as a range; check the soil moisture before irrigating."],
    "hb.howcalc": ["Як система рахує це поле: {t}", "How the system handles this field: {t}"], "hb.next": ["Наступний крок:", "Next step:"],
    "hb.state": ["Стан ґрунту:", "Soil state:"], "hb.core": ["прогноз:", "forecast:"],
    "hb.src.sensor": ["датчик (свіжий показ)", "sensor (fresh reading)"],
    "hb.src.sensor_stale": ["датчик {lag} діб тому, прокручено ML-моделлю", "sensor {lag} days ago, rolled forward by the ML model"],
    "hb.src.reanalysis": ["реаналіз ERA5-Land у цій точці, без датчика", "ERA5-Land reanalysis at this point, no sensor"],
    "hb.src.model_only": ["лише фізична модель і сезонне припущення", "physics model and a seasonal assumption only"],
    "hb.core.ml": ["ML-модель (навчена на даних України) + фізика для поливу", "ML model (trained on Ukrainian data) + physics for irrigation"],
    "hb.core.ml+local": ["ML-модель, донавчена на даних цього поля, + фізика для поливу", "ML model fine-tuned on this field + physics for irrigation"],
    "hb.core.physics": ["фізична модель FAO-56", "FAO-56 physics model"],
    "hb.t.range": ["орієнтовна норма", "indicative depth"], "hb.t.cycles": ["{n} циклів, до {m} хв", "{n} cycles, up to {m} min"],
    "hb.t.cycles2": ["останній {l} хв; пауза {s} хв (разом ≈ {h} год)", "last {l} min; pause {s} min (≈ {h} h total)"],
    "hb.t.depth": ["норма (л/м²)", "depth (l/m²)"], "hb.t.m3": ["на всю площу", "for the whole area"], "hb.t.dur": ["тривалість", "duration"],
    "hb.t.theta": ["вологість ±{s}", "moisture ±{s}"], "hb.t.aw": ["доступної води", "available water"], "hb.t.eto": ["ETo за добу", "ETo per day"],
    "hb.t.risk": ["ризик стресу 48 год", "stress risk 48 h"], "hb.t.norisk": ["для ризику за 48 год бракує прогнозу", "not enough forecast for the 48 h risk"],
    "hb.gauge": ["Вологість кореневої зони ({d} м)", "Root-zone moisture ({d} m)"], "hb.g.wp": ["в'янення {v}%", "wilting {v}%"],
    "hb.g.stress": ["поріг стресу", "stress threshold"], "hb.g.fc": ["FC {v}%", "FC {v}%"],
    "hb.why": ["Чому так", "Why"], "hb.traj": ["Прогноз дефіциту води, мм", "Water-deficit forecast, mm"],
    "hb.l.median": ["медіана без поливу", "median without irrigation"], "hb.l.band": ["10–90% сценаріїв", "10–90% of scenarios"], "hb.l.raw": ["поріг стресу", "stress threshold"],
    "hb.l.wilt": ["в'янення", "wilting"],
    "hb.weather": ["Погода", "Weather"], "hb.w.day": ["День", "Day"], "hb.w.rain": ["Опади, мм", "Rain, mm"], "hb.w.prob": ["Ймовірність", "Probability"], "hb.w.eto": ["ETo, мм", "ETo, mm"], "hb.w.t": ["T", "T"],
    "hb.tech": ["Технічні деталі", "Technical details"],
    "hb.tech.txt": ["Стадія: {stage} (DVS {dvs}); Kcb {kcb}; p {p}; K_micro {km}; ECe {ece} дСм/м; дефіцит {dr}±{drs} мм із TAW {taw} (RAW {raw}); зміщення датчика {bias}; навчені множники: Kc поля {kf}, норма ×{um}, MAD ×{mad}",
      "Stage: {stage} (DVS {dvs}); Kcb {kcb}; p {p}; K_micro {km}; ECe {ece} dS/m; deficit {dr}±{drs} mm of TAW {taw} (RAW {raw}); sensor bias {bias}; learned multipliers: field Kc {kf}, depth ×{um}, MAD ×{mad}"],
    "hb.sensor": ["Показ датчика", "Sensor reading"], "hb.s.theta": ["Вологість, % об.", "Moisture, % vol."], "hb.s.depth": ["Глибина, см", "Depth, cm"], "hb.s.add": ["Показ датчика", "Sensor reading"],
    "hb.s.hint": ["Система не вірить датчику сліпо — поєднує його з моделлю (фільтр Калмана).", "The system does not trust the sensor blindly — it blends it with the model (Kalman filter)."],
    "hb.s.need": ["Введіть вологість", "Enter the moisture"], "hb.s.added": ["Показ датчика додано", "Sensor reading added"],
    "hb.calib": ["Калібрувати ґрунт", "Calibrate soil"], "hb.calib_t": ["Оцінити θFC і θWP за накопиченими показами датчика", "Estimate θFC and θWP from the accumulated sensor readings"],
    "hb.calib_ok": ["Ґрунт відкалібровано: θFC {fc}%, θWP {wp}%", "Soil calibrated: θFC {fc}%, θWP {wp}%"], "hb.calib_no": ["Калібрування не змінило параметри: {n}", "Calibration did not change the parameters: {n}"],
    "hb.ft": ["Донавчити на полі", "Fine-tune on this field"], "hb.ft_t": ["Після сезону даних: донавчити ML-модель на даних цього поля", "After a season of data: fine-tune the ML model on this field"],
    "hb.ft_ok": ["Модель донавчено на даних поля", "The model is fine-tuned on this field"], "hb.ft_no": ["Донавчання поки не ввімкнено: {r}", "Fine-tuning is not enabled yet: {r}"],
    "hb.irr": ["Записати полив", "Record irrigation"], "hb.i.mm": ["Норма, мм (= л/м²)", "Depth, mm (= l/m²)"], "hb.i.rec": ["Записати полив", "Record irrigation"],
    "hb.record": ["Записати, що зробили", "Record what you did"], "hb.tools": ["Калібрування ґрунту й донавчання", "Soil calibration & fine-tuning"],
    "hb.record_hint": ["Полив і показ датчика записуються в журнал поля (одне місце для всіх даних). Норма поради підставиться сама; якщо поллєте інакше — система це запам'ятає.",
      "Irrigation and sensor readings go to the field journal (one place for all data). The advised depth is pre-filled; if you water differently, the system learns from it."],
    "hb.i.hint": ["Якщо полили більше чи менше за пораду — система це запам'ятає і врахує наступного разу.", "If you apply more or less than advised, the system remembers and takes it into account next time."],
    "hb.i.need": ["Введіть норму", "Enter the depth"], "hb.i.saved": ["Полив записано", "Irrigation recorded"], "hb.i.learned": ["Полив записано — система врахує вашу правку", "Irrigation recorded — the system will take your correction into account"],
    "hb.journal": ["Журнал поля", "Field journal"], "hb.j.empty": ["Подій ще немає — тут з'являться поливи й покази датчика.", "No events yet — irrigation and sensor readings will appear here."],
    "hb.j.irr": ["полив {mm} мм", "irrigation {mm} mm"], "hb.j.sen": ["датчик {v}% на {d} см", "sensor {v}% at {d} cm"], "hb.j.fer": ["добриво {d} кг/га", "fertiliser {d} kg/ha"],
    "hb.j.rain": ["дощомір {mm} мм", "rain gauge {mm} mm"], "hb.j.all": ["Увесь журнал →", "Full journal →"],
    "hb.g.title.no_sensor": ["Поле без датчика", "Field without a sensor"], "hb.g.title.stale_sensor": ["Показ датчика застарів", "The sensor reading is old"],
    "hb.g.title.physics_only": ["Прогноз — фізична модель", "Forecast — physics model"], "hb.g.title.local": ["Модель донавчена на вашому полі", "Model fine-tuned on your field"],
    "hb.g.title.local_rejected": ["Донавчання перевірено", "Fine-tuning checked"], "hb.g.title.learning": ["Збираємо дані поля", "Collecting field data"],
    "hb.g.msg.no_sensor": ["Стан ґрунту оцінено без вимірювань — рекомендація орієнтовна.", "The soil state is estimated without measurements — the recommendation is indicative."],
    "hb.g.next.no_sensor": ["Додайте показ датчика або ручний вимір вологості: на перевірці частка правильних рішень «сухо / волого» зросла з ~75% без датчика до 87–94% з показом 3–7-денної давності.",
      "Add a sensor reading or a manual moisture measurement: in validation the share of correct “dry / wet” decisions rose from ~75% without a sensor to 87–94% with a 3–7-day-old reading."],
    "hb.g.msg.stale_sensor": ["Останній показ давній; стан прокручено до сьогодні ML-моделлю.", "The last reading is old; the state is rolled forward to today by the ML model."],
    "hb.g.next.stale_sensor": ["Додайте свіжий показ: з показом до 3 діб точність рішень ~92–94%, до 7 діб — ~87–89%.", "Add a fresh reading: with a reading up to 3 days old decisions are ~92–94% correct, up to 7 days ~87–89%."],
    "hb.g.msg.physics_only": ["Прогноз робить фізична модель FAO-56.", "The FAO-56 physics model makes the forecast."],
    "hb.g.next.physics_only": ["На всіх перевірках ML точніша за фізику; для полів в Україні залиште «Ядро прогнозу» на «Автоматично».", "In all checks ML beat physics; for fields in Ukraine keep “Forecast core” on “Automatic”."],
    "hb.g.msg.local": ["Прогноз — ML-модель, донавчена на даних цього поля.", "Forecast — the ML model fine-tuned on this field."],
    "hb.g.next.local": ["Нічого не потрібно: модель оновлюється автоматично раз на 30 діб нових даних.", "Nothing to do: the model updates automatically every 30 days of new data."],
    "hb.g.msg.local_rejected": ["Донавчання на вашому полі поки не покращило прогноз — використовується загальна модель.", "Fine-tuning on your field has not improved the forecast yet — the general model is used."],
    "hb.g.next.local_rejected": ["Нічого не потрібно: система повторить перевірку через ~30 діб нових даних.", "Nothing to do: the system re-checks after ~30 days of new data."],
    "hb.g.msg.learning": ["Прогноз — загальна ML-модель (навчена на даних України).", "Forecast — the general ML model (trained on Ukrainian data)."],
    "hb.g.next.learning": ["Регулярні покази датчика (щодня) — і модель автоматично донавчиться на вашому полі (на перевірці це зменшувало похибку ще на ~10–20%).",
      "Regular sensor readings (daily) — and the model fine-tunes on your field automatically (in validation this cut the error by a further ~10–20%)."],
  });

  const ICON = {
    drop: "M12 3S6 10 6 14a6 6 0 0 0 12 0c0-4-6-11-6-11Z",
    dawn: "M3 18h18M6 18a6 6 0 0 1 12 0M12 6v3M5.6 9.6l2 2M18.4 9.6l-2 2",
    sprout: "M12 21v-9M12 12c0-4-3-6-7-6 0 4 3 6 7 6ZM12 10c0-3 2-5 6-5 0 3-2 5-6 5Z",
    probe: "M12 3v12M8 7h8M10 15h4l-1 6h-2Z",
  };
  const ACT = { irrigate_now: ["--water", "drop"], postpone: ["--gold", "dawn"], skip: ["--ok", "sprout"], measure: ["--gold", "probe"] };
  const icon = (name) => el("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, el("path", { d: ICON[name] }));
  const en = () => T.lang() === "en";
  const S = { info: null, mode: "beginner" };

  function asOf() { const v = $("irAsOf") && $("irAsOf").value; return v ? new Date(v + "T08:00:00").toISOString() : null; }
  function defaultAsOf(season) {
    if (!season || season.status !== "finished") return "";
    const d = new Date(season.sowing); d.setDate(d.getDate() + 75);
    return d.toISOString().slice(0, 10);
  }

  /* ------------------------------------------------------------------ розмітка */
  function build(main) {
    main.append(
      el("section", { class: "full hb-head" },
        el("div", { class: "hb-title" }, el("div", {}, el("h2", { id: "hbTitle" }), el("ul", { class: "facts", id: "hbFacts" })),
          el("div", { class: "hb-actions" },
            el("div", { id: "hbAsOfBox", hidden: true }, T.field("irAsOf", t("ir.asof"), el("input", { id: "irAsOf", type: "date" }))),
            el("button", { class: "btn btn-primary", id: "hbRec", onclick: recommend }, t("hb.get")))),
        el("p", { class: "hint", id: "irFinished", hidden: true }, t("ir.finished")),
        el("div", { id: "hbMode", class: "hb-mode" }), el("div", { id: "hbWarn" })),
      el("section", { class: "full", id: "recPanel" }, el("p", { class: "hint" }, t("hb.hint"))),
      el("section", { class: "full" }, el("div", { class: "card-icon" }, icon("drop"), el("h2", {}, t("hb.record"))),
        el("p", { class: "hint" }, t("hb.record_hint")),
        el("div", { class: "btns quick-acts" },
          el("button", { class: "primary", onclick: () => {
            const a = state.advice && state.advice.field_id === state.fid && state.advice.amount;
            const mm = a && (state.adviceMm ?? a.gross_mm);
            return T.quickEntry("irrigation", mm ? { amount_mm: Math.round(mm * 2) / 2 } : {}, a && a.gross_mm ? { recommended_mm: a.gross_mm } : {});
          } }, t("hb.i.rec")),
          el("button", { onclick: () => T.quickEntry("sensor", { depth_cm: 20 }) }, t("hb.s.add")),
          el("button", { class: "link", onclick: () => T.openTab("journal") }, t("hb.j.all"))),
        el("details", { class: "more" }, el("summary", {}, t("hb.tools")),
          el("p", { class: "hint" }, t("hb.s.hint")),
          el("div", { class: "btns" }, el("button", { title: t("hb.calib_t"), onclick: calibrateSoil }, t("hb.calib")),
            el("button", { id: "hbFt", title: t("hb.ft_t"), onclick: finetune, hidden: true }, t("hb.ft"))))),
      el("section", {}, el("h2", {}, t("ir.history")), el("div", { id: "irHistory" }),
        el("div", { class: "chart-box" }, el("canvas", { id: "cumChart", "aria-label": t("ir.cum") }))),
      el("section", {}, el("h2", {}, t("ir.plan")), el("p", { class: "hint" }, t("ir.plan_hint")),
        el("div", { class: "row" }, T.field("irStart", t("ir.start"), el("input", { id: "irStart", type: "time", value: "06:00" })),
          T.field("irMembers", t("ir.members"), T.select("irMembers", [["3", "3"], ["5", "5"]], "3")),
          el("div", { class: "btns" }, el("button", { onclick: plan }, t("ir.recompute")))),
        el("p", { class: "source", id: "planSrc", hidden: true }), el("div", { id: "plan" })));
  }

  async function show() {
    const season = await T.season();
    const finished = !!(season && season.status === "finished");
    $("hbAsOfBox").hidden = !finished; $("irFinished").hidden = !finished;
    if (!$("irAsOf").value) $("irAsOf").value = defaultAsOf(season);
    await Promise.all([fieldCard(), history().catch(T.fail), plan()]);
    if (state.advice && state.advice.field_id === state.fid && !finished) renderRec(state.advice); else if (season.status !== "projection") recommend();
    else T.fill($("recPanel"), el("p", { class: "hint" }, t("ir.notyet")));
  }

  /* ------------------------------------------------------------------ картка поля */
  async function fieldCard() {
    const [info, pr] = await Promise.all([api(`/seasons/${state.fid}`), api(`/seasons/${state.fid}/params`)]);
    const v = Object.fromEntries(pr.params.map((p) => [p.key, p]));
    const opt = (k) => { const p = v[k]; if (!p) return ""; return en() ? String(p.value).replace(/_/g, " ") : (p.options || {})[p.value] || p.value; };
    const h = pr.soil_hydraulics || {};
    S.info = { info, params: pr };
    $("hbTitle").textContent = `${info.plot.name} · ${info.year}`;
    const facts = [["", T.cropName(info.crop)], [t("hb.f.sowing"), info.sowing_date], [t("hb.f.method"), t("method." + info.method) !== "method." + info.method ? t("method." + info.method) : info.method],
      [t("hb.f.soil"), `${en() ? "" : (h.texture_uk || "") + ", "}${h.awc_mm_per_m ?? "?"} ${t("hb.f.mmm")}`], [t("hb.f.geo"), opt("geo")],
      [t("hb.f.slope"), `${v.slope_deg ? v.slope_deg.value ?? 0 : 0}°`], info.area_m2 ? [t("hb.f.area"), `${fmt(info.area_m2, 0)} м²`] : null,
      ["", `${Number(info.plot.lat).toFixed(3)}, ${Number(info.plot.lon).toFixed(3)}`]].filter((f) => f && f[1] != null && f[1] !== "");
    T.fill($("hbFacts"), facts.map(([k, x]) => el("li", {}, k ? el("span", {}, k + " ") : null, x)));
    const w = pr.warnings || [];
    T.fill($("hbWarn"), w.length ? el("details", { class: "more" }, el("summary", {}, t("hb.warn", { n: String(w.length) })), el("div", { class: "hb-warn" }, w.map((x) => el("div", {}, T.msg(x))))) : null);
    S.mode = pr.mode; $("hbFt").hidden = pr.mode !== "expert";
    T.fill($("hbMode"), T.modeSeg(pr.mode, setMode), pr.mode === "expert" ? el("button", { class: "link", onclick: () => T.openTab("params") }, t("hb.allpar", { n: String(pr.params.length) })) : null);
  }

  async function setMode(mode) {
    if (mode === S.mode) return;
    T.saveMode(mode);
    try {
      await T.busy("busy.params", () => api(`/seasons/${state.fid}/params`, { method: "PATCH", body: { mode } }));
      T.tabs.params.built = false; await fieldCard();
      if (state.advice && state.advice.field_id === state.fid) renderRec(state.advice);
    } catch (e) { T.fail(e); }
  }

  /* ------------------------------------------------------------------ рекомендація */
  async function recommend() {
    const btn = $("hbRec"); btn.disabled = true; btn.textContent = t("hb.computing");
    try {
      state.advice = await T.busy("busy.advice", () => post(`/seasons/${state.fid}/advice`, { as_of: asOf() }));
      renderRec(state.advice);
    } catch (e) { T.fill($("recPanel"), el("p", { class: "err" }, T.errText(e))); }
    btn.disabled = false; btn.textContent = t("hb.get");
  }

  const reasonText = (x) => { const s = T.t("r." + x.code, x); return s === "r." + x.code ? x.code : s; };
  T.reasonText = reasonText;
  function headlineText(r) { return en() ? headline(r) : r.headline || headline(r); }
  function headline(r) {
    const a = r.amount || {}, orient = r.orientative;
    let h = t((orient && r.action !== "measure" ? "acto." : "act.") + r.action);
    if (r.action === "irrigate_now" && a.gross_mm) h += ": " + (orient && a.range_mm ? `${fmt(a.range_mm[0], 0)}–${fmt(a.range_mm[1], 0)} ${t("unit.mm")}` : t("ir.amount", { mm: fmt(a.gross_mm, 0), l: fmt(a.liters_per_m2, 0) }));
    return h;
  }
  function confText(r) { return en() ? t("conf." + (r.confidence >= 0.7 ? "high" : r.confidence >= 0.45 ? "medium" : "low")) : r.confidence_label; }

  function guidanceBlock(g) {
    if (!g) return null;
    const title = en() ? t("hb.g.title." + g.stage) : g.title, msg = en() ? t("hb.g.msg." + g.stage) : g.message, nxt = en() ? t("hb.g.next." + g.stage) : g.next_step;
    return el("div", { class: "hb-note" }, el("h3", {}, t("hb.howcalc", { t: title })), el("div", {}, msg),
      g.event && !en() ? el("div", { class: "hint" }, g.event) : null,
      el("div", { class: "hb-step" }, el("b", {}, t("hb.next") + " "), nxt));
  }
  function sourceBlock(fc) {
    if (!fc) return null;
    const st = fc.state || {}, lag = st.lag_days != null ? Math.round(st.lag_days) : "?";
    const mode = st.mode || fc.state_source;
    const src = t("hb.src." + mode, { lag: String(lag) }), core = t("hb.core." + fc.core);
    return el("div", { class: mode !== "sensor" ? "hb-src weak" : "hb-src" },
      el("b", {}, t("hb.state") + " "), src.startsWith("hb.") ? mode || "—" : src, "; ", el("b", {}, t("hb.core") + " "), core.startsWith("hb.") ? fc.core : core,
      !en() && fc.reason ? el("div", { class: "hint" }, fc.reason) : null, !en() && fc.domain_note ? el("div", { class: "hint" }, fc.domain_note) : null);
  }

  function renderRec(r) {
    const am = r.amount;
    if (am && r.action !== "measure") state.adviceMm = r.orientative && am.range_mm ? Math.round((am.range_mm[0] + am.range_mm[1]) / 2) : am.gross_mm;
    T.fill($("recPanel"), T.adviceView(r, S.mode === "expert"));
  }

  /* повна відповідь HydroBrain; той самий вигляд у вкладці «Полив» і на сторінці HydroBrain. full — технічні деталі відкриті */
  T.adviceView = function (r, full) {
    const [col, ic] = ACT[r.action] || ACT.skip, m = r.moisture || {}, am = r.amount;
    const notes = (r.note_codes || []).map(T.msg);
    const verdict = (whenTxt) => el("div", { class: "verdict", style: `--c: var(${col})` }, el("div", { class: "v-icon" }, icon(ic)),
      el("div", {}, el("div", { class: "v-t" }, headlineText(r)), el("div", { class: "v-w" }, whenTxt ? el("b", {}, whenTxt) : null, whenTxt ? ", " : "", confText(r) ? t("hb.conf", { c: confText(r) }) : "", " ", el("span", { class: "num" }, `(${r.time_local})`))));
    if (r.action === "measure") {
      return [verdict(null), el("p", { class: "hb-summary" }, en() ? (r.reasons || []).map(reasonText).join(" ") : (r.details || []).join(" ")), guidanceBlock(r.guidance), sourceBlock(r.forecast_core)];
    }
    const when = r.action === "postpone" && r.when_local ? t("hb.when.at", { t: r.when_local }) : r.action === "irrigate_now" ? t("hb.when.now") : t("hb.when.check", { h: String(r.next_check_hours) });
    const summary = en() ? (r.reasons || []).slice(0, 2).map(reasonText).join(" ") : String(r.summary || "").slice(String(r.headline || "").length).replace(/^\.\s*/, "");
    // плитки
    const tiles = [];
    if (am && r.orientative && am.range_mm) tiles.push([`${am.range_mm[0]}–${am.range_mm[1]} ${t("unit.mm")}`, t("hb.t.range"), 1]);
    if (am && am.cycles && am.cycles.cycles > 1) tiles.push([t("hb.t.cycles", { n: String(am.cycles.cycles), m: String(am.cycles.on_min) }), t("hb.t.cycles2", { l: String(am.cycles.last_on_min ?? am.cycles.on_min), s: String(am.cycles.soak_min), h: String(am.cycles.total_h) }), 1]);
    else if (am) {
      tiles.push([`${am.gross_mm} ${t("unit.mm")}`, t("hb.t.depth"), 1]);
      if (am.m3_total != null) tiles.push([`${am.m3_total} ${t("unit.m3")}`, t("hb.t.m3")]);
      if (am.duration_min != null) tiles.push([am.duration_min < 90 ? `${am.duration_min} ${t("unit.min")}` : `${fmt(am.duration_min / 60, 1)} ${t("unit.h")}`, t("hb.t.dur")]);
    }
    if (m.theta != null) tiles.push([`${fmt(m.theta * 100, 1)}%`, t("hb.t.theta", { s: fmt(m.theta_sigma * 100, 1) })]);
    tiles.push([`${m.available_water_pct}%`, t("hb.t.aw")]);
    if (r.today) tiles.push([`${r.today.eto_local_mm_day} ${t("unit.mm")}`, t("hb.t.eto")]);
    const risk = r.risk || {}, has48 = !risk.probability_horizons_available || risk.probability_horizons_available.includes(48);
    tiles.push(has48 && risk.p_stress_48h != null ? [`${Math.round(risk.p_stress_48h * 100)}%`, t("hb.t.risk")] : ["—", t("hb.t.norisk")]);
    // погода
    const days = r.forecast_days || [], rmax = Math.max(5, ...days.map((d) => +d.rain_mm || 0));
    return [
      verdict(when),
      summary ? el("p", { class: "hb-summary" }, summary) : null,
      notes.length ? el("p", { class: "source demo" }, notes.join(" ")) : null,
      r.orientative ? el("div", { class: "hb-warn" }, el("b", {}, t("hb.orient") + " "), t("hb.orient2")) : null,
      guidanceBlock(r.guidance), sourceBlock(r.forecast_core),
      el("div", { class: "tiles" }, tiles.map(([b, s, lead]) => el("div", { class: "tile" + (lead ? " lead" : "") }, el("b", {}, b), el("span", {}, s)))),
      m.theta_fc != null ? [el("h3", {}, t("hb.gauge", { d: String(m.root_depth_m) })), gauge(m)] : null,
      el("div", { class: "hb-two" },
        el("div", {}, el("h3", {}, t("hb.why")), el("ul", { class: "reasons" }, (en() ? (r.reasons || []).map(reasonText) : r.details || []).map((d) => el("li", {}, d)))),
        el("div", {}, el("h3", {}, t("hb.traj")), r.trajectory ? chart(r.trajectory, m.taw_mm) : null,
          el("div", { class: "legend" }, el("span", {}, el("i", { style: "background:var(--water)" }), t("hb.l.median")),
            el("span", {}, el("i", { style: "background:var(--water);opacity:.3" }), t("hb.l.band")), el("span", {}, el("i", { style: "background:var(--gold)" }), t("hb.l.raw"))))),
      days.length ? [el("h3", {}, t("hb.weather")), el("div", { class: "tbl-wrap" }, el("table", { class: "hb-wx" },
        el("tr", {}, ["hb.w.day", "hb.w.rain", "hb.w.prob", "hb.w.eto", "hb.w.t"].map((k, i) => el("th", { class: i ? "num" : null }, t(k)))),
        days.map((d) => el("tr", {}, el("td", {}, d.date), el("td", { class: "num" }, el("span", { class: "rainbar" }, el("i", { style: `width:${Math.min(100, (+d.rain_mm || 0) / rmax * 100)}%` })), d.rain_mm),
          el("td", { class: "num" }, d.rain_prob_max == null ? "—" : Math.round(d.rain_prob_max) + "%"), el("td", { class: "num" }, d.eto_mm), el("td", { class: "num" }, `${d.tmin}…${d.tmax}°`)))))] : null,
      r.today ? el("details", { class: "more", open: !!full }, el("summary", {}, t("hb.tech")),
        el("p", { class: "hint num" }, t("hb.tech.txt", { stage: String(r.today.stage), dvs: String(r.today.dvs), kcb: String(r.today.kcb), p: String(r.today.p), km: String(r.today.k_micro), ece: String(r.today.ece),
          dr: String(m.depletion_mm), drs: String(m.depletion_sigma_mm), taw: String(m.taw_mm), raw: String(m.raw_mm), bias: String(m.sensor_bias), kf: String(r.today.k_field), um: String(am ? am.user_multiplier : "—"), mad: String(r.today.mad_factor) })),
        (r.notes || []).length ? el("div", { class: "hb-warn" }, r.notes.map((n) => el("div", {}, typeof n === "string" && /https?:/.test(n) ? n.slice(0, n.search(/https?:/)).replace(/\s*\([^()]*$/, "") : T.msg(n)))) : null) : null];
  };

  /* шкала вологості: в'янення → поріг стресу → FC, з розкидом оцінки */
  function gauge(m) {
    const lo = m.theta_wp, hi = Math.max(m.theta_fc * 1.08, m.theta + m.theta_sigma);
    const pos = (x) => Math.max(0, Math.min(100, ((x - lo) / (hi - lo)) * 100));
    const rawTheta = m.theta_fc - m.raw_mm / (1000 * m.root_depth_m);
    return el("div", { class: "gauge", role: "img", "aria-label": `${fmt(m.theta * 100, 1)}%` },
      el("div", { class: "g-band", style: `left:${pos(m.theta - m.theta_sigma)}%;width:${pos(m.theta + m.theta_sigma) - pos(m.theta - m.theta_sigma)}%` }),
      el("div", { class: "g-fill", style: `width:calc(${pos(m.theta)}% - 8px)` }),
      el("div", { class: "g-raw", style: `left:${pos(rawTheta)}%` }),
      el("div", { class: "g-lbl", style: "left:0;transform:none" }, t("hb.g.wp", { v: fmt(lo * 100, 0) })),
      el("div", { class: "g-lbl stress", style: `left:${pos(rawTheta)}%` }, t("hb.g.stress")),
      el("div", { class: "g-lbl", style: `left:${pos(m.theta_fc)}%` }, t("hb.g.fc", { v: fmt(m.theta_fc * 100, 0) })));
  }

  /* прогноз дефіциту: медіана, 10–90 % сценаріїв, поріг стресу, межа в'янення (SVG, як у HydroBrain) */
  function chart(tr, taw) {
    const W = 460, Ht = 190, pl = 34, pr = 8, pt = 12, pb = 22, n = tr.dr_median.length;
    const ymax = Math.max(taw || 0, ...tr.dr_p90, ...tr.raw_median) * 1.05, ymin = Math.min(0, ...tr.dr_p10);
    const x = (i) => pl + ((W - pl - pr) * i) / Math.max(1, n - 1), y = (v) => pt + (Ht - pt - pb) * (1 - (v - ymin) / (ymax - ymin));
    const line = (a) => a.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
    const band = tr.dr_p90.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("") + tr.dr_p10.slice().reverse().map((v, j) => `L${x(n - 1 - j).toFixed(1)},${y(v).toFixed(1)}`).join("") + "Z";
    const kids = [];
    for (let h = 0; h < n; h += 24) kids.push(el("line", { x1: x(h), x2: x(h), y1: pt, y2: Ht - pb, class: "c-grid" }), el("text", { x: x(h) + 3, y: Ht - 6 }, `+${h} ${t("unit.h")}`));
    for (const v of [0, Math.round(ymax / 2), Math.round(ymax)]) kids.push(el("text", { x: 2, y: y(v) + 4 }, String(v)));
    if (taw) kids.push(el("line", { x1: pl, x2: W - pr, y1: y(taw), y2: y(taw), class: "c-wilt" }), el("text", { x: W - pr - 60, y: y(taw) - 4 }, t("hb.l.wilt")));
    kids.push(el("path", { d: band, class: "c-band" }), el("path", { d: line(tr.raw_median), class: "c-raw" }), el("path", { d: line(tr.dr_median), class: "c-med" }));
    return el("svg", { viewBox: `0 0 ${W} ${Ht}`, class: "hb-chart", role: "img", "aria-label": t("hb.traj") }, kids);
  }

  /* ------------------------------------------------------------------ датчик, полив, калібрування */
  async function calibrateSoil() {
    try {
      const r = await T.busy("busy.advice", () => post(`/seasons/${state.fid}/calibrate-soil`));
      T.invalidate(); for (const [n, tab] of Object.entries(T.tabs)) if (n !== "irrigation") tab.built = false;
      T.say(r.applied ? t("hb.calib_ok", { fc: fmt(r.theta_fc * 100, 1), wp: fmt(r.theta_wp * 100, 1) }) : t("hb.calib_no", { n: T.msg((r.notes || []).slice(-1)[0]) }), !!r.applied);
      await fieldCard();
    } catch (e) { T.fail(e); }
  }
  async function finetune() {
    try {
      const r = await T.busy("busy.advice", () => post(`/seasons/${state.fid}/finetune`));
      T.say(r.enabled ? t("hb.ft_ok") : t("hb.ft_no", { r: (((r.horizons || {})["1"] || {}).reason) || r.reason || "" }), !!r.enabled);
    } catch (e) { T.fail(e); }
  }

  async function plan() {
    try {
      const [hh, mm] = ($("irStart").value || "06:00").split(":").map(Number);
      const r = await T.busy("busy.plan", () => post(`/seasons/${state.fid}/irrigation-plan`, { as_of: asOf(), start_hour: hh + mm / 60, members: +$("irMembers").value }));
      if (r.status !== "ok") return T.fill($("plan"), el("p", { class: "hint" }, t("ir.finished")));
      T.sourceBox($("planSrc"), r.weather_source);
      const zoneName = (z) => z.name || t("ir.field");
      const tot = r.totals;
      T.fill($("plan"),
        r.zones.length ? el("p", { class: "hint" }, t("ir.zones", { list: r.zones.map((z) => `${zoneName(z)}: ${fmt(z.rate_mm_h, 1)} ${t("unit.mmh")}` + (z.rate_mm_h > 0 ? `, ${t("ir.min10", { m: fmt(600 / z.rate_mm_h, 0) })}` : "")).join("; ") }) + (r.from_network ? " " : " " + t("ir.from_params") + " "), el("button", { class: "link", onclick: () => T.openTab("network") }, t("ir.to_net")))
          : el("p", { class: "warn-list" }, t("ir.no_zones") + " ", el("button", { class: "link", onclick: () => T.openTab("network") }, t("ir.to_net"))),
        el("div", { class: "plan" }, r.days.map((d) => el("div", { class: "day " + d.status },
          el("h4", {}, T.dateLong(d.date)),
          d.status === "none" ? el("div", { class: "hint" }, t("ir.none")) : [
            el("div", { class: "mm" }, `${fmt(d.gross_mm, 0)} ${t("unit.mm")}`),
            el("div", { class: "hint" }, d.status === "planned" ? t("ir.planned") : t("ir.possible", { p: P(d.share) })),
            el("ul", {}, d.runs.map((x) => el("li", {}, x.error ? `${zoneName(x)}: —` : t("ir.zone_run", { zone: zoneName({ name: x.name }), start: T.hhmm(x.start_h), min: x.minutes, m3: fmt(x.volume_m3, 2) })
              + (x.kwh != null ? `, ${fmt(x.kwh, 2)} ${t("unit.kwh")}` : ""))))]))),
        tot && tot.events ? el("p", {}, el("b", {}, t("ir.totals", { n: tot.events, mm: fmt(tot.gross_mm, 0), m3: fmt(tot.volume_m3 || tot.gross_mm * ((S.info && S.info.info.area_m2) || 0) / 1000, 1) }) + (tot.kwh != null ? t("ir.energy", { kwh: fmt(tot.kwh, 2), cost: fmt(tot.cost, 2) }) : ""))) : null);
    } catch (e) { T.fill($("plan"), el("p", { class: "hint" }, T.errText(e))); }
  }

  async function history() {
    const h = await api(`/seasons/${state.fid}/irrigation-history`);
    const s = h.totals.season;
    T.fill($("irHistory"),
      el("p", {}, t("ir.season_tot", { irr: fmt(s.irr, 0), rain: fmt(s.rain, 0), et: fmt(s.et, 0), loss: fmt(s.dp + s.ro, 0) })),
      h.entries.length ? el("div", { class: "tbl-wrap" }, el("table", {},
        el("tr", {}, el("th", {}, t("ir.h_date")), el("th", { class: "num" }, t("ir.h_mm")), el("th", { class: "num" }, t("ir.h_rec")), el("th", { class: "num" }, t("ir.h_m3"))),
        h.entries.map((e) => el("tr", {}, el("td", {}, T.date(e.time)), el("td", { class: "num" }, fmt(e.mm, 1)), el("td", { class: "num" }, fmt(e.recommended_mm, 1)), el("td", { class: "num" }, fmt(e.volume_m3, 2)))),
        el("tr", {}, el("th", {}, "Σ"), el("th", { class: "num" }, fmt(h.totals.mm, 1)), el("th", { class: "num" }, t("ir.followed", { n: h.totals.followed_advice })), el("th", { class: "num" }, fmt(h.totals.volume_m3, 2)))))
        : el("p", { class: "hint" }, t("ir.hist_empty")));
    const c = T.css, cu = h.cumulative;
    T.chart("cumChart", { type: "line", data: { labels: cu.date.map(T.date), datasets: [
      { label: t("ir.c_et"), data: cu.et, borderColor: c("--warn"), borderWidth: 2, pointRadius: 0 },
      { label: t("ir.c_rain"), data: cu.rain, borderColor: c("--water"), borderWidth: 2, pointRadius: 0 },
      { label: t("ir.c_irr"), data: cu.irr, borderColor: c("--ok"), borderWidth: 2.4, pointRadius: 0 }] },
      options: { scales: { x: { ticks: { maxTicksLimit: 10 }, grid: { display: false } }, y: { min: 0, title: { display: true, text: t("unit.mm") } } } } });
  }

  T.tab("irrigation", { build, show });
})();
