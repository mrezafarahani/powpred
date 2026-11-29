# Ski Conditions API

Current conditions, a 7-day mountain forecast at base / mid / summit, and a
0–100 ski score per day for Park City, Vail, Northstar, Heavenly and Mammoth.

## Run

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/uvicorn app.main:app --port 8000
.venv/bin/pytest -q
```

Interactive docs: http://localhost:8000/docs

## Endpoints

All endpoints take `units=metric|imperial|both` (default `both`). Field names
carry the unit: `_cm/_in`, `_mm/_in`, `_c/_f`, `_kmh/_mph`, `_m/_ft`.

| Endpoint | Returns |
|---|---|
| `GET /resorts` | Registry: location, timezone, base/mid/summit elevation |
| `GET /resorts/{id}/conditions` | Depth, new snow, runs and lifts open (count and %), sources used per field, SNOTEL natural depth, confidence, warnings |
| `GET /resorts/{id}/forecast?days=7` | Per day and per elevation band: new snow, rain, temperature, wind gusts, cloud, freezing level; model spread; NWS snow |
| `GET /resorts/{id}/score` | Today score, a score per forecast day, week score |
| `GET /resorts/{id}/history` | Stored conditions snapshots |
| `GET /compare?ids=a,b&on=YYYY-MM-DD` | Resorts ranked by week score, or by one date with `on` |

Resort ids: `park-city`, `vail`, `northstar`, `heavenly`, `mammoth`.

## Data sources

| Data | Source | Notes |
|---|---|---|
| Mammoth conditions | Mtn Powder feed (`mtnpowder.com/feed?resortId=60`) | Official resort feed. After lifts close it reports 0 lifts open; the parser drops that value and the lift count comes from OnTheSnow or today's earlier snapshot. |
| Conditions, all resorts | OnTheSnow report page (scraped) | Reads the Next.js RSC payload; falls back to the schema.org JSON-LD block. Vail and Northstar report mid-mountain depth but no base depth, so scoring uses mid depth for them. |
| Natural snow depth | USDA SNOTEL (AWDB REST API) | Nearest station, shown for reference. None within 50 km of Mammoth. |
| Forecast | Open-Meteo, models ECMWF IFS 0.25°, GFS, ICON | Requested at each resort's base, mid and summit elevation. Consensus is the mean across models, with the min/max range reported. |
| Snowfall cross-check | NWS gridded forecast (api.weather.gov) | Blended into the new-snow figure at 25% weight. |

The Vail Resorts websites (Park City, Vail, Northstar, Heavenly) and liftie.info
block requests from datacenter IPs, so they are not used yet.

Source order for conditions is official feed first, then OnTheSnow. Each field
takes the first non-null value, and `field_sources` records which source it came
from. If sources differ by more than 30% on depth, runs or lifts, a warning is
added and confidence is lowered.

## How snow vs rain is decided

Open-Meteo corrects temperature for the requested elevation. For each hour and
each band:

- precipitation is all snow at ≤ +0.5 °C and all rain at ≥ +2.5 °C, linear between;
- snow depth = water × snow-to-liquid ratio, from ~8:1 near 0 °C to ~15:1 when cold.

A day's new snow is what falls from the end of ski hours the day before until the
end of ski hours that day (16:00 → 16:00 local time).

## Scoring

Weights, curves and caps are all in `config/scoring.yaml`.

**Today score:** base depth 25%, runs open 25%, lifts open 15%, fresh snow over
72h (last 24h counted twice) 15%, snow quality 10% (penalties for recent rain
and freeze-thaw), today's weather 10%.

**Day score** (each forecast day): new snow (mid and summit average) 30%,
snowpack (projected depth + terrain open) 25%, temperature at mid 15%, rain 15%,
summit wind gusts 10%, cloud cover 5%.

**Caps:** more than 5 mm of rain at mid caps the score at 40; depth under 30 cm
caps it at 50; summit gusts over 80 km/h cap it at 35. Days before opening or
after closing are labelled `Closed`.

**Labels:** 85+ Excellent, 70+ Good, 50+ OK (skiable), 30+ Poor, below 30 Not recommended.

**Week score:** 0.4 × best day + 0.4 × average + 0.2 × share of days scoring 70 or more.

## Web UI

The `web/` folder is a Next.js frontend that calls this API from its server.
It is deployed as its own Vercel project; see `web/README.md`.

## Layout

```
config/resorts.yaml     resort registry (coordinates, elevations, source ids)
config/scoring.yaml     scoring weights and thresholds
app/sources/            one adapter per data source
app/forecast.py         hourly model data -> daily metrics per band
app/conditions.py       merge sources, confidence, warnings
app/scoring.py          today / day / week scores
app/units.py            metric / imperial output
app/store.py            SQLite snapshot history (data/snapshots.db)
app/main.py             FastAPI endpoints
tests/                  parser tests on real captured responses, scoring tests
```

## Deploying on Vercel

The repo is connected to a Vercel project; every push to `main` deploys to
production. Vercel detects the FastAPI `app` in `app/main.py`. `vercel.json`
raises the function time limit to 60 s (a cold `/compare` calls about 25
upstream requests).

On Vercel the filesystem is read-only except `/tmp`, so the snapshot history
(`/history`, and the after-hours lift count fallback) only lasts as long as a
function instance. Point `SNAPSHOT_DB` at persistent storage, or move the store
to a hosted database, to keep it.
