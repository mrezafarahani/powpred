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


# --- scoring and the day-by-day snow model ---

from app import snowmodel


def _day(d, snow=0.0, rain=0.0, temp=-6.0, high=None, low=None, gust=20.0, cloud=30.0):
    band = {"new_snow_cm": snow, "rain_mm": rain, "temp_mean_c": temp,
            "temp_min_c": temp - 3 if low is None else low,
            "temp_max_c": temp + 3 if high is None else high,
            "overnight_min_c": temp - 3 if low is None else low,
            "wind_gust_max_kmh": gust, "cloud_cover_pct": cloud}
    return {"date": d.isoformat(), "bands": {"base": band, "mid": band, "summit": band}}


COND = {"status": "open", "season_open_date": "2026-11-01", "scoring_depth_cm": 120,
        "runs_open_pct": 90, "lifts_open_pct": 90}
D0 = date(2026, 12, 5)


def _run(days, base=120.0):
    return snowmodel.simulate(base, [], days)["days"]


def test_overnight_snow_raises_next_day():
    days = [_day(D0), _day(D0 + timedelta(days=1), snow=20)]
    s = _run(days)
    assert s[1]["surface_score"] > s[0]["surface_score"] + 20
    assert s[1]["surface"] == "Powder" and s[1]["snows"]
    assert any("New snow" in a["reason"] and a["points"] > 0 for a in s[1]["adjustments"])
    assert s[1]["base_cm"] > s[0]["base_cm"]  # settled snow adds to the base


def test_warm_day_then_refreeze_lowers_next_day():
    days = [_day(D0, temp=3, high=6, low=-1), _day(D0 + timedelta(days=1), temp=-5, high=-2, low=-8)]
    s = _run(days)
    assert s[0]["melts"]
    assert s[1]["refreezes"] and s[1]["surface"] == "Firm / icy"
    assert s[1]["surface_change"] < 0
    assert any("Refreeze" in a["reason"] for a in s[1]["adjustments"])


def test_new_snow_covers_refrozen_crust():
    warm = _day(D0, temp=3, high=6, low=-1)
    no_snow = _run([warm, _day(D0 + timedelta(days=1), temp=-5, high=-2, low=-8)])[1]
    snow = _run([warm, _day(D0 + timedelta(days=1), snow=12, temp=-5, high=-2, low=-8)])[1]
    assert snow["surface_score"] > no_snow["surface_score"] + 30
    assert not any("Refreeze" in a["reason"] for a in snow["adjustments"])


def test_powder_tracks_out_over_following_days():
    days = [_day(D0, snow=25)] + [_day(D0 + timedelta(days=i)) for i in range(1, 4)]
    s = _run(days)
    scores = [x["surface_score"] for x in s]
    assert scores[0] > scores[1] > scores[2] > scores[3] >= 60


def test_rain_day_scores_low_and_melts_base():
    days = [_day(D0), _day(D0 + timedelta(days=1), rain=12, temp=4, high=6, low=2)]
    s = _run(days)
    rain = scoring.day_score(days[1], COND, s[1])
    assert rain["score"] <= 40 and rain["caps"] and rain["skiable"] is False
    assert s[1]["base_cm"] < s[0]["base_cm"]


def test_day_score_change_and_closed_days():
    days = [_day(D0), _day(D0 + timedelta(days=1), snow=30)]
    scores = scoring.forecast_scores(COND, days, _run(days))
    assert scores[1]["score_change"] > 0 and scores[1]["score"] >= 70
    windy = scoring.day_score(_day(D0, snow=30, gust=95), COND, _run([_day(D0, snow=30, gust=95)])[0])
    assert windy["score"] <= 35
    pre_day = _day(date(2026, 10, 20))
    pre = scoring.day_score(pre_day, COND, _run([pre_day])[0])
    assert pre["label"] == "Closed" and pre["score"] is None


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


def test_window_starts_tomorrow_after_ski_hours():
    from datetime import datetime
    d0 = date(2026, 12, 1)
    times = _times(d0 - timedelta(days=4), 14)
    om = {"times": times}
    om_by_band = {b: {"time": times, "models": {"m": _model(times, -5.0, 0.0)}} for b in ("base", "mid", "summit")}
    resort = {"timezone": "America/Denver"}
    morning = forecast.build(resort, om_by_band, None, (9, 16), now=datetime(2026, 12, 1, 10))
    evening = forecast.build(resort, om_by_band, None, (9, 16), now=datetime(2026, 12, 1, 18))
    assert morning["days"][0]["date"] == "2026-12-01" and not morning["starts_tomorrow"]
    assert evening["days"][0]["date"] == "2026-12-02" and evening["starts_tomorrow"]
    assert evening["recent"][-1]["date"] == "2026-12-01"  # today still feeds the chain
    assert len(morning["days"]) == len(evening["days"]) == 7


