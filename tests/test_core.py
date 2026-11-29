import json
from datetime import date, timedelta
from pathlib import Path

from app import conditions, forecast, scoring
from app.sources import mtnpowder, onthesnow
from app.units import convert

FIX = Path(__file__).parent / "fixtures"


# --- source parsers (real responses captured 2026-11-28) ---

def test_onthesnow_parser_reads_rsc_payload():
    c = onthesnow.parse((FIX / "onthesnow_park_city.html").read_text())
    assert c["base_depth_cm"] == 50.8
    assert (c["lifts_open"], c["lifts_total"]) == (7, 41)
    assert (c["runs_open"], c["runs_total"]) == (6, 349)
    assert c["status"] == "open"
    assert c["season_open_date"] == "2026-11-27"


def test_onthesnow_falls_back_to_jsonld():
    html = (FIX / "onthesnow_park_city.html").read_text()
    html = html.replace("self.__next_f.push", "nothing")  # remove the RSC payload
    c = onthesnow.parse(html)
    assert c["base_depth_cm"] == 50.8  # 20 in
    assert c["lifts_open"] == 7 and c["lifts_total"] is None


def test_mtnpowder_after_hours_drops_zero_lift_count():
    c = mtnpowder.parse(json.loads((FIX / "mtnpowder_mammoth.json").read_text()))
    assert c["base_depth_cm"] == 84 and c["summit_depth_cm"] == 107
    assert (c["runs_open"], c["runs_total"]) == (129, 181)
    assert c["after_hours"] is True
    assert c["lifts_open"] is None and c["lifts_total"] == 25
    assert c["status"] == "open"


# --- merge ---

def test_merge_prefers_official_and_fills_gaps():
    official = {"source": "mtnpowder", "base_depth_cm": 84.0, "lifts_open": None, "lifts_total": 25,
                "runs_open": 129, "runs_total": 181, "after_hours": True}
    ots = {"source": "onthesnow", "base_depth_cm": 80.0, "lifts_open": 19, "lifts_total": 25,
           "runs_open": 129, "runs_total": 181}
    m = conditions.merge([official, ots])
    assert m["base_depth_cm"] == 84.0 and m["field_sources"]["base_depth_cm"] == "mtnpowder"
    assert m["lifts_open"] == 19 and m["field_sources"]["lifts_open"] == "onthesnow"
    assert m["lifts_open_pct"] == 76.0
    assert m["confidence"] == 1.0


def test_merge_flags_disagreement_and_depth_fallback():
    a = {"source": "a", "base_depth_cm": None, "mid_depth_cm": 60.0, "runs_open": 10, "runs_total": 100}
    b = {"source": "b", "runs_open": 40, "runs_total": 100}
    m = conditions.merge([a, b])
    assert m["scoring_depth_cm"] == 60.0 and m["scoring_depth_from"] == "mid_depth"
    assert any("disagree on runs_open" in w for w in m["warnings"])
    assert m["confidence"] < 1.0


# --- forecast physics ---

def test_snow_fraction_and_ratio():
    assert forecast.snow_fraction(-5) == 1.0
    assert forecast.snow_fraction(3) == 0.0
    assert 0 < forecast.snow_fraction(1.5) < 1
    assert forecast.snow_liquid_ratio(-10) > forecast.snow_liquid_ratio(0)


def _model(times, temp, precip, gust=20.0, cloud=50.0):
    n = len(times)
    return {"temperature_2m": [temp] * n, "precipitation": [precip] * n,
            "freezing_level_height": [1500.0] * n, "wind_speed_10m": [10.0] * n,
            "wind_gusts_10m": [gust] * n, "cloud_cover": [cloud] * n}


