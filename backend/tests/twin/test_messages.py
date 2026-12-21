"""Зауваження моделі — коди, а текст обома мовами складає сторінка: кожен код має переклад у messages.js."""

import re
from pathlib import Path

from hydrobrain.messages import UK, msg, uk

MESSAGES_JS = Path(__file__).resolve().parents[3] / "frontend" / "public" / "static" / "twin" / "messages.js"


def _entries():
    text = MESSAGES_JS.read_text(encoding="utf-8")
    return {m.group(1): m.group(2) for m in re.finditer(r'"msg\.([a-z_0-9]+)":\s*\[(.*?)\],?\n', text, re.S)}


def test_every_model_note_has_ukrainian_and_english_text():
    entries = _entries()
    missing = sorted(set(UK) - set(entries))
    assert not missing, f"немає перекладу в messages.js: {missing}"
    for code in UK:
        body = entries[code]
        assert re.search(r"[A-Za-z]{3}", body.split('",', 1)[-1]), f"{code}: немає англійського тексту"


def test_placeholders_match_between_server_and_page():
    entries = _entries()
    for code, template in UK.items():
        server = set(re.findall(r"\{(\w+)\}", template))
        page = set(re.findall(r"\{(\w+)\}", entries[code])) | set(re.findall(r"p\.(\w+)", entries[code]))
        assert server <= page | {"name"}, (code, server - page)


def test_console_text_and_unknown_codes():
    assert uk(msg("theta_vs_texture", name="θFC", value=0.4, texture=0.09, sand=90, clay=5)).startswith(
        "Введене вручну θFC = 0.4"
    )
    assert uk("старий рядок") == "старий рядок"
    try:
        msg("no_such_code")
    except KeyError:
        pass
    else:
        raise AssertionError("невідомий код має падати")


def test_params_and_advice_give_codes_not_sentences(client, season):
    warnings = client.get(f"/api/twin/seasons/{season['field_id']}/params").json()["warnings"]
    assert all(isinstance(w, dict) and w["code"] in UK for w in warnings), warnings
