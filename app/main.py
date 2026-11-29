import asyncio
from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
from typing import Literal

import hmac
import os

from fastapi import Depends, FastAPI, Header, HTTPException, Query

from . import service, store
from pydantic import BaseModel

from . import registry
from .config import passes as passes_config
from .config import passes_for
from .registry import RegistryError
from .http import cached, close
from .sources import onthesnow
from .units import convert

Units = Literal["metric", "imperial", "both"]

DAY_SUMMARY = ("date", "score", "label", "score_change", "new_snow_cm", "base_cm", "surface",
               "surface_score", "high_c", "overnight_low_c", "snows", "melts", "refreezes",
               "runs_open_pct", "lifts_open_pct", "caps", "notes")


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    await close()


class VercelHeadersMiddleware:
    """Registers each request's headers with the Vercel SDK, so Vercel Blob
    can authenticate with the request's OIDC token (x-vercel-oidc-token)."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        from vercel.headers import HeadersContext, headers_from_asgi_scope

        with HeadersContext(headers_from_asgi_scope(scope)).use():
            await self.app(scope, receive, send)


app = FastAPI(
    title="Ski Conditions API",
    description="Current resort conditions, 7-day mountain forecasts at base/mid/summit, and ski scores.",
    version="0.1.0",
    lifespan=lifespan,
)
app.add_middleware(VercelHeadersMiddleware)


async def _resort_or_404(resort_id: str) -> dict:
    r = await registry.get(resort_id)
    if not r:
        raise HTTPException(404, f"Unknown resort '{resort_id}'. See GET /resorts.")
    return r


def _summary(r: dict) -> dict:
    return {**{k: r[k] for k in ("id", "name", "state", "lat", "lon", "timezone", "elevation_m")},
            "custom": bool(r.get("custom")), "added_by": r.get("added_by"), "onthesnow": r.get("sources", {}).get("onthesnow"),
            "passes": passes_for(r.get("sources", {}).get("onthesnow"))}


@app.get("/")
async def root():
    return {
        "name": "Ski Conditions API",
        "docs": "/docs",
        "endpoints": ["/resorts", "/resorts/{id}/conditions", "/resorts/{id}/forecast",
                      "/resorts/{id}/score", "/resorts/{id}/history", "/compare"],
        "resorts": list(await registry.all_resorts()),
    }


@app.get("/resorts")
async def list_resorts(units: Units = "both"):
    return convert([_summary(r) for r in (await registry.all_resorts()).values()], units)


@app.get("/resorts/{resort_id}/conditions")
async def get_conditions(resort_id: str, units: Units = "both"):
    r = await _resort_or_404(resort_id)
    return convert({"resort": _summary(r), "conditions": await service.conditions(resort_id)}, units)


@app.get("/resorts/{resort_id}/forecast")
async def get_forecast(resort_id: str, days: int = Query(7, ge=1, le=7), units: Units = "both"):
    r = await _resort_or_404(resort_id)
    fc = await service.forecast(resort_id)
    fc = {**fc, "days": fc["days"][:days]}
    return convert({"resort": _summary(r), "forecast": fc}, units)


@app.get("/resorts/{resort_id}/score")
async def get_score(resort_id: str, units: Units = "both"):
    r = await _resort_or_404(resort_id)
    return convert({"resort": _summary(r), **await service.score(resort_id)}, units)


@app.get("/resorts/{resort_id}/history")
async def get_history(resort_id: str, limit: int = Query(50, ge=1, le=1000), units: Units = "both"):
    await _resort_or_404(resort_id)
    return convert(store.history(resort_id, limit), units)


@app.get("/compare")
async def compare(
    ids: str | None = Query(None, description="Comma-separated resort ids; default all"),
    on: date | None = Query(None, description="Rank by the score for this date instead of the week"),
    units: Units = "both",
):
    resorts = await registry.all_resorts()
    # Unknown ids are skipped, so a stale id in someone's saved list doesn't break their page.
    resort_ids = [i for i in dict.fromkeys(x.strip() for x in ids.split(","))] if ids else list(resorts)
    resort_ids = [rid for rid in resort_ids if rid in resorts]
    scores = await asyncio.gather(*(service.score(rid) for rid in resort_ids))
    conds = await asyncio.gather(*(service.conditions(rid) for rid in resort_ids))
    cond_terrain = {rid: (c.get("runs_open_pct"), c.get("lifts_open_pct"), c.get("season_open_date"))
                    for rid, c in zip(resort_ids, conds)}
    rows = []
    for rid, s in zip(resort_ids, scores):
        row = {
            "resort_id": rid,
            "name": resorts[rid]["name"],
            "state": resorts[rid]["state"],
            "custom": bool(resorts[rid].get("custom")),
            "passes": passes_for(resorts[rid].get("sources", {}).get("onthesnow")),
            "local_date": s.get("local_date"),
            "starts_tomorrow": s.get("starts_tomorrow"),
            "today": {k: s["today"].get(k) for k in ("score", "label", "surface")},
            "week": s["week"],
            "base_cm": s["days"][0].get("base_cm") if s["days"] else None,
            "runs_open_pct": cond_terrain[rid][0],
            "lifts_open_pct": cond_terrain[rid][1],
            "season_open_date": cond_terrain[rid][2],
            "days": [{k: d.get(k) for k in DAY_SUMMARY} for d in s["days"]],
            "confidence": s["confidence"],
        }
        if on:
            day = next((d for d in s["days"] if d["date"] == on.isoformat()), None)
            row["on"] = {k: day.get(k) for k in DAY_SUMMARY} if day else None
        rows.append(row)

    def key(row):
        v = (row.get("on") or {}).get("score") if on else row["week"]["score"]
        return -1 if v is None else v

    rows.sort(key=key, reverse=True)
    for i, row in enumerate(rows, 1):
        row["rank"] = i
    return convert({"ranked_by": f"day {on}" if on else "week", "pass_season": passes_config()["season"],
                    "resorts": rows}, units)


@app.get("/resorts/{resort_id}/webcams")
async def resort_webcams(resort_id: str):
    """Latest webcam snapshots (via OnTheSnow). `stale` cameras haven't sent a photo in 24 hours."""
    r = await _resort_or_404(resort_id)
    path = r.get("sources", {}).get("onthesnow")
    if not path:
        return {"source": None, "source_url": None, "webcams": []}
    try:
        cams = await cached(f"webcams:{path}", 900, lambda: onthesnow.webcams(path))
    except Exception as e:  # noqa: BLE001 - cameras are optional
        raise HTTPException(502, f"Webcams unavailable: {e}") from None
    now = datetime.now(timezone.utc)
    out = []
    for c in cams:
        try:
            age_h = (now - datetime.fromisoformat(c["taken_at"])).total_seconds() / 3600
        except (TypeError, ValueError):
            age_h = None
        out.append({**c, "age_hours": None if age_h is None else round(age_h, 2),
                    "stale": age_h is None or age_h > 24})
    return {"source": "OnTheSnow", "source_url": f"{onthesnow.BASE_URL}/{path}/webcams", "webcams": out}


