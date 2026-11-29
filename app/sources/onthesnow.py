"""OnTheSnow snow report (scraped).

The page is a Next.js app. The snow report is in the React Server Components
payload (self.__next_f.push chunks). The resort object holds references such
as "lifts": "$29" that point to rows like `29:{"open":7,"total":41}`.
The schema.org JSON-LD block is used as a fallback.
"""
import json
import re

from ..http import client
from . import empty_conditions

BASE_URL = "https://www.onthesnow.com"

_PUSH_RE = re.compile(r'self\.__next_f\.push\(\[1,"(.*?)"\]\)</script>', re.S)
_LDJSON_RE = re.compile(r'<script type="application/ld\+json">(.*?)</script>', re.S)


def _rsc_payload(html: str) -> str:
    return "".join(json.loads(f'"{c}"') for c in _PUSH_RE.findall(html))


def _rsc_row(payload: str, ref: str):
    """Resolve a "$xx" reference to the JSON row it points to."""
    if not isinstance(ref, str) or not ref.startswith("$"):
        return ref
    m = re.search(r"(?m)^" + re.escape(ref[1:]) + r":(.*)$", payload)
    if not m:
        return None
    try:
        return json.loads(m.group(1))
    except json.JSONDecodeError:
        return None


def _resort_object(payload: str) -> dict | None:
    # The resort report object is the one with snow/lifts/runs/status refs.
    for m in re.finditer(r'\{[^{}]*"snow":"\$\w+","lifts":"\$\w+","runs":"\$\w+","status":"\$\w+"[^{}]*\}', payload):
        try:
            return json.loads(m.group(0))
        except json.JSONDecodeError:
            continue
    return None


def parse(html: str) -> dict:
    out = empty_conditions("onthesnow")
    payload = _rsc_payload(html)
    obj = _resort_object(payload) if payload else None
    if obj:
        snow = _rsc_row(payload, obj.get("snow")) or {}
        lifts = _rsc_row(payload, obj.get("lifts")) or {}
        runs = _rsc_row(payload, obj.get("runs")) or {}
        status = _rsc_row(payload, obj.get("status")) or {}
        out.update(
            base_depth_cm=snow.get("base"),
            mid_depth_cm=snow.get("middle"),
            summit_depth_cm=snow.get("summit"),
            new_snow_24h_cm=snow.get("last24"),
            new_snow_48h_cm=snow.get("last48"),
            new_snow_72h_cm=snow.get("last72"),
            lifts_open=lifts.get("open"),
            lifts_total=lifts.get("total"),
            runs_open=runs.get("open"),
            runs_total=runs.get("total"),
            season_open_date=status.get("openingDate"),
            season_close_date=status.get("closingDate"),
            reported_at=obj.get("updatedAt"),
        )
        flag = status.get("openFlag")
        if flag is not None:
            out["status"] = "open" if flag == 1 else "closed"
        return out

    # Fallback: schema.org SkiResort JSON-LD (no totals, depth in inches).
    for block in _LDJSON_RE.findall(html):
        try:
            ld = json.loads(block)
        except json.JSONDecodeError:
            continue
        if ld.get("@type") != "SkiResort":
            continue
        props = {p.get("name"): p for p in ld.get("additionalProperty", [])}

        def val(name):
            return (props.get(name) or {}).get("value")

        depth = val("Base snow depth")
        if depth is not None:
            unit = props["Base snow depth"].get("unitText", "inches")
            out["base_depth_cm"] = round(depth * 2.54, 1) if unit == "inches" else depth
        out.update(
            runs_open=val("Open trails"),
            lifts_open=val("Open lifts"),
            season_open_date=val("Projected season opening date"),
            season_close_date=val("Projected season closing date"),
            reported_at=val("Last snow report update"),
        )
        status = val("Resort status")
        if status:
            out["status"] = "open" if str(status).lower() == "open" else "closed"
    return out


async def fetch(path: str) -> dict:
    r = await client().get(f"{BASE_URL}/{path}/skireport")
    r.raise_for_status()
    return parse(r.text)


