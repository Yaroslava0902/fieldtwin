"""Збирання двійника: одне сховище, один HydroBrain і сервіси, що працюють над ними.

Залежності передаються явно (конструктори сервісів), тож у тестах можна зібрати двійник у тимчасовому каталозі.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from hydrobrain import HydroBrain

from .engine import crops
from .services.calibration import CalibrationService
from .services.data_import import ImportService
from .services.farm import FarmService
from .services.fields import FieldService
from .services.insights import InsightsService
from .services.irrigation import IrrigationService
from .services.journal import JournalService
from .services.map_view import MapService
from .services.network import NetworkService
from .services.rotation import RotationService
from .services.scans import ScanService
from .services.season import SeasonService
from .storage import Store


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

    @property
    def offline(self) -> bool:
        return bool(getattr(self.brain.sources, "offline", False))


def build(data_dir, offline=False) -> Twin:
    data_dir = Path(data_dir)
    data_dir.mkdir(parents=True, exist_ok=True)
    brain = HydroBrain(str(data_dir), offline=offline)
    store = Store(data_dir / "twin.sqlite")
    crops.register_generic()
    crops.load_custom(store)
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
    )