# --- catalog: search and add resorts --------------------------------------

class AddResort(BaseModel):
    path: str  # OnTheSnow path from /catalog/search, e.g. "wyoming/jackson-hole"


@app.get("/catalog/search")
async def catalog_search(q: str = Query(..., min_length=2, max_length=60), limit: int = Query(10, ge=1, le=25)):
    """North American resorts that can be added. `tracked_id` is set for ones already tracked."""
    return {"results": await registry.search(q, limit), "max_added": registry.MAX_ADDED}


def require_write_key(x_powpred_write_key: str | None = Header(default=None)) -> None:
    """Adding and removing resorts is only allowed for the web app, which signs users in first.

    The web app sends POWPRED_WRITE_KEY. Without the key set, writes are allowed locally only.
    """
    expected = os.environ.get("POWPRED_WRITE_KEY")
    if not expected:
        if os.environ.get("VERCEL"):
            raise HTTPException(503, "Adding and removing resorts is turned off: POWPRED_WRITE_KEY is not set.")
        return
    if not x_powpred_write_key or not hmac.compare_digest(x_powpred_write_key, expected):
        raise HTTPException(401, "Sign in on the PowPred site to add or remove resorts.")


@app.post("/resorts", status_code=201, dependencies=[Depends(require_write_key)])
async def add_resort(body: AddResort, x_powpred_user: str | None = Header(default=None, max_length=100)):
    try:
        r = await registry.add(body.path, added_by=x_powpred_user)
    except RegistryError as e:
        raise HTTPException(e.status, str(e)) from None
    return _summary(r)


@app.delete("/resorts/{resort_id}", status_code=204, dependencies=[Depends(require_write_key)])
async def remove_resort(
    resort_id: str,
    x_powpred_user: str | None = Header(default=None, max_length=100),
    x_powpred_admin: str | None = Header(default=None),
):
    # The web app sends who is signed in and whether they are an admin; the write key
    # proves the headers come from the web app. Without a user header (local use), allow.
    admin = x_powpred_user is None or x_powpred_admin == "1"
    try:
        await registry.remove(resort_id, user=x_powpred_user, admin=admin)
    except RegistryError as e:
        raise HTTPException(e.status, str(e)) from None
