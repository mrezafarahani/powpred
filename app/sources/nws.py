"""US National Weather Service gridded forecast. Used as an extra snowfall
estimate (the NWS forecasters' snow amounts) next to the Open-Meteo models."""
import re
from collections import defaultdict
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from ..http import client

POINTS_URL = "https://api.weather.gov/points/{lat:.4f},{lon:.4f}"
_DUR_RE = re.compile(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?)?")


def _duration_hours(s: str) -> int:
    m = _DUR_RE.fullmatch(s)
    if not m:
        return 1
    return int(m.group(1) or 0) * 24 + int(m.group(2) or 0) or 1


def hourly_snow_cm(grid: dict, timezone: str) -> tuple[dict[str, float], float | None]:
    """Spread each snowfallAmount period evenly over its hours.
    Returns ({local 'YYYY-MM-DDTHH:00': cm}, grid elevation m)."""
    props = grid["properties"]
    tz = ZoneInfo(timezone)
    out: dict[str, float] = defaultdict(float)
    for v in (props.get("snowfallAmount") or {}).get("values", []):
        if v.get("value") is None:
            continue
        start_s, dur_s = v["validTime"].split("/")
        start = datetime.fromisoformat(start_s)
        hours = _duration_hours(dur_s)
        per_hour_cm = v["value"] / 10 / hours  # value is mm of snow
        for h in range(hours):
            t = (start + timedelta(hours=h)).astimezone(tz)
            out[t.strftime("%Y-%m-%dT%H:00")] += per_hour_cm
    elev = (props.get("elevation") or {}).get("value")
    return dict(out), elev


async def fetch(lat: float, lon: float, timezone: str) -> dict:
    c = client()
    headers = {"Accept": "application/geo+json"}
    p = await c.get(POINTS_URL.format(lat=lat, lon=lon), headers=headers)
    p.raise_for_status()
    grid_url = p.json()["properties"]["forecastGridData"]
    g = await c.get(grid_url, headers=headers)
    g.raise_for_status()
    snow, elev = hourly_snow_cm(g.json(), timezone)
    return {"hourly_snow_cm": snow, "grid_elevation_m": elev, "grid_url": grid_url}
