"""Mtn Powder resort feed (official snow report used by Alterra resorts,
including Mammoth). JSON, metric and imperial values included."""
from ..http import client
from . import empty_conditions

FEED_URL = "https://www.mtnpowder.com/feed"


def _num(v):
    if v in (None, "--", ""):
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def parse(d: dict) -> dict:
    out = empty_conditions("mtnpowder")
    sr = d.get("SnowReport") or {}
    base = sr.get("BaseArea") or {}
    mid = sr.get("MidMountainArea") or {}
    summit = sr.get("SummitArea") or {}
    # New snow: take the highest station (usually the most snow).
    areas = [a for a in (summit, mid, base) if a]

    def snow(key):
        vals = [_num(a.get(key)) for a in areas]
        vals = [v for v in vals if v is not None]
        return max(vals) if vals else None

    status = (d.get("OperatingStatus") or "").lower()
    out.update(
        status="open" if status == "open" else ("closed" if status else None),
        reported_at=sr.get("LastUpdate") or d.get("LastUpdate"),
        base_depth_cm=_num(base.get("BaseCm")),
        mid_depth_cm=_num(mid.get("BaseCm")),
        summit_depth_cm=_num(summit.get("BaseCm")),
        new_snow_24h_cm=snow("Last24HoursCm"),
        new_snow_48h_cm=snow("Last48HoursCm"),
        new_snow_72h_cm=snow("Last72HoursCm"),
        runs_open=_num(sr.get("TotalOpenTrails")),
        runs_total=_num(sr.get("TotalTrails")),
        lifts_open=_num(sr.get("TotalOpenLifts")),
        lifts_total=_num(sr.get("TotalLifts")),
    )
    # Outside operating hours (before the lifts start or after they stop) the
    # feed says "Closed" and reports only the lifts running at that moment
    # (0, or 1 for an early gondola), while trail counts still describe the
    # day. Flag it so the reconciler takes the lift count from another source.
    if out["status"] == "closed" and (out["runs_open"] or 0) > 0:
        out["after_hours"] = True
        out["status"] = "open"
        out["lifts_open"] = None
    return out


async def fetch(resort_id: int) -> dict:
    r = await client().get(FEED_URL, params={"resortId": resort_id})
    r.raise_for_status()
    return parse(r.json())
