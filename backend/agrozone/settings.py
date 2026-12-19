"""Налаштування застосунку з оточення (або файлу .env поруч): каталог даних і офлайн-режим.

FIELDTWIN_DATA (або AGROZONE_DATA)     — каталог даних (стан полів, SQLite двійника, кеш джерел у cache/); типово agrozone_data
FIELDTWIN_OFFLINE (або AGROZONE_OFFLINE)  — 1: не звертатися до мережі, працювати з кешем (і демо-кліматом ERA5-Land у двійнику)
"""

import os
from dataclasses import dataclass
from pathlib import Path


def _load_local_env(path=Path(".env")):
    """KEY=VALUE з .env, не перекриваючи справжнє оточення."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip()
        if value[:1] == value[-1:] and value[:1] in {'"', "'"}:
            value = value[1:-1]
        if key and key.replace("_", "").isalnum():
            os.environ.setdefault(key, value)


_load_local_env()


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    offline: bool

    @property
    def cache_dir(self):
        return self.data_dir / "cache"


def get_settings() -> Settings:
    # FIELDTWIN_* — нові назви; AGROZONE_* лишаються для сумісності
    data = os.environ.get("FIELDTWIN_DATA") or os.environ.get("AGROZONE_DATA") or "agrozone_data"
    offline = (os.environ.get("FIELDTWIN_OFFLINE") or os.environ.get("AGROZONE_OFFLINE") or "0") == "1"
    return Settings(Path(data), offline)
