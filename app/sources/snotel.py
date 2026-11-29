"""USDA NRCS SNOTEL (AWDB REST API): measured natural snow depth at a nearby
station. Used as an independent check on resort-reported numbers."""
from datetime import date, timedelta

from ..http import client

URL = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data"


async def fetch(triplet: str, days: int = 7) -> dict:
    end = date.today()
    begin = end - timedelta(days=days)
    r = await client().get(URL, params={
        "stationTriplets": triplet,
        "elements": "SNWD,WTEQ",
        "duration": "DAILY",
        "beginDate": begin.isoformat(),
        "endDate": end.isoformat(),
    })
    r.raise_for_status()
    out = {"station": triplet, "date": None, "snow_depth_cm": None, "swe_mm": None}
    for station in r.json():
        for el in station.get("data", []):
            code = el["stationElement"]["elementCode"]
            vals = [v for v in el.get("values", []) if v.get("value") is not None]
            if not vals:
                continue
            last = vals[-1]
            out["date"] = max(out["date"] or "", last["date"])
            if code == "SNWD":    # inches
                out["snow_depth_cm"] = round(last["value"] * 2.54, 1)
            elif code == "WTEQ":  # inches of water
                out["swe_mm"] = round(last["value"] * 25.4, 1)
    return out
