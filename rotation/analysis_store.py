"""Thread-safe, bounded storage for short-lived analysis state."""

from __future__ import annotations

import threading
import uuid
from collections import OrderedDict
from typing import Any


class AnalysisStore:
    """Keep recent analyses in memory and evict the oldest entries first."""

    def __init__(self, max_size: int = 24):
        if max_size < 1:
            raise ValueError("max_size must be positive")
        self.max_size = max_size
        self._items: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._lock = threading.Lock()

    def remember(self, state: dict[str, Any]) -> str:
        analysis_id = uuid.uuid4().hex[:12]
        with self._lock:
            self._items[analysis_id] = state
            while len(self._items) > self.max_size:
                self._items.popitem(last=False)
        return analysis_id

    def get(self, analysis_id: str) -> dict[str, Any] | None:
        with self._lock:
            return self._items.get(analysis_id)

    def clear(self) -> None:
        with self._lock:
            self._items.clear()

    def __len__(self) -> int:
        with self._lock:
            return len(self._items)
