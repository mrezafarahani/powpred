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
72h (last 24h counted twice) 15%, today's snow surface score from the model 10%,
today's weather 10%.

**Day score** (each forecast day) comes from a day-by-day snow model
(`app/snowmodel.py`). The model steps forward one day at a time: each day
starts from the previous day's **snow surface score** (0–100, 60 = packed /
groomed) and **base depth**, applies that day's weather at mid-mountain, and
hands the result to the next day. The chain starts 3 days ago, so today's
surface already reflects recent melt and refreeze.

| Event (mid-mountain) | Surface score |
|---|---|
| New snow (4 pm the day before to 4 pm) | +3 per cm, max +40; 10 cm fully covers a refrozen crust |
| High above +1 °C the day before, then overnight low below −2 °C | refreeze: −5 − 4 per °C above +1 °C, max −30, not below 25 |
| High above +1 °C the day before, night stays at or above 0 °C | −10 (soft, no structure) |
| High above +1 °C today | softening: −3 per °C, max −20, not below 30 |
| Rain | −8 per mm, max −50 |
| Grooming and skier traffic | fresh snow loses 50% of its boost per day; crust recovers 50% per day |

**Which 7 days:** before the end of ski hours (4 pm resort time) the 7 days
start today; after it they start tomorrow, and today moves into the chain's
history so tonight's snow or refreeze still feeds into tomorrow. Responses
include `local_date` and `starts_tomorrow`.

Base depth each day: previous base + 30% of new snow − 0.3 cm per °C of mean
ski-hours temperature above 0 − 0.1 cm per mm of rain.

Day score = surface 35% + runs open 20% + lifts open 10% + projected base
depth 15% + summit wind 10% + cloud cover 5% + comfort temperature 5%.
Open terrain uses the latest report. Before a resort's opening date the
report isn't trusted, so forecast days assume opening-day terrain (15% of
runs, 25% of lifts) and say so in `notes`. Every day in `/score`
includes `surface`, `surface_score`, `surface_change`, `adjustments` (the
reasons, with points), `base_cm`, `high_c`, `overnight_low_c`, the flags
`snows`, `melts`, `refreezes`, and `score_change` from the day before.

**Caps:** more than 5 mm of rain at mid caps the score at 40; depth under 30 cm
caps it at 50; summit gusts over 80 km/h cap it at 35; fewer than 10% of runs
open caps it at 55 (also applied to the Today score). Days before opening or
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

## Adding resorts

`config/catalog.json` lists 389 North American resorts from OnTheSnow's
sitemap (rebuild it with `.venv/bin/python scripts/build_catalog.py`).

| Endpoint | Does |
|---|---|
| `GET /catalog/search?q=jackson` | Catalog matches; `tracked_id` is set when a resort is already tracked |
| `POST /resorts` `{"path": "wyoming/jackson-hole"}` | Adds a resort: name, coordinates and base/mid/summit elevations from its OnTheSnow page, time zone from Open-Meteo, the nearest SNOTEL station within 15 km, and NWS for US resorts |
| `DELETE /resorts/{id}` | Removes an added resort (built-in ones can't be removed) |

At most 20 resorts can be added. Added resorts are stored in the project's
private Vercel Blob store, one JSON blob per resort under `powpred/resorts/`
(the connected store sets `BLOB_STORE_ID`; the API passes each request's OIDC
token to the Vercel SDK). Locally, without Blob credentials, they go to
`data/custom_resorts.json`. On Vercel without a Blob store, adding is refused
because function files don't persist.

## Ski passes

`config/passes.yaml` tags each resort (by OnTheSnow path) as Epic, Ikon, or
no major pass for the current season, with access level ("unlimited", "up to
7 days"). Sources: the ikonpass.com sitemap (official destination list) and,
for Epic, Vail Resorts' owned resorts plus the partners in OnTheSnow's Epic
Pass Buyer's Guide (epicpass.com blocks automated requests). Every resort in
`/resorts`, `/compare` and `/catalog/search` carries a `passes` list; an empty
list means no major pass. Update the file when the passes announce a new season.

## Sign-in

The web app uses [Clerk](https://clerk.com) (installed from the Vercel Marketplace) for Google and Apple sign-in. No database is needed: Clerk holds the accounts.

- Signed out, the home page shows the featured resorts (`web/src/lib/featured.ts`).
- Signed in, the home page is the user's own list ("My resorts"), which starts as a copy of the featured list. Users add resorts by search and remove them with the ★. The list is saved in the user's Clerk account (private metadata), so it follows them across devices and only they see it.
- Adding a resort nobody tracks yet also adds it to the shared forecasts (at most 80). Stopping tracking for everyone is admin-only: admins are the verified emails in `POWPRED_ADMIN_EMAILS` on the web project.
- The API only accepts `POST /resorts` and `DELETE /resorts/{id}` with the `X-PowPred-Write-Key` header matching `POWPRED_WRITE_KEY`, which is set on both Vercel projects. Without the variable, writes work locally and are turned off on Vercel.

## Webcams

`GET /resorts/{id}/webcams` returns each resort's cameras with their latest snapshot, read from the resort's OnTheSnow webcams page (refreshed about hourly, cached 15 minutes). Cameras with no photo in 24 hours are marked `stale`. The resort page shows the newest photo behind its header and next to Today's score, plus a "Live cams" grid that opens each photo full size. YouTube live streams play in the page; other live players open on their own site.

## Emails

Signed-in users get emails about the resorts on their page unless they turn them off (switch on the home page, or the unsubscribe link in every email):

- **Weekly outlook**: Thursdays 6:37 pm Eastern (`weekly-email` schedule).
- **Powder alert**: when one of their resorts is forecast 6″+ of new snow in the next 3 days; at most one alert a day and one per resort and day (`powder-alerts`, daily 5:13 pm Eastern).

Jobs live in `web/src/app/api/jobs/*` and run from `web/vercel.json` schedules; they require `CRON_SECRET`, which Vercel sends. Email goes through Resend (`RESEND_API_KEY`, from `EMAIL_FROM`, default `PowPred <updates@powpred.app>`). Settings and send history are kept in each user's Clerk private metadata. Unsubscribe links are signed with `EMAIL_LINK_SECRET`.