# --- catalog: search, metadata, add/remove rules ---

def test_onthesnow_metadata_from_page():
    m = onthesnow.parse_metadata((FIX / "onthesnow_park_city.html").read_text(), "park-city-mountain-resort")
    assert m["name"] == "Park City" and m["state"] == "UT"
    assert m["elevation_m"] == {"base": 2073, "mid": 2658, "summit": 3055}
    assert abs(m["lat"] - 40.654) < 0.01 and abs(m["lon"] + 111.509) < 0.01


def _with_store(tmp_path, monkeypatch):
    from app import kv, registry
    monkeypatch.setattr(kv, "FILE_PATH", tmp_path / "custom.json")
    monkeypatch.delenv("BLOB_STORE_ID", raising=False)
    monkeypatch.delenv("BLOB_READ_WRITE_TOKEN", raising=False)
    registry._invalidate()
    return registry


def test_catalog_search_marks_tracked(tmp_path, monkeypatch):
    import asyncio
    registry = _with_store(tmp_path, monkeypatch)
    hits = asyncio.run(registry.search("mammoth"))
    assert hits[0]["tracked_id"] == "mammoth"
    assert asyncio.run(registry.search("jackson wyoming"))[0]["path"] == "wyoming/jackson-hole"


def test_add_rejects_unknown_and_tracked_and_builtin_removal(tmp_path, monkeypatch):
    import asyncio
    import pytest
    registry = _with_store(tmp_path, monkeypatch)
    with pytest.raises(registry.RegistryError) as e:
        asyncio.run(registry.add("../../etc/passwd"))
    assert e.value.status == 404
    with pytest.raises(registry.RegistryError) as e:
        asyncio.run(registry.add("california/mammoth-mountain-ski-area"))
    assert e.value.status == 409
    with pytest.raises(registry.RegistryError) as e:
        asyncio.run(registry.remove("vail"))
    assert e.value.status == 403


def test_add_and_remove_with_stubbed_lookups(tmp_path, monkeypatch):
    import asyncio
    registry = _with_store(tmp_path, monkeypatch)

    async def fake_lookup(path):
        return {"name": "Jackson Hole", "lat": 43.59, "lon": -110.83,
                "elevation_m": {"base": 1924, "mid": 2560, "summit": 3185}, "state": "WY", "country_code": "USA"}

    async def fake_tz(lat, lon):
        return "America/Denver"

    async def fake_snotel(state, lat, lon):
        return "689:WY:SNTL"

    monkeypatch.setattr(registry.onthesnow, "lookup", fake_lookup)
    monkeypatch.setattr(registry, "_timezone", fake_tz)
    monkeypatch.setattr(registry, "_nearest_snotel", fake_snotel)

    r = asyncio.run(registry.add("wyoming/jackson-hole"))
    assert r["id"] == "jackson-hole" and r["sources"] == {"onthesnow": "wyoming/jackson-hole", "nws": True, "snotel": "689:WY:SNTL"}
    assert asyncio.run(registry.get("jackson-hole"))["timezone"] == "America/Denver"
    assert asyncio.run(registry.search("jackson"))[0]["tracked_id"] == "jackson-hole"
    asyncio.run(registry.remove("jackson-hole"))
    assert asyncio.run(registry.get("jackson-hole")) is None


def test_blob_backend_one_blob_per_resort(monkeypatch):
    """The Blob backend writes, lists, reads and deletes one blob per resort."""
    import asyncio
    import types
    from app import kv
    from vercel import blob

    store: dict[str, bytes] = {}

    async def put_blob(pathname, body, **kw):
        assert kw["access"] == "private"
        store[pathname] = bytes(body)

    async def query_blobs(prefix=None):
        for p in list(store):
            if p.startswith(prefix):
                yield types.SimpleNamespace(pathname=p)

    async def get_blob(pathname, access):
        if pathname not in store:
            raise blob.BlobNotFoundError("missing")
        return types.SimpleNamespace(body=store[pathname])

    async def head_blob(pathname):
        if pathname not in store:
            raise blob.BlobNotFoundError("missing")

    async def delete_blob(pathname):
        store.pop(pathname)

    for name, fn in dict(put_blob=put_blob, query_blobs=query_blobs, get_blob=get_blob,
                         head_blob=head_blob, delete_blob=delete_blob).items():
        monkeypatch.setattr(blob, name, fn)
    monkeypatch.setenv("BLOB_STORE_ID", "store_test")

    async def run():
        await kv.put("jackson-hole", {"name": "Jackson Hole"})
        await kv.put("whistler-blackcomb", {"name": "Whistler"})
        assert set(store) == {"powpred/resorts/jackson-hole.json", "powpred/resorts/whistler-blackcomb.json"}
        assert (await kv.load_all())["jackson-hole"]["name"] == "Jackson Hole"
        assert await kv.delete("whistler-blackcomb") is True
        assert await kv.delete("whistler-blackcomb") is False
        assert list(await kv.load_all()) == ["jackson-hole"]

    asyncio.run(run())


