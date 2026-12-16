/* Вкладка «Креслення мережі» — схема з готових блоків (як у ChemCAD).
   Палітра: джерела води, обладнання (насос, фільтр, кран, регулятор, трійник), полив (крапельні лінії, дощувачі,
   кругова машина, сопло) і зони. Блоки перетягуються на полотно; труби — з виходу блока до входу іншого.
   Довжини, діаметри, площі — у властивостях. Розрахунок робить сервер тим самим розв'язувачем, що й раніше
   (схема компілюється в креслення, engine/flowsheet.py); результати (Q, p, v) видно прямо на блоках і трубах. */
"use strict";
(function () {
  const { $, el, t, api, post, state, fmt } = T;
  const EMITTERS = ["drip_tape", "sprinkler", "pivot", "nozzle"];
  const SOURCES = ["source_tank", "source_well", "source_mains", "source_pond"];
  const C = { spec: null, catalog: [], fs: null, name: "", id: null, sel: null, view: { x: 40, y: 40, k: 1 }, undo: [], redo: [], result: null, error: null, errEl: null, seq: 1, link: null };

  T.L({
    "c.title": ["Креслення поливної мережі", "Irrigation network drawing"], "c.tpl": ["Шаблон", "Template"], "c.saved": ["Збережені", "Saved"], "c.name": ["Назва", "Name"],
    "c.new": ["— порожнє креслення —", "— empty drawing —"], "c.save": ["Зберегти", "Save"], "c.apply": ["Застосувати до сезонів", "Apply to seasons"],
    "c.apply_hint": ["Передати витрату, площу, інтенсивність і рівномірність зон у прив'язані сезони HydroBrain", "Send zone flow, area, application rate and uniformity to the linked HydroBrain seasons"],
    "c.dxf": ["DXF", "DXF"], "c.delete": ["Видалити", "Delete"], "c.saved_ok": ["Креслення збережено.", "Drawing saved."], "c.applied": ["Застосовано до сезонів: {n}.", "Applied to seasons: {n}."],
    "c.confirm_delete": ["Видалити збережене креслення?", "Delete the saved drawing?"],
    "tool.select": ["Вибір", "Select"], "tool.pipe": ["Труба", "Pipe"], "tool.pump": ["Насос", "Pump"], "tool.valve": ["Кран", "Valve"], "tool.filter": ["Фільтр", "Filter"],
    "tool.regulator": ["Регулятор", "Regulator"], "tool.source": ["Джерело", "Source"], "tool.drip_tape": ["Крапельна лінія", "Drip line"], "tool.sprinkler": ["Крило дощувачів", "Sprinkler wing"],
    "tool.pivot": ["Кругова машина", "Centre pivot"], "tool.nozzle": ["Сопло / шланг", "Nozzle / hose"], "tool.zone": ["Зона", "Zone"], "tool.pan": ["Рука", "Pan"],
    "c.snap": ["Прив'язка", "Snap"], "c.ortho": ["Орто", "Ortho"], "c.grid": ["Сітка, м", "Grid, m"], "c.undo": ["↶", "↶"], "c.redo": ["↷", "↷"], "c.fit": ["Показати все", "Zoom extents"],
    "c.cmd": ["Команда:", "Command:"], "c.cmd_ph": ["LINE · PUMP · ZONE · 10,5 · @3,0 · @12<90 · 25 · Esc", "LINE · PUMP · ZONE · 10,5 · @3,0 · @12<90 · 25 · Esc"],
    "c.help": ["Клацання ставить точки; число в командному рядку — довжина в напрямку курсора. Esc — завершити. Коліщатко — масштаб, права кнопка — зсув. Del — видалити вибране.",
      "Clicks place points; a number in the command line is a length towards the cursor. Esc ends. Wheel zooms, right button pans. Del deletes the selection."],
    "prompt.select": ["Виберіть елемент або тягніть точку.", "Select an element or drag a point."], "prompt.link1": ["Перша точка:", "First point:"],
    "prompt.link2": ["Наступна точка (Esc — завершити):", "Next point (Esc to finish):"], "prompt.source": ["Точка джерела:", "Source point:"],
    "prompt.emit1": ["Точка приєднання до мережі:", "Connection point:"], "prompt.emit2": ["Кінець лінії:", "End of the line:"], "prompt.pivot2": ["Кінець машини (радіус):", "End of the machine (radius):"],
    "prompt.zone": ["Вершини зони (Enter або клік у першу — замкнути):", "Zone vertices (Enter or click the first to close):"], "prompt.pan": ["Тягніть креслення.", "Drag the drawing."],
    "c.unknown_cmd": ["Невідома команда: {c}", "Unknown command: {c}"],
    "c.props": ["Властивості", "Properties"], "c.nothing": ["Нічого не вибрано. Розрахунок — нижче.", "Nothing selected. Results are below."], "c.el_name": ["Назва", "Name"],
    "c.from_geom": ["з креслення: {v}", "from drawing: {v}"], "c.catalog": ["З каталогу", "From catalogue"], "c.manual": ["вручну", "manual"], "c.material": ["Матеріал", "Material"],
    "c.point": ["Точка {id}", "Point {id}"], "c.zone_field": ["Сезон (поле HydroBrain)", "Season (HydroBrain field)"], "c.none": ["—", "—"],
    "c.zone_area": ["Площа: {a} м² з контуру", "Area: {a} m² from the outline"], "c.area_override": ["Площа вручну, м²", "Area override, m²"],
    "c.emit_zone": ["Зона", "Zone"], "c.auto": ["автоматично (за контуром)", "automatic (by outline)"], "c.src_type": ["Тип джерела", "Source type"],
    "c.length": ["довжина {l} м", "length {l} m"], "c.settings": ["Налаштування креслення", "Drawing settings"], "c.price": ["Тариф, грн/кВт·год", "Tariff, UAH/kWh"],
    "c.results": ["Розрахунок", "Results"], "c.q_total": ["Сумарна витрата", "Total flow"], "c.pump": ["Насос: напір {h} м, ККД {e}%, {kw} кВт, завантаження {l}%", "Pump: head {h} m, efficiency {e}%, {kw} kW, load {l}%"],
    "c.zone_tbl": ["Зона", "Zone"], "c.rate": ["мм/год", "mm/h"], "c.min10": ["хв на 10 мм", "min per 10 mm"], "c.energy10": ["грн на 10 мм", "UAH per 10 mm"],
    "c.groups": ["Емітер", "Emitter"], "c.p_in": ["p на вході, бар", "inlet p, bar"], "c.compat": ["Що можна вмикати одночасно", "What can run together"],
    "c.alone": ["окремо", "alone"], "c.together": ["разом", "together"], "c.ok": ["так", "yes"], "c.bad": ["ні", "no"],
    "c.curve": ["Насос і мережа: робоча точка", "Pump and network: operating point"], "c.pump_curve": ["Насос H(Q)", "Pump H(Q)"], "c.sys_curve": ["Мережа", "Network"],
    "c.no_warn": ["Попереджень немає.", "No warnings."], "c.flow": ["Q {q} м³/год · v {v} м/с", "Q {q} m³/h · v {v} m/s"],
    "c.cat": ["Каталог обладнання", "Equipment catalogue"], "cat.pump": ["Насоси", "Pumps"], "cat.emitter": ["Емітери", "Emitters"], "cat.material": ["Матеріали", "Materials"],
    "cat.builtin": ["типовий", "typical"], "cat.fit_pump": ["H = {a} {b}·Q {c}·Q²; Qmax {q} м³/год; RMSE {r} м", "H = {a} {b}·Q {c}·Q²; Qmax {q} m³/h; RMSE {r} m"],
    "cat.fit_emit": ["q = k·p^{x}; {q} {u} при {p} бар; RMSE {r}", "q = k·p^{x}; {q} {u} at {p} bar; RMSE {r}"], "cat.c": ["C = {c}; діаметри: {d}", "C = {c}; diameters: {d}"],
    "cat.add": ["Додати власну позицію", "Add your own item"], "cat.kind": ["Розділ", "Section"], "cat.name": ["Назва (як у паспорті)", "Name (as in the datasheet)"],
    "cat.points_pump": ["Точки кривої: Q м³/год, H м — по рядку", "Curve points: Q m³/h, H m — one per line"], "cat.points_emit": ["Точки: p бар, q — по рядку", "Points: p bar, q — one per line"],
    "cat.eff": ["Найбільший ККД", "Peak efficiency"], "cat.etype": ["Тип емітера", "Emitter type"], "cat.unit": ["Одиниці q", "q units"], "cat.c_in": ["Коефіцієнт Гейзена–Вільямса C", "Hazen–Williams C"],
    "cat.diams": ["Внутрішні діаметри, мм (через кому)", "Inner diameters, mm (comma-separated)"], "cat.preview": ["Перевірити криву", "Check the curve"], "cat.saved": ["Позицію додано в каталог.", "Item added to the catalogue."],
    "busy.cad": ["Рахую мережу…", "Solving the network…"],
    "el.source_tank": ["Бочка / ємність", "Tank"], "el.source_well": ["Свердловина", "Well"], "el.source_mains": ["Водогін", "Mains"], "el.source_pond": ["Став / канал", "Pond / canal"],
    "el.pipe": ["Труба", "Pipe"], "el.pump": ["Насос", "Pump"], "el.valve": ["Кран зони", "Zone valve"], "el.filter": ["Фільтр", "Filter"], "el.regulator": ["Регулятор тиску", "Pressure regulator"],
    "el.drip_tape": ["Крапельні лінії", "Drip lines"], "el.sprinkler": ["Крило дощувачів", "Sprinkler wing"], "el.pivot": ["Кругова машина", "Centre pivot"], "el.nozzle": ["Сопло / шланг", "Nozzle / hose"], "el.zone": ["Зона", "Zone"],
    "mat.pe": ["поліетилен (ПЕ)", "polyethylene (PE)"], "mat.pvc": ["ПВХ", "PVC"], "mat.steel": ["сталь", "steel"], "mat.aluminium": ["алюміній", "aluminium"], "mat.hose": ["гумовий / ПВХ шланг", "rubber / PVC hose"], "mat.layflat": ["плоский шланг", "layflat"],
    "param.z": ["Висота точки z", "Point elevation z"], "param.level": ["Рівень води в ємності", "Water level in the tank"], "param.volume_l": ["Об'єм води", "Water volume"],
    "param.static_m": ["Статичний рівень (глибина)", "Static level (depth)"], "param.drawdown_m_per_m3h": ["Пониження на 1 м³/год", "Drawdown per 1 m³/h"], "param.yield_m3_h": ["Дебіт", "Yield"],
    "param.pressure_bar": ["Тиск у мережі", "Mains pressure"], "param.max_m3_h": ["Найбільша витрата", "Maximum flow"], "param.h0": ["Напір при закритій засувці H0", "Shut-off head H0"],
    "param.qmax": ["Найбільша витрата Qmax", "Maximum flow Qmax"], "param.eff": ["Найбільший ККД", "Peak efficiency"], "param.length": ["Довжина труби", "Pipe length"],
    "param.d_mm": ["Внутрішній діаметр", "Inner diameter"], "param.material": ["Матеріал", "Material"], "param.k_minor": ["Місцеві опори ΣK", "Minor losses ΣK"], "param.open": ["Відкритий", "Open"],
    "param.dp_bar": ["Втрати при номінальній витраті", "Loss at nominal flow"], "param.q_nom": ["Номінальна витрата", "Nominal flow"], "param.clog": ["Засміченість (×втрати)", "Clogging (× loss)"],
    "param.p_set_bar": ["Тиск після регулятора", "Outlet pressure"], "param.lines": ["Кількість ліній", "Number of lines"], "param.row_spacing": ["Відстань між лініями", "Line spacing"],
    "param.spacing": ["Крок емітерів", "Emitter spacing"], "param.h_nom_bar": ["Номінальний тиск", "Nominal pressure"], "param.x": ["Показник x (0.5 звичайна, 0.05 компенсована)", "Exponent x (0.5 standard, 0.05 compensated)"],
    "param.slope_m": ["Перепад висоти вздовж лінії", "Elevation change along the line"], "param.per_line": ["Дощувачів на крилі", "Sprinklers per wing"], "param.radius": ["Радіус поливу", "Wetted radius"],
    "param.outlets": ["Кількість сопел", "Number of nozzles"], "param.q_design": ["Проєктна витрата", "Design flow"], "param.wet_width": ["Ширина смуги зволоження", "Wetted strip width"], "param.cd": ["Коефіцієнт витрати", "Discharge coefficient"],
  });
  // назви елементів шаблонів українською (англійські — у самих шаблонах на сервері)
  const TPL_UK = { "Storage tank 2000 l": "Ємність-накопичувач 2000 л", "Well pump (fill)": "Свердловинний насос (наповнення)", "PE 25 fill": "ПЕ-25 наповнення", "Barrel 200 l": "Бочка 200 л", "Barrel pump": "Бочковий насос", "Disc filter": "Дисковий фільтр", "PE 20": "ПЕ-труба 20", "Regulator 1 bar": "Регулятор 1 бар",
    "Drip tape": "Крапельна стрічка", Beds: "Грядки", Well: "Свердловина", "Submersible pump": "Занурювальний насос", "Riser PE 32": "Підйом ПЕ 32", "Lawn valve": "Кран газону",
    "PE 25 to lawn": "ПЕ 25 до газону", "Greenhouse valve": "Кран теплиці", "PE 20 to greenhouse": "ПЕ 20 до теплиці", "Rotor sprinklers": "Роторні дощувачі", "Drip line PC": "Компенсована крапельна трубка",
    Lawn: "Газон", Greenhouse: "Теплиця", "Mains tap": "Кран водогону", 'Hose 3/4"': 'Шланг 3/4"', "Spray nozzle": "Розпилювач", Garden: "Город", Pond: "Ставок",
    "Centrifugal pump": "Відцентровий насос", "Screen filter": "Сітчастий фільтр", "Main PVC 160": "Магістраль ПВХ 160", "Zone A valve": "Засувка зони А", "Zone B valve": "Засувка зони Б",
    "Feeder PVC 110": "Підвід ПВХ 110", "Wing A": "Крило А", "Wing B": "Крило Б", "Zone A": "Зона А", "Zone B": "Зона Б", "Deep-well pump": "Свердловинний насос",
    "Main PE 200": "Магістраль ПЕ 200", "Centre pivot": "Кругова машина", "Pivot 50 ha": "Пивот, 50 га" };
  T.L({ "tplname.dacha_barrel_drip": ["Дача: бочка + насос + крапельна стрічка", "Garden: barrel + pump + drip tape"], "tplname.dacha_well_sprinkler": ["Дача: свердловина + дощувачі + теплиця", "Garden: well + sprinklers + greenhouse"],
    "tplname.dacha_hose": ["Дача: водогін + шланг", "Garden: mains + hose"], "tplname.farm_sprinkler": ["Ферма: став + насосна станція + два крила", "Farm: pond + pump station + two wings"],
    "tplname.farm_pivot": ["Ферма: свердловина + кругова машина", "Farm: well + centre pivot"],
    "tplname.dacha_well_tank": ["Дача: свердловина → ємність-накопичувач → насос → крапля", "Garden: well → storage tank → pump → drip"] });

  T.L({
    "c.title": ["Схема поливної мережі", "Irrigation network flowsheet"],
    "f.help": ["З'єднати: потягніть від ● (вихід, праворуч блока) до ○ (входу іншого) — або «🔗 З'єднати» і клацніть два блоки. Емітер покладіть у зону. Порожнє місце — зсув, коліщатко — масштаб, Del — видалити.",
      "Connect: drag from ● (output, right side) to ○ (another block's input) — or press «🔗 Connect» and click two blocks. Put an emitter into a zone. Empty space — pan, wheel — zoom, Del — delete."],
    "f.palette": ["Блоки", "Blocks"], "f.pal_hint": ["Перетягніть блок на полотно або клацніть по ньому.", "Drag a block onto the canvas or click it."],
    "f.g.source": ["Джерела води", "Water sources"], "f.g.equip": ["Обладнання", "Equipment"], "f.g.emit": ["Полив", "Irrigation"], "f.g.area": ["Ділянка", "Area"],
    "el.junction": ["Трійник / колектор", "Tee / manifold"], "f.direct": ["пряме з'єднання", "direct connection"], "f.pipe": ["труба", "pipe"],
    "f.help_old": ["Труба: тягніть від ● виходу блока до ○ входу іншого (або навпаки). Емітер покладіть у зону або протягніть до неї ◆. Порожнє місце — зсув, коліщатко або +/− — масштаб, кут зони і нижній край полотна — розмір, Del — видалити.",
      "Pipe: drag from a block's ● outlet to another's ○ inlet (or the other way). Drop an emitter into a zone or drag its ◆ to it. Empty space pans, wheel or +/− zooms, the zone corner and the canvas bottom edge resize, Del deletes."],
    "f.arrange": ["Упорядкувати", "Arrange"], "f.fit": ["Показати все", "Zoom to fit"], "f.del": ["Видалити вибране", "Delete selected"],
    "f.kind": ["З'єднання", "Connection"], "f.kind_hint": ["Пряме з'єднання — блоки стоять впритул (без труби й втрат у ній).", "Direct connection — the blocks are close-coupled (no pipe, no pipe losses)."],
    "f.z": ["Висота над умовним нулем", "Elevation above datum"], "f.zone_area": ["Площа зони", "Zone area"], "f.zone_pick": ["Зона поливу", "Irrigation zone"],
    "f.no_zone": ["— оберіть зону —", "— pick a zone —"], "f.one_in": ["Блок «{b}» уже має вхід: вода в мережі-дереві приходить лише з одного боку.", "Block “{b}” already has an inlet: in a tree network water comes from one side only."],
    "f.bad_port": ["Так з'єднати не можна: від виходу до входу; джерело не має входу, емітер — виходу.", "This connection is not possible: outlet to inlet; a source has no inlet, an emitter no outlet."],
    "f.one_source": ["Джерело в схемі може бути лише одне.", "There can be only one source in the flowsheet."],
    "el.buffer_tank": ["Ємність-накопичувач", "Storage tank"],
    "c.storage": ["Ємність {v} м³: повної вистачає на ≈ {m} хв поливу; джерело ({y} м³/год) наповнює її за ≈ {r} год. Тиск поливу рахується від рівня води в ємності.",
      "Tank {v} m³: a full tank lasts ≈ {m} min of irrigation; the source ({y} m³/h) refills it in ≈ {r} h. Irrigation pressure is computed from the water level in the tank."],
    "f.src_exists": ["У схемі вже є джерело «{s}». Що зробити?", "The scheme already has the source «{s}». What to do?"],
    "f.src_replace": ["Замінити джерело (з'єднання збережуться)", "Replace the source (connections are kept)"],
    "f.src_buffer": ["Додати ємність-накопичувач між джерелом і поливом", "Add a storage tank between the source and irrigation"],
    "f.src_replaced": ["Джерело замінено.", "The source was replaced."], "f.src_ok": ["Гаразд", "OK"],
    "f.on_map": ["🗺 На карті поля", "🗺 On the field map"], "f.on_scheme": ["🧩 Схема", "🧩 Scheme"],
    "f.connect": ["🔗 З'єднати", "🔗 Connect"], "f.connect_on": ["🔗 Клацніть два блоки: звідки → куди", "🔗 Click two blocks: from → to"],
    "f.connect_pick": ["Тепер клацніть блок, куди йде вода.", "Now click the block the water goes to."],
    "f.g.my": ["Мої блоки", "My blocks"], "f.my_new": ["＋ Створити свій блок", "＋ Create your own block"],
    "f.my_title": ["Свій блок", "Your own block"], "f.my_name": ["Назва", "Name"], "f.my_base": ["Поводиться як (гідравліка)", "Behaves as (hydraulics)"],
    "f.my_draw": ["Намалюйте символ (мишею або пальцем)", "Draw the symbol (mouse or finger)"],
    "f.my_tool.pen": ["✏ Олівець", "✏ Pen"], "f.my_tool.line": ["╱ Лінія", "╱ Line"], "f.my_tool.circle": ["◯ Коло", "◯ Circle"], "f.my_tool.rect": ["▭ Прямокутник", "▭ Rectangle"],
    "f.my_undo": ["↶ Крок назад", "↶ Undo stroke"], "f.my_clear": ["Очистити", "Clear"],
    "f.my_hint": ["Блок рахується як обраний тип (ті самі параметри й гідравліка), але на схемі має ваш символ і назву. Параметри можна змінити після додавання.",
      "The block computes as the chosen type (same parameters and hydraulics) but shows your symbol and name on the scheme. You can change parameters after adding it."],
    "f.my_saved": ["Блок «{n}» збережено — він у палітрі «Мої блоки».", "Block «{n}» saved — it is in the «My blocks» palette."],
    "f.my_empty": ["Намалюйте хоча б один штрих.", "Draw at least one stroke."], "f.my_del": ["Видалити мій блок «{n}»?", "Delete my block «{n}»?"],
    "f.empty": ["Порожня схема. Почніть із джерела води з палітри ліворуч.", "Empty flowsheet. Start with a water source from the palette on the left."],
    "msg.stream_ports": ["З'єднання «{element}»: від виходу блока до входу іншого блока (не до джерела й не від емітера).", "Connection “{element}”: from a block outlet to another block's inlet (not into a source or out of an emitter)."],
    "f.r.q": ["Q {q}", "Q {q}"], "f.r.p": ["{p} бар", "{p} bar"],
    "f.port_in": ["Вхід: тягніть звідси до виходу іншого блока або сюди — з його виходу", "Inlet: drag from here to another block's outlet, or from its outlet to here"],
    "f.port_out": ["Вихід: тягніть до входу іншого блока — з'явиться труба", "Outlet: drag to another block's inlet to add a pipe"],
    "f.zone_handle": ["Тягніть до зони, яку поливає цей емітер (або покладіть емітер у зону)", "Drag to the zone this emitter waters (or drop the emitter into the zone)"],
    "f.resize": ["Тягніть, щоб змінити розмір зони", "Drag to resize the zone"],
    "f.zone_set": ["Емітер поливає зону «{z}».", "The emitter waters zone “{z}”."],
    "f.zone_hint": ["Зона — це ділянка поливу, а не трубa: покладіть у неї емітер або протягніть до неї ромбик емітера.", "A zone is the watered area, not a pipe: drop an emitter into it or drag the emitter's diamond to it."],
    "f.pipe_n": ["Труба", "Pipe"], "c.nothing_saved": ["Ця схема ще не збережена — видаляти нічого.", "This flowsheet is not saved yet — nothing to delete."],
    "f.zoom_in": ["Збільшити", "Zoom in"], "f.zoom_out": ["Зменшити", "Zoom out"], "f.full": ["⛶ На весь екран", "⛶ Full screen"], "f.full_exit": ["Вийти з повного екрана", "Exit full screen"],
  });
  const PALETTE = [["source", [...SOURCES, "buffer_tank"]], ["equip", ["pump", "filter", "valve", "regulator", "junction"]], ["emit", EMITTERS], ["area", ["zone"]]];
  const CAT = (type) => (SOURCES.includes(type) || type === "buffer_tank" ? "source" : EMITTERS.includes(type) ? "emit" : type === "zone" ? "area" : "equip");
  const GLYPH = {
    source_tank: "M6 6h12v14H6zM6 10h12", buffer_tank: "M5 7h14v13H5zM5 12h14M2 9h3M19 16h3M9 3h6",
    source_well: "M12 3v18M8 7h8M7 21h10M10 11h4v6h-4z", source_mains: "M3 12h10M13 8v8M13 12h8M17 9v6",
    source_pond: "M3 14c3-3 6 3 9 0s6 3 9 0M3 18c3-3 6 3 9 0s6 3 9 0", pump: "M12 12m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0M12 5l6 7-6 7",
    filter: "M5 5h14l-5 7v6l-4 2v-8z", valve: "M4 7l8 5-8 5zM20 7l-8 5 8 5zM12 12V5M9 5h6", regulator: "M5 12h14M12 5v14M8 8l8 8M16 8l-8 8",
    junction: "M4 12h16M12 12v8", drip_tape: "M3 8h18M6 8v3M10 8v3M14 8v3M18 8v3M6 14l0 .1M10 14l0 .1M14 14l0 .1M18 14l0 .1",
    sprinkler: "M12 20v-8M12 12c-4-6-8-4-9-2M12 12c4-6 8-4 9-2M12 12V4", pivot: "M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0M12 12l7-4",
    nozzle: "M4 14h9l3-3h4M16 11l4-3M16 11l4 3", zone: "M4 6h16v12H4zM4 12h16M12 6v12",
  };
  const W = 156, Hh = 64, ZW = 176, ZH = 84, JR = 13;

  /* ================================================================ модель схеми */
  const F = () => C.fs;
  const block = (id) => F().blocks.find((b) => b.id === id);
  const stream = (id) => F().streams.find((s) => s.id === id);
  const newId = (p) => { let id; do { id = p + C.seq++; } while ([...F().blocks, ...F().streams].some((x) => x.id === id)); return id; };
  function empty() { return { blocks: [], streams: [], settings: { price_uah_kwh: 4.32 } }; }
  function commit() { C.undo.push(JSON.stringify(F())); if (C.undo.length > 80) C.undo.shift(); C.redo = []; }
  function undo() { if (!C.undo.length) return; C.redo.push(JSON.stringify(F())); C.fs = JSON.parse(C.undo.pop()); C.sel = null; changed(); }
  function redo() { if (!C.redo.length) return; C.undo.push(JSON.stringify(F())); C.fs = JSON.parse(C.redo.pop()); changed(); }
  function localizeNames(fs) {
    if (T.lang() !== "uk") return fs;
    for (const x of [...fs.blocks, ...fs.streams]) if (x && x.name && TPL_UK[x.name]) x.name = TPL_UK[x.name];
    return fs;
  }
  function defaults(type) {
    if (type === "zone") return { area_m2: state.plotId ? ((state.tree.find((p) => p.id === state.plotId) || {}).area_m2 || 100) : 100, field_id: null };
    if (type === "junction") return { z: 0 };
    const out = {};
    for (const p of (C.spec.types[type] || { params: [] }).params) out[p.key] = p.default;
    return out;
  }
  const size = (b) => (b.type === "zone" ? [b.w || ZW, b.h || ZH] : b.type === "junction" ? [2 * JR, 2 * JR] : [W, Hh]);
  const inside = (b, x, y) => { const [w, h] = size(b), j = b.type === "junction" ? JR : 0; return x >= b.x - j && x <= b.x + w - j && y >= b.y - j && y <= b.y + h - j; };
  const centre = (b) => { const [w, h] = size(b); return b.type === "junction" ? [b.x, b.y] : [b.x + w / 2, b.y + h / 2]; };
  const overlaps = (a, b) => { const [aw, ah] = size(a), [bw, bh] = size(b); return a.x < b.x + bw + 16 && b.x < a.x + aw + 16 && a.y < b.y + bh + 16 && b.y < a.y + ah + 16; };
  /* вільне місце поруч із бажаною точкою: блоки не налазять один на одного (у зону класти емітер можна) */
  function freeSpot(b) {
    const others = F().blocks.filter((o) => o.type !== "zone" || b.type === "zone");
    for (let r = 0; r < 40; r++) for (let a = 0; a < (r ? 8 : 1); a++) {
      const x = b.x + Math.round(r * 40 * Math.cos((a * Math.PI) / 4)), y = b.y + Math.round(r * 40 * Math.sin((a * Math.PI) / 4));
      if (!others.some((o) => overlaps({ ...b, x, y }, o))) return [x, y];
    }
    return [b.x, b.y];
  }
  /* емітер, покладений у зону, належить їй */
  function zoneUnder(b) { const [cx, cy] = centre(b); return F().blocks.find((z) => z.type === "zone" && inside(z, cx, cy)); }
  const inPort = (b) => { const [w, h] = size(b); return b.type === "junction" ? [b.x - JR, b.y] : [b.x, b.y + h / 2]; };
  const outPort = (b) => { const [w, h] = size(b); return b.type === "junction" ? [b.x + JR, b.y] : [b.x + w, b.y + h / 2]; };
  const hasIn = (b) => !SOURCES.includes(b.type) && b.type !== "zone";
  const hasOut = (b) => !EMITTERS.includes(b.type) && b.type !== "zone";

  async function addBlock(type, x, y, user) {
    const old = SOURCES.includes(type) && F().blocks.find((b) => SOURCES.includes(b.type));
    if (old) {
      // джерело може бути одне: замінити його або поставити ємність-накопичувач (свердловина → ємність → полив)
      const body = el("div", {}, el("p", {}, t("f.src_exists", { s: old.name || t("el." + old.type) })),
        el("label", { class: "radio" }, el("input", { type: "radio", name: "srcAct", value: "buffer", checked: true }), " ", t("f.src_buffer")), el("br"),
        el("label", { class: "radio" }, el("input", { type: "radio", name: "srcAct", value: "replace" }), " ", t("f.src_replace")));
      if (!(await T.dialog(t("el." + type), body, "f.src_ok"))) return;
      const act = (document.querySelector("input[name=srcAct]:checked") || {}).value;
      if (act === "replace") {
        commit(); old.type = type; old.params = { ...defaults(type), ...((user && user.params) || {}) }; old.name = user ? user.name : t("el." + type);
        if (user) old.glyph = user.glyph; else delete old.glyph;
        C.sel = { kind: "block", id: old.id }; T.say(t("f.src_replaced"), true); return changed();
      }
      type = "buffer_tank"; user = null;
    }
    commit();
    const b = { id: newId(type === "zone" ? "zone" : type.split("_")[0]), type, x: Math.round(x), y: Math.round(y), name: user ? user.name : t("el." + type),
      params: { ...defaults(type), ...((user && user.params) || {}) } };
    if (user) { b.glyph = user.glyph; b.ub = user.id; }
    const under = EMITTERS.includes(type) ? zoneUnder(b) : null;
    if (!under) [b.x, b.y] = freeSpot(b);
    if (EMITTERS.includes(type)) { const zones = F().blocks.filter((z) => z.type === "zone"); if (under) b.params.zone = under.id; else if (zones.length === 1) b.params.zone = zones[0].id; }
    if (type === "zone") { const n = F().blocks.filter((z) => z.type === "zone").length; b.name = `${t("el.zone")} ${n + 1}`; if (!n && state.fid) b.params.field_id = state.fid;
      for (const e of F().blocks) if (EMITTERS.includes(e.type) && !e.params.zone) e.params.zone = b.id; }
    F().blocks.push(b); C.sel = { kind: "block", id: b.id };
    if (type === "buffer_tank") {  // вставити між джерелом і тим, що після нього: джерело → ємність → …
      const src = F().blocks.find((o) => SOURCES.includes(o.type));
      if (src) {
        for (const st of F().streams) if (st.from === src.id) st.from = b.id;
        F().streams.push({ id: newId("s"), from: src.id, to: b.id, kind: "pipe", name: t("f.pipe_n") + " · " + t("el.buffer_tank"), params: { length: 5, d_mm: 26, material: "pe", k_minor: 2 } });
        b.x = src.x + W + 60; b.y = src.y; [b.x, b.y] = freeSpot(b);
      }
    }
    changed();
  }
  function connect(fromId, toId) {
    const a = block(fromId), b = block(toId);
    if (!a || !b || a === b || !hasOut(a) || !hasIn(b)) return T.say(t("f.bad_port"));
    if (F().streams.some((s) => s.to === toId)) return T.say(t("f.one_in", { b: b.name || b.id }));
    commit();
    const n = F().streams.filter((x) => x.kind !== "direct").length + 1;
    const s = { id: newId("s"), from: fromId, to: toId, kind: "pipe", name: `${t("f.pipe_n")} ${n}`, params: { length: 10, d_mm: 20, material: "pe", k_minor: 2 } };
    F().streams.push(s); C.sel = { kind: "stream", id: s.id }; changed();
  }
  function remove() {
    const sel = C.sel; if (!sel) return;
    commit();
    if (sel.kind === "block") {
      F().blocks = F().blocks.filter((b) => b.id !== sel.id);
      F().streams = F().streams.filter((s) => s.from !== sel.id && s.to !== sel.id);
      for (const b of F().blocks) if (b.params && b.params.zone === sel.id) delete b.params.zone;
    } else F().streams = F().streams.filter((s) => s.id !== sel.id);
    C.sel = null; changed();
  }

  /* ================================================================ полотно */
  let svg = null;
  const toWorld = (cx, cy) => { const r = svg.getBoundingClientRect(); return [(cx - r.left - C.view.x) / C.view.k, (cy - r.top - C.view.y) / C.view.k]; };
  function fit() {
    if (!svg) return;
    const bs = F().blocks; const r = svg.getBoundingClientRect();
    if (!bs.length || !r.width) { C.view = { x: 40, y: 40, k: 1 }; return render(); }
    const xs = bs.flatMap((b) => [b.x - 30, b.x + size(b)[0] + 30]), ys = bs.flatMap((b) => [b.y - 40, b.y + size(b)[1] + 40]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    // не дрібніше за 0.7: краще прокрутити схему, ніж не прочитати підписи
    const kf = Math.min(1, r.width / w, r.height / h), k = Math.max(0.7, kf);
    C.view = { k, x: kf >= 0.7 ? (r.width - w * k) / 2 - Math.min(...xs) * k : 12 - Math.min(...xs) * k, y: (r.height - h * k) / 2 - Math.min(...ys) * k };
    render();
  }
  const fmtRes = (n) => (n ? [n.q_m3_h != null ? t("f.r.q", { q: `${fmt(n.q_m3_h, n.q_m3_h < 1 ? 3 : 2)} ${t("unit.m3h")}` }) : null, n.p_bar != null ? t("f.r.p", { p: fmt(n.p_bar, 2) }) : null].filter(Boolean).join(" · ") : "");
  function blockResult(b) {
    const r = C.result; if (!r) return "";
    if (b.type === "zone") { const z = r.zones[b.id]; return z ? `${fmt(z.rate_mm_h, 1)} ${t("unit.mmh")} · DU ${fmt(z.du, 2)}` : ""; }
    if (EMITTERS.includes(b.type)) { const g = r.groups[b.id]; return g ? `Q ${fmt(g.q_m3_h, 3)} · ${fmt(g.p_in_bar, 2)} ${t("unit.bar")}` : ""; }
    if (SOURCES.includes(b.type)) return fmtRes(r.nodes.source);
    if (b.type === "pump" && r.pump && r.pump.id === b.id) return `H ${fmt(r.pump.head_m, 1)} ${t("unit.m")} · ${fmt(r.pump.kw, 2)} ${t("unit.kw")}`;
    return fmtRes(r.nodes[b.id]);
  }
  function streamLabel(s) {
    if (s.kind === "direct") return "";
    const p = s.params || {}, n = C.result && C.result.nodes[s.id];
    const mat = p.material_id ? (C.catalog.find((x) => x.id === p.material_id) || {}).name : t("mat." + (p.material || "pe"));
    return [s.name, `${fmt(p.length ?? 10, 1)} ${t("unit.m")} · Ø${fmt(p.d_mm ?? 20, 1)} · ${mat}`, n ? `Q ${fmt(n.q_m3_h, 3)} · v ${fmt(n.v, 2)} м/с` : null].filter(Boolean);
  }
  function render() {
    if (!svg || !C.fs) return;
    const k = C.view.k, sel = C.sel || {}, err = C.errEl;
    const g = el("g", { transform: `translate(${C.view.x},${C.view.y}) scale(${k})` });
    // з'єднання
    for (const s of F().streams) {
      const a = block(s.from), b = block(s.to); if (!a || !b) continue;
      const [x1, y1] = outPort(a), [x2, y2] = inPort(b), dx = Math.max(40, Math.abs(x2 - x1) / 2);
      const d = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
      const on = sel.kind === "stream" && sel.id === s.id, bad = err === s.id;
      const w = s.kind === "direct" ? 2 : Math.max(2.5, Math.min(7, ((s.params || {}).d_mm || 20) / 8));
      const pick = () => { C.sel = { kind: "stream", id: s.id }; render(); props(); };
      g.append(el("path", { d, class: "fs-hit", onmousedown: (e) => { e.stopPropagation(); pick(); } }),
        el("path", { d, class: "fs-stream" + (s.kind === "direct" ? " direct" : "") + (on ? " on" : "") + (bad ? " bad" : ""), "stroke-width": w, "marker-end": "url(#fsArrow)" }));
      const lines = streamLabel(s);
      if (lines.length && (on || Math.hypot(x2 - x1, y2 - y1) > 150)) {   // на короткій трубі підпис — лише для вибраної
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - 8 - 13 * (lines.length - 1);
        g.append(el("text", { class: "fs-label", x: mx, y: my, "text-anchor": "middle" }, lines.map((l, i) => el("tspan", { x: mx, dy: i ? 13 : 0, class: i === lines.length - 1 && C.result ? "res" : null }, l))));
      }
    }
    // зв'язок емітер → зона (пунктир)
    for (const b of F().blocks) {
      const z = b.params && b.params.zone && block(b.params.zone); if (!z || !EMITTERS.includes(b.type)) continue;
      if (inside(z, ...centre(b))) continue;   // емітер лежить у своїй зоні — лінія не потрібна
      const [x1, y1] = [b.x + W, b.y + Hh / 2], [x2, y2] = [z.x, z.y + size(z)[1] / 2];
      g.append(el("path", { d: `M${x1},${y1} C${x1 + 50},${y1} ${x2 - 50},${y2} ${x2},${y2}`, class: "fs-zlink" }));
    }
    // блоки: спершу зони (вони під іншими блоками, як ділянка під обладнанням)
    for (const b of [...F().blocks.filter((x) => x.type === "zone"), ...F().blocks.filter((x) => x.type !== "zone")]) {
      const [w, h] = size(b), on = sel.kind === "block" && sel.id === b.id, cat = CAT(b.type), bad = err === b.id;
      const gb = el("g", { class: `fs-block ${cat}${on ? " on" : ""}${bad ? " bad" : ""}${C.pick === b.id ? " pick" : ""}`, transform: `translate(${b.x},${b.y})`, "data-b": b.id, onpointerdown: (e) => startDrag(e, b) });
      if (b.type === "junction") {
        gb.append(el("circle", { cx: 0, cy: 0, r: JR, class: "fs-body" }), el("path", { d: "M-6 0h12M0 0v6", class: "fs-glyph", transform: "translate(0,-2)" }),
          el("title", {}, b.name || t("el.junction")));
      } else {
        gb.append(el("rect", { width: w, height: h, rx: 14, class: "fs-body" + (b.type === "zone" ? " zone" : "") }),
          el("rect", { x: 10, y: 12, width: 34, height: 34, rx: 10, class: "fs-ico" }),
          el("g", { transform: "translate(15,17)" }, el("path", { d: b.glyph || GLYPH[b.type] || "", class: "fs-glyph" })),
          el("text", { x: 52, y: 25, class: "fs-name" }, clip(b.name || t("el." + b.type), b.type === "zone" ? 16 : 14)),
          el("text", { x: 52, y: 40, class: "fs-type" }, clip(t("el." + b.type), 18)),
          el("text", { x: 12, y: h - 9, class: "fs-res" }, clip(blockResult(b) || (b.type === "zone" ? `${fmt(b.params.area_m2, 0)} м²` : ""), 30)));
      }
      const port = (side, [px, py]) => [el("circle", { cx: px - b.x, cy: py - b.y, r: 7, class: "fs-port " + side }),
        el("circle", { cx: px - b.x, cy: py - b.y, r: 16, class: "fs-port-hit", "data-port": side, onpointerdown: (e) => startLink(e, b, side) }, el("title", {}, t(side === "in" ? "f.port_in" : "f.port_out")))];
      if (hasIn(b)) gb.append(...port("in", inPort(b)));
      if (hasOut(b)) gb.append(...port("out", outPort(b)));
      if (EMITTERS.includes(b.type)) gb.append(el("rect", { x: W - 7, y: Hh - 17, width: 12, height: 12, rx: 3, class: "fs-zhandle", transform: `rotate(45 ${W - 1} ${Hh - 11})`,
        onpointerdown: (e) => startLink(e, b, "zone") }, el("title", {}, t("f.zone_handle"))));
      if (b.type === "zone") gb.append(el("path", { d: `M${w - 16},${h - 4} L${w - 4},${h - 16} M${w - 10},${h - 4} L${w - 4},${h - 10}`, class: "fs-resize-mark" }),
        el("rect", { x: w - 20, y: h - 20, width: 20, height: 20, class: "fs-resize", onpointerdown: (e) => startResize(e, b) }, el("title", {}, t("f.resize"))));
      g.append(gb);
    }
    if (C.link) { const [x1, y1] = C.link.from, [x2, y2] = C.link.to; g.append(el("path", { d: `M${x1},${y1} L${x2},${y2}`, class: "fs-stream temp" })); }
    const defs = el("defs", {}, el("marker", { id: "fsArrow", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 5, markerHeight: 5, orient: "auto-start-reverse" },
      el("path", { d: "M0,0 L10,5 L0,10 z", class: "fs-arrow" })),
      el("pattern", { id: "fsGrid", width: 24 * k, height: 24 * k, patternUnits: "userSpaceOnUse", x: C.view.x % (24 * k), y: C.view.y % (24 * k) }, el("circle", { cx: 1, cy: 1, r: 1, class: "fs-dot" })));
    T.fill(svg, defs, el("rect", { width: "100%", height: "100%", fill: "url(#fsGrid)", class: "fs-bg" }), g,
      !F().blocks.length ? el("text", { x: "50%", y: "50%", "text-anchor": "middle", class: "fs-empty" }, t("f.empty")) : null);
  }
  const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + "…" : String(s));

  /* ---- миша, тачпад, дотик (pointer events) */
  function track(onMove, onUp) {
    const move = (ev) => onMove(ev), up = (ev) => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); onUp(ev); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  }
  function startDrag(e, b) {
    if (C.connectMode && e.button === 0) {  // режим «З'єднати»: клацнути два блоки
      e.stopPropagation(); e.preventDefault();
      if (!C.pick) { C.pick = b.id; C.sel = { kind: "block", id: b.id }; render(); return T.say(t("f.connect_pick"), true); }
      const a = block(C.pick); C.pick = null;
      if (a && a.id !== b.id) {
        if (b.type === "zone" && EMITTERS.includes(a.type)) { commit(); a.params.zone = b.id; T.say(t("f.zone_set", { z: b.name || b.id }), true); return changed(); }
        if (hasOut(a) && hasIn(b)) connect(a.id, b.id); else if (hasOut(b) && hasIn(a)) connect(b.id, a.id); else T.say(t("f.bad_port"));
      }
      return render();
    }
    if (e.button !== 0 || (e.target.dataset && (e.target.dataset.port || e.target.classList.contains("fs-resize") || e.target.classList.contains("fs-zhandle")))) return;
    e.stopPropagation(); e.preventDefault();      // без виділення тексту сторінки під час перетягування
    C.sel = { kind: "block", id: b.id }; props();
    const [wx, wy] = toWorld(e.clientX, e.clientY), ox = b.x, oy = b.y; let moved = false; const snap = JSON.stringify(F());
    // зону тягнемо разом з емітерами, що в ній лежать
    const riders = b.type === "zone" ? F().blocks.filter((x) => EMITTERS.includes(x.type) && x.params.zone === b.id && inside(b, ...centre(x))).map((x) => [x, x.x, x.y]) : [];
    track((ev) => {
      const [x, y] = toWorld(ev.clientX, ev.clientY); const dx = Math.round((x - wx) / 6) * 6, dy = Math.round((y - wy) / 6) * 6;
      if (ox + dx !== b.x || oy + dy !== b.y) { if (!moved) { C.undo.push(snap); C.redo = []; } moved = true; b.x = ox + dx; b.y = oy + dy; for (const [r, rx, ry] of riders) { r.x = rx + dx; r.y = ry + dy; } render(); }
    }, () => {
      if (moved && EMITTERS.includes(b.type)) { const z = zoneUnder(b); if (z && b.params.zone !== z.id) { b.params.zone = z.id; T.say(t("f.zone_set", { z: z.name || z.id }), true); changed(); return; } }
      if (moved) changed(); else render();
    });
    render();
  }
  function startResize(e, b) {
    e.stopPropagation(); e.preventDefault();
    const [wx, wy] = toWorld(e.clientX, e.clientY), [w0, h0] = size(b); commit();
    track((ev) => { const [x, y] = toWorld(ev.clientX, ev.clientY); b.w = Math.max(ZW, Math.round((w0 + x - wx) / 6) * 6); b.h = Math.max(ZH, Math.round((h0 + y - wy) / 6) * 6); render(); },
      () => {
        for (const x of F().blocks) if (EMITTERS.includes(x.type) && inside(b, ...centre(x))) x.params.zone = b.id;
        changed();
      });
  }
  /* з'єднання: з виходу до входу, з входу до виходу (у будь-який бік), а з ручки емітера — до зони;
     відпустити можна на порті або будь-де на блоці */
  function startLink(e, b, side) {
    e.stopPropagation(); e.preventDefault();
    const from = side === "in" ? inPort(b) : side === "out" ? outPort(b) : [b.x + W, b.y + Hh - 11];
    C.link = { from, to: from, side };
    track((ev) => { C.link.to = toWorld(ev.clientX, ev.clientY); render(); }, (ev) => {
      C.link = null;
      const [x, y] = toWorld(ev.clientX, ev.clientY);
      const hitEl = document.elementFromPoint(ev.clientX, ev.clientY), g = hitEl && hitEl.closest && hitEl.closest("[data-b]");
      const ordered = [...F().blocks.filter((o) => o.type !== "zone"), ...F().blocks.filter((o) => o.type === "zone")];
      const target = (g && block(g.getAttribute("data-b"))) || ordered.find((o) => o.id !== b.id && inside(o, x, y));
      if (!target || target.id === b.id) return render();
      if (side === "zone" || target.type === "zone") {
        if (target.type === "zone" && EMITTERS.includes(b.type)) { commit(); b.params.zone = target.id; T.say(t("f.zone_set", { z: target.name || target.id }), true); return changed(); }
        T.say(t("f.zone_hint")); return render();
      }
      if (side === "out") connect(b.id, target.id); else connect(target.id, b.id);
    });
    render();
  }
  const zoomBy = (f) => { const r = svg.getBoundingClientRect(), mx = r.width / 2, my = r.height / 2, k = Math.max(0.25, Math.min(2.5, C.view.k * f)), q = k / C.view.k;
    C.view = { k, x: mx - (mx - C.view.x) * q, y: my - (my - C.view.y) * q }; render(); };
  function bindCanvas() {
    svg.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      C.sel = null; props(); render();
      const sx = e.clientX, sy = e.clientY, vx = C.view.x, vy = C.view.y;
      track((ev) => { C.view.x = vx + ev.clientX - sx; C.view.y = vy + ev.clientY - sy; render(); }, () => {});
    });
    svg.addEventListener("contextmenu", (e) => e.preventDefault());
    svg.addEventListener("wheel", (e) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, f = Math.exp(-e.deltaY * 0.0015);
      const k = Math.max(0.25, Math.min(2.5, C.view.k * f)); const q = k / C.view.k;
      C.view = { k, x: mx - (mx - C.view.x) * q, y: my - (my - C.view.y) * q }; render();
    }, { passive: false });
    svg.addEventListener("dragover", (e) => e.preventDefault());
    svg.addEventListener("drop", (e) => { e.preventDefault(); const type = e.dataTransfer.getData("text/plain"); if (!type) return;
      const [x, y] = toWorld(e.clientX, e.clientY); const [w, h] = size({ type }); addBlock(type, x - w / 2, y - h / 2); });
    new ResizeObserver(() => render()).observe(svg);
    document.addEventListener("keydown", (e) => {
      if (state.tab !== "network" || /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || "")) return;
      if ((e.key === "Delete" || e.key === "Backspace") && C.sel) { e.preventDefault(); remove(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
      if (e.key === "+" || e.key === "=") zoomBy(1.2);
      if (e.key === "-") zoomBy(1 / 1.2);
    });
  }
  function palette() {
    return el("div", { class: "fs-palette" }, el("h3", {}, t("f.palette")), el("p", { class: "hint" }, t("f.pal_hint")),
      PALETTE.map(([g, types]) => el("div", { class: "fs-pgroup" }, el("div", { class: "fs-ptitle" }, t("f.g." + g)),
        types.map((type) => el("div", { class: "fs-pitem " + CAT(type), draggable: "true", title: t("el." + type),
          ondragstart: (e) => { e.dataTransfer.setData("text/plain", type); e.dataTransfer.effectAllowed = "copy"; },
          onclick: () => { const r = svg.getBoundingClientRect(); const [x, y] = toWorld(r.left + r.width / 2, r.top + r.height / 2); addBlock(type, x - 70 + (C.seq % 5) * 12, y - 30 + (C.seq % 5) * 12); } },
          el("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, el("path", { d: GLYPH[type] })), el("span", {}, t("el." + type)))))),
      el("div", { class: "fs-pgroup", id: "fsMy" }, myBlocks()));
  }
  /* ---- мої блоки: свій символ + поведінка базового типу */
  function myBlocks() {
    const items = (C.catalog || []).filter((x) => x.kind === "block");
    const place = (u) => { const r = svg.getBoundingClientRect(); const [x, y] = toWorld(r.left + r.width / 2, r.top + r.height / 2);
      addBlock(u.data.base, x - 70 + (C.seq % 5) * 12, y - 30 + (C.seq % 5) * 12, { id: u.id, name: u.name, glyph: u.data.glyph, params: u.data.params }); };
    return [el("div", { class: "fs-ptitle" }, t("f.g.my")),
      items.map((u) => el("div", { class: "fs-pitem my " + CAT(u.data.base), title: t("el." + u.data.base), onclick: () => place(u) },
        el("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, el("path", { d: u.data.glyph || GLYPH[u.data.base] })), el("span", {}, u.name),
        el("button", { class: "link x", title: t("c.delete"), onclick: async (e) => { e.stopPropagation();
          if (!(await T.dialog(t("c.delete"), el("p", {}, t("f.my_del", { n: u.name })), "c.delete"))) return;
          try { await api(`/catalog/${u.id}`, { method: "DELETE" }); await loadCatalog(); T.fill($("fsMy"), myBlocks()); } catch (err) { T.fail(err); } } }, "×"))),
      el("button", { class: "fs-pnew", onclick: symbolEditor }, t("f.my_new"))];
  }
  async function symbolEditor() {
    const N = 24, S = 11;   // сітка 24×24 (як у вбудованих символах), 11 пікселів на клітинку
    const strokes = []; let tool = "pen", cur = null;
    const cv = el("svg", { class: "sym-canvas", viewBox: `0 0 ${N} ${N}`, width: N * S, height: N * S });
    const pathOf = (st) => {
      const r = (v) => Math.round(v * 2) / 2;
      if (st.kind === "circle") { const [cx, cy] = st.pts[0], [x, y] = st.pts[st.pts.length - 1], rr = r(Math.hypot(x - cx, y - cy)) || 0.5;
        return `M${r(cx - rr)} ${r(cy)}a${rr} ${rr} 0 1 0 ${2 * rr} 0a${rr} ${rr} 0 1 0 ${-2 * rr} 0`; }
      if (st.kind === "rect") { const [a, b] = st.pts[0], [c, d] = st.pts[st.pts.length - 1]; return `M${r(a)} ${r(b)}H${r(c)}V${r(d)}H${r(a)}Z`; }
      const pts = st.kind === "line" ? [st.pts[0], st.pts[st.pts.length - 1]] : st.pts;
      return pts.map(([x, y], i) => `${i ? "L" : "M"}${r(x)} ${r(y)}`).join("");
    };
    const glyph = () => strokes.map(pathOf).join("");
    const draw = () => {
      const grid = [];
      for (let i = 0; i <= N; i += 2) grid.push(el("path", { d: `M${i} 0V${N}M0 ${i}H${N}`, class: "sym-grid" }));
      T.fill(cv, grid, el("path", { d: glyph() + (cur ? pathOf(cur) : ""), class: "sym-ink" }));
      T.fill(prev, el("svg", { viewBox: "0 0 24 24" }, el("path", { d: glyph() })));
    };
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [Math.max(0, Math.min(N, ((e.clientX - r.left) / r.width) * N)), Math.max(0, Math.min(N, ((e.clientY - r.top) / r.height) * N))]; };
    cv.addEventListener("pointerdown", (e) => { e.preventDefault(); cv.setPointerCapture(e.pointerId); cur = { kind: tool, pts: [pos(e)] }; draw(); });
    cv.addEventListener("pointermove", (e) => { if (!cur) return; const p = pos(e); if (tool === "pen") cur.pts.push(p); else cur.pts[1] = p; draw(); });
    cv.addEventListener("pointerup", () => { if (cur && cur.pts.length > 1) strokes.push(cur); cur = null; draw(); });
    const prev = el("div", { class: "sym-prev" });
    const tools = el("div", { class: "seg seg-sm" }, ["pen", "line", "circle", "rect"].map((k) => el("button", { type: "button", class: k === tool ? "on" : "",
      onclick: (e) => { tool = k; tools.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.currentTarget)); } }, t("f.my_tool." + k))));
    const bases = ["filter", "valve", "pump", "regulator", "junction", "buffer_tank", "drip_tape", "sprinkler", "pivot", "nozzle", "source_well", "source_tank", "source_mains", "source_pond"];
    const body = el("div", { class: "sym-edit" },
      el("div", { class: "row" }, T.field("symName", t("f.my_name"), el("input", { id: "symName", value: t("f.my_title") })),
        T.field("symBase", t("f.my_base"), T.select("symBase", bases.map((b) => [b, t("el." + b)]), "filter"))),
      el("label", {}, t("f.my_draw")), tools,
      el("div", { class: "sym-row" }, cv, el("div", {}, prev, el("div", { class: "btns" },
        el("button", { type: "button", onclick: () => { strokes.pop(); draw(); } }, t("f.my_undo")),
        el("button", { type: "button", onclick: () => { strokes.length = 0; draw(); } }, t("f.my_clear"))))),
      el("p", { class: "hint" }, t("f.my_hint")));
    const done = T.dialog(t("f.my_title"), body, "save");
    draw();
    if (!(await done)) return;
    if (!strokes.length) return T.say(t("f.my_empty"));
    const base = $("symBase").value, name = $("symName").value.trim() || t("f.my_title");
    try {
      await post("/catalog", { kind: "block", name, data: { base, glyph: glyph(), params: defaults(base) } });
      await loadCatalog(); T.fill($("fsMy"), myBlocks()); T.say(t("f.my_saved", { n: name }), true);
    } catch (e) { T.fail(e); }
  }

  /* ================================================================ властивості */
  function paramInput(type, key, value, onChange) {
    const spec = ((C.spec.types[type] || { params: [] }).params.find((p) => p.key === key)) || { key, unit: "", default: null };
    const id = "pp_" + key, unit = spec.unit ? t("unit." + ({ m: "m", bar: "bar", "m3/h": "m3h", "l/h": "lh", mm: "mm", pcs: "pcs", l: "l" }[spec.unit] || "m")) : "";
    let input;
    if (key === "material") input = T.select(id, Object.keys(C.spec.materials).map((m) => [m, t("mat." + m)]), value ?? spec.default);
    else if (key === "open") input = el("input", { id, type: "checkbox", checked: value ?? spec.default });
    else input = el("input", { id, type: "number", step: "any", min: spec.min, max: spec.max, value: value ?? "", placeholder: spec.default ?? "" });
    input.addEventListener("change", () => { commit(); onChange(key === "open" ? input.checked : key === "material" ? input.value : input.value === "" ? null : +input.value); changed(); });
    return el("div", {}, el("label", { for: id }, key === "z" ? t("f.z") : t("param." + key), unit ? el("span", { class: "unit" }, ` (${unit})`) : null), input);
  }
  const setParam = (obj, key, v) => {
    if (v == null) delete obj.params[key]; else obj.params[key] = v;
    if (key === "length") obj.lenFromMap = false;  // довжину ввели руками — карта її більше не перезаписує
  };
  function catalogSelect(kind, current, onPick, filterType) {
    const items = C.catalog.filter((x) => x.kind === kind && (!filterType || x.data.type === filterType));
    const sel = T.select("ppCat", [["", t("c.manual")], ...items.map((x) => [x.id, x.name + (x.builtin ? ` (${t("cat.builtin")})` : "")])], current || "");
    sel.addEventListener("change", () => { commit(); onPick(sel.value || null); changed(); props(); });
    return T.field("ppCat", t("c.catalog"), sel);
  }
  function nameInput(obj) {
    const inp = el("input", { id: "ppName", value: obj.name || "" });
    inp.addEventListener("change", () => { commit(); obj.name = inp.value; changed(); });
    return T.field("ppName", t("c.el_name"), inp);
  }
  function seasonsOptions() { return state.tree.flatMap((p) => p.seasons.map((s) => [s.field_id, `${p.name} · ${s.year} · ${T.cropName(s.crop)}`])); }
  function props() {
    const box = $("cadProps"); if (!box) return;
    const sel = C.sel;
    if (!sel) return T.fill(box, el("p", { class: "hint" }, t("c.nothing")), settingsBox());
    if (sel.kind === "stream") {
      const s = stream(sel.id); if (!s) return T.fill(box);
      const kind = T.select("ppKind", [["pipe", t("f.pipe")], ["direct", t("f.direct")]], s.kind || "pipe");
      kind.addEventListener("change", () => { commit(); s.kind = kind.value; changed(); props(); });
      const keys = ["length", "d_mm", "material", "k_minor"].filter((k) => !(k === "material" && s.params.material_id));
      return T.fill(box, el("h3", {}, `${t("f.kind")}: ${block(s.from).name || s.from} → ${block(s.to).name || s.to}`), nameInput(s), T.field("ppKind", t("f.kind"), kind),
        el("p", { class: "hint" }, t("f.kind_hint")),
        s.kind === "direct" ? null : [catalogSelect("material", s.params.material_id, (v) => { if (v) s.params.material_id = v; else delete s.params.material_id; }),
          el("div", { class: "row" }, keys.map((k) => paramInput("pipe", k, s.params[k], (v) => setParam(s, k, v))))],
        T.netmap ? T.netmap.streamExtra(s) : null,
        el("div", { class: "btns" }, el("button", { class: "danger", onclick: remove }, t("f.del"))));
    }
    const b = block(sel.id); if (!b) return T.fill(box);
    const head = [el("h3", {}, t("el." + b.type)), nameInput(b)];
    const del = el("div", {}, b.type !== "zone" && T.netmap ? T.netmap.blockExtra(b) : null,
      el("div", { class: "btns" }, el("button", { class: "danger", onclick: remove }, t("f.del"))));
    const zParam = b.type !== "zone" ? paramInput(b.type, "z", b.params.z, (v) => setParam(b, "z", v)) : null;
    if (b.type === "zone") {
      const field = T.select("ppField", [["", t("c.none")], ...seasonsOptions()], b.params.field_id || "");
      field.addEventListener("change", () => { commit(); b.params.field_id = field.value || null; changed(); });
      const area = el("input", { id: "ppArea", type: "number", step: "any", min: 1, value: b.params.area_m2 ?? "" });
      area.addEventListener("change", () => { commit(); b.params.area_m2 = +area.value || 1; changed(); });
      return T.fill(box, head, T.field("ppArea", `${t("f.zone_area")} (${t("unit.m")}²)`, area), T.field("ppField", t("c.zone_field"), field),
        T.netmap ? T.netmap.blockExtra(b) : null, del);
    }
    if (SOURCES.includes(b.type)) {
      const type = T.select("ppType", SOURCES.map((x) => [x, t("el." + x)]), b.type);
      type.addEventListener("change", () => { commit(); b.type = type.value; b.params = defaults(type.value); changed(); props(); });
      return T.fill(box, head, T.field("ppType", t("c.src_type"), type),
        el("div", { class: "row" }, C.spec.types[b.type].params.map((p) => paramInput(b.type, p.key, b.params[p.key], (v) => setParam(b, p.key, v)))), del);
    }
    if (b.type === "junction") return T.fill(box, head, zParam, del);
    if (EMITTERS.includes(b.type)) {
      const zones = F().blocks.filter((z) => z.type === "zone");
      const zone = T.select("ppZone", [["", t("f.no_zone")], ...zones.map((z) => [z.id, z.name || z.id])], b.params.zone || "");
      zone.addEventListener("change", () => { commit(); if (zone.value) b.params.zone = zone.value; else delete b.params.zone; changed(); });
      const fromCat = b.params.catalog ? ["q_nom", "h_nom_bar", "x"] : [];
      const keys = C.spec.types[b.type].params.map((p) => p.key).filter((k) => k !== "z" && !fromCat.includes(k));
      return T.fill(box, head, T.field("ppZone", t("f.zone_pick"), zone),
        ["drip_tape", "sprinkler"].includes(b.type) ? catalogSelect("emitter", b.params.catalog, (v) => { if (v) b.params.catalog = v; else delete b.params.catalog; }, b.type) : null,
        el("div", { class: "row" }, keys.map((k) => paramInput(b.type, k, b.params[k], (v) => setParam(b, k, v))), zParam), del);
    }
    const keys = C.spec.types[b.type].params.map((p) => p.key).filter((k) => k !== "z");
    return T.fill(box, head,
      b.type === "pump" ? catalogSelect("pump", b.params.catalog, (v) => { if (v) b.params = { catalog: v, z: b.params.z || 0 }; else { delete b.params.catalog; Object.assign(b.params, defaults("pump")); } }) : null,
      b.type === "pump" && b.params.catalog ? zParam : el("div", { class: "row" }, keys.map((k) => paramInput(b.type, k, b.params[k], (v) => setParam(b, k, v))), ["pump", "regulator"].includes(b.type) ? zParam : null), del);
  }
  function settingsBox() {
    const price = el("input", { id: "cadPrice", type: "number", step: "0.01", value: F().settings.price_uah_kwh ?? 4.32 });
    price.addEventListener("change", () => { commit(); F().settings.price_uah_kwh = +price.value; changed(); });
    return el("div", {}, el("h3", {}, t("c.settings")), T.field("cadPrice", t("c.price"), price));
  }

  /* ================================================================ розрахунок і результати */
  let timer = null;
  function changed() { if (T.netmap) T.netmap.syncLengths(); render(); props(); if (T.netmap) T.netmap.redraw(); clearTimeout(timer); timer = setTimeout(() => analyze(false), 450); }
  async function analyze(loud) {
    const fs = F();
    if (!fs.blocks.some((b) => SOURCES.includes(b.type)) || !fs.blocks.some((b) => EMITTERS.includes(b.type))) { C.result = null; C.error = null; C.errEl = null; render(); return results(); }
    try {
      C.result = loud ? await T.busy("busy.cad", () => post("/network/analyze", fs)) : await post("/network/analyze", fs);
      C.error = null; C.errEl = null;
    } catch (e) { C.result = null; C.error = e; C.errEl = findByLabel((e.params || {}).element); }
    render(); results();
  }
  function findByLabel(label) {
    if (!label) return null;
    const x = [...F().blocks, ...F().streams].find((e) => e.id === label || e.name === label);
    return x ? x.id : null;
  }
  /* короткий підсумок прямо на полотні — щоб не гортати до результатів */
  function summary(r, err) {
    const box = $("fsSum"); if (!box) return;
    if (err) return T.fill(box, el("b", { class: "bad" }, "⚠ "), T.errText(err));
    if (!r) return T.fill(box);
    T.fill(box, el("b", {}, `Q ${fmt(r.q_total, 3)} ${t("unit.m3h")}`),
      r.pump ? el("span", {}, ` · H ${fmt(r.pump.head_m, 1)} ${t("unit.m")} · ${fmt(r.pump.kw, 2)} ${t("unit.kw")}`) : null,
      Object.values(r.zones).map((z) => el("span", {}, ` · ${z.name || z.id}: ${fmt(z.rate_mm_h, 1)} ${t("unit.mmh")}`)),
      r.warnings.length ? el("span", { class: "bad" }, ` · ⚠ ${r.warnings.length}`) : el("span", { class: "ok" }, " · ✓"));
  }
  const zoneName = (id) => (block(id) || {}).name || id;
  function results() {
    const box = $("cadRes"); if (!box) return;
    if (C.error) { summary(null, C.error); return T.fill(box, el("ul", { class: "warn-list" }, el("li", {}, T.errText(C.error)))); }
    const r = C.result; summary(r); if (!r) return T.fill(box, el("p", { class: "hint" }, t("f.empty")));
    const c = T.css, zones = Object.values(r.zones), groups = Object.values(r.groups);
    T.fill(box,
      el("p", {}, el("b", {}, `${t("c.q_total")}: ${fmt(r.q_total, 3)} ${t("unit.m3h")}`)),
      r.pump ? el("p", {}, t("c.pump", { h: fmt(r.pump.head_m, 1), e: fmt(100 * r.pump.eff, 0), kw: fmt(r.pump.kw, 2), l: fmt(100 * r.pump.load, 0) })) : null,
      r.storage ? el("p", { class: "storage-note" }, "🛢 ", t("c.storage", { v: fmt(r.storage.volume_m3, 2), m: r.storage.minutes_full != null ? fmt(r.storage.minutes_full, 0) : "—",
        r: r.storage.refill_h != null ? fmt(r.storage.refill_h, 1) : "—", y: r.storage.fill_yield_m3_h != null ? fmt(r.storage.fill_yield_m3_h, 2) : "—" })) : null,
      r.warnings.length ? el("ul", { class: "warn-list" }, r.warnings.map((w) => el("li", {}, T.msg(w)))) : el("p", { class: "ok-note" }, t("c.no_warn")),
      el("div", { class: "tbl-wrap" }, el("table", {}, el("tr", {}, el("th", {}, t("c.zone_tbl")), el("th", { class: "num" }, t("unit.m3h")), el("th", { class: "num" }, t("c.rate")),
        el("th", { class: "num" }, "CU / DU"), el("th", { class: "num" }, t("c.min10")), r.energy ? el("th", { class: "num" }, t("c.energy10")) : null),
        zones.map((z) => el("tr", {}, el("td", {}, z.name || z.id), el("td", { class: "num" }, fmt(z.q_m3_h, 3)), el("td", { class: "num" }, fmt(z.rate_mm_h, 1)),
          el("td", { class: "num" }, `${fmt(z.cu, 2)} / ${fmt(z.du, 2)}`), el("td", { class: "num" }, fmt(z.min_per_10mm, 0)),
          r.energy ? el("td", { class: "num" }, fmt((r.energy.zones[z.id] || {}).uah_per_10mm, 2)) : null)))),
      el("div", { class: "tbl-wrap" }, el("table", {}, el("tr", {}, el("th", {}, t("c.groups")), el("th", { class: "num" }, t("c.p_in")), el("th", { class: "num" }, t("unit.m3h")), el("th", { class: "num" }, "DU")),
        groups.map((g) => el("tr", {}, el("td", {}, g.name), el("td", { class: "num" }, `${fmt(g.p_min_bar, 2)}–${fmt(g.p_in_bar, 2)}`), el("td", { class: "num" }, fmt(g.q_m3_h, 3)), el("td", { class: "num" }, fmt(g.du, 2)))))),
      r.compat ? [el("h3", {}, t("c.compat")), el("table", { class: "compat" },
        Object.entries(r.compat.single).map(([z, v]) => el("tr", {}, el("td", {}, `${zoneName(z)} — ${t("c.alone")}`), el("td", { class: v.ok ? "okc" : "bad" }, v.ok ? t("c.ok") : t("c.bad")), el("td", {}, v.problems.map(T.msg).join("; ")))),
        r.compat.pairs.map((p) => el("tr", {}, el("td", {}, `${p.zones.map(zoneName).join(" + ")} — ${t("c.together")}`), el("td", { class: p.ok ? "okc" : "bad" }, p.ok ? t("c.ok") : t("c.bad")), el("td", {}, p.problems.map(T.msg).join("; ")))))] : null,
      r.curve ? [el("h3", {}, t("c.curve")), el("div", { class: "chart-box" }, el("canvas", { id: "curveChart" }))] : null);
    if (r.curve) T.chart("curveChart", { type: "scatter", data: { datasets: [
      { label: t("c.pump_curve"), data: r.curve.pump.map((p) => ({ x: p.q, y: p.h })), showLine: true, borderColor: c("--pump"), pointRadius: 0 },
      { label: t("c.sys_curve"), data: r.curve.system.map((p) => ({ x: p.q, y: p.h })), showLine: true, borderColor: c("--water"), pointRadius: 0 },
      { label: "Q", data: [{ x: r.pump.q_m3_h, y: r.pump.head_m }], pointRadius: 6, backgroundColor: c("--warn") }] },
      options: { scales: { x: { title: { display: true, text: "Q, " + t("unit.m3h") } }, y: { title: { display: true, text: "H, m" } } } } });
  }

  /* ================================================================ каталог */
  async function loadCatalog() { C.catalog = await api("/catalog"); }
  function catalogBox() {
    const kind = T.select("catKind", [["pump", t("cat.pump")], ["emitter", t("cat.emitter")], ["material", t("cat.material")]], "pump");
    const list = el("div", { id: "catList" }), form = el("div", { id: "catForm" });
    const draw = () => {
      const k = kind.value;
      T.fill(list, el("table", { class: "cat-table" }, C.catalog.filter((x) => x.kind === k).map((x) => el("tr", {}, el("td", {}, x.name, x.builtin ? el("span", { class: "badge" }, t("cat.builtin")) : null),
        el("td", {}, x.kind === "pump" ? t("cat.fit_pump", { a: fmt(x.fit.a, 2), b: fmt(x.fit.b, 3), c: fmt(x.fit.c, 4), q: fmt(x.fit.qmax, 2), r: fmt(x.fit.rmse_m, 2) })
          : x.kind === "emitter" ? t("cat.fit_emit", { x: fmt(x.fit.x, 3), q: fmt(x.fit.q_nom, 3), u: x.fit.unit === "l/h" ? t("unit.lh") : t("unit.m3h"), p: fmt(x.fit.h_nom_bar, 2), r: fmt(x.fit.rmse, 3) })
          : t("cat.c", { c: x.data.c, d: x.data.diameters.join(", ") })),
        el("td", {}, x.builtin ? null : el("button", { class: "link danger", onclick: async () => { try { await api(`/catalog/${x.id}`, { method: "DELETE" }); await loadCatalog(); draw(); } catch (e) { T.fail(e); } } }, t("delete")))))));
      const name = el("input", { id: "catName" }), pts = el("textarea", { id: "catPts", class: "points-in", rows: 4, placeholder: k === "pump" ? "0, 30\n2, 26\n4, 15" : "1, 1.0\n1.5, 1.2\n2.5, 1.5" });
      const out = el("p", { class: "hint" });
      const parse = () => pts.value.trim().split(/\n+/).map((l) => l.split(/[,;\s]+/).filter(Boolean).map((v) => Number(v.replace(",", "."))));
      const extra = k === "pump" ? [T.field("catEff", t("cat.eff"), el("input", { id: "catEff", type: "number", step: "0.01", value: 0.5 }))]
        : k === "emitter" ? [T.field("catType", t("cat.etype"), T.select("catType", [["drip_tape", t("el.drip_tape")], ["sprinkler", t("el.sprinkler")]], "drip_tape")),
          T.field("catUnit", t("cat.unit"), T.select("catUnit", [["l/h", t("unit.lh")], ["m3/h", t("unit.m3h")]], "l/h"))]
          : [T.field("catC", t("cat.c_in"), el("input", { id: "catC", type: "number", value: 140 })), T.field("catD", t("cat.diams"), el("input", { id: "catD", value: "16, 20, 25, 32" }))];
      const data = () => k === "pump" ? { points: parse(), eff_max: +$("catEff").value } : k === "emitter" ? { points: parse(), type: $("catType").value, unit: $("catUnit").value }
        : { c: +$("catC").value, diameters: $("catD").value.split(",").map(Number) };
      T.fill(form, el("h3", {}, t("cat.add")), T.field("catName", t("cat.name"), name), k !== "material" ? T.field("catPts", t(k === "pump" ? "cat.points_pump" : "cat.points_emit"), pts) : null,
        el("div", { class: "row" }, extra), out,
        el("div", { class: "btns" }, k !== "material" ? el("button", { onclick: async () => {
          try { const f = await post("/catalog/fit", { kind: k, points: parse(), unit: k === "emitter" ? $("catUnit").value : "l/h" });
            out.textContent = k === "pump" ? t("cat.fit_pump", { a: fmt(f.a, 2), b: fmt(f.b, 3), c: fmt(f.c, 4), q: fmt(f.qmax, 2), r: fmt(f.rmse_m, 2) }) : t("cat.fit_emit", { x: fmt(f.x, 3), q: fmt(f.q_nom, 3), u: f.unit, p: fmt(f.h_nom_bar, 2), r: fmt(f.rmse, 3) });
          } catch (e) { out.textContent = T.errText(e); } } }, t("cat.preview")) : null,
          el("button", { class: "primary", onclick: async () => { try { await post("/catalog", { kind: k, name: name.value || k, data: data() }); await loadCatalog(); T.say(t("cat.saved"), true); draw(); props(); } catch (e) { T.fail(e); } } }, t("save"))));
    };
    kind.addEventListener("change", draw);
    setTimeout(draw);
    return el("details", { class: "more" }, el("summary", {}, t("c.cat")), T.field("catKind", t("cat.kind"), kind), list, form);
  }

  /* ================================================================ файл: шаблони, збереження, DXF */
  async function openTemplate(key) {
    if (!key) { C.fs = empty(); C.name = ""; C.id = null; }
    else { C.fs = localizeNames(await api(`/network/templates/${key}`)); C.name = t("tplname." + key); C.id = null; }
    const zones = F().blocks.filter((b) => b.type === "zone");
    if (zones.length === 1 && !zones[0].params.field_id && state.fid) zones[0].params.field_id = state.fid;
    C.undo = []; C.redo = []; C.sel = null; $("cadName").value = C.name; $("cadTpl").value = key || ""; fit(); changed();
  }
  async function openSaved(id) {
    if (!id) return;
    const n = await api(`/networks/${id}`);
    C.fs = { blocks: n.data.blocks || [], streams: n.data.streams || [], settings: n.data.settings || { price_uah_kwh: 4.32 } };
    C.name = n.name; C.id = n.id; C.undo = []; C.sel = null; $("cadName").value = n.name; fit(); changed();
  }
  async function refreshSaved() {
    const list = await api("/networks");
    T.fill($("cadSaved"), el("option", { value: "" }, "—"), list.map((n) => el("option", { value: n.id, selected: n.id === C.id }, n.name)));
  }
  const payload = () => ({ blocks: F().blocks, streams: F().streams, settings: F().settings });
  async function save() {
    try { const r = await api(`/networks${C.id ? "?network_id=" + C.id : ""}`, { method: "POST", body: { name: $("cadName").value || "network", drawing: payload() } });
      C.id = r.id; await refreshSaved(); T.say(t("c.saved_ok"), true); } catch (e) { T.fail(e); }
  }
  async function apply() {
    try { if (!C.id) await save(); if (!C.id) return; const r = await post(`/networks/${C.id}/apply`); T.invalidate(); state.advice = null; T.say(t("c.applied", { n: r.changed.length }), true); } catch (e) { T.fail(e); }
  }
  async function delSaved() {
    if (!C.id) return T.say(t("c.nothing_saved"));
    if (!(await T.dialog(t("c.delete"), el("p", {}, `${t("c.confirm_delete")} «${$("cadName").value || C.id}»`), "delete"))) return;
    try { await api(`/networks/${C.id}`, { method: "DELETE" }); C.id = null; await refreshSaved(); } catch (e) { T.fail(e); }
  }
  async function dxf() {
    try {
      const r = await fetch(T.API + "/network/dxf", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: $("cadName").value || "network", drawing: payload() }) });
      if (!r.ok) throw Object.assign(new Error("DXF"), await r.json());
      const a = el("a", { href: URL.createObjectURL(await r.blob()), download: ($("cadName").value || "network") + ".dxf" }); document.body.append(a); a.click(); a.remove();
    } catch (e) { T.fail(e); }
  }
  async function arrange() {
    try { commit(); const r = await post("/network/layout", payload()); for (const b of r.blocks) { const x = block(b.id); if (x) { x.x = b.x; x.y = b.y; } } fit(); } catch (e) { T.fail(e); }
  }

  /* ================================================================ розмітка вкладки */
  async function build(main) {
    if (!C.spec) C.spec = await api("/network/spec");
    main.className = "tab one";
    svg = el("svg", { id: "cadSvg", class: "fs-canvas", role: "img", "aria-label": t("c.title") });
    const shell = el("section", { class: "fs-shell", id: "fsShell" },
      el("div", { class: "fs-bar" },
        el("select", { id: "cadTpl", title: t("c.tpl"), "aria-label": t("c.tpl"), onchange: (e) => openTemplate(e.target.value) }, el("option", { value: "" }, t("c.new")),
          C.spec.templates.map((x) => el("option", { value: x.id }, t("tplname." + x.id)))),
        el("select", { id: "cadSaved", title: t("c.saved"), "aria-label": t("c.saved"), onchange: (e) => openSaved(e.target.value) }),
        el("input", { id: "cadName", placeholder: t("c.name"), "aria-label": t("c.name") }),
        el("button", { onclick: save }, t("c.save")), el("button", { class: "primary", title: t("c.apply_hint"), onclick: apply }, t("c.apply")),
        el("button", { onclick: dxf }, t("c.dxf")), el("button", { class: "danger", onclick: delSaved, title: t("c.confirm_delete") }, t("c.delete")),
        el("span", { class: "sep" }),
        el("button", { id: "fsConnect", onclick: () => { C.connectMode = !C.connectMode; C.pick = null; $("fsConnect").classList.toggle("on", C.connectMode);
          $("fsConnect").textContent = t(C.connectMode ? "f.connect_on" : "f.connect"); $("cadSvg").classList.toggle("connecting", C.connectMode); render(); } }, t("f.connect")),
        el("button", { onclick: arrange }, t("f.arrange")), el("button", { onclick: fit }, t("f.fit")),
        el("button", { onclick: () => zoomBy(1 / 1.2), title: t("f.zoom_out"), "aria-label": t("f.zoom_out") }, "−"),
        el("button", { onclick: () => zoomBy(1.2), title: t("f.zoom_in"), "aria-label": t("f.zoom_in") }, "+"),
        el("button", { onclick: undo, title: "Ctrl+Z" }, t("c.undo")), el("button", { onclick: redo, title: "Ctrl+Shift+Z" }, t("c.redo")),
        el("button", { class: "danger", onclick: remove }, t("f.del")),
        el("button", { id: "fsFull", onclick: fullscreen }, t("f.full")),
        el("button", { id: "fsMapBtn", class: "map-toggle", onclick: () => T.netmap && T.netmap.toggle() }, t("f.on_map"))),
      el("div", { class: "fs-grid" },
        el("div", { class: "fs-col fs-pal" }, palette()),
        el("div", { class: "fs-wrap" }, svg, el("div", { id: "fsMap", class: "fs-map", hidden: true }), el("div", { class: "fs-sum", id: "fsSum" }), el("div", { class: "fs-help", id: "fsHelp" }, t("f.help"))),
        el("div", { class: "fs-col fs-side" },
          el("div", { class: "fs-card" }, el("h3", {}, t("c.props")), el("div", { id: "cadProps", class: "props" })),
          el("div", { class: "fs-card" }, el("h3", {}, t("c.results")), el("div", { id: "cadRes" })),
          el("div", { class: "fs-card" }, catalogBox()))));
    main.append(shell);
    bindCanvas();
    document.addEventListener("fullscreenchange", () => { const on = document.fullscreenElement === shell; shell.classList.toggle("full", on); $("fsFull").textContent = t(on ? "f.full_exit" : "f.full"); requestAnimationFrame(fit); });
  }
  function fullscreen() {
    const shell = $("fsShell");
    if (document.fullscreenElement) return document.exitFullscreen();
    if (shell.requestFullscreen) shell.requestFullscreen().catch(() => shell.classList.toggle("full"));
    else { shell.classList.toggle("full"); requestAnimationFrame(fit); }
  }
  async function show() {
    await Promise.all([loadCatalog(), refreshSaved()]);
    if ($("fsMy")) T.fill($("fsMy"), myBlocks());
    // редактор одразу в полі зору — без гортання від банера вниз
    const shell = $("fsShell"); if (shell && shell.getBoundingClientRect().top > 200) window.scrollTo({ top: window.scrollY + shell.getBoundingClientRect().top - 128, behavior: "smooth" });
    if (!C.fs) await openTemplate("dacha_well_sprinkler");
    else { $("cadName").value = C.name; requestAnimationFrame(fit); changed(); }
  }

  // для модуля «Мережа на карті» (netmap.js): та сама модель схеми, ті самі зміни й скасування
  T.cad = { F, block, stream, changed, commit, props, GLYPH, CAT, SOURCES, EMITTERS, select: (sel) => { C.sel = sel; render(); props(); }, sel: () => C.sel, fit, render };
  T.tab("network", { build, show, needs: null });
})();