def _times(start: date, days: int):
    from datetime import datetime
    t0 = datetime.combine(start, datetime.min.time())
    return [(t0 + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M") for h in range(24 * days)]


def test_daily_metrics_cold_is_snow_warm_is_rain():
    d0 = date(2026, 12, 1)
    times = _times(d0, 3)
    cold = forecast.daily_metrics(times, _model(times, -6.0, 1.0), d0 + timedelta(days=1), (9, 16))
    warm = forecast.daily_metrics(times, _model(times, 5.0, 1.0), d0 + timedelta(days=1), (9, 16))
    assert cold["rain_mm"] == 0 and cold["new_snow_cm"] == round(24 * 1.0 * 13 / 10, 1)
    assert warm["new_snow_cm"] == 0 and warm["rain_mm"] == 24


# --- scoring ---

def _day(d, snow=0.0, rain=0.0, temp=-6.0, gust=20.0, cloud=30.0):
    band = {"new_snow_cm": snow, "rain_mm": rain, "temp_mean_c": temp, "temp_min_c": temp - 3,
            "temp_max_c": temp + 3, "wind_gust_max_kmh": gust, "cloud_cover_pct": cloud}
    return {"date": d.isoformat(), "bands": {"base": band, "mid": band, "summit": band}}


COND = {"status": "open", "season_open_date": "2026-11-01", "scoring_depth_cm": 120,
        "runs_open_pct": 90, "lifts_open_pct": 90}


def test_powder_day_beats_rain_day():
    d = date(2026, 12, 5)
    powder = scoring.day_score(_day(d, snow=30), COND, 30)
    rain = scoring.day_score(_day(d, rain=12, temp=4), COND, 0)
    assert powder["score"] >= 85 and powder["label"] == "Excellent"
    assert rain["score"] <= 40 and rain["caps"]
    assert rain["skiable"] is False


def test_wind_cap_and_closed_days():
    d = date(2026, 12, 5)
    windy = scoring.day_score(_day(d, snow=30, gust=95), COND, 30)
    assert windy["score"] <= 35
    pre = scoring.day_score(_day(date(2026, 10, 20)), COND, 0)
    assert pre["label"] == "Closed" and pre["score"] is None


def test_freeze_thaw_penalty():
    d = date(2026, 12, 5)
    recent = [_day(d - timedelta(days=2), temp=3), _day(d - timedelta(days=1), temp=-8)]
    q, notes = scoring.snow_quality(recent, _day(d, temp=-8))
    assert q < 100 and any("Freeze-thaw" in n for n in notes)


def test_week_score():
    days = [{"date": f"2026-12-0{i}", "score": s} for i, s in enumerate([50, 90, 70, 40], 1)]
    w = scoring.week_score(days)
    assert w["best_day"] == "2026-12-02" and w["good_days"] == 2
    assert 0 <= w["score"] <= 100


# --- units ---

def test_units_conversion():
    data = {"base_depth_cm": 254, "temp_mean_c": -10, "wind_gust_max_kmh": 80.467,
            "rain_mm": 25.4, "elevation_m": {"base": 1000}, "name": "x"}
    both = convert(data, "both")
    assert both["base_depth_in"] == 100 and both["base_depth_cm"] == 254
    assert both["temp_mean_f"] == 14 and both["wind_gust_max_mph"] == 50
    assert both["rain_in"] == 1.0 and both["elevation_ft"] == {"base": 3281}
    imp = convert(data, "imperial")
    assert "base_depth_cm" not in imp and imp["name"] == "x"
    assert convert(data, "metric") == data


# --- caching and Open-Meteo batching ---

def test_cached_uses_short_ttl_for_failed_results():
    import asyncio
    from app import http

    calls = {"n": 0}

    async def fn():
        calls["n"] += 1
        return {"source_errors": {"x": "boom"}}

    async def run():
        await http.cached("t:err", 3600, fn, lambda v: 0 if v["source_errors"] else 3600)
        await http.cached("t:err", 3600, fn, lambda v: 0 if v["source_errors"] else 3600)

    asyncio.run(run())
    assert calls["n"] == 2  # failed result was not kept


def test_openmeteo_parse_multi_location():
    from app.sources import openmeteo

    def loc(elev, t):
        hourly = {"time": ["2026-12-01T00:00"]}
        for m in openmeteo.MODELS:
            for v in openmeteo.HOURLY:
                hourly[f"{v}_{m}"] = [t]
        return {"elevation": elev, "hourly": hourly}

    data = [loc(2000, 1.0), loc(2500, -2.0), loc(3000, -6.0)]
    out = {b: openmeteo.parse(d) for b, d in zip(["base", "mid", "summit"], data)}
    assert out["summit"]["elevation_m"] == 3000
    assert out["mid"]["models"]["gfs_seamless"]["temperature_2m"] == [-2.0]
