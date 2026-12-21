"""Збирання двійника: одне сховище, один HydroBrain і сервіси, що працюють над ними.

Залежності передаються явно (конструктори сервісів), тож у тестах можна зібрати двійник у тимчасовому каталозі.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

from hydrobrain import HydroBrain
from hydrobrain import ml_forecast as mlf

from .engine import crops, phenology
from .engine.weather_sources import ResilientSources
from .services.calibration import CalibrationService
from .services.data_import import ImportService
from .services.farm import FarmService
from .services.fields import FieldService
from .services.greenhouse import GreenhouseService
from .services.insights import InsightsService
from .services.irrigation import IrrigationService
from .services.journal import JournalService
from .services.map_view import MapService
from .services.network import NetworkService
from .services.rotation import RotationService
from .services.scans import ScanService
from .services.season import SeasonService
from .storage import Store


class TwinBrain(HydroBrain):
    """HydroBrain, якому двійник підказує швидкість розвитку сорту, районованого для клімату ділянки."""

    store = None
    _core = None  # ML-ядро одне на процес: воно велике й лише читається

    @property
    def ml_core(self):
        if TwinBrain._core is None:
            TwinBrain._core = mlf.MLCore.load()
        self._ml_core, self._ml_core_note = TwinBrain._core
        self._ml_loaded = True
        return self._ml_core

    def load_field(self, fid):
        f = super().load_field(fid)
        # «Рельєф недоступний: https://… (Caused by …)» → лише зрозуміла частина
        # старі поля могли зберегти рядки з технічними деталями; нові зауваження — коди (hydrobrain/messages.py)
        f["warnings"] = [w if isinstance(w, dict) else
                         re.split(r"\s*[:(]\s*(?:геологічні сервіси|SoilGrids недоступний|REST|https?://)", str(w))[0]
                         for w in f.get("warnings") or []]
        f["params"]["dvs_speed"] = phenology.field_speed(f["params"], self._is_greenhouse(fid))
        return f

    def _is_greenhouse(self, fid) -> bool:
        try:
            return self.store.plot(self.store.season(fid)["plot_id"]).get("kind") == "greenhouse"
        except (AttributeError, KeyError):
            return False


@dataclass
class Twin:
    store: Store
    brain: HydroBrain
    fields: FieldService
    journal: JournalService
    seasons: SeasonService
    irrigation: IrrigationService
    networks: NetworkService
    calibration: CalibrationService
    imports: ImportService
    scans: ScanService
    rotation: RotationService
    map: MapService
    insights: InsightsService
    farm: FarmService
    greenhouse: GreenhouseService

    @property
    def offline(self) -> bool:
        return bool(getattr(self.brain.sources, "offline", False))


def build(data_dir, offline=False, shared_cache=None) -> Twin:
    """data_dir — дані однієї сесії; shared_cache — спільний для всіх кеш відкритих даних (ґрунти, NASA POWER)."""
    data_dir = Path(data_dir)
    data_dir.mkdir(parents=True, exist_ok=True)
    sources = ResilientSources(str(shared_cache or data_dir / "cache"), data_dir / "weather", offline=offline)
    brain = TwinBrain(str(data_dir), offline=offline, sources=sources)
    store = Store(data_dir / "twin.sqlite")
    crops.register_generic()
    crops.load_custom(store)
    brain.store = store
    fields = FieldService(store, brain)
    journal = JournalService(store, brain, fields)
    seasons = SeasonService(store, brain)
    networks = NetworkService(store, brain, journal)
    irrigation = IrrigationService(store, brain, seasons, networks)
    return Twin(
        store=store,
        brain=brain,
        fields=fields,
        journal=journal,
        seasons=seasons,
        irrigation=irrigation,
        networks=networks,
        calibration=CalibrationService(store, brain, seasons, journal, fields),
        imports=ImportService(store, brain, seasons, journal, data_dir),
        scans=ScanService(brain, data_dir),
        rotation=RotationService(store, brain, fields),
        map=MapService(fields, seasons),
        insights=InsightsService(store, brain, seasons, networks, fields),
        farm=FarmService(store, fields, irrigation),
        greenhouse=GreenhouseService(store, brain, fields, seasons),
    )
