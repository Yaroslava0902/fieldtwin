"""Карта: ділянки з контурами і щоденним станом сезону (вода, покрив, NDVI) для слайдера часу."""

from __future__ import annotations

from agrozone.errors import UserError
from hydrobrain.sources import SourceError

from ..engine.weather_sources import NeedBrowser


class MapService:
    def __init__(self, fields, seasons):
        self.fields, self.seasons = fields, seasons

    def data(self, field_id=None) -> dict:
        items = []
        for plot in self.fields.tree():
            for s in plot["seasons"]:
                if field_id and s["field_id"] != field_id:
                    continue
                item = dict(
                    field_id=s["field_id"],
                    plot_id=plot["id"],
                    name=plot["name"],
                    year=s["year"],
                    crop=s["crop"],
                    lat=plot["lat"],
                    lon=plot["lon"],
                    polygon=plot.get("polygon"),
                    area_m2=plot.get("area_m2"),
                )
                try:
                    sim = self.seasons.simulate(s["field_id"])
                    item.update(
                        dates=sim["water"]["date"],
                        aw_pct=sim["water"]["aw_pct"],
                        ks=sim["water"]["ks"],
                        ndvi=sim["plant"]["daily"]["ndvi"],
                        cc=sim["plant"]["daily"]["cc"],
                        status=sim["status"],
                        weather_source=sim["weather_source"],
                    )
                except UserError as e:
                    item["error"] = dict(code=e.code, **e.params)
                except NeedBrowser:
                    raise
                except SourceError:
                    item["error"] = dict(code="data_unavailable")
                items.append(item)
        return dict(fields=items)
