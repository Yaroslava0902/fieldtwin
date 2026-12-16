"""Focused tests for infrastructure extracted from the API module."""

import math

import numpy as np

from rotation.analysis_store import AnalysisStore
from rotation.serialization import to_jsonable


def test_analysis_store_evicts_oldest_entry():
    store = AnalysisStore(max_size=2)
    first = store.remember({"value": 1})
    second = store.remember({"value": 2})
    third = store.remember({"value": 3})

    assert store.get(first) is None
    assert store.get(second) == {"value": 2}
    assert store.get(third) == {"value": 3}
    assert len(store) == 2


def test_analysis_store_clear():
    store = AnalysisStore()
    store.remember({"value": 1})
    store.clear()
    assert len(store) == 0


def test_to_jsonable_handles_nested_numpy_values():
    source = {
        "array": np.array([1, 2]),
        "tuple": (np.int64(3), np.bool_(True)),
        "invalid": [math.nan, np.float64(math.inf)],
    }

    assert to_jsonable(source) == {
        "array": [1, 2],
        "tuple": [3, True],
        "invalid": [None, None],
    }
