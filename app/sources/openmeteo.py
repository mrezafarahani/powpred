"""Open-Meteo hourly forecast at a given elevation, from several weather models.

Open-Meteo corrects temperature for the `elevation` parameter, so asking for
base/mid/summit gives the temperature at each of those heights. Rain vs snow is
then decided per hour from that temperature (see app/forecast.py), so it is
specific to the resort's elevation and not to the valley town.
"""
from ..http import get_with_retry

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


async def fetch_bands(lat: float, lon: float, elevations: dict[str, float], timezone: str,
                      past_days: int = 3, forecast_days: int = 8) -> dict[str, dict]:
    """One request for every elevation band (Open-Meteo accepts lists of
    locations). Returns {band: {"time", "models": {model: {var: [...]}}, "elevation_m"}}."""
    bands = list(elevations)
    n = len(bands)
    r = await get_with_retry(URL, params={
        "latitude": ",".join([str(lat)] * n),
        "longitude": ",".join([str(lon)] * n),
        "elevation": ",".join(str(elevations[b]) for b in bands),
        "hourly": ",".join(HOURLY),
        "models": ",".join(MODELS),
        "timezone": timezone,
        "past_days": past_days,
        "forecast_days": forecast_days,
        "wind_speed_unit": "kmh",
    })
    data = r.json()
    if isinstance(data, dict):  # a single location comes back as an object
        data = [data]
    return {b: parse(d) for b, d in zip(bands, data)}


def parse(d: dict) -> dict:
    hourly = d["hourly"]
    models: dict[str, dict] = {}
    for m in MODELS:
        series = {v: hourly.get(f"{v}_{m}") for v in HOURLY}
        if series["temperature_2m"] is not None:
            models[m] = series
    return {"time": hourly["time"], "models": models, "elevation_m": d.get("elevation")}
