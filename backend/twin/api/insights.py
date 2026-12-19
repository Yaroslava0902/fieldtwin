"""ML поряд із фізикою на полі і «Шлях поля»."""

from fastapi import APIRouter

from .deps import twin

router = APIRouter()


@router.get("/seasons/{field_id}/insights")
def insights(field_id: str):
    """ML-поправка до фізики, аномалії в даних, прогноз урожаю (фізика + навчання на ваших урожаях)."""
    return twin().insights.field(field_id)


@router.get("/seasons/{field_id}/progress")
def progress(field_id: str):
    """Що вже зроблено для сезону: параметри, журнал, порада, мережа, аналіз — і наступний крок."""
    return twin().insights.progress(field_id)
