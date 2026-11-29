"""All tracked resorts: the built-in ones in config/resorts.yaml plus the ones
users added from the catalog (config/catalog.json), stored through app/kv.py."""
import json
import math
import os
import re
import time
from functools import lru_cache

from . import kv
from .config import CONFIG_DIR, passes_for
from .config import resorts as builtin_resorts
from .http import client
from .sources import onthesnow

MAX_ADDED = 80  # resorts added by users, shared by everyone who saves them
SNOTEL_MAX_KM = 15
_TTL = 30  # seconds to cache the added-resort list per instance

_custom_cache: tuple[float, dict] | None = None


# Full state/province names -> postal codes, so added resorts match the built-in ones.
STATE_CODES = {
    "Alabama": "AL", "Alaska": "AK", "Arizona": "AZ", "Arkansas": "AR", "California": "CA", "Colorado": "CO",
    "Connecticut": "CT", "Delaware": "DE", "Florida": "FL", "Georgia": "GA", "Hawaii": "HI", "Idaho": "ID",
    "Illinois": "IL", "Indiana": "IN", "Iowa": "IA", "Kansas": "KS", "Kentucky": "KY", "Louisiana": "LA",
    "Maine": "ME", "Maryland": "MD", "Massachusetts": "MA", "Michigan": "MI", "Minnesota": "MN",
    "Mississippi": "MS", "Missouri": "MO", "Montana": "MT", "Nebraska": "NE", "Nevada": "NV",
    "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM", "New York": "NY", "North Carolina": "NC",
    "North Dakota": "ND", "Ohio": "OH", "Oklahoma": "OK", "Oregon": "OR", "Pennsylvania": "PA",
    "Rhode Island": "RI", "South Carolina": "SC", "South Dakota": "SD", "Tennessee": "TN", "Texas": "TX",
    "Utah": "UT", "Vermont": "VT", "Virginia": "VA", "Washington": "WA", "West Virginia": "WV",
    "Wisconsin": "WI", "Wyoming": "WY",
    "Alberta": "AB", "British Columbia": "BC", "Manitoba": "MB", "New Brunswick": "NB",
    "Newfoundland and Labrador": "NL", "Nova Scotia": "NS", "Ontario": "ON", "Quebec": "QC",
    "Saskatchewan": "SK", "Yukon": "YT",
}


def state_code(name: str) -> str:
    return STATE_CODES.get((name or "").strip(), name)


class RegistryError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


@lru_cache
def catalog() -> list[dict]:
    with open(CONFIG_DIR / "catalog.json") as f:
        return json.load(f)


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


async def _custom() -> dict[str, dict]:
    global _custom_cache
    if _custom_cache and time.time() - _custom_cache[0] < _TTL:
        return _custom_cache[1]
    data = await kv.load_all()
    for rid, r in data.items():
        r["id"] = rid
        r["custom"] = True
        r["state"] = state_code(r.get("state", ""))
    _custom_cache = (time.time(), data)
    return data


def _invalidate() -> None:
    global _custom_cache
    _custom_cache = None


async def all_resorts() -> dict[str, dict]:
    return {**builtin_resorts(), **await _custom()}


async def get(resort_id: str) -> dict | None:
    return builtin_resorts().get(resort_id) or (await _custom()).get(resort_id)


async def tracked_paths() -> dict[str, str]:
    """OnTheSnow path -> resort id, for every tracked resort."""
    return {r["sources"]["onthesnow"]: rid for rid, r in (await all_resorts()).items()
            if r.get("sources", {}).get("onthesnow")}


