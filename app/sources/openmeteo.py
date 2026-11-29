"""Open-Meteo hourly forecast at a given elevation, from several weather models.

Open-Meteo corrects temperature for the `elevation` parameter, so asking for
base/mid/summit gives the temperature at each of those heights. Rain vs snow is
then decided per hour from that temperature (see app/forecast.py), so it is
specific to the resort's elevation and not to the valley town.
"""
from ..http import client

URL = "https://api.open-meteo.com/v1/forecast"
MODELS = ("ecmwf_ifs025", "gfs_seamless", "icon_seamless")
HOURLY = (
    "temperature_2m",
    "precipitation",
    "freezing_level_height",
    "wind_speed_10m",
    "wind_gusts_10m",
    "cloud_cover",
)


async def fetch(lat: float, lon: float, elevation_m: float, timezone: str,
                past_days: int = 3, forecast_days: int = 8) -> dict:
    """Returns {"time": [...local ISO hours], "models": {model: {var: [...]}},
    "elevation_m": ...}."""
    r = await client().get(URL, params={
        "latitude": lat,
        "longitude": lon,
        "elevation": elevation_m,
        "hourly": ",".join(HOURLY),
        "models": ",".join(MODELS),
        "timezone": timezone,
        "past_days": past_days,
        "forecast_days": forecast_days,
        "wind_speed_unit": "kmh",
    })
    r.raise_for_status()
    return parse(r.json())


def parse(d: dict) -> dict:
    hourly = d["hourly"]
    models: dict[str, dict] = {}
    for m in MODELS:
        series = {v: hourly.get(f"{v}_{m}") for v in HOURLY}
        if series["temperature_2m"] is not None:
            models[m] = series
    return {"time": hourly["time"], "models": models, "elevation_m": d.get("elevation")}
