"""Перевірка середовища: що встановлено, чого бракує і яку команду виконати. Запуск: python backend/scripts/check_env.py

Нічого не змінює. Код завершення 1 — якщо бракує того, без чого сервер не запуститься.
"""

from __future__ import annotations

import importlib
import os
import socket
import sys
import tempfile
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

CORE = [  # (модуль, пакет pip, мінімальна версія)
    ("numpy", "numpy", "1.24"), ("scipy", "scipy", "1.10"), ("pandas", "pandas", "2.0"), ("requests", "requests", "2.28"),
    ("fastapi", "fastapi", "0.110"), ("pydantic", "pydantic", "2.0"), ("uvicorn", "uvicorn", "0.27"),
    ("tifffile", "tifffile", "2023.1"), ("joblib", "joblib", "1.3"),
]
ML_VERSION = "1.8.0"


def ver(text: str):
    out = []
    for part in text.replace("-", ".").split(".")[:3]:
        digits = "".join(c for c in part if c.isdigit())
        out.append(int(digits) if digits else 0)
    return tuple(out + [0] * (3 - len(out)))


def line(ok: bool | None, text: str):
    print(("  [ok] " if ok else "  [!!] " if ok is False else "  [..] ") + text)


def main() -> int:
    problems, hints = [], []
    print(f"Python {sys.version.split()[0]} ({sys.executable})")
    if sys.version_info < (3, 10):  # noqa: UP036 — скрипт саме й перевіряє старий Python
        line(False, "потрібен Python 3.10 або новіший")
        problems.append("python")
    else:
        line(True, "версія Python підходить для ядра (для ML-ядра потрібен 3.11+)")

    print("\nЯдро застосунку:")
    missing = []
    for mod, pkg, minimum in CORE:
        try:
            m = importlib.import_module(mod)
            v = getattr(m, "__version__", "?")
            if v != "?" and ver(v) < ver(minimum):
                line(False, f"{pkg} {v} — потрібна версія {minimum} або новіша")
                missing.append(pkg)
            else:
                line(True, f"{pkg} {v}")
        except Exception as exc:  # noqa: BLE001 — зламаний бінарний пакет теж виявляємо
            line(False, f"{pkg}: не імпортується ({type(exc).__name__}: {str(exc)[:80]})")
            missing.append(pkg)
    if missing:
        problems.append("core")
        hints.append("python -m pip install --upgrade -r backend/requirements.txt")

    print("\nML-ядро (необов'язкове — без нього прогноз вологи рахується фізикою):")
    try:
        import sklearn

        if sklearn.__version__ == ML_VERSION:
            line(True, f"scikit-learn {sklearn.__version__}")
        else:
            line(None, f"scikit-learn {sklearn.__version__}: модель навчено на {ML_VERSION}, ML-ядро не завантажиться")
            hints.append(f"(для ML-ядра) python -m pip install scikit-learn=={ML_VERSION}   # потрібен Python 3.11+")
    except Exception as exc:  # noqa: BLE001
        line(None, f"scikit-learn не встановлено ({type(exc).__name__}) — це не заважає запуску")
        hints.append("(для ML-ядра) python -m pip install -r backend/requirements-ml.txt   # потрібен Python 3.11+")

    print("\nЗастосунок:")
    try:
        from agrozone.app import create_app

        create_app()
        line(True, "застосунок збирається (імпорт усіх модулів і маршрутів)")
        from twin.container import build

        with tempfile.TemporaryDirectory() as tmp:
            twin = build(tmp, offline=True)
            core = "завантажено" if twin.brain.ml_core is not None else "вимкнене (фізика)"
            line(True, "двійник створюється; ML-ядро " + core)
    except Exception:  # noqa: BLE001
        line(False, "застосунок не збирається:")
        print("      " + traceback.format_exc().strip().replace("\n", "\n      "))
        problems.append("app")

    print("\nДані й порт:")
    data = Path(os.environ.get("AGROZONE_DATA") or "agrozone_data")
    try:
        data.mkdir(parents=True, exist_ok=True)
        probe = data / ".write_test"
        probe.write_text("ok")
        probe.unlink()
        line(True, f"каталог даних {data.resolve()} доступний для запису")
    except OSError as exc:
        line(False, f"каталог даних {data} недоступний для запису: {exc}")
        problems.append("data")
    with socket.socket() as s:
        busy = s.connect_ex(("127.0.0.1", 8000)) == 0
    line(None if busy else True, "порт 8000 " + ("зайнятий — `python run.py` сам візьме вільний" if busy else "вільний"))

    print()
    if hints:
        print("Що виконати:")
        for h in dict.fromkeys(hints):
            print("  " + h)
    print("\n" + ("Є проблеми, без яких сервер не запуститься." if problems else "Усе гаразд: python run.py"))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
