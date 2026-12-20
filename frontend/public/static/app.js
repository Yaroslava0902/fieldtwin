/* Field Shift — UI (vanilla JS, Leaflet, Chart.js). UA / EN, light / dark. */
(function () {
  "use strict";
  const API = "/api/rotation";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage may be blocked */ } },
  };

  // ------------------------------------------------------------------ i18n
  const T = {
    uk: {
      "doc.title": "AgroZone — сівозміни, що адаптуються",
      "pdf.download": "Завантажити PDF", "pdf.loading": "Готую PDF…", "pdf.done": "PDF готовий до завантаження.", "pdf.error": "Не вдалося створити PDF. Спробуйте ще раз.",
      "s4.manure": "Органічні добрива (гній, компост)", "s4.man0": "Не вношу", "s4.man10": "≈10 т/га на рік (1 ц на сотку)",
      "s4.man20": "≈20 т/га на рік (2 ц на сотку)", "s4.man40": "≈40 т/га на рік (4 ц на сотку)",
      "s4.manureHint": "Гній і компост перетворюються на гумус приблизно у 2,5 раза ефективніше за солому (ICBM: 0,31 проти 0,125) і додають азот (~5 кг N на тонну). Мінеральні добрива модель не враховує.",
      "nav.app": "Аналіз", "nav.guide": "Довідка", "nav.twin": "Цифровий двійник", "nav.greenhouse": "Теплиця", "nav.ml": "Фізика + дані", "nav.agrozone": "Сівозміна · AgroZone", "f.projects": "Три проєкти", "az.team": "Команда:", "nav.data": "Мої дані поливу", "nav.fields": "Мої поля", "brand.rotation": "AgroZone", "ux.novice": "Простий", "ux.expert": "Розширений", "g.loading": "Завантажую довідку…",
      "s1.scale": "Що у вас?", "s1.scaleField": "Поле — гектари, техніка", "s1.scaleGarden": "Город / дача — сотки, ручна праця",
      "s1.scaleHint": "Культури однакові для обох варіантів (кавун можна і на полі, і на городі). Перемикач змінює лише одиниці (га чи сотки), техніку, обробіток і полив за замовчуванням.",
      "s1.areaGarden": "Площа, соток",
      "s3.strategy": "Стратегія оцінювання",
      "s3.strategy.bal": "Порівнює варіанти за доходом, стабільністю, водою та станом ґрунту без домінуючого пріоритету.",
      "s3.strategy.income": "Надає перевагу валовій маржі, але додатково контролює ризик неврожаю та водний дефіцит.",
      "s3.strategy.water": "Обирає сівозміни з меншою потребою у воді та кращою стійкістю до посухи.",
      "s3.strategy.soil": "Надає перевагу накопиченню вуглецю, зменшенню ерозії та кращому балансу азоту.",
      "s3.strategy.garden": "Надає перевагу стабільному врожаю в несприятливий рік і контролю витрат води.",
      "s3.limits": "Межі, які не можна порушувати", "s3.limitsHint": "Ваги кажуть, що краще; межі кажуть, чого точно не можна. Варіант, що порушує межу, не пропонується взагалі.",
      "s3.minIncome": "Дохід (маржа) у типовий рік", "s3.incAny": "не обмежувати", "s3.inc80": "не менше 80% від поточної сівозміни",
      "s3.inc90": "не менше 90% від поточної", "s3.inc100": "не менше, ніж зараз",
      "s3.risk": "Захист від неврожаю", "s3.riskHint": "Показувати лише ті варіанти, де прогнозована втрата врожаю в несприятливий рік не більша, ніж у поточній сівозміні.", "s3.covers": "Сидерати й покривні культури",
      "s3.covNone": "Не пропонувати", "s3.covSlopes": "Лише на схилах (проти ерозії)", "s3.covGap": "Так, де є вікно між культурами",
      "s3.covHint": "Покривна культура сіється тільки у вікні між урожаями й ніколи не займає місце товарної культури. Вона захищає ґрунт і додає вуглець, але коштує грошей (насіння, сівба) і нічого не продається — тому це ваш вибір.",
      "s3.must": "Обов'язково залишити культуру (контракт, ринок, звичка)", "s3.mustHint": "Позначте до 3 культур — кожна запропонована сівозміна їх міститиме.",
      "s3.exact": "Точні ваги (режим експерта)", "s3.exactHint": "Повзунки замінюють готову стратегію. Ваги нормуються до 100%.", "s3.backRank": "Повернутися до готової стратегії", "s3.total": "Разом",
      "s3.sliderTxt": "Діють точні ваги з повзунків.",
      "s4.irrHint": "Дощ і сніг модель завжди бере з NASA POWER за кожен день 40+ років. Полив лише додає воду, коли ґрунт пересихає нижче безпечного рівня. «Обмежений» — у вас є ліміт води на рік; «Повний» — поливаєте скільки треба.",
      "s4.quotaHint": "1 мм = 10 м³ на гектар = 100 л на сотку.", "s4.method": "Чим поливаєте", "s4.mSurface": "Шланг, лійка, борозни",
      "s4.mSprinkler": "Дощування", "s4.mDrip": "Крапельний",
      "s4.methodHint": "Не вся вода доходить до коріння: ККД ≈ 60% для шланга/борозен, 75% для дощування, 90% для крапельного (FAO). Модель рахує, скільки води треба взяти з джерела.",
      "s4.mulch": "Мульча", "s4.mNone": "Немає", "s4.mOrganic": "Органічна (солома, трава, тріска)", "s4.mPlastic": "Плівка / агроволокно (овочі)",
      "s4.mulchHint": "Органічна мульча на половині поверхні зменшує випаровування з ґрунту приблизно на чверть і захищає від ерозії; плівка під овочами знижує водоспоживання на 10–30% (FAO-56, розд. 10).",
      "s4.equipHint": "Модель пропонує лише культури, які ви можете посіяти й зібрати. Без трактора причіпна техніка недоступна; без комбайна не буде зернових; «ручна праця» відкриває городні культури, картоплю й квасолю.",
      "s4.eqTractor": "Трактор", "s4.eqTractorH": "тягне плуг, культиватор, сівалку — потрібен для всієї причіпної техніки",
      "s4.eqGrainH": "пшениця, ячмінь, жито, ріпак, горох, гречка, просо", "s4.eqRowH": "сівалка точного висіву, міжрядний культиватор",
      "s4.eqRootH": "саджалка й копач", "s4.eqForageH": "люцерна, еспарцет, суданка", "s4.eqVeg": "Овочева / баштанна",
      "s4.eqVegH": "розсадосадильна машина, бригада на збирання — кавуни, томати, капуста", "s4.eqHand": "Ручна праця / мотоблок",
      "s4.eqHandH": "лопата, сапка, мотоблок — город, овочі, картопля, квасоля",
      "s4.slopeHelp": "Ерозія залежить від того, наскільки поле похиле і як далеко стікає вода. Якщо поле рівне — нічого не змінюйте.",
      "s4.slopeLenHint": "Відстань, яку дощова вода тече по полю згори вниз, доки не потрапить у лощину, канаву, дорогу чи лісосмугу. Не довжина поля! Типово 50–150 м; для городу — довжина грядки вниз по схилу.",
      "s4.slopeManualHint": "Ухил 1% = 1 м перепаду на 100 м. Залиште порожнім — візьмемо з рельєфу (DEM) або класу на кроці 1.",
      "till.field.conventional": "Оранка", "till.field.reduced": "Мінімальний (диск, чизель)", "till.field.no_till": "No-till (без обробітку)",
      "till.garden.conventional": "Перекопування лопатою / мотоблоком", "till.garden.reduced": "Розпушування без перевертання (вила, плоскоріз)",
      "till.garden.no_till": "Без перекопування (no-dig)",
      "till.hint": "Обробіток змінює захищеність ґрунту від змиву: фактор C = 1 для оранки, 0,35 для мінімального, 0,25 без обробітку (Panagos et al., 2015).",
      "x.params": "Налаштування розрахунку", "x.paramsHint": "Змінюйте лише ті значення, які точно знаєте. Решту залиште без змін.",
      "x.reset": "Відновити стандартні", "x.changed": "Змінено: {n}", "x.crops": "Налаштування культур",
      "x.cropsHint": "Оберіть культуру та вкажіть відомі вам значення.",
      "x.crop": "Культура", "x.name": "Параметр", "x.value": "Значення", "x.range": "Межі", "x.src": "Джерело",
      "xg.water": "Вода й сніг", "xg.irrigation": "Полив і мульча", "xg.yield": "Урожай і строки", "xg.erosion": "Захист ґрунту",
      "xg.carbon": "Родючість ґрунту", "xg.scoring": "Рейтинг", "xg.ml": "Поправка за вашими врожаями",
      "cp.sowing.month": "Місяць сівби", "cp.sowing.day": "День сівби", "cp.water_phenology.kc_ini": "Водоспоживання на початку", "cp.water_phenology.kc_mid": "Водоспоживання в середині сезону",
      "cp.water_phenology.kc_end": "Водоспоживання наприкінці", "cp.water_phenology.stage_days.0": "Початкова фаза, днів", "cp.water_phenology.stage_days.1": "Розвиток, днів",
      "cp.water_phenology.stage_days.2": "Середина сезону, днів", "cp.water_phenology.stage_days.3": "Дозрівання, днів",
      "cp.water_phenology.root_depth_m": "Глибина коріння, м", "cp.water_phenology.depletion_p": "Допустиме висушування ґрунту",
      "cp.water_phenology.ky": "Чутливість урожаю до посухи", "cp.thermal_thresholds.t_frost_damage_c": "Небезпечна температура морозу, °C",
      "cp.thermal_thresholds.t_heat_stress_c": "Поріг спеки, °C", "cp.nitrogen_balance.n_removal_kg_per_t": "Винос азоту, кг N/т",
      "cp.erosion_cover.rusle_c": "Захист ґрунту від ерозії", "cp.min_return_interval_years": "Пауза перед повторним посівом, років",
      "cp.economics.ref_yield_t_ha": "Урожай, т/га", "cp.economics.price_uah_t": "Ціна, грн/т", "cp.economics.cost_uah_ha": "Витрати, грн/га",
      "r.scoreHelp": "Індекс 0–100 лише порівнює показані варіанти за заданими вагами. Це не відсоток прибутковості, точності чи впевненості моделі.",
      "r.index": "відносний індекс", "r.dropped": "За вашими межами не знайшлося варіанта «{a}» — усі кандидати порушували: {r}.",
      "r.consOk": "Межі дотримано: {p} з {n} перевірених варіантів їм відповідали.", "r.reasons.income": "дохід", "r.reasons.risk": "ризик поганого року",
      "o.title": "Мої врожаї — звірка з реальністю (ML)", "o.add": "+ Додати рік", "o.run": "Врахувати мої врожаї й перерахувати",
      "o.export": "Зберегти у файл", "o.import": "Завантажити файл", "o.clear": "Очистити",
      "o.hint": "Внесіть, скільки реально зібрали на цьому полі в минулі роки. Модель знайде ті самі роки в погоді NASA, порівняє свій прогноз із вашим фактом і навчиться поправці: загальний рівень поля, окремих культур і чутливість до посухи, спеки й морозу. Дані зберігаються лише у вашому браузері.",
      "o.crop": "Культура", "o.year": "Рік збору", "o.yield": "Ваш урожай", "o.model": "Модель", "o.corr": "Після корекції", "o.diff": "Факт / модель",
      "o.saved": "Збережено для цього поля: {n} рядків.", "o.used": "Враховано {n} сезонів у розрахунку.", "o.none": "Поки немає даних — модель працює без корекції.",
      "o.level": "Рівень врожаїв поля: ×{f} до моделі (80% імовірно ×{lo}…×{hi}).", "o.cropF": "{c}: ×{f} (80%: ×{lo}…×{hi}), сезонів: {n}",
      "o.loo": "Перевірка «залиш один рік»: без корекції модель помилялася в середньому на {a}%, з корекцією — на {b}% (на роках, яких модель не бачила).",
      "o.looFew": "Для перевірки на невідомих роках потрібно щонайменше 3 сезони.", "o.looBad": "Корекція поки не покращує прогноз на невідомих роках — додайте більше років.",
      "o.slope.water": "Посуха б'є по вашому полю {d}, ніж вважає модель.", "o.slope.heat": "Спека б'є по вашому полю {d}, ніж вважає модель.",
      "o.slope.frost": "Заморозки шкодять {d}, ніж вважає модель.", "o.slope.late": "Пізня сівба шкодить {d}, ніж вважає модель.",
      "o.stronger": "сильніше", "o.weaker": "слабше", "o.noslope": "Чутливість до посухи, спеки й морозу поки не відрізняється від моделі (мало даних або все збігається).",
      "o.skip.year": "{c} {y}: немає погоди NASA за цей рік", "o.skip.crop": "{c} {y}: цієї культури немає у вашій поточній сівозміні того року",
      "o.skip.yield": "{c} {y}: некоректний урожай", "o.warn": "Корекція вчиться лише на вашому полі й лише для культур із вашими даними; іншим культурам передається тільки загальний рівень поля. Причини відхилень (сорт, добрива, бур'яни) модель не знає — вона лише враховує, що вони є.",
      "o.unitField": "т/га", "o.unitGarden": "кг/сотку", "o.badfile": "Файл не схожий на збережені врожаї FieldTwin.",
      "cat.vegetable": "Овочі", "cat.melon": "Баштанні",
      "w.preset.garden": "Стабільний урожай",

      "hero.eyebrow": "AgroZone · NASA Space Apps Challenge 2026 · Field Shift", "hero.title": "Сівозміни, що адаптуються",
      "hero.lead": "Оберіть своє поле — інструмент прожене поточну сівозміну й три альтернативи через 40+ років погоди NASA і покаже, що вони дають воді, ґрунту, азоту й доходу в типовий і поганий рік.",
      "hero.cta": "Почати з поля",
      "s1.tab": "Поле", "s2.tab": "Сівозміна", "s3.tab": "Пріоритети", "s4.tab": "Умови",
      "s1.title": "Де ваше поле?", "s1.hint": "Торкніться карти, щоб поставити точку, або обведіть контур поля. Можна вписати координати.",
      "s1.point": "Точка", "s1.polygon": "Контур поля", "s1.locate": "Моє місце", "s1.done": "Завершити контур", "s1.clear": "Очистити",
      "tw.title": "Поле з двійника", "tw.use": "Використати це поле і його сезони", "tw.other": "Інша ділянка", "tw.used": "Поле і сезони з двійника підставлено — перевірте сівозміну на кроці 2.",
      "tw.seasons": "сезони", "tw.none": "сезонів ще немає", "tw.back": "← Повернутися до двійника", "tw.ha": "га",
      "s1.lat": "Широта", "s1.lon": "Довгота", "s1.area": "Площа, га",
      "s1.soil": "Ґрунт", "s1.soilAuto": "Авто (SoilGrids)", "s1.soilPreset": "Тип ґрунту", "s1.soilManual": "Мій аналіз",
      "s1.soilType": "Тип ґрунту (Україна)", "s1.sand": "Пісок, %", "s1.clay": "Глина, %", "s1.om": "Гумус, %",
      "s1.slope": "Ухил поля", "s1.slopeAuto": "Авто (рельєф)", "s1.flat": "Рівне <1%", "s1.gentle": "Пологе 1–3%",
      "s1.moderate": "Схил 3–7%", "s1.steep": "Крутий >7%",
      "s1.polyHint": "Торкайтеся кутів поля, потім «Завершити контур».",
      "s2.title": "Що ви сієте зараз?", "s2.hint": "Вкажіть поточну сівозміну по роках (2–5 культур). Вона стане точкою відліку для порівняння.",
      "s2.add": "+ Додати рік", "s2.year": "Рік", "s2.crop": "Основна культура", "s2.cover": "Після неї покривна",
      "s2.noCover": "— без покривної —",
      "s3.title": "Яка ваша бізнес-ціль?", "s3.hint": "Оберіть, який результат має бути головним. AgroZone автоматично врахує дохідність, ризики, воду та стан ґрунту.",
      "s4.title": "Ваші умови", "s4.irr": "Полив", "s4.rainfed": "Без поливу", "s4.limited": "Обмежений", "s4.full": "Повний",
      "s4.quota": "Ліміт води, мм на рік", "s4.till": "Обробіток ґрунту", "s4.conv": "Оранка", "s4.reduced": "Мінімальний", "s4.notill": "No-till",
      "s4.residues": "Солома й рештки лишаються на полі", "s4.equip": "Техніка, яка у вас є",
      "s4.eqGrain": "Зернова сівалка й комбайн", "s4.eqRow": "Просапна (кукурудза, соняшник, соя)", "s4.eqRoot": "Бурякова / картопляна",
      "s4.eqForage": "Кормова (косарка, прес)", "s4.allow": "Що можна пропонувати", "s4.legumes": "Бобові (горох, соя, нут…)",
      "s4.covers": "Покривні й проміжні культури", "s4.perennials": "Багаторічні трави (люцерна, еспарцет)",
      "s4.exclude": "Виключити культури (немає ринку / не хочу)", "s4.econ": "Ціни, витрати, врожайність",
      "s4.econHint": "Орієнтовні значення для України 2025/26. Підставте свої — рейтинг перерахується.",
      "s4.more": "Схил і ерозія (додатково)", "s4.slopeLen": "Довжина схилу для ерозії, м", "s4.slopeManual": "Свій ухил, % (замість автоматичного)",
      "s4.cropCol": "Культура", "s4.yieldCol": "Урожай, т/га", "s4.priceCol": "Ціна, грн/т", "s4.costCol": "Витрати, грн/га",
      next: "Далі", back: "Назад", run: "Порівняти сівозміни",
      "p.power": "Завантажую NASA POWER з 1981 року", "p.soil": "Ґрунт і рельєф поля",
      "p.screen": "Перевіряю кожну культуру на погоді вашого поля", "p.sim": "Моделюю сівозміни щодня на 40+ роках",
      "r.title": "Результати для вашого поля", "r.edit": "Змінити дані",
      "sc.title": "А якщо клімат зміниться?", "sc.hint": "Пересуньте повзунки — модель перерахує всі сівозміни на тих самих 40+ роках погоди зі зміненими опадами й температурою.",
      "sc.rain": "Опади", "sc.temp": "Температура", "sc.preset": "Стрес-тест: −20% опадів, +2 °C", "sc.reset": "Скинути",
      "sc.tag": "Сценарій: опади {p}, температура {t}",
      "ch.radar": "Сильні та слабкі сторони сівозмін", "ch.rotationGroup": "Порівняння сівозмін",
      "ch.climateGroup": "Історичні зміни клімату", "ch.bareTitle": "Коли поле залишається без покриву?",
      "ch.bareHint": "Частка календарних днів із модельним рослинним покривом менше 30%.",
      "ch.stressTitle": "Коли рослинам найбільше бракує води?",
      "ch.stressHint": "Середній індекс 1 − Ks лише за дні активного росту: 0 — стресу немає, 1 — максимальний стрес.",
      "ch.frostTitle": "Сезонний індикатор морозу",
      "ch.frostHint": "Частка історичних років, коли в місяці був хоча б один день із Tmin нижче −2 °C. Сівозміна не змінює цю кліматичну ймовірність.",
      "ch.waterTrendTitle": "Як змінюється кліматичний водний баланс?",
      "ch.waterTrendHint": "Опади мінус еталонна евапотранспірація (ET₀) за квітень–вересень. Це не потреба конкретної культури в поливі.",
      "ch.heatTrendTitle": "Як змінюється кількість спекотних днів?",
      "ch.heatTrendHint": "Кількість днів із максимальною добовою температурою Tmax понад 30 °C за квітень–вересень.",
      "ch.values": "Переглянути точні значення",
      "sat.title": "Рослинність за даними MODIS",
      "sat.hint": "NDVI та EVI за останні 3 роки з NASA ORNL DAAC, роздільність 250 м. Дані завантажуються окремо від розрахунку сівозмін.",
      "sat.start": "Завантажити MODIS",
      "sat.ndvi": "MODIS NDVI / EVI",
      "sat.submitted": "Завантажую дані NASA ORNL…",
      "sat.processing": "Завантаження MODIS триває…",
      "sat.done": "Дані MODIS отримано.",
      "sat.error": "Помилка: ",
      "sat.later": "Дані ще завантажуються. Натисніть кнопку пізніше, щоб перевірити результат.",
      "sat.expired": "Аналіз більше недоступний. Виконайте розрахунок повторно.",
      "sat.bare": "Місяці з низьким рослинним покривом за NDVI: {m}",
      "err.timeout": "Сервер не відповів за 45 секунд. Спробуйте ще раз — NASA POWER або SoilGrids можуть бути тимчасово недоступними.",
      "f.tagline": "Обґрунтовані рішення для стійких сівозмін.",
      "f.project": "Про проєкт",
      "f.created": "Створено",
      "f.disclaimer": "Інструмент підтримує, але не замінює рішення фермера, огляд поля чи консультацію агронома.",
      "f.hb": "Ядро поливу HydroBrain створено на Lviv Data Science Summer School 2026.",
      "f.sources": "Джерела даних",
      "f.sourceWeather": "щоденна погода", "f.sourceSoil": "властивості ґрунту",
      "f.sourceTerrain": "рельєф Copernicus DEM", "f.sourceModis": "MODIS NDVI/EVI, додаткова перевірка",
      "f.usedSources": "У цьому розрахунку:",
      "c.water": "Вода", "c.income": "Дохід", "c.soc": "Вуглець ґрунту", "c.erosion": "Ерозія", "c.nitrogen": "Азот", "c.risk": "Ризик",
      "cl.deficit": "Дефіцит вологи, мм/рік", "cl.irrigation": "Потреба в поливі, мм/рік", "cl.income": "Модельна маржа, грн/га",
      "cl.soc": "Зміна запасу органічного вуглецю за 10 років, т C/га", "cl.erosion": "Модельні втрати ґрунту від ерозії, т/га/рік",
      "cl.nitrogen": "Біологічний баланс азоту, кг N/га/рік", "cl.risk": "Модельні втрати врожаю, %", "cl.bare_days": "Дні без рослинного покриву, днів/рік",
      "u.water": "мм/рік", "u.deficit": "мм/рік", "u.irrigation": "мм/рік", "u.income": "грн/га", "u.soc": "т C/га", "u.erosion": "т/га/рік", "u.nitrogen": "кг N/га/рік", "u.risk": "%", "u.bare_days": "днів/рік",
      "t.metric": "Показник", "t.p50": "Типовий рік", "t.bad": "Несприятливий рік", "t.delta": "Різниця до поточної: типовий рік",
      "tab.why": "Чому", "tab.evidence": "Докази NASA", "tab.benefits": "Вигоди", "tab.gaps": "Прогалини", "tab.risks": "Ризики",
      "crops.title": "Культури всередині сівозміни", "crops.ry": "Індекс урожаю P50 / P10", "crops.def": "Дефіцит, мм",
      "crops.irr": "Полив, мм", "crops.frost": "Мороз", "best": "Рекомендований за вашими пріоритетами", "rank": "Місце",
      "fs.climate": "Клімат", "fs.soil": "Ґрунт", "fs.slope": "Ухил", "fs.soc": "Вуглець 0–30 см",
      "fs.years": "{a}–{b}, {n} р.", "fs.precip": "опади {p} мм · ETo {e} мм · {t} °C",
      "fs.soilTxt": "пісок {s}% · глина {c}% · гумус {o}%", "fs.awc": "доступна волога {a} мм/м",
      "fs.evaluated": "Оцінено {n} варіантів сівозмін", "fs.time": "дані {d} с · модель {m} с",
      "err.point": "Поставте точку або контур поля на карті (крок 1).", "err.rot": "Додайте щонайменше 2 культури поточної сівозміни (крок 2).",
      "err.net": "Не вдалося отримати відповідь сервера: ", "err.render": "Аналіз завершено, але не вдалося відобразити результат: ", "err.noResults": "Немає варіантів для відображення. Послабте обмеження і повторіть аналіз.",
      "w.preset.bal": "Збалансований результат", "w.preset.water": "Економія води", "w.preset.income": "Пріоритет — вища маржа", "w.preset.soil": "Збереження ґрунту",
      "prov.lit": "LITERATURE", "prov.heur": "HEURISTIC", "months": ["Січ", "Лют", "Бер", "Кві", "Тра", "Чер", "Лип", "Сер", "Вер", "Жов", "Лис", "Гру"],
      "ch.bareCur": "Поточна", "ch.bareBest": "Рекомендована", "ch.stressCur": "Поточна",
      "ch.stressBest": "Рекомендована", "ch.frost": "Ймовірність морозу <−2 °C", "ch.pe": "Опади − ET₀", "ch.hot": "Дні з Tmax >30 °C",
      "ch.trendLine": "тренд",
    },
    en: {
      "doc.title": "AgroZone — crop rotations that adapt",
      "pdf.download": "Download PDF", "pdf.loading": "Preparing PDF…", "pdf.done": "PDF ready to download.", "pdf.error": "Could not create the PDF. Please try again.",
      "s4.manure": "Organic fertiliser (manure, compost)", "s4.man0": "None", "s4.man10": "≈10 t/ha per year (100 kg per are)",
      "s4.man20": "≈20 t/ha per year (200 kg per are)", "s4.man40": "≈40 t/ha per year (400 kg per are)",
      "s4.manureHint": "Manure and compost turn into humus about 2.5× more efficiently than straw (ICBM: 0.31 vs 0.125) and add nitrogen (~5 kg N per tonne). Mineral fertiliser is not modelled.",
      "nav.app": "Analysis", "nav.guide": "Guide", "nav.twin": "Digital twin", "nav.greenhouse": "Greenhouse", "nav.ml": "Physics + data", "nav.agrozone": "Crop rotation · AgroZone", "f.projects": "Three projects", "az.team": "Team:", "nav.data": "My irrigation data", "nav.fields": "My fields", "brand.rotation": "AgroZone", "ux.novice": "Simple", "ux.expert": "Advanced", "g.loading": "Loading the guide…",
      "s1.scale": "What do you have?", "s1.scaleField": "A field — hectares, machinery", "s1.scaleGarden": "A garden plot — ares (sotky), hand work",
      "s1.scaleHint": "Crops are the same in both (watermelon can be a field crop or a garden crop). The switch only changes units (ha or ares), default equipment, tillage and watering.",
      "s1.areaGarden": "Area, ares (sotky)",
      "s3.strategy": "Evaluation strategy",
      "s3.strategy.bal": "Compares income, stability, water use and soil condition without making one factor dominant.",
      "s3.strategy.income": "Prioritises gross margin while still controlling crop-failure risk and water deficit.",
      "s3.strategy.water": "Favours rotations that need less water and remain more resilient during drought.",
      "s3.strategy.soil": "Prioritises soil-carbon growth, lower erosion and a healthier nitrogen balance.",
      "s3.strategy.garden": "Prioritises a stable harvest in a bad year and keeps water use under control.",
      "s3.limits": "Limits you will not break", "s3.limitsHint": "Weights say what is better; limits say what is not acceptable. An option that breaks a limit is not offered at all.",
      "s3.minIncome": "Income (gross margin) in a typical year", "s3.incAny": "no limit", "s3.inc80": "at least 80% of the current rotation",
      "s3.inc90": "at least 90% of the current rotation", "s3.inc100": "at least as now",
      "s3.risk": "Protection against crop failure", "s3.riskHint": "Show only options whose predicted yield loss in an adverse year is no greater than in the current rotation.", "s3.covers": "Green manure and cover crops",
      "s3.covNone": "Do not suggest", "s3.covSlopes": "Only on slopes (against erosion)", "s3.covGap": "Yes, wherever there is a gap between crops",
      "s3.covHint": "A cover crop is sown only in the gap between harvests and never replaces a cash crop. It protects soil and adds carbon but costs money (seed, sowing) and earns nothing — so it is your call.",
      "s3.must": "Keep a crop in every option (contract, market, habit)", "s3.mustHint": "Mark up to 3 crops — every suggested rotation will contain them.",
      "s3.exact": "Exact weights (Advanced mode)", "s3.exactHint": "Sliders replace the ready-made strategy. Weights are normalised to 100%.", "s3.backRank": "Back to the ready-made strategy", "s3.total": "Total",
      "s3.sliderTxt": "Exact slider weights are used.",
      "s4.irrHint": "Rain and snow always come from NASA POWER for every day of 40+ years. Irrigation only adds water when the soil dries below the safe level. “Limited” means a yearly water quota; “Full” means water as needed.",
      "s4.quotaHint": "1 mm = 10 m³ per hectare = 100 L per are.", "s4.method": "How you water", "s4.mSurface": "Hose, can, furrows",
      "s4.mSprinkler": "Sprinkler", "s4.mDrip": "Drip",
      "s4.methodHint": "Not all water reaches the roots: efficiency ≈ 60% for hose/furrows, 75% sprinkler, 90% drip (FAO). The model counts the water taken from the source.",
      "s4.mulch": "Mulch", "s4.mNone": "None", "s4.mOrganic": "Organic (straw, grass, wood chips)", "s4.mPlastic": "Plastic film / fleece (vegetables)",
      "s4.mulchHint": "Organic mulch on half of the surface cuts soil evaporation by about a quarter and protects against erosion; plastic under vegetables lowers water use by 10–30% (FAO-56, Ch. 10).",
      "s4.equipHint": "Only crops you can sow and harvest are suggested. Without a tractor no trailed machinery; without a combine no grain crops; “hand work” opens vegetables, potato and beans.",
      "s4.eqTractor": "Tractor", "s4.eqTractorH": "pulls the plough, cultivator, drill — needed for all trailed machinery",
      "s4.eqGrainH": "wheat, barley, rye, rapeseed, pea, buckwheat, millet", "s4.eqRowH": "precision planter, inter-row cultivator",
      "s4.eqRootH": "planter and digger", "s4.eqForageH": "alfalfa, sainfoin, sudangrass", "s4.eqVeg": "Vegetable / melon",
      "s4.eqVegH": "transplanter, harvest crew — watermelon, tomato, cabbage", "s4.eqHand": "Hand work / walk-behind tractor",
      "s4.eqHandH": "spade, hoe, two-wheel tractor — garden, vegetables, potato, beans",
      "s4.slopeHelp": "Erosion depends on how steep the field is and how far the water runs. If your field is flat, leave this alone.",
      "s4.slopeLenHint": "The distance rain water runs down the field until it reaches a hollow, ditch, road or shelter belt. Not the field length! Typically 50–150 m; in a garden — the bed length down the slope.",
      "s4.slopeManualHint": "1% slope = 1 m drop per 100 m. Leave empty to use terrain (DEM) or the class from step 1.",
      "till.field.conventional": "Ploughing", "till.field.reduced": "Reduced (disc, chisel)", "till.field.no_till": "No-till",
      "till.garden.conventional": "Digging with a spade / tiller", "till.garden.reduced": "Loosening without turning (fork, flat cutter)",
      "till.garden.no_till": "No-dig",
      "till.hint": "Tillage changes how well the soil is protected from wash-off: C factor 1 for ploughing, 0.35 reduced, 0.25 no-till (Panagos et al., 2015).",
      "x.params": "Calculation settings", "x.paramsHint": "Change only the values you know. Leave the rest unchanged.",
      "x.reset": "Restore defaults", "x.changed": "Changed: {n}", "x.crops": "Crop settings",
      "x.cropsHint": "Choose a crop and enter the values you know.",
      "x.crop": "Crop", "x.name": "Parameter", "x.value": "Value", "x.range": "Range", "x.src": "Source",
      "xg.water": "Water and snow", "xg.irrigation": "Irrigation and mulch", "xg.yield": "Yield and timing", "xg.erosion": "Soil protection",
      "xg.carbon": "Soil fertility", "xg.scoring": "Ranking", "xg.ml": "Correction from your yields",
      "cp.sowing.month": "Sowing month", "cp.sowing.day": "Sowing day", "cp.water_phenology.kc_ini": "Water use at the start", "cp.water_phenology.kc_mid": "Water use at mid-season",
      "cp.water_phenology.kc_end": "Water use at the end", "cp.water_phenology.stage_days.0": "Initial stage, days", "cp.water_phenology.stage_days.1": "Development, days",
      "cp.water_phenology.stage_days.2": "Mid-season, days", "cp.water_phenology.stage_days.3": "Late season, days",
      "cp.water_phenology.root_depth_m": "Root depth, m", "cp.water_phenology.depletion_p": "Allowed soil drying",
      "cp.water_phenology.ky": "Yield sensitivity to drought", "cp.thermal_thresholds.t_frost_damage_c": "Damaging frost temperature, °C",
      "cp.thermal_thresholds.t_heat_stress_c": "Heat threshold, °C", "cp.nitrogen_balance.n_removal_kg_per_t": "N removal, kg N/t",
      "cp.erosion_cover.rusle_c": "Soil protection from erosion", "cp.min_return_interval_years": "Years before planting again",
      "cp.economics.ref_yield_t_ha": "Yield, t/ha", "cp.economics.price_uah_t": "Price, UAH/t", "cp.economics.cost_uah_ha": "Costs, UAH/ha",
      "r.scoreHelp": "The 0–100 index only compares the displayed options using the selected weights. It is not a percentage of profitability, accuracy or model confidence.",
      "r.index": "relative index", "r.dropped": "No “{a}” option met your limits — every candidate broke: {r}.",
      "r.consOk": "Limits respected: {p} of {n} tested options met them.", "r.reasons.income": "income", "r.reasons.risk": "bad-year risk",
      "o.title": "My yields — reality check (ML)", "o.add": "+ Add a year", "o.run": "Use my yields and recalculate",
      "o.export": "Save to file", "o.import": "Load file", "o.clear": "Clear",
      "o.hint": "Enter what you actually harvested on this field in past years. The model finds the same years in the NASA weather, compares its prediction with your result and learns a correction: the field's yield level, crop levels and the sensitivity to drought, heat and frost. The data stay in your browser only.",
      "o.crop": "Crop", "o.year": "Harvest year", "o.yield": "Your yield", "o.model": "Model", "o.corr": "Corrected", "o.diff": "Actual / model",
      "o.saved": "Saved for this field: {n} rows.", "o.used": "{n} seasons used in the calculation.", "o.none": "No data yet — the model runs without a correction.",
      "o.level": "Field yield level: ×{f} of the model (80% likely ×{lo}…×{hi}).", "o.cropF": "{c}: ×{f} (80%: ×{lo}…×{hi}), seasons: {n}",
      "o.loo": "Leave-one-year-out check: without correction the model was off by {a}% on average, with correction by {b}% (on years it had not seen).",
      "o.looFew": "Testing on unseen years needs at least 3 seasons.", "o.looBad": "The correction does not yet improve predictions of unseen years — add more years.",
      "o.slope.water": "Drought hits your field {d} than the model assumes.", "o.slope.heat": "Heat hits your field {d} than the model assumes.",
      "o.slope.frost": "Frost does {d} damage than the model assumes.", "o.slope.late": "Late sowing does {d} damage than the model assumes.",
      "o.stronger": "harder", "o.weaker": "less", "o.noslope": "Sensitivity to drought, heat and frost does not differ from the model yet (little data, or everything matches).",
      "o.skip.year": "{c} {y}: no NASA weather for this year", "o.skip.crop": "{c} {y}: this crop was not in your current rotation that year",
      "o.skip.yield": "{c} {y}: invalid yield", "o.warn": "The correction learns only from your field and only for crops with your data; other crops get the field level only. The model does not know the causes (variety, fertiliser, weeds) — it only accounts for the fact that they exist.",
      "o.unitField": "t/ha", "o.unitGarden": "kg/are", "o.badfile": "This file does not look like saved FieldTwin yields.",
      "cat.vegetable": "Vegetables", "cat.melon": "Melons & gourds",
      "w.preset.garden": "Stable harvest",

      "hero.eyebrow": "AgroZone · NASA Space Apps Challenge 2026 · Field Shift", "hero.title": "Crop rotations that adapt",
      "hero.lead": "Pick your field — the tool runs your current rotation and three alternatives through 40+ years of NASA weather and shows what they mean for water, soil, nitrogen and income in a typical and a bad year.",
      "hero.cta": "Start with your field",
      "s1.tab": "Field", "s2.tab": "Rotation", "s3.tab": "Priorities", "s4.tab": "Constraints",
      "s1.title": "Where is your field?", "s1.hint": "Tap the map to drop a pin or outline the field. You can also type coordinates.",
      "s1.point": "Pin", "s1.polygon": "Field outline", "s1.locate": "My location", "s1.done": "Finish outline", "s1.clear": "Clear",
      "tw.title": "Field from the twin", "tw.use": "Use this field and its seasons", "tw.other": "Another plot", "tw.used": "The field and seasons from the twin are filled in — check the rotation on step 2.",
      "tw.seasons": "seasons", "tw.none": "no seasons yet", "tw.back": "← Back to the twin", "tw.ha": "ha",
      "s1.lat": "Latitude", "s1.lon": "Longitude", "s1.area": "Area, ha",
      "s1.soil": "Soil", "s1.soilAuto": "Auto (SoilGrids)", "s1.soilPreset": "Soil type", "s1.soilManual": "My soil test",
      "s1.soilType": "Soil type (Ukraine)", "s1.sand": "Sand, %", "s1.clay": "Clay, %", "s1.om": "Organic matter, %",
      "s1.slope": "Field slope", "s1.slopeAuto": "Auto (terrain)", "s1.flat": "Flat <1%", "s1.gentle": "Gentle 1–3%",
      "s1.moderate": "Sloping 3–7%", "s1.steep": "Steep >7%",
      "s1.polyHint": "Tap the field corners, then “Finish outline”.",
      "s2.title": "What do you grow now?", "s2.hint": "Enter your current rotation year by year (2–5 crops). It is the reference for the comparison.",
      "s2.add": "+ Add a year", "s2.year": "Year", "s2.crop": "Main crop", "s2.cover": "Cover crop after it", "s2.noCover": "— no cover crop —",
      "s3.title": "What is your business objective?", "s3.hint": "Choose the outcome that matters most. AgroZone will automatically account for profitability, risk, water use and soil condition.",
      "s4.title": "Your constraints", "s4.irr": "Irrigation", "s4.rainfed": "Rainfed", "s4.limited": "Limited quota", "s4.full": "Full",
      "s4.quota": "Water quota, mm per year", "s4.till": "Tillage", "s4.conv": "Ploughing", "s4.reduced": "Reduced", "s4.notill": "No-till",
      "s4.residues": "Straw and residues stay on the field", "s4.equip": "Equipment you have",
      "s4.eqGrain": "Grain drill & combine", "s4.eqRow": "Row-crop (maize, sunflower, soy)", "s4.eqRoot": "Beet / potato harvester",
      "s4.eqForage": "Forage (mower, baler)", "s4.allow": "What may be suggested", "s4.legumes": "Legumes (pea, soybean, chickpea…)",
      "s4.covers": "Cover and catch crops", "s4.perennials": "Perennial forage (alfalfa, sainfoin)",
      "s4.exclude": "Exclude crops (no market / not wanted)", "s4.econ": "Prices, costs, yields",
      "s4.econHint": "Indicative Ukrainian 2025/26 values. Enter your own — the ranking updates.",
      "s4.more": "Slope and erosion (optional)", "s4.slopeLen": "Slope length for erosion, m", "s4.slopeManual": "Your slope, % (instead of automatic)",
      "s4.cropCol": "Crop", "s4.yieldCol": "Yield, t/ha", "s4.priceCol": "Price, UAH/t", "s4.costCol": "Costs, UAH/ha",
      next: "Next", back: "Back", run: "Compare rotations",
      "p.power": "Loading NASA POWER since 1981", "p.soil": "Field soil and terrain",
      "p.screen": "Testing every crop on your field's weather", "p.sim": "Simulating rotations day by day over 40+ years",
      "r.title": "Results for your field", "r.edit": "Edit inputs",
      "sc.title": "What if the climate shifts?", "sc.hint": "Move the sliders — the model re-runs every rotation on the same 40+ years of weather with changed rainfall and temperature.",
      "sc.rain": "Rainfall", "sc.temp": "Temperature", "sc.preset": "Stress test: −20% rain, +2 °C", "sc.reset": "Reset",
      "sc.tag": "Scenario: rain {p}, temperature {t}",
      "ch.radar": "Strengths and weaknesses of rotations", "ch.rotationGroup": "Rotation comparison",
      "ch.climateGroup": "Historical climate changes", "ch.bareTitle": "When is the field left without cover?",
      "ch.bareHint": "Share of calendar days with modelled plant cover below 30%.",
      "ch.stressTitle": "When do crops lack water most?",
      "ch.stressHint": "Mean 1 − Ks index on active crop days only: 0 means no stress and 1 means maximum stress.",
      "ch.frostTitle": "Seasonal frost indicator",
      "ch.frostHint": "Share of historical years with at least one day below −2 °C Tmin in the month. The rotation does not change this climate probability.",
      "ch.waterTrendTitle": "How is the climatic water balance changing?",
      "ch.waterTrendHint": "Precipitation minus reference evapotranspiration (ET₀) for April–September. This is not crop-specific irrigation demand.",
      "ch.heatTrendTitle": "How is the number of hot days changing?",
      "ch.heatTrendHint": "Number of days with daily maximum temperature Tmax above 30 °C in April–September.",
      "ch.values": "View exact values",
      "sat.title": "Vegetation from MODIS",
      "sat.hint": "NDVI and EVI for the last 3 years from NASA ORNL DAAC, at 250 m resolution. Loaded separately from the crop rotation analysis.",
      "sat.start": "Load MODIS",
      "sat.ndvi": "MODIS NDVI / EVI",
      "sat.submitted": "Loading NASA ORNL data…",
      "sat.processing": "MODIS download is in progress…",
      "sat.done": "MODIS data received.",
      "sat.error": "Error: ",
      "sat.later": "Data is still loading. Click the button later to check the result.",
      "sat.expired": "This analysis is no longer available. Run the analysis again.",
      "sat.bare": "Months with low vegetation cover by NDVI: {m}",
      "err.timeout": "The server did not respond within 45 seconds. Please try again; NASA POWER or SoilGrids may be temporarily unavailable.",
      "f.tagline": "Evidence-informed decisions for resilient crop rotations.",
      "f.project": "About the project",
      "f.created": "Created by",
      "f.disclaimer": "This tool supports — and does not replace — farmer judgment, field scouting or agronomic advice.",
      "f.hb": "The HydroBrain irrigation core was built at the Lviv Data Science Summer School 2026.",
      "f.sources": "Data sources",
      "f.sourceWeather": "daily weather", "f.sourceSoil": "soil properties",
      "f.sourceTerrain": "Copernicus DEM terrain", "f.sourceModis": "MODIS NDVI/EVI, optional cross-check",
      "f.usedSources": "Used in this analysis:",
      "c.water": "Water", "c.income": "Income", "c.soc": "Soil carbon", "c.erosion": "Erosion", "c.nitrogen": "Nitrogen", "c.risk": "Risk",
      "cl.deficit": "Moisture deficit, mm/year", "cl.irrigation": "Irrigation requirement, mm/year", "cl.income": "Modelled gross margin, UAH/ha",
      "cl.soc": "Change in soil organic-carbon stock over 10 years, t C/ha", "cl.erosion": "Modelled soil loss from erosion, t/ha/year",
      "cl.nitrogen": "Biological nitrogen balance, kg N/ha/year", "cl.risk": "Modelled yield loss, %", "cl.bare_days": "Days without plant cover, days/year",
      "u.water": "mm/yr", "u.deficit": "mm/yr", "u.irrigation": "mm/yr", "u.income": "UAH/ha", "u.soc": "t C/ha", "u.erosion": "t/ha/yr", "u.nitrogen": "kg N/ha/yr", "u.risk": "%", "u.bare_days": "days/yr",
      "t.metric": "Metric", "t.p50": "Typical year", "t.bad": "Adverse year", "t.delta": "Difference vs current: typical year",
      "tab.why": "Why", "tab.evidence": "NASA evidence", "tab.benefits": "Benefits", "tab.gaps": "Gaps", "tab.risks": "Risks",
      "crops.title": "Crops inside the rotation", "crops.ry": "Yield index P50 / P10", "crops.def": "Deficit, mm",
      "crops.irr": "Irrigation, mm", "crops.frost": "Frost", "best": "Recommended for your priorities", "rank": "Rank",
      "fs.climate": "Climate", "fs.soil": "Soil", "fs.slope": "Slope", "fs.soc": "Carbon 0–30 cm",
      "fs.years": "{a}–{b}, {n} yr", "fs.precip": "rain {p} mm · ETo {e} mm · {t} °C",
      "fs.soilTxt": "sand {s}% · clay {c}% · OM {o}%", "fs.awc": "available water {a} mm/m",
      "fs.evaluated": "{n} rotation options evaluated", "fs.time": "data {d} s · model {m} s",
      "err.point": "Drop a pin or outline the field on the map (step 1).", "err.rot": "Add at least 2 crops of your current rotation (step 2).",
      "err.net": "No answer from the server: ", "err.render": "The analysis finished, but the result could not be displayed: ", "err.noResults": "There are no options to display. Relax the constraints and run the analysis again.",
      "w.preset.bal": "Balanced performance", "w.preset.water": "Water efficiency", "w.preset.income": "Priority — higher margin", "w.preset.soil": "Soil conservation",
      "prov.lit": "LITERATURE", "prov.heur": "HEURISTIC", "months": ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
      "ch.bareCur": "Current", "ch.bareBest": "Recommended", "ch.stressCur": "Current",
      "ch.stressBest": "Recommended", "ch.frost": "Chance of frost <−2 °C", "ch.pe": "Rain − ET₀", "ch.hot": "Days with Tmax >30 °C",
      "ch.trendLine": "trend",
    },
  };
  const EXPERT_COPY = {
    uk: {
      "s1.scaleHint": "Змінює одиниці площі й початкові налаштування техніки та поливу.",
      "s3.strategy.bal": "Баланс доходу, ризику, води та стану ґрунту.",
      "s3.strategy.income": "Більша маржа з урахуванням ризику й води.",
      "s3.strategy.water": "Менше води, вища стійкість до посухи.",
      "s3.strategy.soil": "Родючість, захист від ерозії та баланс азоту.",
      "s3.strategy.garden": "Стабільний урожай і ощадний полив.",
      "s3.limitsHint": "Варіанти, що порушують ці межі, не показуємо.",
      "s3.riskHint": "Втрати в поганий рік — не більші, ніж зараз.",
      "s3.covHint": "Між основними культурами. Захищають ґрунт, але додають витрати.",
      "s3.must": "Обов'язкові культури", "s3.exact": "Ваги критеріїв",
      "s4.irrHint": "Без поливу, з річним лімітом або за потребою. Опади враховуються завжди.",
      "s4.methodHint": "До коріння доходить приблизно 60% / 75% / 90% води відповідно.",
      "s4.mulchHint": "Зменшує випаровування та захищає ґрунт.",
      "s4.manureHint": "Додають вуглець і азот. Мінеральні добрива не враховуються.",
      "s4.equipHint": "Позначте доступну техніку — вона визначає вибір культур.",
      "s4.eqTractorH": "для причіпної техніки", "s4.eqVegH": "для висадки та збирання овочів",
      "s4.eqHandH": "для городніх культур", "s4.exclude": "Виключені культури",
      "s4.slopeHelp": "Для рівного поля залиште стандартні значення.",
      "s4.slopeLenHint": "Шлях стоку вниз по схилу до канави чи іншої перешкоди. Типово 50–150 м.",
      "s4.slopeManualHint": "1% = 1 м перепаду на 100 м. Порожньо — визначимо автоматично.",
      "till.hint": "Менше обробітку — кращий захист від змиву.",
      "r.scoreHelp": "Індекс 0–100 лише порівнює показані варіанти за заданими вагами. Це не відсоток прибутковості, точності чи впевненості моделі.",
      "sc.hint": "Змініть опади й температуру, щоб перевірити стійкість сівозмін.",
      "o.title": "Мої врожаї", "o.hint": "Додайте врожаї минулих років для уточнення моделі. Записи зберігаються у вашому браузері.",
    },
    en: {
      "s1.scaleHint": "Changes area units and default equipment and irrigation settings.",
      "s3.strategy.bal": "Balance income, risk, water and soil health.",
      "s3.strategy.income": "Higher margin with risk and water taken into account.",
      "s3.strategy.water": "Less water, better drought resilience.",
      "s3.strategy.soil": "Soil fertility, erosion protection and nitrogen balance.",
      "s3.strategy.garden": "Reliable yields and efficient watering.",
      "s3.limitsHint": "Options that exceed these limits are excluded.",
      "s3.riskHint": "Bad-year losses no higher than your current rotation.",
      "s3.covHint": "Grown between main crops. Protect soil but add costs.",
      "s3.must": "Required crops", "s3.exact": "Criteria weights",
      "s4.irrHint": "Rainfed, annual water limit, or as needed. Rainfall is always included.",
      "s4.methodHint": "About 60% / 75% / 90% of water reaches the roots, respectively.",
      "s4.mulchHint": "Reduces evaporation and protects soil.",
      "s4.manureHint": "Adds carbon and nitrogen. Mineral fertilisers are not included.",
      "s4.equipHint": "Select available equipment to determine suitable crops.",
      "s4.eqTractorH": "for trailed equipment", "s4.eqVegH": "for planting and harvesting vegetables",
      "s4.eqHandH": "for garden crops", "s4.exclude": "Excluded crops",
      "s4.slopeHelp": "For flat land, keep the defaults.",
      "s4.slopeLenHint": "Runoff path downhill to a ditch or other barrier. Typically 50–150 m.",
      "s4.slopeManualHint": "1% = 1 m fall over 100 m. Leave blank for automatic detection.",
      "till.hint": "Less tillage provides better protection against erosion.",
      "r.scoreHelp": "The 0–100 index only compares the displayed options using the selected weights. It is not a percentage of profitability, accuracy or model confidence.",
      "sc.hint": "Change rainfall and temperature to test rotation resilience.",
      "o.title": "My yields", "o.hint": "Add past yields to refine the model. Records are stored in your browser.",
    },
  };
  let lang = store.get("agz-lang") || store.get("fs-lang") || "uk";
  const t = (k, vars) => {
    let s = (document.body.dataset.ux === "expert" ? EXPERT_COPY[lang]?.[k] : null) ?? T[lang]?.[k] ?? T.uk[k] ?? k;
    if (vars) for (const [a, b] of Object.entries(vars)) s = s.replace("{" + a + "}", b);
    return s;
  };
  const nf = (v, d = 0) => (v == null || !isFinite(v)) ? "—" :
    new Intl.NumberFormat(lang === "uk" ? "uk-UA" : "en-US", { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // ------------------------------------------------------------------ constants
  const CRIT = ["water", "income", "soc", "erosion", "nitrogen", "risk"];
  const HIGHER = { water: false, income: true, soc: true, erosion: false, nitrogen: true, risk: false, bare_days: false };
  const FAM = { Poaceae: "#c8962e", Fabaceae: "#2f9e5a", Asteraceae: "#e3b505", Brassicaceae: "#5f86d6", Amaranthaceae: "#b04a6b",
    Solanaceae: "#7b5ea7", Linaceae: "#3aa0b5", Boraginaceae: "#8e6bd1" };
  const ARCH_COLOR = { light: { baseline: "#8a7f6f", water_smart: "#2c6e8f", soil_builder: "#116530", balanced: "#c98a1b" },
    dark: { baseline: "#a89e8c", water_smart: "#6db3d6", soil_builder: "#2ea359", balanced: "#e7b04a" } };
  const ICONS = {
    water: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11Z"/>',
    income: '<circle cx="12" cy="12" r="8"/><path d="M14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.4 0-2.5.8-2.5 2s1.1 1.6 2.5 2 2.5.8 2.5 2-1.1 2-2.5 2c-1 0-2-.5-2.5-1.5M12 6.5v1.5M12 16v1.5"/>',
    soc: '<path d="M3 15h18M3 19h18M7 15c0-4 2-7 5-9 3 2 5 5 5 9"/><path d="M12 6v9"/>',
    erosion: '<path d="M3 17c3-3 5 0 8-2s4-4 7-3 3 2 3 2M3 21h18M6 11l2-2M10 9l2-2"/>',
    nitrogen: '<path d="M7 18V6l10 12V6"/>',
    risk: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z"/><path d="M12 8v5M12 16v.5"/>',
  };
  const PROV = {
    water: ["lit", "heur"], income: ["heur"], soc: ["lit", "heur"], erosion: ["lit", "heur"], nitrogen: ["heur"], risk: ["lit", "heur"], bare_days: ["heur"],
  };
  const PROV_NOTE = {
    uk: { water: "Метод: FAO-56 (Allen et al., 1998). Тривалості фаз для України — HEURISTIC.", income: "Ціни, витрати й врожайність — HEURISTIC, редагуються.",
      soc: "ICBM (Andrén & Kätterer, 1997), рештки IPCC 2006 т.11.2; кліматична поправка Q10 — HEURISTIC.",
      erosion: "RUSLE: C — Panagos et al. 2015; K — Williams 1995; R — Renard & Freimund 1994 (калібровано в США); довжина схилу — HEURISTIC.",
      nitrogen: "Фіксація й винос азоту — HEURISTIC (діапазони Herridge 2008, Peoples 2009). Добрива не враховано.",
      risk: "FAO-33 Ky (Doorenbos & Kassam, 1979); штрафи за жару, мороз і пізню сівбу — HEURISTIC.", bare_days: "Покриття з Kc за адаптацією рівн. 76 FAO-56 — HEURISTIC." },
    en: { water: "Method: FAO-56 (Allen et al., 1998). Ukrainian stage lengths are HEURISTIC.", income: "Prices, costs and yields are HEURISTIC and editable.",
      soc: "ICBM (Andrén & Kätterer, 1997), IPCC 2006 Table 11.2 residues; Q10 climate factor is HEURISTIC.",
      erosion: "RUSLE: C — Panagos et al. 2015; K — Williams 1995; R — Renard & Freimund 1994 (US-calibrated); slope length HEURISTIC.",
      nitrogen: "N fixation and removal are HEURISTIC (ranges from Herridge 2008, Peoples 2009). Fertiliser not included.",
      risk: "FAO-33 Ky (Doorenbos & Kassam, 1979); heat, frost and late-sowing penalties are HEURISTIC.", bare_days: "Ground cover from Kc via an adaptation of FAO-56 eq. 76 — HEURISTIC." },
  };
  const ROT_PRESETS = {
    field: [["maize", "sunflower", "winter_wheat"], ["winter_wheat", "sunflower"], ["soybean", "winter_wheat", "maize", "sunflower"],
      ["sugar_beet", "spring_barley", "field_pea", "winter_wheat"], ["winter_wheat", "winter_rapeseed", "spring_barley", "maize"],
      ["watermelon", "winter_wheat", "sunflower", "spring_barley"]],
    garden: [["potato", "cabbage", "onion"], ["tomato", "cucumber", "carrot", "dry_bean"], ["potato", "garlic", "table_beet", "zucchini"],
      ["potato", "potato", "tomato"], ["watermelon", "melon", "pumpkin"]] };
  const RANK_PRESETS = { bal: [], water: ["water", "risk", "income"], income: ["income", "risk", "water"], soil: ["soc", "erosion", "nitrogen"],
    garden: ["risk", "water", "soc"] };
  const EQ_DEFAULT = { field: ["tractor", "grain", "row"], garden: ["hand"] };
  // garden mode shows per-are (сотка, 100 m²) numbers: factor applied to per-ha values
  const PER_ARE = { income: 0.01, soc: 10, erosion: 10, nitrogen: 10 };
  const W_PRESETS = { bal: { water: 5, income: 5, soc: 5, erosion: 5, nitrogen: 5, risk: 5 },
    water: { water: 10, income: 4, soc: 3, erosion: 3, nitrogen: 2, risk: 7 },
    income: { water: 4, income: 10, soc: 3, erosion: 3, nitrogen: 2, risk: 6 },
    soil: { water: 3, income: 4, soc: 10, erosion: 8, nitrogen: 7, risk: 3 } };

  // ------------------------------------------------------------------ state
  const S = {
    crops: {}, cropList: [], soils: [], step: 1, mapMode: "point", point: null, poly: [], polyDone: false,
    soilMode: "auto", slopeMode: "auto", rotation: [{ crop: "maize", cover: null }, { crop: "sunflower", cover: null }, { crop: "winter_wheat", cover: null }],
    weights: { ...W_PRESETS.bal }, irr: "rainfed", till: "conventional", excluded: new Set(), econ: {},
    scale: "field", ux: "novice", view: "app", strategy: "bal", rank: [], useSliders: false, coverPolicy: "gap", must: new Set(),
    meth: "sprinkler", mulch: "none", params: {}, paramDefs: null, cropEditable: {}, cropOv: {}, guideLang: null,
    result: null, aid: null, charts: {}, scTimer: null, satTimer: null, satPolls: 0, tab: {},
    reportInput: null, pdfBusy: false, analyzing: false, scenarioBusy: false, scenarioVersion: 0,
  };
  const theme = () => document.documentElement.getAttribute("data-theme") || "light";
  const cname = (id) => (S.crops[id] ? S.crops[id][lang === "uk" ? "name_uk" : "name_en"] : id);
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const garden = () => S.scale === "garden";
  const per = (k) => (garden() && PER_ARE[k]) || 1;
  const UNIT_GARDEN = { uk: { income: "грн/сотку", soc: "кг C/сотку", erosion: "кг/сотку/рік", nitrogen: "г N/сотку" },
    en: { income: "UAH/are", soc: "kg C/are", erosion: "kg/are/yr", nitrogen: "g N/are" } };
  const unit = (k) => (garden() && UNIT_GARDEN[lang][k]) || t("u." + k);
  // ------------------------------------------------------------------ API
  async function api(path, body, timeoutMs = 30000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const opts = body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {};
      opts.signal = controller.signal;
      const r = await fetch(API + path, opts);
      const js = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(js.detail ? (typeof js.detail === "string" ? js.detail : JSON.stringify(js.detail)) : "HTTP " + r.status);
      return js;
    } catch (e) {
      if (e.name === "AbortError") throw new Error(t("err.timeout"));
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  // ------------------------------------------------------------------ i18n apply
  function applyI18n() {
    document.documentElement.lang = lang;
    document.title = t("doc.title");
    $$("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
    $$("[data-lang]").forEach((b) => b.classList.toggle("on", b.dataset.lang === lang));
    buildRotation(); buildWeights(); buildPresets(); buildGoals(); buildMust(); buildExclude(); buildEcon(); buildSoilPresets();
    applyScaleLabels(); buildParams(); buildCropParams(); summaries();
    if (S.view === "guide") loadGuide();
    if (S.mapMode === "polygon") $(".hint", $('.step[data-step="1"]')).textContent = t("s1.polyHint");
    if (S.result) renderResults();
  }

  // ------------------------------------------------------------------ steps
  function goStep(n) {
    S.step = n;
    $$(".step").forEach((s) => s.classList.toggle("hidden", +s.dataset.step !== n));
    $$(".steps button").forEach((b) => { b.classList.toggle("on", +b.dataset.step === n); b.classList.toggle("done", +b.dataset.step < n); });
    summaries();
    if (n === 1 && S.map) setTimeout(() => S.map.invalidateSize(), 50);
    $("#wizard").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function summaries() {
    const p = S.point;
    const ar = S.area ? (garden() ? " · " + nf(S.area * 100, 1) + (lang === "uk" ? " сот." : " ares") : " · " + nf(S.area, 1) + (lang === "uk" ? " га" : " ha")) : "";
    $("#sum1").textContent = p ? `${p[0].toFixed(3)}, ${p[1].toFixed(3)}${ar}` : "";
    $("#sum2").textContent = S.rotation.map((s) => cname(s.crop)).join(" → ");
    if (S.useSliders) { const top = Object.entries(S.weights).sort((a, b) => b[1] - a[1])[0]; $("#sum3").textContent = top ? t("c." + top[0]) : ""; }
    else $("#sum3").textContent = t("w.preset." + S.strategy);
    $("#sum4").textContent = t({ rainfed: "s4.rainfed", limited: "s4.limited", full: "s4.full" }[S.irr]);
  }

  // ------------------------------------------------------------------ map
  function initMap() {
    const map = L.map("map", { zoomControl: true, attributionControl: true }).setView([49.0, 31.4], 6);
    const osm = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, className: "osm-tiles",
      attribution: "© OpenStreetMap contributors" });
    const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 19, attribution: "Imagery © Esri, Maxar, Earthstar Geographics" });
    sat.addTo(map);
    L.control.layers({ "Satellite": sat, "OpenStreetMap": osm }, {}, { position: "topright" }).addTo(map);
    S.map = map;
    S.layer = L.layerGroup().addTo(map);
    map.on("click", (e) => {
      const ll = [e.latlng.lat, e.latlng.lng];
      if (S.mapMode === "point") { S.poly = []; S.polyDone = false; S.area = null; setPoint(ll); }
      else { if (S.polyDone) { S.poly = []; S.polyDone = false; } S.poly.push(ll); drawPoly(); }
    });
  }
  function setPoint(ll, fly) {
    S.point = [+ll[0], +ll[1]];
    $("#lat").value = S.point[0].toFixed(5); $("#lon").value = S.point[1].toFixed(5);
    $("#area").value = S.area ? nf(garden() ? S.area * 100 : S.area, 1) : "—";
    drawPoly();
    if (fly) S.map.setView(S.point, Math.max(S.map.getZoom(), 13));
    summaries();
  }
  function drawPoly() {
    S.layer.clearLayers();
    if (S.poly.length) {
      const opts = { color: css("--gold") || "#e7b04a", weight: 3, fillOpacity: 0.15 };
      (S.polyDone ? L.polygon(S.poly, opts) : L.polyline(S.poly, opts)).addTo(S.layer);
      S.poly.forEach((p) => L.circleMarker(p, { radius: 5, color: "#fff", fillColor: opts.color, fillOpacity: 1, weight: 2 }).addTo(S.layer));
    }
    if (S.point && (S.mapMode === "point" || S.polyDone)) L.marker(S.point).addTo(S.layer);
  }
  function polyArea(pts) {
    const R = 6371008.8, lat0 = pts.reduce((a, p) => a + p[0], 0) / pts.length * Math.PI / 180;
    const xy = pts.map((p) => [p[1] * Math.PI / 180 * R * Math.cos(lat0), p[0] * Math.PI / 180 * R]);
    let a = 0;
    for (let i = 0; i < xy.length; i++) { const [x1, y1] = xy[i], [x2, y2] = xy[(i + 1) % xy.length]; a += x1 * y2 - x2 * y1; }
    return Math.abs(a) / 2 / 1e4;
  }
  function finishPoly() {
    if (S.poly.length < 3) return;
    S.polyDone = true;
    S.area = polyArea(S.poly);
    const c = [S.poly.reduce((a, p) => a + p[0], 0) / S.poly.length, S.poly.reduce((a, p) => a + p[1], 0) / S.poly.length];
    setPoint(c);
  }

  // ------------------------------------------------------------------ step 2: rotation
  function cropOptions(sel, cover) {
    const cats = { cereal: { uk: "Зернові", en: "Cereals" }, legume: { uk: "Зернобобові", en: "Grain legumes" }, oilseed: { uk: "Олійні", en: "Oilseeds" },
      root: { uk: "Коренеплоди", en: "Roots & tubers" }, vegetable: { uk: "Овочі", en: "Vegetables" }, melon: { uk: "Баштанні", en: "Melons & gourds" },
      forage: { uk: "Кормові", en: "Forage" }, cover: { uk: "Покривні", en: "Cover crops" } };
    let h = cover ? `<option value="">${esc(t("s2.noCover"))}</option>` : "";
    for (const [cat, nm] of Object.entries(cats)) {
      const list = S.cropList.filter((c) => c.category === cat && (cover ? c.is_cover_crop : !c.is_cover_crop));
      if (!list.length) continue;
      h += `<optgroup label="${esc(nm[lang])}">` + list.map((c) => `<option value="${c.crop_id}" ${c.crop_id === sel ? "selected" : ""}>${esc(cname(c.crop_id))}</option>`).join("") + "</optgroup>";
    }
    return h;
  }
  function buildRotation() {
    const ol = $("#rotation");
    if (!S.cropList.length) return;
    ol.innerHTML = S.rotation.map((s, i) => `
      <li><span class="yr" title="${esc(t("s2.year"))}">${i + 1}</span>
        <div class="slot-fields">
          <label><span>${esc(t("s2.crop"))}</span><select data-slot="${i}" data-kind="crop">${cropOptions(s.crop, false)}</select></label>
          <label><span>${esc(t("s2.cover"))}</span><select data-slot="${i}" data-kind="cover">${cropOptions(s.cover, true)}</select></label>
        </div>
        <button type="button" class="rm" data-rm="${i}" aria-label="remove" ${S.rotation.length <= 1 ? "disabled" : ""}>×</button></li>`).join("");
    $("#addSlot").disabled = S.rotation.length >= 5;
  }
  function buildPresets() {
    $("#rotPresets").innerHTML = ROT_PRESETS[S.scale].map((p, i) => `<button type="button" data-rp="${i}">${esc(p.map(cname).join(" → "))}</button>`).join("");
  }

  // ------------------------------------------------------------------ step 3: weights
  function buildWeights() {
    $("#weights").innerHTML = CRIT.map((k) => `
      <div class="weight"><span class="ic"><svg viewBox="0 0 24 24">${ICONS[k]}</svg></span>
        <label><span>${esc(t("cl." + k))}</span><input type="range" min="0" max="10" step="1" value="${S.weights[k]}" data-w="${k}" aria-label="${esc(t("cl." + k))}"></label>
        <output data-wo="${k}"></output></div>`).join("");
    updWeights();
  }
  function apportionedPercents(values) {
    const clean = values.map((v) => Math.max(0, Number(v) || 0));
    const sum = clean.reduce((a, v) => a + v, 0);
    const raw = (sum > 0 ? clean : clean.map(() => 1)).map((v, _, a) => v / a.reduce((x, y) => x + y, 0) * 100);
    const result = raw.map(Math.floor);
    let remaining = 100 - result.reduce((a, v) => a + v, 0);
    raw.map((v, i) => ({ i, fraction: v - result[i] }))
      .sort((a, b) => b.fraction - a.fraction || a.i - b.i)
      .slice(0, remaining)
      .forEach(({ i }) => { result[i] += 1; });
    return result;
  }
  function updWeights() {
    const shown = apportionedPercents(CRIT.map((k) => S.weights[k]));
    CRIT.forEach((k, i) => { const o = $(`[data-wo="${k}"]`); if (o) o.textContent = shown[i] + "%"; });
    $("#weightsTotal").textContent = shown.reduce((a, v) => a + v, 0) + "%";
    summaries();
  }

  // ------------------------------------------------------------------ step 3: business strategy + limits
  function buildGoals() {
    $("#goalPreset").value = S.strategy;
    $("#goalPreset").disabled = S.useSliders;
    $("#goalDescription").textContent = S.useSliders ? t("s3.sliderTxt") : t("s3.strategy." + S.strategy);
  }
  function buildMust() {
    $("#mustInclude").innerHTML = S.cropList.filter((c) => !c.is_cover_crop).map((c) =>
      `<button type="button" class="chip ${S.must.has(c.crop_id) ? "must" : ""}" data-must="${c.crop_id}"><i class="dot" style="background:${FAM[c.botanical_family] || "#999"}"></i>${esc(cname(c.crop_id))}</button>`).join("");
  }
  function applyScaleLabels() {
    $("#areaLbl").textContent = garden() ? t("s1.areaGarden") : t("s1.area");
    $$("[data-till]").forEach((b) => { b.textContent = t(`till.${S.scale}.${b.dataset.till}`); });
    $("#tillHint").textContent = t("till.hint");
  }
  function setScale(sc, resetDefaults) {
    S.scale = sc; store.set("agz-scale", sc);
    $$("[data-scale]").forEach((x) => x.classList.toggle("on", x.dataset.scale === sc));
    if (resetDefaults) {
      $$("[data-eq]").forEach((x) => { x.checked = EQ_DEFAULT[sc].includes(x.dataset.eq); });
      syncEquip();
      if (sc === "garden") { setSeg("meth", "surface"); S.meth = "surface"; }
      S.rotation = ROT_PRESETS[sc][0].map((c) => ({ crop: c, cover: null }));
      S.strategy = sc === "garden" ? "garden" : "bal";
      S.rank = RANK_PRESETS[S.strategy].slice();
      S.useSliders = false;
    }
    applyScaleLabels(); buildPresets(); buildRotation(); buildEcon(); buildGoals();
    if (S.area) $("#area").value = nf(garden() ? S.area * 100 : S.area, 1);
    summaries();
    if (S.result) renderResults();
  }
  function setSeg(attr, val) { $$(`[data-${attr}]`).forEach((x) => x.classList.toggle("on", x.dataset[attr] === val)); }
  function syncEquip() {
    const tr = $('[data-eq="tractor"]').checked;
    $$("[data-eq]").forEach((x) => { if (["grain", "row", "root", "forage", "veg"].includes(x.dataset.eq)) { x.disabled = !tr; x.closest(".chk").classList.toggle("dim", !tr); } });
  }

  // ------------------------------------------------------------------ Expert mode
  function setUx(m) {
    S.ux = m; store.set("agz-ux", m); document.body.dataset.ux = m;
    $$("[data-ux]").forEach((x) => x.classList.toggle("on", x.dataset.ux === m));
    if (m === "novice") { S.useSliders = false; buildGoals(); }
    $$("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
    buildGoals();
  }
  const UNIT_EN = { "днів": "days", "мм": "mm", "м": "m", "см": "cm", "1/день": "1/day", "грн/мм/га": "UAH/mm/ha", "грн/га": "UAH/ha",
    "кг N/га/рік": "kg N/ha/yr", "кг N/т сухої маси": "kg N/t DM", "мм/°C/добу": "mm/°C/day", "кг C/т": "kg C/t", "кг N/т": "kg N/t" };
  const punit = (u) => (lang === "en" && UNIT_EN[u]) || u;
  const pval = (v) => (typeof v === "number" && !Number.isInteger(v)) ? +v.toPrecision(4) : v;
  const PARAM_LABELS = {
    snow_threshold_c: ["Сніг за температури нижче", "Snow below temperature"],
    snow_melt_base_c: ["Початок танення снігу", "Snowmelt starts at"],
    snow_ddf_mm_per_c: ["Танення на кожен 1 °C", "Melt per 1 °C"],
    snow_cover_swe_mm: ["Сніг для захисту від випаровування", "Snow needed to limit evaporation"],
    kc_bare: ["Випаровування голого ґрунту (Kc)", "Bare-soil evaporation (Kc)"],
    zr_bare_m: ["Глибина шару без рослин", "Bare-soil layer depth"],
    zr_initial_m: ["Глибина коріння після сівби", "Root depth after sowing"],
    profile_depth_m: ["Глибина ґрунтового профілю", "Soil profile depth"],
    sowing_gap_days: ["Пауза між збиранням і сівбою", "Harvest-to-sowing gap"],
    late_days: ["Поріг запізнення сівби", "Late-sowing threshold"],
    mulch_evap_per_10pct: ["Менше випаровування на 10% мульчі", "Evaporation cut per 10% mulch"],
    stubble_fraction: ["Рештки після вивезення соломи", "Residues after straw removal"],
  };
  function buildParams() {
    const P = S.paramDefs; if (!P) return;
    const openGroups = new Set($$("#paramsTable .param-group[open]").map((el) => el.dataset.group));
    const groups = {};
    Object.entries(P).forEach(([k, p]) => { (groups[p.group] = groups[p.group] || []).push([k, p]); });
    $("#paramsTable").innerHTML = Object.entries(groups).map(([g, rows]) => `<details class="param-group" data-group="${esc(g)}" ${openGroups.has(g) ? "open" : ""}><summary>${esc(t("xg." + g))}<small>${rows.length}</small></summary><div class="param-list">` + rows.map(([k, p]) => {
        const cur = S.params[k] ?? p.default ?? p.value, ch = S.params[k] != null && S.params[k] !== p.default;
        const info = `${p.source || ""} · ${pval(p.min)}…${pval(p.max)} ${punit(p.unit)}`;
        const label = PARAM_LABELS[k]?.[lang === "uk" ? 0 : 1] || p[lang === "uk" ? "uk" : "en"];
        return `<label class="param-row ${ch ? "changed" : ""}" title="${esc(info)}"><span>${esc(label)}</span><span class="param-control"><input type="number" step="any" min="${p.min}" max="${p.max}" value="${pval(cur)}" data-param="${k}"><small>${esc(punit(p.unit))}</small></span></label>`; }).join("") + "</div></details>").join("");
    const n = Object.keys(S.params).length;
    $("#paramsCount").textContent = n ? t("x.changed", { n }) : "";
  }
  function getPath(o, path) { return path.split(".").reduce((a, k) => (a == null ? a : (Array.isArray(a) ? a[+k] : a[k])), o); }
  function buildCropParams() {
    const sel = $("#cpCrop"); if (!S.cropList.length) return;
    const cur = sel.value || "winter_wheat";
    sel.innerHTML = S.cropList.filter((c) => !c.is_cover_crop).map((c) => `<option value="${c.crop_id}" ${c.crop_id === cur ? "selected" : ""}>${esc(cname(c.crop_id))}</option>`).join("");
    const c = S.crops[sel.value || cur]; if (!c) return;
    const ov = S.cropOv[c.crop_id] || {};
    $("#cpTable").innerHTML = Object.entries(S.cropEditable).map(([path, [lo, hi]]) => {
        const base = getPath(c, path); if (base == null) return "";
        const parts = path.split("."), blk = c[parts[0]] || {}, fld = parts[0] === "water_phenology" && parts[1] === "stage_days" ? "stage_days" : parts[1];
        const prov = blk.provenance ? blk.provenance[fld] : "", src = blk.sources ? blk.sources[fld] : "";
        const ch = ov[path] != null;
        return `<label class="param-row ${ch ? "changed" : ""}" title="${esc(`${src} · ${lo}…${hi}${prov ? ` · ${prov}` : ""}`)}"><span>${esc(t("cp." + path))}</span><span class="param-control"><input type="number" step="any" min="${lo}" max="${hi}" value="${ch ? ov[path] : base}" data-cp="${path}"></span></label>`;
      }).join("");
  }

  // ------------------------------------------------------------------ guide tab
  function setView(v) {
    S.view = v; document.body.dataset.view = v;
    $$("[data-view]").forEach((x) => x.classList.toggle("on", x.dataset.view === v));
    if (v === "guide") loadGuide();
    window.scrollTo(0, 0);
  }
  async function loadGuide() {
    if (S.guideLang === lang) return;
    try {
      const r = await fetch(`/static/guide/${lang}.html?v=1.14.0-ui8`); if (!r.ok) throw new Error("HTTP " + r.status);
      $("#guideBody").innerHTML = await r.text(); S.guideLang = lang;
      // Guide headings (e.g. "results") must not shadow controls in the app.
      const guideIds = new Map();
      $$("[id]", $("#guideBody")).forEach((el) => {
        const oldId = el.id;
        el.id = "guide-" + oldId;
        guideIds.set(oldId, el.id);
      });
      $$('a[href^="#"]', $("#guideBody")).forEach((link) => {
        const id = guideIds.get(link.getAttribute("href").slice(1));
        if (id) link.setAttribute("href", "#" + id);
      });
      const hs = $$("#guideBody h2, #guideBody h3");
      hs.forEach((h, i) => { if (!h.id) h.id = "guide-section-" + i; });
      $("#guideToc").innerHTML = hs.map((h) => `<a href="#${h.id}" class="${h.tagName === "H3" ? "sub" : ""}">${esc(h.textContent)}</a>`).join("");
    } catch (e) { $("#guideBody").innerHTML = `<p class="err">${esc(t("err.net") + e.message)}</p>`; }
  }

  // ------------------------------------------------------------------ step 4
  function buildExclude() {
    $("#exclude").innerHTML = S.cropList.filter((c) => !c.is_cover_crop).map((c) =>
      `<button type="button" class="chip ${S.excluded.has(c.crop_id) ? "off" : ""}" data-ex="${c.crop_id}"><i class="dot" style="background:${FAM[c.botanical_family] || "#999"}"></i>${esc(cname(c.crop_id))}</button>`).join("");
  }
  function buildEcon() {
    const rows = S.cropList.filter((c) => c.economics);
    const g = garden(), F = { ref_yield_t_ha: g ? 100 : 1, price_uah_t: g ? 0.001 : 1, cost_uah_ha: g ? 0.01 : 1 };
    const hdr = g ? (lang === "uk" ? ["Урожай, кг/сотку", "Ціна, грн/кг", "Витрати, грн/сотку"] : ["Yield, kg/are", "Price, UAH/kg", "Costs, UAH/are"])
      : [t("s4.yieldCol"), t("s4.priceCol"), t("s4.costCol")];
    $("#econ").innerHTML = `<thead><tr><th>${esc(t("s4.cropCol"))}</th><th class="num">${esc(hdr[0])}</th><th class="num">${esc(hdr[1])}</th><th class="num">${esc(hdr[2])}</th></tr></thead><tbody>` +
      rows.map((c) => { const e = c.economics, o = S.econ[c.crop_id] || {};
        const inp = (k, step) => `<input type="number" step="any" min="0" data-econ="${c.crop_id}" data-ek="${k}" data-f="${F[k]}" value="${+((o[k] ?? e[k]) * F[k]).toPrecision(5)}">`;
        return `<tr><td>${esc(cname(c.crop_id))}</td><td class="num">${inp("ref_yield_t_ha", 0.1)}</td><td class="num">${inp("price_uah_t", 100)}</td><td class="num">${inp("cost_uah_ha", 500)}</td></tr>`; }).join("") + "</tbody>";
  }
  function buildSoilPresets() {
    $("#soilPreset").innerHTML = S.soils.map((s) => `<option value="${s.key}">${esc(lang === "uk" ? s.name_uk : s.name_en)}${s.zone && lang === "uk" ? " — " + esc(s.zone) : ""}</option>`).join("");
  }

  // ------------------------------------------------------------------ run
  function request() {
    const eq = $$("[data-eq]").filter((x) => x.checked).map((x) => x.dataset.eq);
    let soil = { mode: S.soilMode };
    if (S.soilMode === "preset") soil.key = $("#soilPreset").value;
    if (S.soilMode === "manual") soil = { mode: "manual", sand: +$("#sand").value, clay: +$("#clay").value, om: +$("#om").value, lang };
    let slope = { mode: "auto" };
    const man = $("#slopeManual").value;
    if (man !== "") slope = { mode: "manual", pct: +man };
    else if (S.slopeMode !== "auto") slope = { mode: "class", class: S.slopeMode };
    const mi = $("#minIncome").value;
    const body = { rotation: S.rotation, weights: S.weights, soil, slope, econ_overrides: S.econ, mode: S.scale,
      constraints: { irrigation: S.irr, quota_mm: +$("#quota").value || 0, tillage: S.till, residues_retained: $("#residues").checked,
        equipment: eq, allow_legumes: $("#allowLeg").checked, allow_covers: S.coverPolicy !== "none", allow_perennials: $("#allowPer").checked,
        excluded: [...S.excluded], slope_length_m: +$("#slopeLen").value || 100, irrigation_method: S.meth, mulch: S.mulch,
        cover_policy: S.coverPolicy, must_include: [...S.must], manure_t_ha: +$("#manure").value || 0, min_income_ratio: mi === "" ? null : +mi, risk_not_worse: $("#riskNotWorse").checked } };
    if (!S.useSliders) body.ranking = S.rank.slice();
    if (S.ux === "expert") { body.params = { ...S.params }; body.crop_overrides = JSON.parse(JSON.stringify(S.cropOv)); }
    if (S.polyDone && S.poly.length >= 3) body.polygon = S.poly; else { body.lat = S.point[0]; body.lon = S.point[1]; }
    return body;
  }
  /* повідомлення внизу сторінки замість alert(): системне вікно блокує сторінку і не має теми */
  function notify(msg) {
    let box = document.getElementById("toast");
    if (!box) { box = document.createElement("div"); box.id = "toast"; box.setAttribute("role", "alert"); document.body.append(box); }
    box.textContent = msg; box.classList.add("on");
    clearTimeout(notify.timer); notify.timer = setTimeout(() => box.classList.remove("on"), 7000);
  }
  /* Ухил за Copernicus DEM (сітка 3×3 через 90 м, метод Горна). Висоти бере браузер: безкоштовний ліміт Open-Meteo рахується
     за IP-адресою, а адреса сервера спільна з чужими сайтами. Не вийшло — сервер візьме типовий ухил і скаже про це. */
  async function demSlope(lat, lon) {
    const step = 90, dLat = step / 111320, dLon = dLat / Math.cos(lat * Math.PI / 180), la = [], lo = [];
    for (const r of [1, 0, -1]) for (const c of [-1, 0, 1]) { la.push((lat + r * dLat).toFixed(6)); lo.push((lon + c * dLon).toFixed(6)); }
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${la}&longitude=${lo}`, { signal: ctl.signal, credentials: "omit", referrerPolicy: "no-referrer" });
      const z = r.ok && (await r.json()).elevation;
      if (!Array.isArray(z) || z.length !== 9 || !z.every(Number.isFinite)) return null;
      const dx = (z[2] + 2 * z[5] + z[8] - z[0] - 2 * z[3] - z[6]) / (8 * step), dy = (z[0] + 2 * z[1] + z[2] - z[6] - 2 * z[7] - z[8]) / (8 * step);
      return Math.round(Math.hypot(dx, dy) * 10000) / 100;
    } catch (_) { return null; } finally { clearTimeout(timer); }
  }
  async function run() {
    const err = $("#errBox");
    if (!S.point) { notify(t("err.point")); goStep(1); return; }
    if (S.rotation.length < 2) { notify(t("err.rot")); goStep(2); return; }
    if (S.analyzing) return;
    const input = { request: JSON.parse(JSON.stringify(request())), point: [...S.point], area: S.area || null, ux: S.ux, createdAt: new Date().toISOString() };
    S.analyzing = true;
    clearTimeout(S.scTimer); S.scenarioVersion++; S.scenarioBusy = false;
    $("#cards").style.opacity = 1;
    updatePdfButton();
    $("#runBtn").disabled = true;
    $("#progress").classList.remove("hidden"); err.classList.add("hidden");
    $("#progress").scrollIntoView({ behavior: "smooth", block: "center" });
    const items = $$(".prog li");
    items.forEach((li) => li.className = "");
    // The server performs data loading and simulation in one request, so the
    // browser cannot truthfully advance individual stages before it responds.
    // Keep the data-loading stage active instead of showing a fake final-stage hang.
    items[0].className = "run";
    try {
      if (input.request.slope.mode === "auto") {
        const pct = await demSlope(input.point[0], input.point[1]);
        if (pct != null) input.request.slope = { mode: "dem", pct };
      }
      const res = await api("/analyze", input.request, 60000);
      items.forEach((li) => li.className = "ok");
      S.result = res; S.aid = res.analysis_id; S.base = res;
      S.reportInput = input;
      $("#scP").value = 0; $("#scT").value = 0; updScOut();
      await new Promise((resolve) => setTimeout(resolve, 350));
        try {
          renderResults();
          $("#progress").classList.add("hidden");
          $("#results").classList.remove("hidden");
          $("#results").scrollIntoView({ behavior: "smooth" });
        } catch (renderError) {
          console.error("Failed to render analysis", renderError);
          $("#progress").classList.remove("hidden");
          err.textContent = t("err.render") + renderError.message;
          err.classList.remove("hidden");
        }
      setupSatellite();
    } catch (e) {
      items.forEach((li) => { if (li.className === "run") li.className = ""; });
      err.textContent = t("err.net") + e.message; err.classList.remove("hidden");
    } finally { $("#runBtn").disabled = false; S.analyzing = false; updatePdfButton(); }
  }

  function updatePdfButton() {
    $("#pdfBtn").disabled = !S.result || !S.reportInput || S.pdfBusy || S.analyzing || S.scenarioBusy;
    $("#pdfBtn").setAttribute("aria-busy", String(S.pdfBusy));
    $("#pdfSpinner").classList.toggle("hidden", !S.pdfBusy);
    if (S.pdfBusy) $("#pdfStatus").textContent = t("pdf.loading");
  }
  async function exportPdf() {
    if ($("#pdfBtn").disabled) return;
    S.pdfBusy = true; updatePdfButton();
    const status = $("#pdfStatus"); status.classList.remove("error");
    try {
      await new Promise((resolve) => setTimeout(resolve, 50));
      const locale = lang, filename = `AgroZone-${S.reportInput.createdAt.slice(0, 10)}-${locale}.pdf`;
      const charts = window.AgroReport.captureCharts(Object.entries(S.charts).filter(([id]) => {
        if (id === "chNdvi") return Boolean(S.result.satellite?.series?.ndvi);
        return true;
      }).map(([id, chart]) => {
        const canvas = $("#" + id), card = canvas.closest(".card"), title = canvas.parentElement.parentElement.querySelector("h3, h4") || card.querySelector("h3");
        return { chart, title: title?.textContent || id, note: $$(".chart-meta span", card).map((el) => el.textContent).join(" · ") };
      }));
      const definition = window.AgroReport.build(S.reportInput, S.result,
        { text: T[locale], crops: S.crops, params: S.paramDefs, soils: S.soils }, locale, charts);
      // Allow the browser to paint the loader before layout/font processing.
      await new Promise((resolve) => setTimeout(resolve, 50));
      await window.AgroReport.download(definition, filename);
      status.textContent = t("pdf.done");
    } catch (e) {
      console.error("PDF export failed", e);
      status.textContent = t("pdf.error"); status.classList.add("error");
    } finally { S.pdfBusy = false; updatePdfButton(); }
  }

  // ------------------------------------------------------------------ results
  function metricVal(k, v) {
    if (v == null) return "—";
    if (k === "risk") return nf(v * 100, 0);
    v *= per(k);
    if (k === "soc" || k === "erosion") return nf(v, garden() ? 1 : 2);
    return nf(v, 0);
  }
  const DISPLAY_HIGHER = { ...HIGHER, deficit: false, irrigation: false };
  const DISPLAY_EPS = { deficit: 2, irrigation: 2, income: 200, soc: 0.05, erosion: 0.02, nitrogen: 1, risk: 0.005, bare_days: 2 };
  const METRIC_HELP = {
    uk: {
      income: "Дохід від модельного врожаю за заданими цінами мінус витрати на культуру, покривні культури та полив. Податки, субсидії та оренда не враховані.",
      deficit: "Незадоволена потреба культур у воді за моделлю FAO-56. Це окремий показник, його не слід додавати до поливу як «витрату води».",
      irrigation: "Валовий обсяг води, який має подати обрана система поливу з урахуванням її ККД. За режиму без поливу дорівнює нулю.",
      soc: "Модельна зміна запасу органічного вуглецю за ICBM. Від’ємне значення означає зменшення запасу, а не накопичення.",
      erosion: "Модель RUSLE. Абсолютне значення орієнтовне; для варіантів використані однакові дані про дощ і схил.",
      nitrogen: "Фіксація бобовими + атмосферні надходження + азот гною мінус винос з урожаєм. Мінеральні добрива і втрати азоту не моделюються. Це не рекомендація щодо норми добрив.",
      risk: "Відхилення модельного індексу врожаю від потенційного рівня (100%) через водний і температурний стрес. Це не ймовірність неврожаю.",
      bare_days: "Дні, коли модельний рослинний покрив менший за 30%.",
    },
    en: {
      income: "Revenue from modelled yield at the entered prices minus crop, cover-crop and irrigation costs. Taxes, subsidies and rent are excluded.",
      deficit: "Unmet crop water demand in the FAO-56 model. It is separate from irrigation and must not be added to irrigation as total water use.",
      irrigation: "Gross water delivered by the selected irrigation system, including its application efficiency. It is zero in rainfed mode.",
      soc: "Modelled organic-carbon stock change using ICBM. A negative value means the stock decreases; it does not indicate accumulation.",
      erosion: "RUSLE model estimate. The absolute value is approximate; all options use the same rainfall and slope inputs.",
      nitrogen: "Legume fixation + atmospheric deposition + manure N minus crop removal. Mineral fertiliser and N losses are not modelled. This is not a fertiliser-rate recommendation.",
      risk: "Departure of the modelled yield index from its potential level (100%) due to water and temperature stress. It is not the probability of crop failure.",
      bare_days: "Days when modelled plant cover is below 30%.",
    },
  };
  function metricData(s, k) { return ["deficit", "irrigation", "bare_days"].includes(k) ? s.extra[k] : s.metrics[k]; }
  function deltaInfo(k, v, b) {
    if (v == null || b == null) return { cls: "flat", text: "—", status: lang === "uk" ? "немає даних" : "no data", material: false };
    const d = v - b, scale = k === "risk" ? 100 : per(k), eps = DISPLAY_EPS[k] || 0;
    const material = Math.abs(d) > eps;
    const better = material && ((d > 0) === DISPLAY_HIGHER[k]);
    const cls = !material ? "flat" : (better ? "up" : "down");
    const status = !material ? (lang === "uk" ? "без суттєвої різниці" : "no material difference")
      : better ? (lang === "uk" ? "краще" : "better") : (lang === "uk" ? "гірше" : "worse");
    const digits = k === "soc" || k === "erosion" ? (garden() ? 1 : 2) : 0;
    return { d, cls, status, material, better, text: `${d > 0 ? "+" : ""}${nf(d * scale, digits)}` };
  }
  function deltaCell(k, v, b, baseline) {
    if (baseline) return `<td class="num flat"><span class="delta-status">${lang === "uk" ? "точка відліку" : "reference"}</span></td>`;
    const x = deltaInfo(k, v, b);
    return `<td class="num ${x.cls}" title="${esc(x.status)}"><b>${x.text}</b><span class="delta-status">${esc(x.status)}</span></td>`;
  }
  const metricLabel = (k) => `<span title="${esc(METRIC_HELP[lang][k])}">${esc(t("cl." + k))} <span class="info-mark" aria-label="${lang === "uk" ? "Пояснення" : "Explanation"}">ⓘ</span></span>`;

  function renderUsedSources(R) {
    const names = [R.sources?.climate?.name, R.sources?.soil?.name, R.sources?.slope?.name].filter(Boolean);
    const products = R.satellite?.products || {};
    if (products.ndvi || products.evi) names.push("NASA ORNL DAAC · MODIS NDVI/EVI");
    const unique = [...new Set(names)];
    $("#footerSourcesList").innerHTML = unique.map((name) => `<p>${esc(name)}</p>`).join("");
    $("#footerUsedSources").classList.toggle("hidden", !unique.length);
  }

  function renderResults() {
    const R = S.result; if (!R) return;
    const F = R.field, cl = F.climate, so = F.soil;
    const src = R.sources || {};
    const srcPill = (o) => o ? `<span class="pill ${o.nasa ? "nasa" : "other"}" title="${esc(o.resolution || o.detail || "")}">${esc(o.name)}${o.from_cache_only ? " (cache)" : ""}</span>` : "";
    const satProducts = R.satellite?.products || {};
    const satPills = [
      (satProducts.ndvi || satProducts.evi) ? '<span class="pill nasa">NASA ORNL DAAC · MODIS</span>' : "",
    ].filter(Boolean).join(" ");
    renderUsedSources(R);
    $("#fieldSum").innerHTML = `
      <div class="fact"><small>${t("fs.climate")}</small><b>${t("fs.years", { a: cl.years[0], b: cl.years[1], n: cl.n_years })}</b>
        <span>${t("fs.precip", { p: nf(cl.precip_p50), e: nf(cl.eto_p50), t: nf(cl.t_annual, 1) })}</span></div>
      <div class="fact"><small>${t("fs.soil")}</small><b>${esc(so.source)}</b><span>${t("fs.soilTxt", { s: nf(so.sand), c: nf(so.clay), o: nf(so.om, 1) })} · ${t("fs.awc", { a: nf(so.awc_mm_per_m) })}</span></div>
      <div class="fact"><small>${t("fs.slope")}</small><b>${nf(F.slope_pct, 1)}%</b><span>${esc(F.slope_source)}</span></div>
      <div class="fact"><small>${t("fs.soc")}</small><b>${nf(so.soc_t_ha)} t C/ha</b><span>${t("fs.evaluated", { n: R.n_evaluated })} · ${t("fs.time", { d: nf(src.data_seconds, 1), m: nf(src.model_seconds, 1) })}</span></div>
      <div class="src-row">${srcPill(src.climate)} ${srcPill(src.soil)} ${srcPill(src.slope)} ${satPills}</div>`;
    const sc = R.scenario;
    const tag = $("#scTag");
    if (sc && (sc.precip_delta_pct || sc.temp_delta_c)) {
      tag.textContent = t("sc.tag", { p: (sc.precip_delta_pct > 0 ? "+" : "") + sc.precip_delta_pct + "%", t: "+" + sc.temp_delta_c + " °C" });
      tag.classList.remove("hidden");
    } else tag.classList.add("hidden");
    const cr = R.constraints_report, note = $("#consNote");
    const anyLimit = $("#minIncome").value !== "" || $("#riskNotWorse").checked;
    if (cr && ((cr.dropped || []).length || anyLimit)) {
      const ARCH = { water_smart: { uk: "Сівозміна з пріоритетом води", en: "Water-priority rotation" }, soil_builder: { uk: "Сівозміна для збереження ґрунту", en: "Soil-conservation rotation" }, balanced: { uk: "Збалансована сівозміна", en: "Balanced rotation" } };
      note.innerHTML = (anyLimit ? `<p>${esc(t("r.consOk", { p: cr.passing, n: cr.candidates }))}</p>` : "") +
        (cr.dropped || []).map((d) => `<p>${esc(t("r.dropped", { a: ARCH[d.archetype]?.[lang] || d.archetype, r: d.reasons.map((x) => t("r.reasons." + x)).join(", ") }))}</p>`).join("");
      note.classList.remove("hidden");
    } else note.classList.add("hidden");
    renderCards(); renderCharts(); renderSatellite();
  }

  function contribBar(s) {
    const colors = ["#2c6e8f", "#c98a1b", "#116530", "#8a6a4a", "#2f9e5a", "#b5412f"], W = S.result.weights || {};
    const [p50w, badw] = [S.result.method ? S.result.method.p50_weight : 0.6, S.result.method ? S.result.method.bad_weight : 0.4];
    const parts = CRIT.map((k, i) => ({ k, c: colors[i], v: 100 * (W[k] || 0) * (p50w * (s.components[k + "_p50"] ?? 0) + badw * (s.components[k + "_bad"] ?? 0)) }));
    return `<div class="contrib" aria-hidden="true">${parts.map((p) => `<i style="width:${p.v}%;background:${p.c}" title="${esc(t("c." + p.k))}: ${nf(p.v, 1)}"></i>`).join("")}</div>`;
  }
  function strategyLabel(s) {
    if (s.rank === 1) return `#1 · ${t("best")}`;
    return `#${s.rank} · ${s.explain[lang].title}`;
  }
  function displayPriority() {
    const order = CRIT.slice().sort((a, b) => (S.result.weights[b] || 0) - (S.result.weights[a] || 0));
    return order;
  }
  function objectiveLabel() {
    if (!S.useSliders) return t("w.preset." + S.strategy);
    const top = displayPriority().slice(0, 2).map((k) => t("c." + k).toLowerCase()).join(lang === "uk" ? " і " : " and ");
    return lang === "uk" ? `власні ваги: ${top}` : `custom weights: ${top}`;
  }
  function metricOrder() {
    const expanded = [];
    displayPriority().forEach((k) => { if (k === "water") expanded.push("deficit", "irrigation"); else if (["income", "risk"].includes(k)) expanded.push(k); });
    return [...new Set(expanded.concat(["income", "deficit", "irrigation", "risk"]))];
  }
  function comparisonPhrase(s, base, k, x, adverse = false) {
    const m = metricData(s, k), value = adverse ? m.bad : m.p50;
    const amount = Math.abs(x.d * (k === "risk" ? 100 : per(k)));
    const digits = k === "soc" || k === "erosion" ? (garden() ? 1 : 2) : 0;
    const n = nf(amount, digits), u = k === "risk" ? (lang === "uk" ? " в.п." : " pp") : ` ${unit(k)}`;
    if (lang === "uk") {
      if (k === "income" && x.better && value < 0) return `модельний збиток менший на ${n}${u}`;
      if (k === "soc" && x.better && value < 0) return `втрати вуглецю менші на ${n}${u}`;
      return `${t("cl." + k).split(",")[0].toLowerCase()} ${x.better ? "краще" : "гірше"} на ${n}${u}`;
    }
    if (k === "income" && x.better && value < 0) return `modelled loss is ${n}${u} smaller`;
    if (k === "soc" && x.better && value < 0) return `carbon loss is ${n}${u} smaller`;
    return `${t("cl." + k).split(",")[0].toLowerCase()} is ${n}${u} ${x.better ? "better" : "worse"}`;
  }
  function cardSummary(s, base, idx) {
    const candidates = displayPriority().flatMap((k) => k === "water" ? ["deficit", "irrigation"] : [k]).concat("bare_days");
    const compared = candidates.map((k) => {
      const m = metricData(s, k), b = metricData(base, k);
      return { k, x: deltaInfo(k, m.p50, b.p50) };
    });
    const advantage = compared.find((r) => r.x.material && r.x.better);
    const tradeoff = compared.find((r) => r.x.material && !r.x.better);
    let fit;
    if (idx === 0 && s.archetype === "baseline") fit = lang === "uk" ? "За обраними пріоритетами варто зберегти поточну сівозміну." : "Under the selected priorities, keep the current rotation.";
    else if (idx === 0) fit = lang === "uk" ? `Найвища оцінка за вашою ціллю «${objectiveLabel()}».` : `Highest score for your “${objectiveLabel()}” objective.`;
    else fit = lang === "uk" ? `#${s.rank} за обраними вагами бізнес-цілі.` : `Ranked #${s.rank} under the selected business-objective weights.`;
    const advantageText = s.archetype === "baseline" ? (lang === "uk" ? "Точка відліку для всіх числових порівнянь." : "Reference for every numerical comparison.")
      : advantage ? (lang === "uk" ? `Головна перевага: ${comparisonPhrase(s, base, advantage.k, advantage.x)}.` : `Main advantage: ${comparisonPhrase(s, base, advantage.k, advantage.x)}.`)
        : (lang === "uk" ? "Суттєвої переваги до поточної сівозміни за оціненими показниками немає." : "No material advantage over the current rotation in the assessed metrics.");
    const tradeText = s.archetype === "baseline" ? (lang === "uk" ? "Компроміси альтернатив показано відносно цього варіанта." : "Alternative trade-offs are shown relative to this option.")
      : tradeoff ? (lang === "uk" ? `Головний компроміс: ${comparisonPhrase(s, base, tradeoff.k, tradeoff.x)}.` : `Main trade-off: ${comparisonPhrase(s, base, tradeoff.k, tradeoff.x)}.`)
        : (lang === "uk" ? "Суттєвого погіршення за оціненими показниками немає." : "No material deterioration in the assessed metrics.");
    return `<div class="card-summary"><p><strong>${esc(fit)}</strong></p><p>${esc(advantageText)}</p><p>${esc(tradeText)}</p></div>`;
  }
  function renderCards() {
    const R = S.result, strats = R.strategies;
    if (!strats || !strats.length) { $("#cards").innerHTML = `<p class="err">${esc(t("err.noResults"))}</p>`; return; }
    const base = strats.find((s) => s.archetype === "baseline") || strats[0];
    const col = ARCH_COLOR[theme()];
    $("#cards").innerHTML = strats.map((s, idx) => {
      const ex = s.explain[lang];
      const row = (k) => { const m = metricData(s, k), b = metricData(base, k); return `<tr><td>${metricLabel(k)}</td><td class="num">${metricVal(k, m.p50)}</td><td class="num">${metricVal(k, m.bad)}</td>${deltaCell(k, m.p50, b.p50, s.archetype === "baseline")}</tr>`; };
      const rows = metricOrder().map(row).join("");
      const soilRows = displayPriority().filter((k) => ["soc", "erosion", "nitrogen"].includes(k)).concat("bare_days").map(row).join("");
      const seq = s.slots.map((sl) => `<span class="c"><i class="dot" style="background:${FAM[S.crops[sl.crop]?.botanical_family] || "#999"}"></i>${esc(cname(sl.crop))}</span>` +
        (sl.cover ? `<span class="c cv">+ ${esc(cname(sl.cover))}</span>` : "")).join('<span class="arr">→</span>');
      const tabKey = S.tab[s.id] || "why";
      const tabs = ["why", "evidence", "benefits", "gaps", "risks"];
      const body = (k) => { const v = ex[k]; return Array.isArray(v) ? "<ul>" + v.map((x) => `<li>${esc(x)}</li>`).join("") + "</ul>" : `<p>${esc(v)}</p>`; };
      const crops = s.crops.map((c) => `<tr><td>${esc(cname(c.crop))}</td><td class="num">${nf(c.ry_p50 * 100)}% / ${nf(c.ry_p10 * 100)}%</td><td class="num">${nf(c.deficit_p50)}</td><td class="num">${nf(c.irr_p50)}</td><td class="num">${nf(c.frost_share * 100)}%</td></tr>`).join("");
      return `<article class="card scard ${idx === 0 ? "best" : ""}" style="--c:${col[s.archetype]}">
        <div class="sc-top"><div class="ring-wrap"><div class="ring" style="--p:${s.score}" title="${esc(t("r.index"))}"><b>${nf(s.score)}</b></div><small>${esc(t("r.index"))}</small>${contribBar(s)}</div>
          <div class="rank card-rank">${esc(strategyLabel(s))}</div></div>
        ${cardSummary(s, base, idx)}
        <div class="seq">${seq}</div>
        <p class="quantile-note">${lang === "uk" ? "Типовий рік — медіанний модельний результат на історичній погоді. Несприятливий — несприятливий квантиль кожного показника; це не обов’язково один календарний рік." : "Typical year is the median modelled result across historical weather. Adverse year is the adverse quantile for each metric; these values need not come from the same calendar year."}</p>
        <div class="table-scroll"><table class="mt"><thead><tr><th>${t("t.metric")}</th><th class="num">${t("t.p50")}</th><th class="num">${t("t.bad")}</th><th class="num">${t("t.delta")}</th></tr></thead><tbody>${rows}</tbody></table></div>
        <details class="soil-impact" ${(S.strategy === "soil" && !S.useSliders) || ["soc", "erosion", "nitrogen"].includes(displayPriority()[0]) ? "open" : ""}><summary>${lang === "uk" ? "Вплив на ґрунт" : "Soil impact"}</summary><div class="table-scroll"><table class="mt"><thead><tr><th>${t("t.metric")}</th><th class="num">${t("t.p50")}</th><th class="num">${t("t.bad")}</th><th class="num">${t("t.delta")}</th></tr></thead><tbody>${soilRows}</tbody></table></div></details>
        <div class="tabs" role="tablist">${tabs.map((k) => `<button type="button" data-tab="${k}" data-sid="${s.id}" class="${k === tabKey ? "on" : ""}">${esc(t("tab." + k))}</button>`).join("")}</div>
        <div class="tab-body">${body(tabKey)}</div>
        <details class="crops"><summary>${esc(t("crops.title"))}</summary><div class="table-scroll"><table><thead><tr><th>${t("s4.cropCol")}</th><th class="num">${t("crops.ry")}</th><th class="num">${t("crops.def")}</th><th class="num">${t("crops.irr")}</th><th class="num">${t("crops.frost")}</th></tr></thead><tbody>${crops}</tbody></table></div></details>
      </article>`;
    }).join("");
  }

  function chartDefaults() {
    Chart.defaults.color = css("--muted");
    Chart.defaults.borderColor = css("--line");
    Chart.defaults.font.family = css("--font") || "sans-serif";
    Chart.defaults.font.size = 13;
    Chart.defaults.plugins.legend.labels.boxWidth = 12;
    Chart.defaults.maintainAspectRatio = false;
  }
  function mkChart(id, cfg) { if (S.charts[id]) S.charts[id].destroy(); S.charts[id] = new Chart($("#" + id), cfg); }

  function renderCharts() {
    chartDefaults();
    const R = S.result, col = ARCH_COLOR[theme()];
    const strats = R.strategies;
    if (!strats || !strats.length) return;
    const base = strats.find((s) => s.archetype === "baseline") || strats[0];
    const recommended = strats[0] || base;
    const recommendedAlternative = recommended.archetype === "baseline" ? null : recommended;
    const comparison = recommended;
    const recommendedLabel = strategyLabel(comparison);
    const ranked = CRIT.map((k) => ({ k, v: comparison.components[k + "_p50"] ?? 0.5 })).sort((a, b) => b.v - a.v);
    $("#radarInsight").innerHTML = !recommendedAlternative
      ? (lang === "uk" ? "<strong>За обраними пріоритетами варто зберегти поточну сівозміну.</strong> Вона має найвищий зведений індекс серед показаних варіантів." : "<strong>Under the selected priorities, keep the current rotation.</strong> It has the highest combined index among the displayed options.")
      : (lang === "uk"
        ? `<strong>${esc(recommendedLabel)}</strong>: найсильніші сторони — ${esc(t("c." + ranked[0].k).toLowerCase())} та ${esc(t("c." + ranked[1].k).toLowerCase())}; найбільше уваги потребує ${esc(t("c." + ranked.at(-1).k).toLowerCase())}.`
        : `<strong>${esc(recommendedLabel)}</strong>: strongest in ${esc(t("c." + ranked[0].k).toLowerCase())} and ${esc(t("c." + ranked[1].k).toLowerCase())}; the main trade-off is ${esc(t("c." + ranked.at(-1).k).toLowerCase())}.`);
    // radar of normalised P50 components
    mkChart("chRadar", { type: "radar", data: { labels: CRIT.map((k) => t("c." + k)),
      datasets: strats.map((s) => ({ label: strategyLabel(s), data: CRIT.map((k) => Math.round((s.components[k + "_p50"] ?? 0.5) * 100)),
        borderColor: col[s.archetype], backgroundColor: col[s.archetype] + "22", pointBackgroundColor: col[s.archetype], borderWidth: 2 })) },
      options: { interaction: { mode: "nearest", intersect: false }, scales: { r: { min: 0, max: 100, ticks: { display: false }, grid: { color: css("--line") }, angleLines: { color: css("--line") },
        pointLabels: { color: css("--text"), font: { size: 13 } } } }, plugins: { legend: { position: "bottom" }, tooltip: { callbacks: {
          label: (ctx) => `${ctx.dataset.label}: ${nf(ctx.raw)}/100`,
          afterBody: () => lang === "uk" ? "Більше — кращий результат за цим критерієм" : "Higher means better performance on this criterion",
        } } } } });

    const mo = T[lang].months;
    const monthDays = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const currentColor = css("--muted");
    const recommendedColor = css("--accent");
    const sourceName = R.sources?.climate?.name || R.field.climate.source || "NASA POWER";
    const period = `${R.field.climate.years[0]}–${R.field.climate.years[1]}`;
    const isScenario = Math.abs((R.field.climate.precip_scale ?? 1) - 1) > 1e-9 || Math.abs(R.field.climate.temp_delta ?? 0) > 1e-9;
    const climateStatus = isScenario ? (lang === "uk" ? "Сценарна модельна оцінка" : "Scenario model estimate") : (lang === "uk" ? "Історичні кліматичні дані" : "Historical climate data");
    const meta = (status, source = sourceName) => `<span class="status">${esc(status)}</span><span>${esc(source)}</span><span>${esc(period)}</span>`;
    const value = (v, digits = 1, suffix = "") => Number.isFinite(v) ? `${nf(v, digits)}${suffix}` : "—";
    const rows = (headers, body) => `<table><thead><tr>${headers.map((x) => `<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${body.join("")}</tbody></table>`;
    $("#rotationCriterion").textContent = recommendedAlternative
      ? (lang === "uk" ? `${recommendedLabel} — найвище ранжована альтернатива за вашими вагами. Обидва сценарії змодельовані на однакових роках погоди.` : `${recommendedLabel} is the highest-ranked alternative under your weights. Both scenarios use the same weather years.`)
      : (lang === "uk" ? "Поточна сівозміна має найвищу оцінку за обраними вагами; альтернативи залишаються нижче в рейтингу." : "The current rotation has the highest score under the selected weights; the alternatives remain lower in the ranking.");

    // Surface cover: paired bars, percentages of calendar days.
    const bareBase = base.monthly.bare.map((v) => Number.isFinite(v) ? v * 100 : null);
    const bareRec = recommendedAlternative ? recommendedAlternative.monthly.bare.map((v) => Number.isFinite(v) ? v * 100 : null) : null;
    const bareDiff = bareRec ? bareBase.map((v, i) => Number.isFinite(v) && Number.isFinite(bareRec[i]) ? v - bareRec[i] : null) : [];
    const positiveBare = bareDiff.map((v, i) => ({ v, i })).filter((x) => Number.isFinite(x.v) && x.v > 0).sort((a, b) => b.v - a.v)[0];
    $("#bareInsight").innerHTML = positiveBare
      ? (lang === "uk" ? `<strong>Найбільше скорочення — ${mo[positiveBare.i]}:</strong> ${nf(positiveBare.v, 1)} відсоткового пункта.` : `<strong>Largest reduction — ${mo[positiveBare.i]}:</strong> ${nf(positiveBare.v, 1)} percentage points.`)
      : (recommendedAlternative ? (lang === "uk" ? "Рекомендована альтернатива не скорочує частку днів без покриву в жодному місяці." : "The recommended alternative does not reduce uncovered days in any month.") : "");
    const bareDatasets = [{ label: t("ch.bareCur"), data: bareBase, backgroundColor: currentColor + "aa" }];
    if (bareRec) bareDatasets.push({ label: t("ch.bareBest"), data: bareRec, backgroundColor: recommendedColor + "cc" });
    mkChart("chBare", { type: "bar", data: { labels: mo, datasets: bareDatasets }, options: { interaction: { mode: "index", intersect: false },
      scales: { y: { min: 0, max: 100, title: { display: true, text: lang === "uk" ? "Дні без покриву, % місяця" : "Days without cover, % of month" }, ticks: { callback: (v) => v + "%" } } },
      plugins: { legend: { position: "bottom", labels: { usePointStyle: true } }, tooltip: { callbacks: { label: (ctx) => {
        const approxDays = ctx.raw * monthDays[ctx.dataIndex] / 100;
        const diff = bareRec && ctx.datasetIndex === 1 ? bareBase[ctx.dataIndex] - ctx.raw : null;
        return `${ctx.dataset.label}: ${nf(ctx.raw, 1)}% (≈${nf(approxDays, 1)} ${lang === "uk" ? "дн. у середньому" : "mean days"})${Number.isFinite(diff) ? `; Δ ${diff >= 0 ? "−" : "+"}${nf(Math.abs(diff), 1)} ${lang === "uk" ? "в.п." : "pp"}` : ""}`;
      } } } } } });
    $("#bareMeta").innerHTML = meta(lang === "uk" ? "Модельна оцінка" : "Model estimate");
    $("#bareTable").innerHTML = rows([lang === "uk" ? "Місяць" : "Month", t("ch.bareCur"), t("ch.bareBest"), "Δ"], mo.map((m, i) => `<tr><td>${m}</td><td class="num">${value(bareBase[i], 1, "%")}</td><td class="num">${bareRec ? value(bareRec[i], 1, "%") : "—"}</td><td class="num">${bareRec && Number.isFinite(bareDiff[i]) ? value(-bareDiff[i], 1, lang === "uk" ? " в.п." : " pp") : "—"}</td></tr>`));

    // Crop water stress: 1-Ks on active crop days only, no smoothing and no invented thresholds.
    const stressBase = base.monthly.stress.map((v) => Number.isFinite(v) ? v : null);
    const stressRec = recommendedAlternative ? recommendedAlternative.monthly.stress.map((v) => Number.isFinite(v) ? v : null) : null;
    const stressAll = stressBase.concat(stressRec || []).map((v, i) => ({ v, i: i % 12 })).filter((x) => Number.isFinite(x.v)).sort((a, b) => b.v - a.v);
    const stressPeak = stressAll[0];
    $("#stressInsight").innerHTML = stressPeak
      ? (lang === "uk" ? `<strong>Найвище модельне значення — ${mo[stressPeak.i]}:</strong> ${nf(stressPeak.v, 2)}. Зростання індексу означає сильніше обмеження транспірації через нестачу доступної води.` : `<strong>Highest modelled value — ${mo[stressPeak.i]}:</strong> ${nf(stressPeak.v, 2)}. A higher index means stronger transpiration limitation from insufficient available water.`)
      : (lang === "uk" ? "Немає активних днів культури для розрахунку цього профілю." : "There are no active crop days for this profile.");
    const stressDatasets = [{ label: t("ch.stressCur"), data: stressBase, borderColor: currentColor, backgroundColor: currentColor, borderDash: [6, 4], pointRadius: 3, spanGaps: false, tension: 0 }];
    if (stressRec) stressDatasets.push({ label: t("ch.stressBest"), data: stressRec, borderColor: recommendedColor, backgroundColor: recommendedColor, pointRadius: 3, spanGaps: false, tension: 0 });
    mkChart("chStress", { type: "line", data: { labels: mo, datasets: stressDatasets }, options: { interaction: { mode: "index", intersect: false },
      scales: { y: { min: 0, max: 1, title: { display: true, text: lang === "uk" ? "Індекс водного стресу 1 − Ks" : "Water-stress index 1 − Ks" }, ticks: { callback: (v) => nf(v, 1) } } },
      plugins: { legend: { position: "bottom", labels: { usePointStyle: true } }, tooltip: { callbacks: { label: (ctx) => ctx.raw == null ? `${ctx.dataset.label}: —` : `${ctx.dataset.label}: ${nf(ctx.raw, 2)}` } } } } });
    $("#stressMeta").innerHTML = meta(lang === "uk" ? "Модельна оцінка · лише активні дні культури" : "Model estimate · active crop days only");
    $("#stressTable").innerHTML = rows([lang === "uk" ? "Місяць" : "Month", t("ch.stressCur"), t("ch.stressBest"), "Δ"], mo.map((m, i) => { const d = stressRec && Number.isFinite(stressBase[i]) && Number.isFinite(stressRec[i]) ? stressRec[i] - stressBase[i] : null; return `<tr><td>${m}</td><td class="num">${value(stressBase[i], 2)}</td><td class="num">${stressRec ? value(stressRec[i], 2) : "—"}</td><td class="num">${value(d, 2)}</td></tr>`; }));

    // Frost is a climate-only monthly indicator, not a rotation outcome.
    const frost = (R.field.frost_month_prob || []).map((v) => Number.isFinite(v) ? v * 100 : null);
    $("#frostStrip").innerHTML = mo.map((m, i) => `<div class="frost-month" title="${m}: ${value(frost[i], 1, "%")}"><i style="--frost:${Number.isFinite(frost[i]) ? Math.round(frost[i]) + "%" : "0%"}"></i><b>${m}</b><small>${value(frost[i], 0, "%")}</small></div>`).join("");
    $("#frostMeta").innerHTML = meta(`${climateStatus} · Tmin < −2 °C`);

    // Historical climate charts share the same years but never a Y axis.
    const I = R.indicators, tr = R.trends, yrs = I.years;
    const pe = tr.p_minus_eto_gs, hd = tr.hot_days_gs;
    const trendLine = (trend) => Number.isFinite(trend?.intercept) && Number.isFinite(trend?.slope_per_decade) ? yrs.map((y) => trend.intercept + trend.slope_per_decade / 10 * y) : yrs.map(() => null);
    const zeroLine = { id: "zeroLine", afterDraw(chart) { const y = chart.scales.y; if (!y || y.min > 0 || y.max < 0) return; const py = y.getPixelForValue(0), c = chart.ctx; c.save(); c.strokeStyle = css("--text"); c.lineWidth = 1.5; c.beginPath(); c.moveTo(chart.chartArea.left, py); c.lineTo(chart.chartArea.right, py); c.stroke(); c.restore(); } };
    const climateOptions = (axisTitle, suffix) => ({ interaction: { mode: "index", intersect: false }, scales: { y: { title: { display: true, text: axisTitle } }, x: { ticks: { maxTicksLimit: 9 } } }, plugins: { legend: { position: "bottom", labels: { usePointStyle: true } }, tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${value(ctx.raw, 1, suffix)}` } } } });
    const water = I.p_minus_eto_gs.map((v) => Number.isFinite(v) ? v : null);
    mkChart("chWaterTrend", { plugins: [zeroLine], data: { labels: yrs, datasets: [
      { type: "bar", label: t("ch.pe"), data: water, backgroundColor: water.map((v) => v == null ? "transparent" : (v >= 0 ? css("--blue") + "99" : css("--red") + "88")) },
      { type: "line", label: t("ch.trendLine"), data: trendLine(pe), borderColor: css("--blue"), pointRadius: 0, borderWidth: 2, spanGaps: false, tension: 0 },
    ] }, options: climateOptions(lang === "uk" ? "Опади − ET₀, мм за сезон" : "Rain − ET₀, mm per season", " мм") });
    const peSlope = pe?.slope_per_decade;
    $("#waterTrendInsight").innerHTML = Number.isFinite(peSlope)
      ? (lang === "uk" ? `<strong>${isScenario ? "Тренд у вибраному сценарії" : "Історичний тренд"}: ${peSlope >= 0 ? "+" : ""}${nf(peSlope, 1)} мм за десятиліття.</strong> ${peSlope < 0 ? "Баланс стає більш від’ємним." : "Баланс стає менш від’ємним або більш додатним."} Це опис ряду даних, а не прогноз.` : `<strong>${isScenario ? "Trend under the selected scenario" : "Historical trend"}: ${peSlope >= 0 ? "+" : ""}${nf(peSlope, 1)} mm per decade.</strong> ${peSlope < 0 ? "The balance is becoming more negative." : "The balance is becoming less negative or more positive."} This describes the data series, not a forecast.`)
      : (lang === "uk" ? "Ряд закороткий для надійного розрахунку тренду." : "The series is too short for a trend estimate.");
    $("#waterTrendMeta").innerHTML = meta(`${climateStatus} · ${lang === "uk" ? "квітень–вересень" : "April–September"}`);
    $("#waterTrendTable").innerHTML = rows([lang === "uk" ? "Рік" : "Year", lang === "uk" ? "Опади − ET₀, мм" : "Rain − ET₀, mm"], yrs.map((y, i) => `<tr><td>${y}</td><td class="num">${value(water[i], 1)}</td></tr>`));

    const heat = I.hot_days_gs.map((v) => Number.isFinite(v) ? v : null);
    mkChart("chHeatTrend", { data: { labels: yrs, datasets: [
      { type: "bar", label: t("ch.hot"), data: heat, backgroundColor: css("--gold") + "99" },
      { type: "line", label: t("ch.trendLine"), data: trendLine(hd), borderColor: css("--gold"), pointRadius: 0, borderWidth: 2, borderDash: [6, 4], spanGaps: false, tension: 0 },
    ] }, options: climateOptions(lang === "uk" ? "Днів із Tmax >30 °C" : "Days with Tmax >30 °C", lang === "uk" ? " дн." : " days") });
    const hdSlope = hd?.slope_per_decade;
    $("#heatTrendInsight").innerHTML = Number.isFinite(hdSlope)
      ? (lang === "uk" ? `<strong>${isScenario ? "Тренд у вибраному сценарії" : "Історичний тренд"}: ${hdSlope >= 0 ? "+" : ""}${nf(hdSlope, 1)} дня за десятиліття.</strong> Це статистичний опис ряду, а не прогноз і не доказ причини.` : `<strong>${isScenario ? "Trend under the selected scenario" : "Historical trend"}: ${hdSlope >= 0 ? "+" : ""}${nf(hdSlope, 1)} days per decade.</strong> This is a statistical description of the series, not a forecast or causal claim.`)
      : (lang === "uk" ? "Ряд закороткий для надійного розрахунку тренду." : "The series is too short for a trend estimate.");
    $("#heatTrendMeta").innerHTML = meta(`${climateStatus} · ${lang === "uk" ? "квітень–вересень" : "April–September"} · Tmax >30 °C`);
    $("#heatTrendTable").innerHTML = rows([lang === "uk" ? "Рік" : "Year", lang === "uk" ? "Спекотні дні" : "Hot days"], yrs.map((y, i) => `<tr><td>${y}</td><td class="num">${value(heat[i], 0)}</td></tr>`));
  }

  // ------------------------------------------------------------------ scenario
  function updScOut() {
    const p = +$("#scP").value, tt = +$("#scT").value;
    $("#scPo").textContent = (p > 0 ? "+" : "") + p + "%";
    $("#scTo").textContent = "+" + tt.toFixed(1) + " °C";
  }
  function scenarioChanged() {
    updScOut();
    clearTimeout(S.scTimer);
    const version = ++S.scenarioVersion;
    if (!S.aid || S.analyzing) return;
    S.scenarioBusy = true; updatePdfButton();
    S.scTimer = setTimeout(async () => {
      if (!S.aid || version !== S.scenarioVersion) { S.scenarioBusy = false; updatePdfButton(); return; }
      const p = +$("#scP").value, tt = +$("#scT").value;
      if (p === 0 && tt === 0 && S.base) { S.result = S.base; renderResults(); S.scenarioBusy = false; updatePdfButton(); $("#cards").style.opacity = 1; return; }
      $("#cards").style.opacity = .55;
      try { const result = await api("/scenario", { analysis_id: S.aid, precip_delta_pct: p, temp_delta_c: tt }); if (version === S.scenarioVersion) { S.result = result; renderResults(); } }
      catch (e) { if (version === S.scenarioVersion) notify(t("err.net") + e.message); }
      finally { if (version === S.scenarioVersion) { $("#cards").style.opacity = 1; S.scenarioBusy = false; updatePdfButton(); } }
    }, 450);
  }

  // MODIS downloads run in the background. Ignore responses for an older analysis.
  const SATELLITE_POLL_MS = 5000;
  const SATELLITE_MAX_POLLS = 120;

  function setupSatellite() {
    clearTimeout(S.satTimer);
    S.satPolls = 0;
    $("#satBtn").disabled = false;
    $("#satStatus").textContent = S.result?.satellite ? t("sat.done") : "";
  }

  function showSatelliteError(error) {
    if (/Analysis expired|HTTP 404/.test(error.message)) {
      $("#satStatus").textContent = t("sat.expired");
    } else {
      $("#satStatus").textContent = t("sat.error") + error.message;
    }
  }

  function handleSatelliteResponse(response, analysisId) {
    if (S.aid !== analysisId) return;
    if (response.status === "done") {
      S.result.satellite = response.result;
      if (S.base) S.base.satellite = response.result;
      renderSatellite();
      $("#satStatus").textContent = t("sat.done");
      return;
    }
    if (response.status === "error") {
      $("#satStatus").textContent = t("sat.error") + response.error;
      return;
    }
    if (response.status === "idle" || S.satPolls >= SATELLITE_MAX_POLLS) {
      $("#satStatus").textContent = t("sat.later");
      return;
    }
    $("#satStatus").textContent = t("sat.processing");
    S.satTimer = setTimeout(() => satPoll(analysisId), SATELLITE_POLL_MS);
  }

  async function satStart() {
    const analysisId = S.aid;
    if (!analysisId) return;
    clearTimeout(S.satTimer);
    $("#satBtn").disabled = true;
    $("#satStatus").textContent = t("sat.submitted");
    S.satPolls = 0;
    try {
      const response = await api("/satellite/start", { analysis_id: analysisId });
      handleSatelliteResponse(response, analysisId);
    } catch (error) {
      if (S.aid === analysisId) showSatelliteError(error);
    } finally {
      if (S.aid === analysisId) $("#satBtn").disabled = false;
    }
  }

  async function satPoll(analysisId) {
    if (S.aid !== analysisId) return;
    S.satPolls += 1;
    try {
      const response = await api("/satellite/status", { analysis_id: analysisId });
      handleSatelliteResponse(response, analysisId);
    } catch (error) {
      if (S.aid === analysisId) showSatelliteError(error);
    }
  }

  function renderSatellite() {
    const satellite = S.result?.satellite;
    $("#satCharts").classList.toggle("hidden", !satellite);
    $("#satFacts").textContent = "";
    if (!satellite) return;
    renderUsedSources(S.result);

    if (satellite.ndvi_bare) {
      const months = satellite.ndvi_bare
        .map((fraction, month) => ({ fraction, month }))
        .filter(({ fraction }) => fraction != null && fraction > 0)
        .sort((a, b) => b.fraction - a.fraction)
        .slice(0, 3)
        .map(({ month }) => T[lang].months[month]);
      if (months.length) {
        $("#satFacts").textContent = t("sat.bare", { m: months.join(", ") });
      }
    }

    const datasets = Object.entries(satellite.series || {})
      .filter(([name]) => name === "ndvi" || name === "evi")
      .map(([name, series]) => ({
        label: name.toUpperCase(),
        data: series.dates.map((day, index) => ({ x: day, y: series.values[index] })),
        borderColor: css(name === "ndvi" ? "--accent" : "--gold"),
        pointRadius: 0,
        borderWidth: 1.5,
      }));
    const dates = [...new Set(datasets.flatMap(dataset => dataset.data.map(point => point.x)))].sort();
    mkChart("chNdvi", {
      type: "line",
      data: { labels: dates, datasets },
      options: {
        scales: { x: { ticks: { maxTicksLimit: 6 } }, y: { min: -0.1, max: 1 } },
        plugins: { legend: { position: "bottom" } },
      },
    });
  }

  // ------------------------------------------------------------------ events
  function bind() {
    $$("[data-lang]").forEach((b) => b.addEventListener("click", () => { lang = b.dataset.lang; store.set("agz-lang", lang); applyI18n(); }));
    $("#themeBtn").addEventListener("click", () => {
      const nt = theme() === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", nt); store.set("agz-theme", nt);
      drawPoly(); if (S.result) { renderCards(); renderCharts(); renderSatellite(); }
    });
    $$(".steps button").forEach((b) => b.addEventListener("click", () => goStep(+b.dataset.step)));
    $$("[data-next]").forEach((b) => b.addEventListener("click", () => goStep(+b.dataset.next)));
    $$("[data-mapmode]").forEach((b) => b.addEventListener("click", () => {
      S.mapMode = b.dataset.mapmode;
      $$("[data-mapmode]").forEach((x) => x.classList.toggle("on", x === b));
      $("#polyDone").classList.toggle("hidden", S.mapMode !== "polygon");
      $(".hint", $('.step[data-step="1"]')).textContent = t(S.mapMode === "polygon" ? "s1.polyHint" : "s1.hint");
    }));
    $("#polyDone").addEventListener("click", finishPoly);
    $("#mapClear").addEventListener("click", () => { S.poly = []; S.polyDone = false; S.point = null; S.area = null; $("#lat").value = ""; $("#lon").value = ""; $("#area").value = "—"; drawPoly(); summaries(); });
    $("#locBtn").addEventListener("click", () => {
      if (!navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition((p) => { S.poly = []; S.polyDone = false; S.area = null; setPoint([p.coords.latitude, p.coords.longitude], true); },
        (e) => notify(e.message), { enableHighAccuracy: true, timeout: 10000 });
    });
    ["#lat", "#lon"].forEach((id) => $(id).addEventListener("change", () => {
      const la = parseFloat($("#lat").value), lo = parseFloat($("#lon").value);
      if (isFinite(la) && isFinite(lo)) { S.poly = []; S.polyDone = false; S.area = null; setPoint([la, lo], true); }
    }));
    $$("[data-soil]").forEach((b) => b.addEventListener("click", () => {
      S.soilMode = b.dataset.soil; $$("[data-soil]").forEach((x) => x.classList.toggle("on", x === b));
      $$("[data-soilpanel]").forEach((p) => p.classList.toggle("hidden", p.dataset.soilpanel !== S.soilMode));
    }));
    $$("[data-slope]").forEach((b) => b.addEventListener("click", () => { S.slopeMode = b.dataset.slope; $$("[data-slope]").forEach((x) => x.classList.toggle("on", x === b)); }));
    $("#rotation").addEventListener("change", (e) => {
      const s = e.target.closest("select"); if (!s) return;
      S.rotation[+s.dataset.slot][s.dataset.kind] = s.value || null; summaries();
    });
    $("#rotation").addEventListener("click", (e) => {
      const b = e.target.closest("[data-rm]"); if (!b || S.rotation.length <= 1) return;
      S.rotation.splice(+b.dataset.rm, 1); buildRotation(); summaries();
    });
    $("#addSlot").addEventListener("click", () => { if (S.rotation.length < 5) { S.rotation.push({ crop: "spring_barley", cover: null }); buildRotation(); summaries(); } });
    $("#rotPresets").addEventListener("click", (e) => { const b = e.target.closest("[data-rp]"); if (!b) return;
      S.rotation = ROT_PRESETS[S.scale][+b.dataset.rp].map((c) => ({ crop: c, cover: null })); buildRotation(); summaries(); });
    $("#weights").addEventListener("input", (e) => { const r = e.target.closest("[data-w]"); if (!r) return; S.weights[r.dataset.w] = +r.value; S.useSliders = true; updWeights(); buildGoals(); });
    $("#goalPreset").addEventListener("change", (e) => { S.strategy = e.target.value; S.rank = RANK_PRESETS[S.strategy].slice(); S.useSliders = false; buildGoals(); summaries(); });
    $("#useRank").addEventListener("click", () => { S.useSliders = false; buildGoals(); summaries(); });
    $$("[data-cover]").forEach((b) => b.addEventListener("click", () => { S.coverPolicy = b.dataset.cover; setSeg("cover", S.coverPolicy); }));
    $("#mustInclude").addEventListener("click", (e) => { const b = e.target.closest("[data-must]"); if (!b) return; const id = b.dataset.must;
      if (S.must.has(id)) S.must.delete(id); else if (S.must.size < 3) { S.must.add(id); S.excluded.delete(id); buildExclude(); } buildMust(); });
    $$("[data-scale]").forEach((b) => b.addEventListener("click", () => { if (b.dataset.scale !== S.scale) setScale(b.dataset.scale, true); }));
    $$("[data-ux]").forEach((b) => b.addEventListener("click", () => setUx(b.dataset.ux)));
    $$("[data-view]").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
    $$("[data-meth]").forEach((b) => b.addEventListener("click", () => { S.meth = b.dataset.meth; setSeg("meth", S.meth); }));
    $$("[data-mulch]").forEach((b) => b.addEventListener("click", () => { S.mulch = b.dataset.mulch; setSeg("mulch", S.mulch); }));
    $$("[data-eq]").forEach((x) => x.addEventListener("change", syncEquip));
    $("#paramsTable").addEventListener("change", (e) => { const i = e.target.closest("[data-param]"); if (!i) return; const k = i.dataset.param, p = S.paramDefs[k];
      let v = +i.value; if (i.value === "" || !isFinite(v)) { delete S.params[k]; } else { v = Math.min(p.max, Math.max(p.min, v)); if (v === p.default) delete S.params[k]; else S.params[k] = v; }
      buildParams(); });
    $("#paramsReset").addEventListener("click", () => { S.params = {}; buildParams(); });
    $("#cpCrop").addEventListener("change", buildCropParams);
    $("#cpTable").addEventListener("change", (e) => { const i = e.target.closest("[data-cp]"); if (!i) return; const cid = $("#cpCrop").value, path = i.dataset.cp;
      const [lo, hi] = S.cropEditable[path]; const o = (S.cropOv[cid] = S.cropOv[cid] || {});
      if (i.value === "" || +i.value === getPath(S.crops[cid], path)) delete o[path]; else o[path] = Math.min(hi, Math.max(lo, +i.value));
      if (!Object.keys(o).length) delete S.cropOv[cid]; buildCropParams(); });
    $$("[data-irr]").forEach((b) => b.addEventListener("click", () => { S.irr = b.dataset.irr; $$("[data-irr]").forEach((x) => x.classList.toggle("on", x === b));
      $("#quotaBox").classList.toggle("hidden", S.irr !== "limited"); $("#irrMethodBox").classList.toggle("hidden", S.irr === "rainfed"); summaries(); }));
    $$("[data-till]").forEach((b) => b.addEventListener("click", () => { S.till = b.dataset.till; $$("[data-till]").forEach((x) => x.classList.toggle("on", x === b)); }));
    $("#exclude").addEventListener("click", (e) => { const b = e.target.closest("[data-ex]"); if (!b) return; const id = b.dataset.ex;
      S.excluded.has(id) ? S.excluded.delete(id) : S.excluded.add(id); b.classList.toggle("off"); });
    $("#econ").addEventListener("change", (e) => { const i = e.target.closest("[data-econ]"); if (!i) return;
      (S.econ[i.dataset.econ] = S.econ[i.dataset.econ] || {})[i.dataset.ek] = i.value === "" ? null : +i.value / +(i.dataset.f || 1); });
    $("#runBtn").addEventListener("click", run);
    $("#pdfBtn").addEventListener("click", exportPdf);
    $("#editBtn").addEventListener("click", () => goStep(1));
    $("#cards").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (!b) return; S.tab[b.dataset.sid] = b.dataset.tab; renderCards(); });
    $("#scP").addEventListener("input", scenarioChanged); $("#scT").addEventListener("input", scenarioChanged);
    $("#scPreset").addEventListener("click", () => { $("#scP").value = -20; $("#scT").value = 2; scenarioChanged(); });
    $("#scReset").addEventListener("click", () => { $("#scP").value = 0; $("#scT").value = 0; scenarioChanged(); });
    $("#satBtn").addEventListener("click", satStart);
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    // Keep anchors below the sticky header after wrapping, translation or zoom.
    const topbar = $(".topbar");
    const syncTopbarHeight = () => document.documentElement.style.setProperty("--topbar-height", `${Math.ceil(topbar.getBoundingClientRect().height)}px`);
    new ResizeObserver(syncTopbarHeight).observe(topbar);
    syncTopbarHeight();
    bind();
    initMap();
    try {
      const [db, soils, prm] = await Promise.all([api("/crops"), api("/soils"), api("/params")]);
      S.cropList = db.crops; db.crops.forEach((c) => { S.crops[c.crop_id] = c; });
      S.soils = soils; S.paramDefs = prm.params; S.cropEditable = prm.crop_editable;
    } catch (e) { $("#errBox").textContent = t("err.net") + e.message; $("#progress").classList.remove("hidden"); $("#errBox").classList.remove("hidden"); }
    document.body.dataset.view = "app";
    setUx(store.get("agz-ux") === "expert" ? "expert" : "novice");
    S.scale = store.get("agz-scale") === "garden" ? "garden" : "field";
    setScale(S.scale, S.scale === "garden");
    applyI18n();
    syncEquip();
    if (location.hash === "#guide") setView("guide");
    goStep(1);
    window.scrollTo(0, 0);
    linkTwin();
  }

  /* Зв'язок із двійником поля: та сама ділянка (координати, контур, площа) і її сезони як поточна сівозміна.
     Ділянка — з адреси (?plot=…), інакше та, що обрана в двійнику, інакше перша. */
  async function linkTwin() {
    let plots = [];
    try { plots = await fetch("/api/twin/plots").then((r) => (r.ok ? r.json() : [])); } catch (_) { return; }
    if (!plots.length) return;
    const want = new URLSearchParams(location.search).get("plot");
    const fid = store.get("twin-season") || "";
    let cur = plots.find((p) => p.id === want) || plots.find((p) => p.seasons.some((x) => x.field_id === fid) || fid === "plot:" + p.id) || plots[0];
    const box = document.createElement("div"); box.className = "twin-link"; box.id = "twinLink";
    const render = () => {
      const seq = [...cur.seasons].sort((a, b) => a.year - b.year);
      const area = cur.area_m2 ? `${nf(cur.area_m2 / 1e4, 2)} ${t("tw.ha")}` : "";
      box.innerHTML = `<div><b>${esc(t("tw.title"))}:</b> «${esc(cur.name)}» · ${cur.lat.toFixed(4)}, ${cur.lon.toFixed(4)}${area ? " · " + area : ""}<br>
        <small>${esc(t("tw.seasons"))}: ${seq.length ? seq.map((x) => `${x.year} ${esc(cname(x.crop))}`).join(" → ") : esc(t("tw.none"))}</small></div>
        <div class="twin-actions">${plots.length > 1 ? `<select aria-label="${esc(t("tw.other"))}">${plots.map((p) => `<option value="${esc(p.id)}"${p.id === cur.id ? " selected" : ""}>${esc(p.name)}</option>`).join("")}</select>` : ""}
        <button type="button" class="btn btn-primary">${esc(t("tw.use"))}</button><a class="btn btn-ghost" href="/twin">${esc(t("tw.back"))}</a></div>`;
      const sel = box.querySelector("select"); if (sel) sel.onchange = () => { cur = plots.find((p) => p.id === sel.value); render(); };
      box.querySelector("button").onclick = () => use(seq);
    };
    const use = (seq) => {
      if (cur.polygon && cur.polygon.length >= 3) { S.poly = cur.polygon.map((p) => [+p[0], +p[1]]); S.polyDone = true; S.area = polyArea(S.poly); }
      else { S.poly = []; S.polyDone = false; S.area = cur.area_m2 ? cur.area_m2 / 1e4 : null; }
      setPoint([cur.lat, cur.lon], true);
      const crops = seq.map((x) => x.crop).filter((c) => S.crops[c]).slice(-5);
      if (crops.length >= 2) { S.rotation = crops.map((c) => ({ crop: c, cover: null })); buildRotation(); }
      summaries(); notify(t("tw.used"));
    };
    render();
    const step = document.querySelector('.step[data-step="1"]'); step.insertBefore(box, step.querySelector("h2").nextSibling);
  }
  document.addEventListener("DOMContentLoaded", boot);
})();