# ---------------------------------------------------------------------------
# Resort metadata, used when a resort is added from the catalog.

_ROW_RE = re.compile(r"(?m)^([0-9a-f]+):(\{.*\})$")


def _rows(payload: str) -> dict[str, dict]:
    rows = {}
    for key, body in _ROW_RE.findall(payload):
        try:
            rows[key] = json.loads(body)
        except json.JSONDecodeError:
            continue
    return rows


def parse_metadata(html: str, slug: str) -> dict:
    """Name, coordinates, elevations and region of the resort on this page.
    Raises ValueError when the page does not contain them."""
    payload = _rsc_payload(html)
    rows = _rows(payload)

    def deref(v):
        if isinstance(v, str) and v.startswith("$"):
            return rows.get(v[1:])
        return v

    resort = next((r for r in rows.values()
                   if r.get("slug") == slug and r.get("latitude") is not None and r.get("longitude") is not None), None)
    if not resort:
        raise ValueError("resort details not found on page")
    region = deref(resort.get("region")) or {}

    # Elevations: "weatherInfo" has base/mid/summit in metres; "elevation" has base/summit.
    weather = next((r for r in rows.values() if {"base", "mid", "summit", "weatherItems"} <= r.keys()), None)
    elev = next((r for r in rows.values() if {"base", "summit", "verticalDrop"} <= r.keys()), None)
    base = (weather or {}).get("base") or (elev or {}).get("base")
    summit = (weather or {}).get("summit") or (elev or {}).get("summit")
    mid = (weather or {}).get("mid")
    if not base or not summit:
        raise ValueError("elevations not found on page")
    base, summit = round(float(base)), round(float(summit))
    mid = round(float(mid)) if mid else round((base + summit) / 2)

    return {
        "name": resort.get("title") or slug.replace("-", " ").title(),
        "lat": round(float(resort["latitude"]), 4),
        "lon": round(float(resort["longitude"]), 4),
        "elevation_m": {"base": base, "mid": mid, "summit": summit},
        "state": region.get("state") or region.get("title") or "",
        "country_code": region.get("country_code") or "",
    }


async def lookup(path: str) -> dict:
    r = await client().get(f"{BASE_URL}/{path}/skireport")
    r.raise_for_status()
    return parse_metadata(r.text, path.split("/")[-1])


# ---------------------------------------------------------------------------
# Webcams. OnTheSnow republishes each resort's cameras as hourly snapshots.

_CAM_START = '{"uuid":"'


def parse_webcams(html: str) -> list[dict]:
    """Webcams from a resort's /webcams page, one entry per camera."""
    payload = _rsc_payload(html)
    decoder = json.JSONDecoder()
    cams: dict[str, dict] = {}
    i = payload.find(_CAM_START)
    while i != -1:
        try:
            obj, _ = decoder.raw_decode(payload, i)
        except json.JSONDecodeError:
            obj = None
        # Articles share the shape; only cameras carry a webcamType and a snapshot time.
        if (isinstance(obj, dict) and "webcamType" in obj and obj.get("date") and obj.get("thumbnail")
                and obj.get("image") and obj.get("uuid") not in cams):
            video = obj.get("videoStream")
            cams[obj["uuid"]] = {
                "id": obj["uuid"],
                "title": (obj.get("title") or "Webcam").strip(),
                "taken_at": obj.get("date"),
                "image": obj["image"],
                "thumbnail": obj["thumbnail"],
                "featured": bool(obj.get("isFeatured")),
                "video": video if isinstance(video, str) and video.startswith("https://") else None,
                "sort": obj.get("sort") if isinstance(obj.get("sort"), int) else 999,
            }
        i = payload.find(_CAM_START, i + 1)
    return sorted(cams.values(), key=lambda c: (not c["featured"], c["sort"]))


async def webcams(path: str) -> list[dict]:
    r = await client().get(f"{BASE_URL}/{path}/webcams")
    r.raise_for_status()
    return parse_webcams(r.text)
