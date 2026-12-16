"""Скани поля у форматі PLY (хмара точок LiDAR / фотограмметрії) для 3D-вкладки: зберегти, перелічити, видалити."""

from __future__ import annotations

import json
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

from agrozone.errors import NotFound, UserError

MAX_BYTES = 80 * 1024 * 1024
SCAN_ID = re.compile(r"[0-9a-f]{10}")


class ScanService:
    def __init__(self, brain, data_dir: Path):
        self.brain, self.root = brain, Path(data_dir) / "scans"

    def _dir(self, field_id) -> Path:
        self.brain.load_field(field_id)  # перевірка, що сезон існує
        d = self.root / field_id
        d.mkdir(parents=True, exist_ok=True)
        return d

    def save(self, field_id, name, data: bytes) -> dict:
        if len(data) > MAX_BYTES:
            raise UserError("scan_too_large", max_mb=MAX_BYTES // 2**20)
        if not data.startswith(b"ply"):
            raise UserError("scan_not_ply")
        sid = uuid.uuid4().hex[:10]
        d = self._dir(field_id)
        (d / f"{sid}.ply").write_bytes(data)
        meta = dict(id=sid, name=str(name or "scan.ply")[:120], bytes=len(data), created=datetime.now(timezone.utc).isoformat())
        (d / f"{sid}.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
        return meta

    def list(self, field_id) -> list[dict]:
        metas = (json.loads(p.read_text(encoding="utf-8")) for p in self._dir(field_id).glob("*.json"))
        return sorted(metas, key=lambda m: m["created"])

    def path(self, field_id, sid) -> Path:
        p = self._dir(field_id) / f"{sid}.ply"
        if not SCAN_ID.fullmatch(sid or "") or not p.exists():
            raise NotFound("scan", sid)
        return p

    def delete(self, field_id, sid) -> dict:
        p = self.path(field_id, sid)
        p.unlink()
        p.with_suffix(".json").unlink(missing_ok=True)
        return dict(deleted=sid)
