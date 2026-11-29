"""Day-by-day snow surface model.

The model steps forward one day at a time. Each day starts from the previous
day's state (surface score and base depth), applies that day's weather, and
the result becomes the next day's starting point. It never looks more than
one day ahead.

State, for mid-mountain each morning-to-afternoon:
  surface   0-100 snow surface score (60 = packed/groomed, the neutral point)
  base_cm   projected base depth

Daily inputs (from app/forecast.py, mid band unless noted):
  new_snow_cm      snow from 4 pm the day before to 4 pm (mid/summit average)
  rain_mm          rain in the same window
  temp_max_c       that day's high
  temp_mean_c      mean temperature during ski hours
  overnight_min_c  low between 4 pm the day before and 9 am

All coefficients are in config/scoring.yaml under `snow_model`.
"""
from .config import scoring as cfg


def _m() -> dict:
    return cfg()["snow_model"]


def _mid(day: dict) -> dict:
    b = day.get("bands", {})
    return b.get("mid") or b.get("base") or b.get("summit") or {}


def day_new_snow(day: dict) -> float:
    """Snow for the day: average of mid and summit, blended 25% with NWS."""
    vals = [day["bands"][b]["new_snow_cm"] for b in ("mid", "summit") if b in day.get("bands", {})]
    if not vals:
        return 0.0
    om = sum(vals) / len(vals)
    nws = day.get("nws_new_snow_cm")
    return round(0.75 * om + 0.25 * nws, 1) if nws is not None else round(om, 1)


def _floored(q: float, penalty: float, floor: float) -> float:
    """Limit a penalty so it does not push the surface below `floor`. A surface
    already at or below the floor is not lowered further by the same event type,
    so repeated mild refreezes do not compound to zero."""
    return max(0.0, min(penalty, q - floor))


def surface_label(q: float, *, new_snow: float, rain: float, crust: float, slush: float,
                  no_refreeze: bool, softens: bool) -> str:
    if rain >= 2:
        return "Wet, rain-soaked"
    if new_snow >= 15:
        return "Powder"
    if new_snow >= 5:
        return "Fresh snow"
    if crust >= 10 and q < 55:
        return "Icy morning, softening later" if softens else "Firm / icy"
    if no_refreeze or slush >= 15:
        return "Slushy"
    if q >= 70:
        return "Soft packed powder"
    if q >= 50:
        return "Packed / groomed"
    return "Hard packed"


