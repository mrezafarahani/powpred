"""Merge resort conditions from several sources into one record."""
from datetime import datetime, timezone

from .sources import CONDITION_FIELDS

DISAGREE_FIELDS = {"base_depth_cm": 0.30, "runs_open": 0.30, "lifts_open": 0.30}


def _age_hours(reported_at: str | None) -> float | None:
    if not reported_at:
        return None
    try:
        s = reported_at
        if len(s) == 10:  # date only
            s += "T12:00:00+00:00"
        elif len(s) > 5 and s[-5] in "+-" and s[-3] != ":":
            s = s[:-2] + ":" + s[-2:]  # -0800 -> -08:00
        t = datetime.fromisoformat(s)
        if t.tzinfo is None:
            t = t.replace(tzinfo=timezone.utc)
        return (datetime.now(timezone.utc) - t).total_seconds() / 3600
    except ValueError:
        return None


def merge(reports: list[dict], snotel: dict | None = None) -> dict:
    """`reports` is ordered by trust (official feed first). For each field the
    first non-null value wins; `field_sources` records where each came from."""
    reports = [r for r in reports if r]
    out = {k: None for k in CONDITION_FIELDS if k != "after_hours"}
    field_sources = {}
    for k in out:
        for r in reports:
            if r.get(k) is not None:
                v = r[k]
                out[k] = round(v, 1) if isinstance(v, float) else v
                field_sources[k] = r["source"]
                break

    warnings = []
    if any(r.get("after_hours") for r in reports):
        warnings.append("Official feed is after hours; lift count taken from another source.")

    for k, tol in DISAGREE_FIELDS.items():
        vals = [(r["source"], r[k]) for r in reports if r.get(k) is not None]
        if len(vals) >= 2:
            lo, hi = min(v for _, v in vals), max(v for _, v in vals)
            if hi > 0 and (hi - lo) / hi > tol:
                warnings.append(f"Sources disagree on {k}: " + ", ".join(f"{s}={v}" for s, v in vals))

    confidence = 1.0
    if len(reports) < 2:
        confidence -= 0.2
    confidence -= 0.15 * sum(1 for w in warnings if w.startswith("Sources disagree"))
    age = _age_hours(out.get("reported_at"))
    if age is not None and age > 36:
        confidence -= 0.3
        warnings.append(f"Snow report is {age:.0f} hours old.")
    # Depth used for scoring: base, else mid, else summit, else SNOTEL.
    depth_src = next((k for k in ("base_depth_cm", "mid_depth_cm", "summit_depth_cm") if out[k] is not None), None)
    if depth_src:
        out["scoring_depth_cm"] = out[depth_src]
        out["scoring_depth_from"] = depth_src.removesuffix("_cm")
    elif snotel and snotel.get("snow_depth_cm") is not None:
        out["scoring_depth_cm"] = snotel["snow_depth_cm"]
        out["scoring_depth_from"] = "snotel"
    else:
        out["scoring_depth_cm"] = None
        out["scoring_depth_from"] = None
    if depth_src != "base_depth_cm":
        confidence -= 0.1 if out["scoring_depth_cm"] is not None else 0.3
        if out["scoring_depth_cm"] is not None:
            names = {"mid_depth": "mid-mountain", "summit_depth": "summit", "snotel": "nearby SNOTEL station"}
            warnings.append(f"No base depth reported; using {names[out['scoring_depth_from']]} depth.")

    def pct(a, b):
        return round(100 * a / b, 1) if a is not None and b else None

    out["runs_open_pct"] = pct(out["runs_open"], out["runs_total"])
    out["lifts_open_pct"] = pct(out["lifts_open"], out["lifts_total"])
    out["field_sources"] = field_sources
    out["sources"] = [r["source"] for r in reports]
    out["natural_snow"] = snotel  # SNOTEL measured depth near the resort, for reference
    out["confidence"] = round(max(0.0, confidence), 2)
    out["warnings"] = warnings
    return out
