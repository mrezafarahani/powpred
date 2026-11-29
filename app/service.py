"""Fetches from all sources for a resort, with caching and per-source error
isolation (one failing source never fails the request)."""
import asyncio
import logging
from datetime import datetime, timedelta, timezone

from . import conditions as cond_mod
from . import forecast as fc_mod
from . import scoring, snowmodel, store
from .registry import get as get_resort
from .config import scoring as scoring_cfg
from .http import cached
from .sources import mtnpowder, nws, onthesnow, openmeteo, snotel

log = logging.getLogger(__name__)

CONDITIONS_TTL = 30 * 60
FORECAST_TTL = 60 * 60
SNOTEL_TTL = 6 * 60 * 60
ERROR_TTL = 2 * 60  # results built while a source failed are retried soon


def _ttl(normal: int):
    return lambda v: ERROR_TTL if v.get("source_errors") else normal


async def _safe(name: str, coro, errors: dict):
    try:
        return await coro
    except Exception as e:  # noqa: BLE001 - record and carry on with other sources
        log.warning("source %s failed: %s", name, e)
        errors[name] = f"{type(e).__name__}: {e}"[:300]
        return None


async def conditions(resort_id: str) -> dict:
    r = await get_resort(resort_id)
    src = r["sources"]
    errors: dict[str, str] = {}

    async def fetch_all():
        tasks = {}
        if "mtnpowder" in src:
            tasks["mtnpowder"] = mtnpowder.fetch(src["mtnpowder"])
        if "onthesnow" in src:
            tasks["onthesnow"] = onthesnow.fetch(src["onthesnow"])
        if "snotel" in src:
            tasks["snotel"] = cached(f"snotel:{src['snotel']}", SNOTEL_TTL,
                                     lambda: snotel.fetch(src["snotel"]))
        results = await asyncio.gather(*(_safe(k, v, errors) for k, v in tasks.items()))
        res = dict(zip(tasks, results))
        reports = [res.get(k) for k in ("mtnpowder", "onthesnow")]  # trust order
        merged = cond_mod.merge(reports, res.get("snotel"))

        # Lift count missing (e.g. after hours): use today's last known value.
        if merged["lifts_open"] is None and merged["lifts_total"]:
            since = (datetime.now(timezone.utc) - timedelta(hours=18)).isoformat()
            prev = store.latest_with(resort_id, "lifts_open", since)
            if prev:
                merged["lifts_open"] = prev["lifts_open"]
                merged["lifts_open_pct"] = prev["lifts_open_pct"]
                merged["field_sources"]["lifts_open"] = "history"

        merged["source_errors"] = errors
        if merged["sources"]:
            store.save(resort_id, merged)
        return merged

    return await cached(f"conditions:{resort_id}", CONDITIONS_TTL, fetch_all, _ttl(CONDITIONS_TTL))


async def forecast(resort_id: str) -> dict:
    r = await get_resort(resort_id)
    ski_hours = tuple(scoring_cfg()["ski_hours"])
    errors: dict[str, str] = {}

    async def fetch_all():
        tasks = [_safe("open-meteo", openmeteo.fetch_bands(r["lat"], r["lon"], r["elevation_m"], r["timezone"]), errors)]
        if r["sources"].get("nws"):
            tasks.append(_safe("nws", nws.fetch(r["lat"], r["lon"], r["timezone"]), errors))
        results = await asyncio.gather(*tasks)
        om_by_band = results[0] or {}
        nws_data = results[1] if len(results) > 1 else None
        fc = fc_mod.build(r, om_by_band, nws_data, ski_hours)
        fc["elevation_m"] = r["elevation_m"]
        fc["nws_grid_elevation_m"] = nws_data.get("grid_elevation_m") if nws_data else None
        fc["source_errors"] = errors
        return fc

    return await cached(f"forecast:{resort_id}", FORECAST_TTL, fetch_all, _ttl(FORECAST_TTL))


async def score(resort_id: str) -> dict:
    cond, fc = await asyncio.gather(conditions(resort_id), forecast(resort_id))
    days = fc["days"]
    starts_tomorrow = fc.get("starts_tomorrow", False)
    model = snowmodel.simulate(cond.get("scoring_depth_cm"), fc["recent"], days,
                               first_day_is_today=not starts_tomorrow)
    # "Today" is the first forecast day, or the last recent day once ski hours are over.
    if starts_tomorrow and fc["recent"]:
        today, today_state, before = fc["recent"][-1], model["recent"][-1], model["recent"][:-1]
    else:
        today = days[0] if days else None
        today_state = model["days"][0] if model["days"] else None
        before = model["recent"]
    day_scores = scoring.forecast_scores(cond, days, model["days"], fc.get("local_date"))
    return {
        "local_date": fc.get("local_date"),
        "starts_tomorrow": starts_tomorrow,
        "today": scoring.today_score(cond, today, today_state, before),
        "recent": model["recent"],
        "days": day_scores,
        "week": scoring.week_score(day_scores),
        "confidence": cond["confidence"],
        "warnings": cond["warnings"],
    }
