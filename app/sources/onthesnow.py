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
