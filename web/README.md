# PowPred web UI

Next.js app that shows the ski conditions API as a ranking page and one page
per resort. All API calls run on the server (Server Components with
`"use cache"`, 15-minute lifetime), so the browser only talks to this app.

| Route | Shows |
|---|---|
| `/` | Resorts ranked by week score, with a 7-day score grid |
| `/resorts/[id]` | Current conditions, today's score breakdown, 7-day forecast |

Add `?units=metric` or `?units=imperial` (default) to any page.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `POWPRED_API_URL` | `https://powpred.vercel.app` | Base URL of the ski conditions API |

## Run locally

```bash
npm install
npm run dev
```

To use a local API, start it from the repo root (`.venv/bin/uvicorn app.main:app --port 8000`)
and run `POWPRED_API_URL=http://localhost:8000 npm run dev`.