async def search(q: str, limit: int = 10) -> list[dict]:
    """Catalog entries whose name or region contains every word of `q`."""
    words = _norm(q).split()
    if not words:
        return []
    tracked = await tracked_paths()
    hits = []
    for c in catalog():
        hay = _norm(f"{c['name']} {c['region']} {c['path']}")
        if all(w in hay for w in words):
            starts = _norm(c["name"]).startswith(words[0])
            hits.append((0 if starts else 1, c["name"],
                         {**c, "tracked_id": tracked.get(c["path"]), "passes": passes_for(c["path"])}))
    hits.sort(key=lambda h: (h[0], h[1]))
    return [h[2] for h in hits[:limit]]


async def _timezone(lat: float, lon: float) -> str:
    r = await client().get("https://api.open-meteo.com/v1/forecast", params={
        "latitude": lat, "longitude": lon, "timezone": "auto", "forecast_days": 1, "daily": "temperature_2m_max"})
    r.raise_for_status()
    return r.json()["timezone"]


async def _nearest_snotel(state: str, lat: float, lon: float) -> str | None:
    if not state or len(state) != 2:
        return None
    r = await client().get("https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/stations", params={
        "stateCds": state, "networkCds": "SNTL", "activeOnly": "true",
        "returnForecastPointMetadata": "false", "returnReservoirMetadata": "false",
        "returnStationElements": "false"})
    r.raise_for_status()
    best = None
    for s in r.json():
        if s.get("networkCode") != "SNTL" or s.get("latitude") is None:
            continue
        km = math.hypot((s["latitude"] - lat) * 111, (s["longitude"] - lon) * 111 * math.cos(math.radians(lat)))
        if km <= SNOTEL_MAX_KM and (best is None or km < best[0]):
            best = (km, s["stationTriplet"])
    return best[1] if best else None


async def add(path: str, added_by: str | None = None) -> dict:
    if os.environ.get("VERCEL") and kv.backend() == "file":
        # Files on Vercel only live as long as one function instance.
        raise RegistryError(503, "Adding resorts needs the Vercel Blob store, which isn't connected to this project.")
    entry = next((c for c in catalog() if c["path"] == path), None)
    if not entry:
        raise RegistryError(404, "Resort not in the catalog. Use /catalog/search to find it.")
    tracked = await tracked_paths()
    if path in tracked:
        raise RegistryError(409, f"Already tracked as '{tracked[path]}'.")
    if len(await _custom()) >= MAX_ADDED:
        raise RegistryError(409, f"At most {MAX_ADDED} added resorts. Remove one first.")

    meta = await onthesnow.lookup(path)
    resort_id = path.split("/")[-1]
    tz = await _timezone(meta["lat"], meta["lon"])
    try:
        snotel = await _nearest_snotel(meta["state"], meta["lat"], meta["lon"])
    except Exception:  # noqa: BLE001 - SNOTEL is optional
        snotel = None
    sources = {"onthesnow": path, "nws": entry["country"] == "US"}
    if snotel:
        sources["snotel"] = snotel
    resort = {
        "name": meta["name"],
        "state": state_code(meta["state"] or entry["region"]),
        "timezone": tz,
        "lat": meta["lat"],
        "lon": meta["lon"],
        "elevation_m": meta["elevation_m"],
        "sources": sources,
        "added_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    if added_by:
        resort["added_by"] = added_by  # sign-in user id from the web app
    await kv.put(resort_id, resort)
    _invalidate()
    return {**resort, "id": resort_id, "custom": True}


async def remove(resort_id: str, user: str | None = None, admin: bool = True) -> None:
    """Remove an added resort. Non-admins may only remove resorts they added themselves."""
    if resort_id in builtin_resorts():
        raise RegistryError(403, "Built-in resorts can't be removed.")
    if not admin:
        resort = (await _custom()).get(resort_id)
        if resort is None:
            raise RegistryError(404, f"Unknown resort '{resort_id}'.")
        if not user or resort.get("added_by") != user:
            raise RegistryError(403, "Only the person who added this resort can remove it.")
    if not await kv.delete(resort_id):
        raise RegistryError(404, f"Unknown resort '{resort_id}'.")
    _invalidate()