def test_limited_terrain_caps_day_and_today():
    d = date(2026, 12, 5)
    day = _day(d, snow=30)
    early = {**COND, "runs_open_pct": 2, "lifts_open_pct": 18}
    s = scoring.day_score(day, early, _run([day])[0])
    assert s["score"] <= 55 and any("Limited terrain" in c for c in s["caps"])
    full = scoring.day_score(day, COND, _run([day])[0])
    assert full["score"] > s["score"]


def test_not_open_yet_assumes_opening_day_terrain():
    d = date(2026, 12, 4)
    day = _day(d, snow=30)
    cond = {**COND, "season_open_date": "2026-12-04", "runs_open_pct": 49, "lifts_open_pct": 46}
    st = _run([day])[0]
    before_open = scoring.day_score(day, cond, st, local_date="2026-11-28")
    after_open = scoring.day_score(day, cond, st, local_date="2026-12-04")
    assert before_open["runs_open_pct"] == 15 and before_open["notes"]
    assert after_open["runs_open_pct"] == 49 and not after_open["notes"]
    assert before_open["score"] < after_open["score"]


def test_state_names_become_codes():
    from app import registry
    assert registry.state_code("California") == "CA"
    assert registry.state_code("British Columbia") == "BC"
    assert registry.state_code("WY") == "WY"


# --- pass tags ---

def test_every_pass_resort_is_in_the_catalog():
    import json
    from app.config import CONFIG_DIR, passes
    catalog = {c["path"] for c in json.loads((CONFIG_DIR / "catalog.json").read_text())}
    missing = [p for p in passes()["by_path"] if p not in catalog]
    assert not missing, missing


def test_pass_tags():
    from app.config import passes_for
    assert [p["pass"] for p in passes_for("colorado/vail")] == ["epic"]
    assert [p["pass"] for p in passes_for("california/mammoth-mountain-ski-area")] == ["ikon"]
    assert passes_for("colorado/telluride")[0]["access"].startswith("up to 7 days")
    assert passes_for("vermont/mad-river-glen") == []  # on neither pass
    # no resort is on both passes this season
    from app.config import passes
    assert all(len(v) == 1 for v in passes()["by_path"].values())


def test_mtnpowder_before_opening_ignores_partial_lift_count():
    d = json.loads((FIX / "mtnpowder_mammoth.json").read_text())
    d["SnowReport"]["TotalOpenLifts"] = 1  # early gondola running before opening
    c = mtnpowder.parse(d)
    assert c["after_hours"] is True and c["lifts_open"] is None and c["status"] == "open"


def test_remove_only_by_adder_or_admin(tmp_path, monkeypatch):
    import asyncio
    import pytest
    registry = _with_store(tmp_path, monkeypatch)
    asyncio.run(registry.kv.put("taos", {"name": "Taos", "added_by": "user_a"}))
    registry._invalidate()
    with pytest.raises(registry.RegistryError) as e:
        asyncio.run(registry.remove("taos", user="user_b", admin=False))
    assert e.value.status == 403
    asyncio.run(registry.remove("taos", user="user_a", admin=False))
    assert asyncio.run(registry.get("taos")) is None


def test_write_endpoints_need_the_write_key(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    client = TestClient(app)
    monkeypatch.setenv("POWPRED_WRITE_KEY", "secret")
    assert client.post("/resorts", json={"path": "utah/alta"}).status_code == 401
    assert client.delete("/resorts/x", headers={"X-PowPred-Write-Key": "wrong"}).status_code == 401
    # Right key gets past the check (then fails on the unknown resort).
    assert client.delete("/resorts/x", headers={"X-PowPred-Write-Key": "secret"}).status_code == 404
    monkeypatch.delenv("POWPRED_WRITE_KEY")
    monkeypatch.setenv("VERCEL", "1")
    assert client.post("/resorts", json={"path": "utah/alta"}).status_code == 503


def test_onthesnow_webcams_parse():
    from pathlib import Path
    from app.sources.onthesnow import parse_webcams
    cams = parse_webcams((Path(__file__).parent / "fixtures" / "onthesnow_webcams_mammoth.html").read_text())
    assert len(cams) == 14  # articles on the page are left out
    assert cams[0]["featured"] and cams[0]["title"].startswith("Mammoth Mountain - Village")
    assert all(c["image"].startswith("https://ots-webcams.s3.amazonaws.com/") for c in cams)
    assert any(c["video"] == "https://www.youtube.com/embed/aMBfWuXeVZ4" for c in cams)
    assert len({c["id"] for c in cams}) == 14
