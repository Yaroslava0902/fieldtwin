"""Запуск одним рядком: python run.py [--port 8000] [--offline] [--no-browser]

Сам перевіряє залежності, бере вільний порт, якщо потрібний зайнятий, і друкує адресу, яку відкрити в браузері.
"""

from __future__ import annotations

import argparse
import importlib
import os
import socket
import threading
import webbrowser
from pathlib import Path


def free_port(start: int) -> int:
    for port in range(start, start + 30):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)) != 0:
                return port
    raise SystemExit(f"Порти {start}–{start + 29} зайняті. Вкажіть інший: python run.py --port 9000")


def main() -> None:
    ap = argparse.ArgumentParser(description="FieldTwin")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--offline", action="store_true", help="без мережі: кеш і демо-клімат")
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()

    missing = []
    for mod, pkg in (("numpy", "numpy"), ("scipy", "scipy"), ("pandas", "pandas"), ("requests", "requests"),
                     ("fastapi", "fastapi"),
                     ("pydantic", "pydantic"), ("uvicorn", "uvicorn"), ("tifffile", "tifffile"), ("joblib", "joblib")):
        try:
            importlib.import_module(mod)
        except Exception:  # noqa: BLE001
            missing.append(pkg)
    if missing:
        print("Не вистачає пакетів: " + ", ".join(missing))
        print("Виконайте:  python -m pip install -r backend/requirements.txt")
        print("Детальна перевірка:  python backend/scripts/check_env.py")
        raise SystemExit(1)

    os.environ.setdefault("FIELDTWIN_ADOPT", "1")  # ділянки з попередніх версій — першій сесії на цьому комп'ютері
    if args.offline:
        os.environ["AGROZONE_OFFLINE"] = "1"
    port = free_port(args.port)
    if port != args.port:
        print(f"Порт {args.port} зайнятий, беру {port}.")
    url = f"http://127.0.0.1:{port}/"
    print(f"\nFieldTwin: {url}   (журнал і введення даних поливу: {url}data, сівозміна: {url}rotation)")
    print("Зупинити: Ctrl+C\n")
    if not args.no_browser:
        threading.Timer(1.5, lambda: webbrowser.open(url)).start()
    import uvicorn

    uvicorn.run("app:app", app_dir=str(Path(__file__).resolve().parent), host="127.0.0.1", port=port, log_level="info")


if __name__ == "__main__":
    main()