def step(prev: dict, day: dict, *, evolve_base: bool = True) -> dict:
    """Advance one day. `prev` holds surface, base_cm and high_c of the day before."""
    m = _m()
    mid = _mid(day)
    new_snow = day_new_snow(day)
    rain = mid.get("rain_mm") or 0.0
    high = mid.get("temp_max_c")
    low = mid.get("overnight_min_c")
    if low is None:
        low = mid.get("temp_min_c")
    mean = mid.get("temp_mean_c")
    prev_high = prev.get("high_c")

    adjustments: list[dict] = []

    def add(points: float, reason: str):
        points = round(points)
        if points:
            adjustments.append({"points": points, "reason": reason})
        return points

    q = prev["surface"]
    base_line = m["baseline"]

    # 1. Grooming and skier traffic pull the surface back toward packed.
    rate = m["decay_above_baseline"] if q > base_line else m["recover_below_baseline"]
    drift = (base_line - q) * rate
    if abs(drift) >= 1:
        q += add(drift, "Fresh snow gets tracked out" if drift < 0 else "Grooming smooths the surface")

    # 2. Melt the day before, then what happened overnight.
    crust = 0.0
    no_refreeze = False
    melted_yesterday = prev_high is not None and prev_high > m["warm_c"]
    if melted_yesterday and low is not None and low < m["refreeze_c"]:
        crust = min(m["refreeze_max_points"], m["refreeze_base_points"] + m["refreeze_points_per_deg"] * (prev_high - m["warm_c"]))
    elif melted_yesterday and low is not None and low >= 0:
        no_refreeze = True

    # 3. New snow covers the crust (fully at snow_covers_crust_cm) and adds points.
    cover = min(1.0, new_snow / m["snow_covers_crust_cm"]) if new_snow > 0 else 0.0
    if crust:
        crust *= 1 - cover
        crust = _floored(q, crust, m["refreeze_floor"])
        if crust >= 1:
            q += add(-crust, f"Refreeze overnight ({low:.0f}°C) after a {prev_high:.0f}°C day: firm or icy")
    if no_refreeze:
        q += add(-m["no_refreeze_points"], f"Stayed above freezing overnight ({low:.0f}°C): soft, no structure")
    if new_snow >= 0.5:
        q += add(min(m["fresh_snow_max_points"], m["fresh_snow_points_per_cm"] * new_snow),
                 f"New snow {new_snow:.1f} cm")

    # 4. Today's warmth and rain.
    slush = 0.0
    if high is not None and high > m["warm_c"]:
        slush = min(m["slush_max_points"], m["slush_points_per_deg"] * (high - m["warm_c"]))
        slush = _floored(q, slush, m["slush_floor"])
        if slush >= 1:
            q += add(-slush, f"Warms to {high:.0f}°C: snow softens and turns slushy")
    if rain >= 0.5:
        q += add(-min(m["rain_max_points"], m["rain_points_per_mm"] * rain), f"Rain {rain:.1f} mm")

    q = max(0.0, min(100.0, q))

    # Base depth: settled new snow minus melt.
    base = prev.get("base_cm")
    base_change = None
    if base is not None and evolve_base:
        melt = m["melt_cm_per_deg"] * max(0.0, mean or 0.0) + m["rain_melt_cm_per_mm"] * rain
        base_change = round(m["settle_factor"] * new_snow - melt, 1)
        base = max(0.0, base + base_change)

    return {
        "date": day["date"],
        "surface_score": round(q),
        "surface_change": round(q - prev["surface"]),
        "surface": surface_label(q, new_snow=new_snow, rain=rain, crust=crust, slush=slush,
                                 no_refreeze=no_refreeze, softens=bool(high is not None and high > m["warm_c"] + 1)),
        "adjustments": adjustments,
        "base_cm": round(base, 1) if base is not None else None,
        "base_change_cm": base_change,
        "new_snow_cm": new_snow,
        "rain_mm": round(rain, 1),
        "high_c": high,
        "overnight_low_c": low,
        "snows": new_snow >= m["snow_day_cm"],
        "melts": bool(high is not None and high > m["warm_c"]),
        "refreezes": crust > 0 or bool(melted_yesterday and low is not None and low < m["refreeze_c"]),
        # carried to the next step
        "_surface": q,
    }


def simulate(base_cm: float | None, recent: list[dict], days: list[dict],
             first_day_is_today: bool = True) -> dict:
    """Run the chain over the recent (past) days and then the forecast days,
    one day at a time. Returns {"recent": [...], "days": [...]}; the first
    forecast day is today."""
    m = _m()
    state = {"surface": float(m["start_surface"]), "base_cm": base_cm, "high_c": None}
    out = {"recent": [], "days": []}
    for d in recent:
        s = step(state, d, evolve_base=False)  # base is the reported value; only the surface evolves
        out["recent"].append(_public(s))
        state = {"surface": s["_surface"], "base_cm": base_cm, "high_c": s["high_c"]}
    for i, d in enumerate(days):
        # Today's base is the reported one; later days evolve from it.
        s = step(state, d, evolve_base=i > 0 or not first_day_is_today)
        out["days"].append(_public(s))
        state = {"surface": s["_surface"], "base_cm": s["base_cm"], "high_c": s["high_c"]}
    return out


def _public(s: dict) -> dict:
    return {k: v for k, v in s.items() if not k.startswith("_")}
