"""Turn hourly model output into daily ski metrics per elevation band.

Snow vs rain is decided per hour from the temperature at that band's
elevation:
  - at or below +0.5C all precipitation is snow, at or above +2.5C all rain,
    linear in between;
  - snow depth = water (mm) x snow-to-liquid ratio / 10, where the ratio
    depends on temperature (wet snow near 0C ~8:1, cold snow ~15:1).

"New snow" for a day is the snow that fell between the end of ski hours the
day before and the end of ski hours that day, which is what you ski on.
"""
from datetime import date, datetime, timedelta
from statistics import mean
from zoneinfo import ZoneInfo

BANDS = ("base", "mid", "summit")


def _interp(x: float, pts: list[tuple[float, float]]) -> float:
    if x <= pts[0][0]:
        return pts[0][1]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return pts[-1][1]


def snow_fraction(temp_c: float) -> float:
    return _interp(temp_c, [(0.5, 1.0), (2.5, 0.0)])


def snow_liquid_ratio(temp_c: float) -> float:
    return _interp(temp_c, [(-15, 15), (-10, 16), (-6, 13), (-3, 10), (0, 8)])


def _hour_index(times: list[str]) -> dict[datetime, int]:
    return {datetime.fromisoformat(t): i for i, t in enumerate(times)}


def _values(series: list, idx: list[int]) -> list[float]:
    return [series[i] for i in idx if i is not None and series[i] is not None]


def daily_metrics(times: list[str], s: dict, day: date, ski_hours: tuple[int, int]) -> dict | None:
    """Metrics for one model at one elevation for one calendar day."""
    hi = _hour_index(times)
    start_h, end_h = ski_hours
    day0 = datetime.combine(day, datetime.min.time())
    ski_idx = [hi.get(day0 + timedelta(hours=h)) for h in range(start_h, end_h)]
    day_idx = [hi.get(day0 + timedelta(hours=h)) for h in range(24)]
    win_start = day0 - timedelta(days=1) + timedelta(hours=end_h)
    win_idx = [hi.get(win_start + timedelta(hours=h)) for h in range(24)]

    night_idx = [hi.get(win_start + timedelta(hours=h)) for h in range(24 - end_h + start_h)]
    temps_ski = _values(s["temperature_2m"], ski_idx)
    temps_day = _values(s["temperature_2m"], day_idx)
    temps_night = _values(s["temperature_2m"], night_idx)
    if not temps_ski or not temps_day:
        return None

    snow_cm = rain_mm = precip_mm = 0.0
    n_win = 0
    for i in win_idx:
        if i is None:
            continue
        p, t = s["precipitation"][i], s["temperature_2m"][i]
        if p is None or t is None:
            continue
        n_win += 1
        frac = snow_fraction(t)
        precip_mm += p
        rain_mm += p * (1 - frac)
        snow_cm += p * frac * snow_liquid_ratio(t) / 10
    if n_win < 12:  # not enough hours in the window (edge of the model horizon)
        return None

    gusts = _values(s["wind_gusts_10m"], ski_idx)
    winds = _values(s["wind_speed_10m"], ski_idx)
    clouds = _values(s["cloud_cover"], ski_idx)
    fzl = _values(s["freezing_level_height"], ski_idx)
    return {
        "new_snow_cm": round(snow_cm, 1),
        "rain_mm": round(rain_mm, 1),
        "precip_mm": round(precip_mm, 1),
        "temp_mean_c": round(mean(temps_ski), 1),
        "temp_min_c": round(min(temps_day), 1),
        "temp_max_c": round(max(temps_day), 1),
        # low between the end of ski hours the day before and the start of ski hours
        "overnight_min_c": round(min(temps_night), 1) if temps_night else None,
        "wind_gust_max_kmh": round(max(gusts), 0) if gusts else None,
        "wind_max_kmh": round(max(winds), 0) if winds else None,
        "cloud_cover_pct": round(mean(clouds), 0) if clouds else None,
        "freezing_level_m": round(max(fzl), 0) if fzl else None,
    }


def consensus(per_model: dict[str, dict]) -> dict | None:
    rows = [m for m in per_model.values() if m]
    if not rows:
        return None
    out = {}
    for k in rows[0]:
        vals = [r[k] for r in rows if r.get(k) is not None]
        out[k] = round(mean(vals), 1) if vals else None
    snows = [r["new_snow_cm"] for r in rows]
    out["new_snow_range_cm"] = [round(min(snows), 1), round(max(snows), 1)]
    out["models"] = sorted(k for k, v in per_model.items() if v)
    return out


def nws_daily_snow(hourly: dict[str, float], day: date, ski_end_h: int) -> float | None:
    if not hourly:
        return None
    start = datetime.combine(day, datetime.min.time()) - timedelta(days=1) + timedelta(hours=ski_end_h)
    keys = [(start + timedelta(hours=h)).strftime("%Y-%m-%dT%H:00") for h in range(24)]
    present = [hourly[k] for k in keys if k in hourly]
    if len(present) < 12:
        return None
    return round(sum(present), 1)


def now_local(timezone: str) -> datetime:
    return datetime.now(ZoneInfo(timezone))


def today_local(timezone: str) -> date:
    return now_local(timezone).date()


def build(resort: dict, om_by_band: dict[str, dict], nws: dict | None,
          ski_hours: tuple[int, int], days: int = 7, past_days: int = 3,
          now: datetime | None = None) -> dict:
    """Returns {"recent": [...], "days": [7 days], "local_date", "starts_tomorrow"}.

    Before the end of ski hours the 7 days start today. After it (the ski day
    is over) they start tomorrow, and today joins `recent` so tonight's
    weather still feeds into tomorrow through the snow model.
    Each entry: {"date", "bands": {band: consensus metrics}, "nws_new_snow_cm"}.
    """
    now = now or now_local(resort["timezone"])
    today = now.date()
    start = 1 if now.hour >= ski_hours[1] else 0
    out = {"recent": [], "days": [], "local_date": today.isoformat(), "starts_tomorrow": start == 1}
    for offset in range(-past_days, start + days):
        d = today + timedelta(days=offset)
        bands = {}
        for band in BANDS:
            om = om_by_band.get(band)
            if not om:
                continue
            per_model = {m: daily_metrics(om["time"], s, d, ski_hours) for m, s in om["models"].items()}
            c = consensus(per_model)
            if c:
                bands[band] = c
        if not bands:
            continue
        entry = {"date": d.isoformat(), "bands": bands}
        if nws:
            entry["nws_new_snow_cm"] = nws_daily_snow(nws.get("hourly_snow_cm"), d, ski_hours[1])
        (out["recent"] if offset < start else out["days"]).append(entry)
    return out
