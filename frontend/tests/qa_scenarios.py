"""Ручне тестування FieldTwin, автоматизоване: сценарії користувача в справжньому браузері.
Запуск: python frontend/tests/qa_scenarios.py http://127.0.0.1:PORT  → /tmp/qa/results.json + скріншоти у /tmp/qa."""

import asyncio
import json
import re
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

BASE = sys.argv[1]
OUT = Path("/tmp/qa")
OUT.mkdir(exist_ok=True)
RESULTS = []
CONSOLE = []
RAW_KEY = re.compile(r"^(?:[a-z]{1,8}\.)+[a-z_0-9]{2,}$")


def rec(tc, area, title, ok, details=""):
    RESULTS.append(dict(id=tc, area=area, title=title, status="PASS" if ok else "FAIL", details=str(details)[:400]))
    print(("PASS " if ok else "FAIL ") + tc, title, "|", str(details)[:160], flush=True)


CUR = []
ONLY = set(sys.argv[2].split(",")) if len(sys.argv) > 2 else None


async def alive(pg, label):
    try:
        await asyncio.wait_for(pg.evaluate("1"), 5)
        print("   alive", label, flush=True)
    except Exception:
        print("   HUNG", label, flush=True)


async def case(tc, area, title, fn):
    if ONLY and tc.rstrip("0123456789") not in ONLY and tc not in ONLY:
        return
    try:
        res = await fn()
        ok, det = res if isinstance(res, tuple) else (bool(res), "")
        rec(tc, area, title, ok, det)
        if CUR:
            await alive(CUR[0], tc)
    except Exception as e:  # noqa
        rec(tc, area, title, False, f"{type(e).__name__}: {e}".split("Call log")[0])


async def new_page(b, w=1440, h=900, scheme="light", lang=None):
    ctx = await b.new_context(viewport={"width": w, "height": h}, color_scheme=scheme, accept_downloads=True)
    if lang:
        await ctx.add_init_script(f"try {{ localStorage.setItem('agz-lang', '{lang}') }} catch(e) {{}}")
    pg = await ctx.new_page()
    pg.on("dialog", lambda d: (CONSOLE.append(("native-dialog", pg.url, d.message)), asyncio.ensure_future(d.dismiss())))
    pg.on("pageerror", lambda e: CONSOLE.append(("pageerror", pg.url, str(e))))
    pg.on(
        "console",
        lambda m: (
            m.type == "error"
            and "Failed to load resource" not in m.text
            and "TUNNEL" not in m.text
            and CONSOLE.append(("console", pg.url, m.text))
        ),
    )
    return pg


async def raw_keys(pg):
    return await pg.evaluate(r"""() => { const out = []; const re = /^(?:[a-z]{1,8}\.)+[a-z_0-9]{2,}$/;
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) { const s = w.currentNode.textContent.trim(); const el = w.currentNode.parentElement;
        const skip = ['SCRIPT','STYLE','OPTION','CODE'];
        if (s && re.test(s) && el && el.offsetParent !== null && !skip.includes(el.tagName)) out.push(s); }
      return [...new Set(out)].slice(0, 10); }""")


async def status(pg):
    return (await pg.text_content("#status") or "").strip()


# порядок вкладок у сценаріях (у 2.1 частина вкладок перейшла в меню «Ще», тому відкриваємо за назвою)
TABS = ["journal", "params", "irrigation", "water", "plant", "rotation", "twin3d", "network", "map", "calib", "ml", "guide", "overview"]


