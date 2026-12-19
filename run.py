"""python run.py — запуск FieldTwin з кореня репозиторію (сервер лежить у backend/, сторінки — у frontend/)."""

import runpy
import sys
from pathlib import Path

backend = Path(__file__).resolve().parent / "backend"
sys.path.insert(0, str(backend))
runpy.run_path(str(backend / "run.py"), run_name="__main__")
