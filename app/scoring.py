"""Scoring. Every weight and threshold comes from config/scoring.yaml."""
from datetime import date

from . import snowmodel
from .config import scoring as cfg


def curve(x: float | None, name: str) -> float | None:
    if x is None:
        return None
    pts = cfg()["curves"][name]
    if x <= pts[0][0]:
        return float(pts[0][1])
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return float(pts[-1][1])


def label(score: float | None) -> str:
    if score is None:
        return "Closed"
    for lower, name in cfg()["labels"]:
        if score >= lower:
            return name
    return cfg()["labels"][-1][1]


def weighted(components: dict[str, float | None], weights: dict[str, float]) -> float | None:
    """Weighted average over the components that have data."""
    num = den = 0.0
    for k, w in weights.items():
        v = components.get(k)
        if v is not None:
            num += v * w
            den += w
    return num / den if den else None


def _band(day: dict, *names: str) -> dict:
    for n in names:
        if n in day["bands"]:
            return day["bands"][n]
    return {}


def _terrain_pct(cond: dict) -> float | None:
    runs, lifts = cond.get("runs_open_pct"), cond.get("lifts_open_pct")
    if runs is not None and lifts is not None:
        return 0.6 * runs + 0.4 * lifts
    return runs if runs is not None else lifts


def is_closed(cond: dict, day: date) -> bool:
    open_d, close_d = cond.get("season_open_date"), cond.get("season_close_date")
    if open_d and day < date.fromisoformat(open_d[:10]):
        return True
    if close_d and day > date.fromisoformat(close_d[:10]):
        return True
    # Reported closed with no opening date in the future: treat as closed.
    if cond.get("status") == "closed" and not (open_d and day >= date.fromisoformat(open_d[:10])):
        return True
    return False


def forecast_new_snow(day: dict) -> float | None:
    """Model consensus (avg of mid and summit), blended with the NWS forecast."""
    if not any(b in day.get("bands", {}) for b in ("mid", "summit")):
        return None
    return snowmodel.day_new_snow(day)


def weather_components(day: dict) -> dict:
    mid = _band(day, "mid", "base")
    base = _band(day, "base", "mid")
    summit = _band(day, "summit", "mid")
    rain = None
    if mid.get("rain_mm") is not None:
        rain = 0.7 * mid["rain_mm"] + 0.3 * (base.get("rain_mm") or 0)
    return {
        "temperature": curve(mid.get("temp_mean_c"), "temperature_c"),
        "rain": curve(rain, "rain_mm"),
        "wind": curve(summit.get("wind_gust_max_kmh"), "wind_gust_kmh"),
        "visibility": curve(mid.get("cloud_cover_pct"), "cloud_cover_pct"),
    }


def apply_caps(score: float, day: dict, base_depth_cm: float | None) -> tuple[float, list[str]]:
    c = cfg()["caps"]
    reasons = []
    mid_rain = _band(day, "mid", "base").get("rain_mm")
    gust = _band(day, "summit", "mid").get("wind_gust_max_kmh")
    if mid_rain is not None and mid_rain > c["heavy_rain_mm"]:
        score = min(score, c["heavy_rain_cap"])
        reasons.append(f"Rain at mid-mountain ({mid_rain} mm)")
    if base_depth_cm is not None and base_depth_cm < c["thin_base_cm"]:
        score = min(score, c["thin_base_cap"])
        reasons.append(f"Thin base ({base_depth_cm} cm)")
    if gust is not None and gust > c["high_wind_gust_kmh"]:
        score = min(score, c["high_wind_cap"])
        reasons.append(f"High wind, possible lift holds (gusts {gust} km/h)")
    return score, reasons