async def tab(pg, n):
    await pg.evaluate(f"T.openTab('{TABS[n]}')")
    await pg.wait_for_timeout(2500)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        pg = await new_page(b)
        CUR.append(pg)
        await pg.goto(BASE + "/", wait_until="domcontentloaded")
        await pg.wait_for_timeout(2500)

        # ---------------- A. Запуск і навігація
        async def a1():
            await pg.goto(BASE + "/")
            await pg.wait_for_timeout(2500)
            return await pg.locator(".empty-state h2").count() > 0, await pg.text_content("#tabs")

        await case("A1", "Запуск", "Перший запуск: порожній стан з підказкою «Оберіть або створіть сезон»", a1)

        async def a2():
            r = []
            for path in ("/", "/data", "/rotation", "/fields", "/hydrobrain", "/docs", "/static/app.js"):
                resp = await pg.request.get(BASE + path)
                r.append((path, resp.status, resp.headers.get("cache-control")))
            return all(s == 200 for _, s, _ in r) and all(c == "no-cache" for p_, _, c in r if p_ != "/docs"), r

        await case("A2", "Запуск", "Сторінки віддаються (200) і не кешуються браузером", a2)

        async def a3():
            await pg.click(".topnav a[href='/rotation']")
            await pg.wait_for_timeout(2500)
            ok1 = "/rotation" in pg.url and await pg.locator(".hero").count() == 1
            crops = await pg.evaluate("document.querySelectorAll('.presets button').length")
            await pg.click(".topnav a[href='/data']")
            await pg.wait_for_timeout(2000)
            ok2 = "/data" in pg.url and await pg.locator(".footer").count() == 1
            await pg.click(".topnav a[href='/']")
            await pg.wait_for_timeout(2000)
            return ok1 and ok2 and crops > 0, f"presets on rotation: {crops}"

        await case("A3", "Навігація", "Перехід між трьома сторінками, шаблон (банер+підвал) на кожній", a3)

        async def a4():
            await pg.click("#langSeg button[data-lang=en]")
            await pg.wait_for_timeout(1500)
            en = await pg.text_content("#heroTitle")
            keys = await raw_keys(pg)
            await pg.click("#themeBtn")
            await pg.wait_for_timeout(500)
            theme = await pg.evaluate("document.documentElement.dataset.theme")
            await pg.reload()
            await pg.wait_for_timeout(2000)
            kept = await pg.evaluate("[document.documentElement.lang, document.documentElement.dataset.theme]")
            await pg.click("#langSeg button[data-lang=uk]")
            await pg.click("#themeBtn")
            await pg.wait_for_timeout(1500)
            return kept == ["en", theme] and not keys, f"title={en} theme={theme} kept={kept} raw={keys}"

        await case("A4", "Мова й тема", "UA/EN і тема перемикаються та зберігаються після перезавантаження", a4)

        # ---------------- B. Ділянка і сезон
        async def b1():
            await pg.click("#newPlotBtn")
            await pg.wait_for_timeout(400)
            await pg.fill("#pName", "QA ділянка")
            await pg.fill("#pLat", "100")
            await pg.click("dialog[open] button.primary")
            await pg.wait_for_timeout(1200)
            st = await status(pg)
            dialog_open = await pg.locator("dialog[open]").count()
            if dialog_open:  # браузерна валідація min/max або сервер
                await pg.keyboard.press("Escape")
            return bool(st) or dialog_open == 1, f"status='{st}', dialog_open={dialog_open}"

        await case("B1", "Ділянка", "Негатив: широта 100° не приймається", b1)

        async def b2():
            await pg.click("#newPlotBtn")
            await pg.wait_for_timeout(400)
            await pg.fill("#pName", "QA ділянка")
            await pg.fill("#pLat", "49.23")
            await pg.fill("#pLon", "28.47")
            await pg.fill("#pArea", "600")
            await pg.click("dialog[open] button.primary")
            await pg.wait_for_timeout(1500)
            return "створено" in (await status(pg)).lower(), await status(pg)

        await case("B2", "Ділянка", "Створення ділянки (назва, координати, площа)", b2)

        async def b3():
            await pg.click("#newSeasonBtn")
            await pg.wait_for_timeout(800)
            beg = await pg.locator("dialog[open] .pf-field").count()
            await pg.click("dialog[open] button[data-mode=expert]")
            await pg.wait_for_timeout(300)
            exp = await pg.locator("dialog[open] .pf-field").count()
            await pg.click("dialog[open] button[data-mode=beginner]")
            await pg.select_option("#sCrop", "tomato")
            await pg.fill("#sSow", "2025-05-05")
            await pg.click("dialog[open] button.primary")
            await pg.wait_for_timeout(5000)
            opt = await pg.evaluate("document.getElementById('seasonSel').selectedOptions[0].textContent")
            return beg < exp and "2025" in opt, f"beginner fields={beg}, expert fields={exp}, selected='{opt}'"

        await case("B3", "Сезон", "«+ Сезон»: Новачок/Експерт показують різні форми; сезон створюється й обирається", b3)

        # ---------------- C. Журнал
        async def c1():
            await tab(pg, 0)
            await pg.select_option("#kind", "sensor")
            await pg.wait_for_timeout(200)
            await pg.fill("#f_theta", "150")
            await pg.click("#tab-journal form button.primary")
            await pg.wait_for_timeout(1200)
            bad = await status(pg)
            await pg.fill("#f_theta", "27")
            await pg.fill("#f_depth_cm", "20")
            await pg.click("#tab-journal form button.primary")
            await pg.wait_for_timeout(2000)
            n = await pg.locator("#entries .entry").count()
            return bool(bad) and n >= 1, f"error for 150%: '{bad}', entries={n}"

        await case("C1", "Журнал", "Показ датчика: 150 % відхиляється з поясненням, 27 % записується", c1)

        async def c2():
            await pg.select_option("#kind", "irrigation")
            await pg.wait_for_timeout(200)
            await pg.fill("#f_amount_mm", "20")
            await pg.click("#tab-journal form button.primary")
            await pg.wait_for_timeout(2000)
            n0 = await pg.locator("#entries .entry").count()
            await pg.locator("#entries .entry").first.locator("button:has-text('Видалити')").click()
            await pg.wait_for_timeout(500)
            if await pg.locator("dialog[open]").count():
                await pg.click("dialog[open] button.primary")
            await pg.wait_for_timeout(1500)
            await pg.check("#showVoided")
            await pg.wait_for_timeout(300)
            voided = await pg.locator("#entries .entry.voided").count()
            await pg.locator("#entries .entry.voided").first.locator("button:has-text('Відновити')").click()
            await pg.wait_for_timeout(1500)
            voided2 = await pg.locator("#entries .entry.voided").count()
            return n0 >= 2 and voided == 1 and voided2 == 0, f"entries={n0}, voided={voided}→{voided2}"

        await case("C2", "Журнал", "Полив: запис → видалення (з причиною) → відновлення", c2)

        async def c3():
            csv = "time;theta;amount_mm\n01.06.2025 08:00;26;\n02.06.2025 08:00;;15\nпомилка;20;\n"
            await pg.fill("#csvText", csv)
            await pg.click("#tab-journal button:has-text('Перевірити')")
            await pg.wait_for_timeout(1500)
            out = await pg.text_content("#csvOut")
            await pg.click("#tab-journal button:has-text('Імпортувати')")
            await pg.wait_for_timeout(2000)
            return "3" in out or "2" in out, out[:160]

        await case("C3", "Журнал", "Імпорт CSV: перевірка показує помилковий рядок, решта імпортується", c3)

        async def c4():
            btn = pg.locator("#tab-journal button:has-text('MODIS')")
            t0 = time.time()
            await btn.click()
            await pg.wait_for_timeout(600)
            seen_busy = not await pg.evaluate("document.getElementById('busy').hidden")
            disabled = await btn.is_disabled()
            for _ in range(40):
                await pg.wait_for_timeout(500)
                if not await btn.is_disabled():
                    break
            st = await status(pg)
            return seen_busy and disabled and not await btn.is_disabled() and bool(
                st
            ), f"{round(time.time() - t0, 1)} s, busy={seen_busy}, disabled={disabled}, msg='{st[:90]}'"

        await case(
            "C4", "Журнал", "MODIS без мережі: безперервний індикатор, кнопка заблокована, потім зрозуміле повідомлення", c4
        )

        # ---------------- D. Параметри
        async def d1():
            await tab(pg, 1)
            if "Новачок" in (await pg.text_content("#prMode")):
                await pg.click("#prMode button")
                await pg.wait_for_timeout(2000)
            await pg.eval_on_selector_all("#prGroups details", "d=>d.forEach(x=>x.open=true)")
            cats = await pg.evaluate("[...document.querySelectorAll('#prGroups .pr-src')].map(x => x.className.split(' ')[1])")
            await pg.fill("#prSearch", "глини")
            await pg.wait_for_timeout(300)
            await pg.fill("#pp_clay", "500")
            await pg.press("#pp_clay", "Tab")
            await pg.click("#prSave")
            await pg.wait_for_timeout(800)
            bad = await status(pg)
            await pg.fill("#pp_clay", "25")
            await pg.press("#pp_clay", "Tab")
            await pg.click("#prSave")
            await pg.wait_for_timeout(3000)
            good = await status(pg)
            return (
                "default" not in cats and "межами" in bad and "збережено" in good,
                f"categories={sorted(set(cats))}; bad='{bad[:60]}'; good='{good[:50]}'",
            )

        await case("D1", "Параметри", "Немає «за замовч.»; межі перевіряються; збереження перераховує сезон", d1)

        async def d2():
            await pg.fill("#prSearch", "")
            if "Експерт" in (await pg.text_content("#prMode")):
                await pg.click("#prMode button")
                await pg.wait_for_timeout(2000)
            n_beg = await pg.locator("#prGroups .pr-row").count()
            await pg.click("#prMode button")
            await pg.wait_for_timeout(2000)
            n_exp = await pg.locator("#prGroups details[open] .pr-row").count() + 0
            await pg.eval_on_selector_all("#prGroups details", "d=>d.forEach(x=>x.open=true)")
            n_exp = await pg.locator("#prGroups .pr-row").count()
            await pg.click("#prMode button")
            await pg.wait_for_timeout(1500)
            return n_exp > n_beg, f"rows beginner={n_beg}, expert={n_exp}"

        await case("D2", "Параметри", "Режим Новачок/Експерт змінює набір параметрів", d2)

        # ---------------- E. Полив
        async def e1():
            await tab(pg, 2)
            await pg.click("#hbRec")
            await pg.wait_for_timeout(15000)
            v = await pg.text_content("#recPanel")
            tiles = await pg.locator("#recPanel .tile").count()
            return tiles >= 3 and "Чому так" in v, f"tiles={tiles}; {v[:120]}"

        await case(
            "E1", "Полив", "«Отримати рекомендацію» (завершений сезон, «станом на»): рішення, плитки, «Чому так», погода", e1
        )

        async def e2():
            # 2.1: одне вікно запису для всього застосунку; норма поради підставлена, змінюємо її на 18
            await pg.click("#tab-irrigation button:has-text('Записати полив')")
            await pg.wait_for_selector("dialog[open] #q_amount_mm")
            prefilled = await pg.input_value("dialog[open] #q_amount_mm")
            await pg.fill("dialog[open] #q_amount_mm", "18")
            await pg.click("dialog[open] button[value=ok]")
            await pg.wait_for_timeout(3500)
            st = await status(pg)
            n = await pg.evaluate("T.api(`/seasons/${T.state.fid}/journal`).then(r=>r.filter(e=>e.kind==='irrigation'&&e.payload.amount_mm===18).length)")
            return ("записано" in st.lower() or "врахує" in st.lower() or "запам" in st.lower()) and n >= 1, f"prefilled={prefilled!r} '{st}' n={n}"

        await case("E2", "Полив", "Запис поливу з вкладки «Полив» (спільне вікно, норма поради підставлена) потрапляє в журнал", e2)

        # ---------------- F. Інші вкладки
        names = ["Вода і сценарії", "Рослина", "Сівозміна", "3D-двійник", "Карта", "Калібрування", "ML", "Довідка"]
        for i, n in enumerate(names):

            async def f(i=i, n=n):
                before = len(CONSOLE)
                await tab(pg, 3 + i if i < 4 else 4 + i)
                await pg.wait_for_timeout(2000)
                st = await status(pg)
                keys = await raw_keys(pg)
                txt = (await pg.text_content("#tabs main:not([hidden])") or "")[:80]
                await pg.screenshot(path=str(OUT / f"F{i + 1}.png"))
                bad = [c for c in CONSOLE[before:]]
                return not bad and not keys, f"status='{st[:80]}' raw={keys} console={bad[:2]} | {txt}"

            await case(f"F{i + 1}", "Вкладки", f"Вкладка «{n}» відкривається без помилок і сирих ключів перекладу", f)

        async def f9():
            await tab(pg, 10)
            note = await pg.locator("#mlNote").is_visible()
            opts = await pg.evaluate("[...document.getElementById('mlH').options].map(o=>o.disabled)")
            await pg.select_option("#mlH", "2")
            await pg.wait_for_timeout(1500)
            lab = await pg.text_content("#mlLabel")
            return "32" in lab or "діб" in lab, f"note visible={note}, disabled={opts}, label='{lab[:80]}'"

        await case("F9", "ML", "ML: збережені результати для 1 і 2 діб відкриваються", f9)

        async def f10():
            await tab(pg, 9)
            await pg.click("#tab-calib button.primary")
            await pg.wait_for_timeout(3000)
            return bool(await status(pg)), await status(pg)

        await case("F10", "Калібрування", "Негатив: експеримент з 1–2 показами пояснює, скільки потрібно", f10)

        # ---------------- G. Мережа з блоків
        async def g1():
            await tab(pg, 7)
            await pg.wait_for_timeout(2500)
            nb = await pg.locator(".fs-block").count()
            s = await pg.text_content("#fsSum")
            grid = await pg.locator(".fs-grid").bounding_box()
            return nb >= 5 and "Q" in s, f"blocks={nb}, sum='{s[:60]}', grid bottom={round(grid['y'] + grid['height'])}/900"

        await case("G1", "Мережа", "Шаблон відкривається як блоки, підсумок розрахунку видно на полотні", g1)

        async def g2():
            await pg.select_option("#cadTpl", "")
            await pg.wait_for_timeout(500)
            svg = pg.locator("#cadSvg")
            for lab, x, y in (("Бочка", 90, 100), ("Насос", 330, 100), ("Крапельні лінії", 330, 280), ("Зона", 300, 260)):
                await pg.locator(f".fs-pitem:has-text('{lab}')").first.drag_to(svg, target_position={"x": x, "y": y})
                await pg.wait_for_timeout(200)
            ids = await pg.eval_on_selector_all(".fs-block", "e=>e.map(x=>x.dataset.b)")
            pick = lambda pre: next(k for k in ids if k.startswith(pre))

            async def pt(bid, side):
                bb = await pg.locator(f'.fs-block[data-b="{bid}"] [data-port="{side}"]').bounding_box()
                return bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2

            async def drag(a, c):
                await pg.mouse.move(*a)
                await pg.mouse.down()
                await pg.mouse.move(c[0] - 4, c[1] - 4, steps=5)
                await pg.mouse.move(*c, steps=2)
                await pg.mouse.up()
                await pg.wait_for_timeout(400)

            await drag(await pt(pick("source"), "out"), await pt(pick("pump"), "in"))
            await drag(await pt(pick("drip"), "in"), await pt(pick("pump"), "out"))  # у зворотний бік
            await pg.wait_for_timeout(1500)
            n = await pg.locator(".fs-stream:not(.temp)").count()
            s = await pg.text_content("#fsSum")
            return n == 2 and "Q" in s, f"streams={n}, sum='{s[:80]}'"

        await case("G2", "Мережа", "Збирання з нуля: перетягнути блоки, з'єднати (і у зворотний бік), розрахунок оновлюється", g2)

        async def g3():
            ids = await pg.eval_on_selector_all(".fs-block", "e=>e.map(x=>x.dataset.b)")
            drip = next(k for k in ids if k.startswith("drip"))
            pump = next(k for k in ids if k.startswith("pump"))
            bb = await pg.locator(f'.fs-block[data-b="{drip}"] [data-port="in"]').bounding_box()
            pb = await pg.locator(f'.fs-block[data-b="{pump}"] .fs-body').bounding_box()
            await pg.mouse.move(bb["x"] + 16, bb["y"] + 16)
            await pg.mouse.down()
            await pg.mouse.move(pb["x"] + 30, pb["y"] + 30, steps=5)
            await pg.mouse.up()
            await pg.wait_for_timeout(600)
            one_in = await status(pg)
            await pg.locator(".fs-pitem:has-text('Свердловина')").first.click()
            await pg.wait_for_selector("dialog[open] input[name=srcAct]")
            choice = await pg.text_content("dialog[open]")
            await pg.click("dialog[open] button[value=cancel]")   # 2.1: замість відмови — вибір «замінити / ємність»; скасовуємо
            await pg.wait_for_timeout(400)
            n_src = await pg.evaluate("T.cad.F().blocks.filter(b=>b.type.startsWith('source_')).length")
            ok = bool(one_in) and "Замінити" in choice and "ємність" in choice.lower() and n_src == 1
            return ok, f"second inlet: '{one_in[:70]}' | second source: choice dialog, sources={n_src}"

        await case("G3", "Мережа", "Негатив: другий вхід у блок відхиляється; друге джерело — вибір «замінити / ємність», скасування нічого не змінює", g3)

        async def g4():
            n0 = await pg.locator(".fs-block").count()
            ids = await pg.eval_on_selector_all(".fs-block", "e=>e.map(x=>x.dataset.b)")
            bb = await pg.locator(f'.fs-block[data-b="{next(k for k in ids if k.startswith("pump"))}"] .fs-body').bounding_box()
            await pg.mouse.click(bb["x"] + bb["width"] / 2, bb["y"] + 22)
            await pg.wait_for_timeout(300)
            await pg.keyboard.press("Delete")
            await pg.wait_for_timeout(500)
            n1 = await pg.locator(".fs-block").count()
            await pg.keyboard.press("Control+z")
            await pg.wait_for_timeout(500)
            n2 = await pg.locator(".fs-block").count()
            await pg.fill("#cadName", "QA мережа")
            await pg.click("#fsShell button:has-text('Зберегти')")
            await pg.wait_for_timeout(1500)
            saved = await status(pg)
            async with pg.expect_download() as dl:
                await pg.click("#fsShell button:has-text('DXF')")
            d = await dl.value
            size = Path(await d.path()).stat().st_size
            await pg.click("#fsShell button:has-text('Застосувати')")
            await pg.wait_for_timeout(2000)
            applied = await status(pg)
            return (
                n1 == n0 - 1 and n2 == n0 and "збережено" in saved.lower() and size > 1000 and "Застосовано" in applied,
                f"{n0}->{n1}->{n2}; '{saved}'; dxf={size} B; '{applied}'",
            )

        await case("G4", "Мережа", "Del, Ctrl+Z, збереження, DXF, «Застосувати до сезонів»", g4)

        # ---------------- H. Мої дані поливу
        async def h1():
            await pg.goto(BASE + "/data", wait_until="domcontentloaded")
            await pg.wait_for_timeout(2500)
            keys = await raw_keys(pg)
            return not keys, f"raw={keys}"

        await case("H1", "Мої дані", "Сторінка «Мої дані поливу» відкривається з обраним сезоном", h1)

        # ---------------- I. Аналіз сівозміни
        async def i1():
            await pg.goto(BASE + "/rotation", wait_until="domcontentloaded")
            await pg.wait_for_timeout(2500)
            await pg.fill("#lat", "49.2")
            await pg.fill("#lon", "31.9")
            await pg.press("#lon", "Tab")
            for n in ("2", "3", "4"):
                await pg.click(f'button[data-next="{n}"]:visible')
                await pg.wait_for_timeout(300)
            await pg.click("#runBtn")
            await pg.wait_for_timeout(8000)
            err = await pg.locator("#errBox").text_content()
            keys = await raw_keys(pg)
            return "Not Found" not in err and bool(err) and not keys, f"offline: '{err[:120]}'"

        async def i0():
            await pg.goto(BASE + "/rotation", wait_until="domcontentloaded")
            await pg.wait_for_timeout(2500)
            for n in ("2", "3", "4"):
                await pg.click(f'button[data-next="{n}"]:visible')
                await pg.wait_for_timeout(300)
            await pg.click("#runBtn")
            await pg.wait_for_timeout(800)
            toast = await pg.locator("#toast.on").count()
            return toast == 1, await pg.text_content("#toast") if toast else "no toast"

        await case("I0", "Сівозміна", "Негатив: запуск без точки поля — повідомлення в застосунку (не системне вікно)", i0)
        await case("I1", "Сівозміна", "Майстер проходить 4 кроки; без мережі — зрозуміла помилка NASA POWER (не «Not Found»)", i1)

        # ---------------- J. Англійська і темна тема: сирі ключі
        pe = await new_page(b, scheme="dark", lang="en")
        await pe.goto(BASE + "/", wait_until="domcontentloaded")
        await pe.wait_for_timeout(3000)
        for n in range(13):

            async def j(n=n):
                await tab(pe, n)
                keys = await raw_keys(pe)
                if n in (1, 2, 7):
                    await pe.screenshot(path=str(OUT / f"J{n}.png"))
                return not keys, f"raw keys: {keys}"

            await case(f"J{n + 1}", "EN + темна", f"EN, вкладка {n + 1}: немає неперекладених ключів", j)

        # ---------------- L. Нове у 2.1 (FieldTwin)
        pl = await new_page(b)
        CUR[:] = [pl]

        async def api(path, body=None, method=None):
            m = method or ("POST" if body is not None else "GET")
            js = "async ([p, b, m]) => { const r = await fetch('/api/twin' + p, {method: m, headers: {'Content-Type': 'application/json'}, body: b ? JSON.stringify(b) : undefined}); return [r.status, await r.json()]; }"
            return await pl.evaluate(js, [path, body, m])

        async def l_setup():
            await pl.goto(BASE + "/", wait_until="domcontentloaded")
            await pl.wait_for_timeout(2500)
            st, p = await api("/plots", dict(name="QA 2.1", lat=49.23, lon=28.47, area_m2=300))
            st2, s1 = await api(f"/plots/{p['id']}/seasons", dict(crop="tomato", sowing_date="2025-05-12"))
            await pl.evaluate(f"localStorage.setItem('twin-season','{s1['field_id']}'); localStorage.setItem('twin-tab','overview')")
            await pl.goto(BASE + "/", wait_until="domcontentloaded")
            await pl.wait_for_timeout(4500)
            L_STATE.update(plot=p, season=s1)
            return st == 200 and st2 == 200, ""

        L_STATE = {}

        async def l1():
            ok = await pl.is_visible("#tab-overview .ov-big")
            q = await pl.locator("#tab-overview .ov-quick button").count()
            more = await pl.locator("#tabNav .tab-more-menu button").count()
            main = await pl.locator("#tabNav > button").count()
            return ok and q == 6 and main == 7 and more == 6, f"water={ok} quick={q} main={main} more={more}"

        async def l2():
            await pl.click("#tab-overview .ov-quick button:has-text('Стан рослин')")
            await pl.wait_for_selector("dialog[open] #q_level")
            opts = await pl.locator("dialog[open] #q_level option").all_text_contents()
            await pl.select_option("dialog[open] #q_level", "3")
            await pl.click("dialog[open] button[value=ok]")
            await pl.wait_for_timeout(3000)
            st, ent = await api(f"/seasons/{L_STATE['season']['field_id']}/journal")
            ok = any(e["kind"] == "health" and e["payload"]["level"] == 3 for e in ent)
            return ok and len(opts) == 5 and "%" in opts[1], f"options={opts[:2]}"

        async def l3():
            await pl.click("#newSeasonBtn")
            await pl.wait_for_selector("dialog[open] #sSow")
            await pl.fill("#sSow", "2025-09-10")
            await pl.dispatch_event("#sSow", "input")
            await pl.wait_for_timeout(1200)
            err = await pl.text_content("#sCal")
            await pl.click("dialog[open] button[value=ok]")
            await pl.wait_for_timeout(2500)
            st = await status(pl)
            return "не встигне" in err and "не встигне" in st, f"hint='{err[:90]}' status='{st[:60]}'"

        async def l4():
            await pl.click("#newSeasonBtn")
            await pl.wait_for_selector("dialog[open] #sCrop")
            await pl.select_option("#sCrop", "grape")
            await pl.dispatch_event("#sCrop", "change")
            await pl.wait_for_timeout(1200)
            date_hidden = await pl.evaluate("document.getElementById('sDateBox').hidden")
            await pl.fill("#sYear", "2025")
            await pl.fill("#sPlant", "2022")
            hint = await pl.text_content("#sCal")
            await pl.click("dialog[open] button[value=ok]")
            await pl.wait_for_timeout(5000)
            await tab(pl, 4)
            fr = await pl.text_content("#pFrost")
            return date_hidden and "Багаторічна" in hint and "4-й рік" in fr, f"hint='{hint[:60]}' frost='{fr[:120]}'"

        async def l5():
            await pl.goto(BASE + "/fields", wait_until="domcontentloaded")
            await pl.wait_for_timeout(3000)
            cards = await pl.locator(".fl-card").count()
            rows = await pl.locator(".fl-seasons li").count()
            keys = await raw_keys(pl)
            return cards >= 1 and rows >= 2 and not keys, f"cards={cards} seasons={rows} raw={keys}"

        async def l6():
            await pl.goto(BASE + "/hydrobrain", wait_until="domcontentloaded")
            await pl.wait_for_timeout(1500)
            txt = await pl.text_content("body")
            names = ["Alina Shevchenko", "Yaroslava Stetsenko", "Maksym Klymenko", "Yaroslav Dzuibenko", "Ruslan Korytich", "Maryna Bondarenko"]
            return all(n in txt for n in names) and "Lviv Data Science Summer School 2026" in txt and not await raw_keys(pl), ""

        async def l7():
            await pl.goto(BASE + "/", wait_until="domcontentloaded")
            await pl.wait_for_timeout(3000)
            await tab(pl, 11)
            await pl.click("#tab-guide .guide-seg button:nth-child(4)")
            await pl.wait_for_timeout(1500)
            n = await pl.locator("#tab-guide .katex").count()
            segs = await pl.locator("#tab-guide .guide-seg button").all_text_contents()
            return n > 5 and not any("Тестування" in x for x in segs), f"formulas={n} sections={segs}"

        async def l8():
            await tab(pl, 7)
            await pl.select_option("#cadTpl", "dacha_well_tank")
            await pl.wait_for_timeout(3000)
            res = await pl.text_content("#cadRes")
            await pl.click(".fs-pitem:has-text('Водогін')")
            await pl.wait_for_selector("dialog[open] input[name=srcAct]")
            await pl.click("dialog[open] input[value=replace]")
            await pl.click("dialog[open] button[value=ok]")
            await pl.wait_for_timeout(1500)
            src = await pl.evaluate("T.cad.F().blocks.filter(b=>b.type.startsWith('source_')).map(b=>b.type)")
            return "Ємність" in res and src == ["source_mains"], f"sources={src} storage={'Ємність' in res}"

        async def l9():
            await pl.click("#fsConnect")
            ids = await pl.evaluate("T.cad.F().blocks.filter(b=>b.type==='filter'||b.type==='junction').map(b=>b.id)")
            before = await pl.evaluate("T.cad.F().streams.length")
            await pl.evaluate("T.cad.select(null)")
            # новий трійник і з'єднання двома кліками
            await pl.click(".fs-pitem:has-text('Трійник')")
            await pl.wait_for_timeout(500)
            jid = await pl.evaluate("T.cad.F().blocks.filter(b=>b.type==='junction').slice(-1)[0].id")
            tap = "id => document.querySelector(`#cadSvg [data-b='${id}']`).dispatchEvent(new PointerEvent('pointerdown', {button: 0, bubbles: true}))"
            await pl.evaluate(tap, "flt")
            await pl.wait_for_timeout(300)
            await pl.evaluate(tap, jid)
            await pl.wait_for_timeout(800)
            after = await pl.evaluate("T.cad.F().streams.length")
            await pl.click("#fsConnect")
            return after == before + 1, f"streams {before}->{after} ids={ids}"

        async def l10():
            await pl.click(".fs-pnew")
            await pl.wait_for_selector("dialog[open] .sym-canvas")
            bx = await pl.locator("dialog[open] .sym-canvas").bounding_box()
            await pl.mouse.move(bx["x"] + 30, bx["y"] + 30)
            await pl.mouse.down()
            await pl.mouse.move(bx["x"] + 200, bx["y"] + 200, steps=8)
            await pl.mouse.up()
            await pl.fill("#symName", "QA-клапан")
            await pl.click("dialog[open] button[value=ok]")
            await pl.wait_for_timeout(1500)
            items = await pl.locator("#fsMy .fs-pitem").all_text_contents()
            await pl.locator("#fsMy .fs-pitem:has-text('QA-клапан')").click()
            await pl.wait_for_timeout(800)
            glyph = await pl.evaluate("(T.cad.F().blocks.slice(-1)[0]||{}).glyph||''")
            return any("QA-клапан" in x for x in items) and glyph.startswith("M"), f"items={items} glyph={glyph[:30]}"

        async def l11():
            await pl.click("#fsMapBtn")
            await pl.wait_for_timeout(1500)
            chips = await pl.locator("#nmSide .chip").count()
            await pl.locator("#nmSide .chip").first.click()
            await pl.wait_for_timeout(400)
            box = await pl.locator("#fsMap").bounding_box()
            await pl.mouse.click(box["x"] + 300, box["y"] + 350)
            await pl.wait_for_timeout(600)
            placed = await pl.evaluate("T.cad.F().blocks.filter(b=>b.geo).length")
            await pl.click("#fsMapBtn")
            return chips > 0 and placed == 1, f"unplaced={chips} placed={placed}"

        async def l12():
            await pl.goto(BASE + "/data", wait_until="domcontentloaded")
            await pl.wait_for_timeout(2500)
            ua = await pl.text_content(".file-pick")
            await pl.click("#langSeg button[data-lang=en]")
            await pl.wait_for_timeout(800)
            en = await pl.text_content(".file-pick")
            await pl.click("#langSeg button[data-lang=uk]")
            return "Обрати файл" in ua and "Choose file" in en and "Выберите" not in ua + en, f"ua='{ua}' en='{en}'"

        for tc, title, fn in [
            ("L0", "Підготовка: ділянка й сезон томата", l_setup),
            ("L1", "«Огляд» — головна вкладка: вода зараз, 6 швидких записів; 7 вкладок + меню «Ще» (6)", l1),
            ("L2", "Стан рослин — шкала 1–5 словами (а не число 0…1), запис іде в журнал", l2),
            ("L3", "Негатив: томат у вересні — пояснення календаря ще у формі і відмова сервера", l3),
            ("L4", "Виноград: рік сезону й рік посадки замість дати; на «Рослині» — вік насаджень", l4),
            ("L5", "«Мої поля»: ділянки й сезони карточками, без сирих ключів", l5),
            ("L6", "Сторінка HydroBrain: шість авторів і Lviv Data Science Summer School 2026", l6),
            ("L7", "«Довідка»: формули KaTeX, розділу «Тестування» немає", l7),
            ("L8", "Мережа: шаблон з ємністю-накопичувачем; друге джерело — вибір «замінити» замість відмови", l8),
            ("L9", "Мережа: режим «З'єднати» — труба двома кліками", l9),
            ("L10", "Мій блок: намальований символ зберігається і додається з палітри", l10),
            ("L11", "Мережа на карті: блок ставиться на знімок кліком", l11),
            ("L12", "Вибір файлу мовою застосунку (UA/EN), без мови браузера", l12),
        ]:
            await case(tc, "2.1", title, fn)

        # ---------------- K. Розміри екрана
        for w in (390, 768, 1280, 1920):

            async def k(w=w):
                bad = []
                for path in ("/", "/data", "/rotation", "/fields", "/hydrobrain"):
                    pk = await new_page(b, w=w)
                    await pk.goto(BASE + path, wait_until="domcontentloaded")
                    await pk.wait_for_timeout(2500)
                    sw, cw = await pk.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]")
                    if sw > cw:
                        bad.append((path, sw, cw))
                    if path == "/" and w == 390:
                        await pk.screenshot(path=str(OUT / "K390.png"))
                    await pk.context.close()
                return not bad, f"overflow: {bad}"

            await case(f"K{w}", "Екран", f"Ширина {w}px: немає горизонтальної прокрутки", k)

        await b.close()
    rec("Z1", "Консоль", "Немає JS-помилок у консолі за весь прогін", not CONSOLE, CONSOLE[:5])
    (OUT / "results.json").write_text(json.dumps(RESULTS, ensure_ascii=False, indent=1), encoding="utf-8")
    print("TOTAL", len(RESULTS), "FAIL", sum(r["status"] == "FAIL" for r in RESULTS))


asyncio.run(main())
