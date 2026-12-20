/* Головна: три проєкти й питання, на які відповідає кожен. */
"use strict";
(function () {
  const { el, t, $ } = T;
  T.L({
    "brand.home": ["Агроінструменти", "Farm tools"],
    "h.title": ["Чи поливати сьогодні? Що сіяти далі?", "Irrigate today? What to plant next?"],
    "h.lead": ["Розрахунок для вашого поля, саду чи теплиці: за погодою, ґрунтом і тим, що ви самі виміряли.", "Calculations for your field, orchard or greenhouse, from weather, soil and your own measurements."],
    "h.cta": ["Відкрити двійник", "Open the twin"],
    "h.demo": ["Подивитися на прикладі", "See an example"],
    "h.twin": ["Цифровий двійник", "Digital twin"],
    "h.twin.p": ["Повторює вашу ділянку в розрахунку: воду в ґрунті, ріст рослини, погоду, а в теплиці ще й мікроклімат. Працює і для десяти соток, і для десяти гектарів.", "Mirrors your plot in calculation: soil water, plant growth, weather and, for a greenhouse, its microclimate. Works for a garden and for ten hectares."],
    "h.twin.by": ["Авторський проєкт Yaroslava Stetsenko", "A project by Yaroslava Stetsenko"],
    "h.q1": ["Чи поливати сьогодні і скільки?", "Should I irrigate today, and how much?"], "h.q2": ["Покрутити теплицю: кватирки, тінь, обігрів", "Try the greenhouse: vents, shade, heating"], "h.q3": ["Коли достигне і який буде врожай?", "When will it ripen and what will it yield?"], "h.q4": ["Чи вистачить тиску на всі зони поливу?", "Is there enough pressure for every zone?"],
    "h.az": ["Сівозміна: AgroZone", "Crop rotation: AgroZone"],
    "h.az.p": ["Порівнює вашу сівозміну з трьома іншими на 40+ роках погоди NASA: що станеться з водою, ґрунтом, азотом і доходом у звичайний і в поганий рік.", "Compares your rotation with three others over 40+ years of NASA weather: what happens to water, soil, nitrogen and income in a typical and a bad year."],
    "h.az.by": ["Команда AgroZone, NASA Space Apps Challenge 2026:", "Team AgroZone, NASA Space Apps Challenge 2026:"], "h.az.go": ["Порівняти сівозміни", "Compare rotations"],
    "h.hb.p": ["Ядро, яке вирішує, чи поливати: фізика ґрунту, датчик і прогноз на 72 години. Можна спитати пораду однією формою, без створення ділянки.", "The core that decides on irrigation: soil physics, the sensor and a 72-hour forecast. Ask for advice with one form, no plot needed."],
    "h.hb.by": ["Команда HydroBrain, Lviv Data Science Summer School 2026:", "Team HydroBrain, Lviv Data Science Summer School 2026:"], "h.hb.go": ["Спитати пораду", "Get advice"],
    "h.how": ["Як вони пов'язані", "How they connect"],
    "h.how.p": ["Це три окремі проєкти. Двійник користується частинами двох інших: пораду поливу бере в HydroBrain, а наступну культуру для ділянки підбирає моделлю AgroZone.", "These are three separate projects. The twin uses parts of the other two: irrigation advice comes from HydroBrain, and the next crop for a plot is chosen with the AgroZone model."],
  });
  const ASKS = [["h.q1", "overview"], ["h.q2", "climate"], ["h.q3", "plant"], ["h.q4", "network"]];
  function render() {
    document.documentElement.lang = T.lang();
    document.querySelectorAll("[data-t]").forEach((n) => { n.textContent = t(n.dataset.t); });
    document.querySelectorAll("[data-t-title]").forEach((n) => { n.title = t(n.dataset.tTitle); });
    document.querySelectorAll("#langSeg button").forEach((b) => b.classList.toggle("on", b.dataset.lang === T.lang()));
    T.fill($("twinAsks"), ASKS.map(([k, tab]) => el("li", {}, el("a", { href: tab === "climate" ? "/greenhouse" : "/twin", onclick: () => { try { localStorage.setItem("twin-tab", tab); } catch (_) { /* ok */ } } }, t(k)))));
  }
  document.querySelectorAll("#langSeg button").forEach((b) => b.addEventListener("click", () => { T.useLang(b.dataset.lang); try { localStorage.setItem("agz-lang", b.dataset.lang); } catch (_) { /* ok */ } render(); }));
  $("themeBtn").addEventListener("click", () => { const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"; document.documentElement.setAttribute("data-theme", next); try { localStorage.setItem("agz-theme", next); } catch (_) { /* ok */ } });
  $("demoLink").addEventListener("click", () => { try { localStorage.setItem("twin-intent", "demo"); } catch (_) { /* без сховища відкриється звичайний двійник */ } });
  render();
})();