def day_score(day: dict, cond: dict, state: dict) -> dict:
    """Score one day. `state` is that day's step of the snow model
    (app/snowmodel.py): carried surface score, projected base, and why it changed."""
    d = date.fromisoformat(day["date"])
    snow_info = {k: state.get(k) for k in (
        "surface", "surface_score", "surface_change", "adjustments", "base_cm", "base_change_cm",
        "new_snow_cm", "rain_mm", "high_c", "overnight_low_c", "snows", "melts", "refreezes")}
    if is_closed(cond, d):
        return {"date": day["date"], "score": None, "label": "Closed", **snow_info,
                "components": {}, "caps": []}

    base = state.get("base_cm")
    depth_s = curve(base, "base_depth_cm")
    terrain = _terrain_pct(cond)
    snowpack = weighted({"d": depth_s, "t": terrain}, {"d": 0.5, "t": 0.5})

    comps = {"surface": state.get("surface_score"), "snowpack": snowpack, **weather_components(day)}
    raw = weighted(comps, cfg()["day"]["weights"])
    if raw is None:
        return {"date": day["date"], "score": None, "label": "No data", **snow_info,
                "components": comps, "caps": []}
    score, caps = apply_caps(raw, day, base)
    score = round(score)
    return {
        "date": day["date"],
        "score": score,
        "label": label(score),
        "skiable": score >= 50,
        **snow_info,
        "components": {k: round(v) for k, v in comps.items() if v is not None and k in cfg()["day"]["weights"]},
        "caps": caps,
    }


def today_score(cond: dict, today: dict | None, today_state: dict | None, recent_states: list[dict]) -> dict:
    d = date.fromisoformat(today["date"]) if today else date.today()
    if is_closed(cond, d):
        return {"score": None, "label": "Closed", "components": {}, "notes": [], "caps": []}

    f24 = cond.get("new_snow_24h_cm")
    f72 = cond.get("new_snow_72h_cm")
    fresh = None
    if f72 is not None or f24 is not None:
        fresh = (f72 or 0) + (f24 or 0)  # 24h counted twice
    weather = weighted(weather_components(today), cfg()["day"]["weights"]) if today else None

    # Notes: what the snow model saw over the last days and today.
    notes = []
    for st in recent_states[-1:] + ([today_state] if today_state else []):
        for a in st.get("adjustments", []):
            if a["points"] <= -10:
                notes.append(f"{st['date']}: {a['reason']}")

    comps = {
        "base_depth": curve(cond.get("scoring_depth_cm"), "base_depth_cm"),
        "runs_open": cond.get("runs_open_pct"),
        "lifts_open": cond.get("lifts_open_pct"),
        "fresh_snow": curve(fresh, "fresh_snow_cm"),
        "snow_quality": today_state.get("surface_score") if today_state else None,
        "weather": weather,
    }
    raw = weighted(comps, cfg()["today"]["weights"])
    if raw is None:
        return {"score": None, "label": "No data", "components": comps, "notes": notes, "caps": []}
    caps = []
    if today:
        raw, caps = apply_caps(raw, today, cond.get("scoring_depth_cm"))
    score = round(raw)
    return {
        "score": score,
        "label": label(score),
        "skiable": score >= 50,
        "surface": today_state.get("surface") if today_state else None,
        "components": {k: round(v) if v is not None else None for k, v in comps.items()},
        "notes": notes,
        "caps": caps,
    }


def forecast_scores(cond: dict, days: list[dict], states: list[dict]) -> list[dict]:
    """Score each day from its snow-model state, and record the change from
    the day before."""
    out, prev = [], None
    for day, st in zip(days, states):
        ds = day_score(day, cond, st)
        ds["score_change"] = (ds["score"] - prev) if ds["score"] is not None and prev is not None else None
        prev = ds["score"] if ds["score"] is not None else prev
        out.append(ds)
    return out


def week_score(day_scores: list[dict]) -> dict:
    w = cfg()["week"]
    vals = [d["score"] for d in day_scores if d.get("score") is not None]
    if not vals:
        return {"score": None, "label": "Closed", "best_day": None, "good_days": 0}
    best = max(vals)
    avg = sum(vals) / len(vals)
    good = sum(1 for v in vals if v >= w["good_day_threshold"])
    score = (w["best_day_weight"] * best + w["average_weight"] * avg
             + w["good_days_weight"] * 100 * good / len(day_scores))
    best_day = next(d["date"] for d in day_scores if d.get("score") == best)
    return {"score": round(score), "label": label(score), "best_day": best_day,
            "best_day_score": best, "average": round(avg), "good_days": good,
            "open_days": len(vals)}
