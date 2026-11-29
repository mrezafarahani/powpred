import "server-only";
import { cacheLife, cacheTag } from "next/cache";

// The API is only called from the server; its address never reaches the browser.
const API_URL = (process.env.POWPRED_API_URL ?? "https://powpred.vercel.app").replace(/\/$/, "");

export type PassTag = { pass: "epic" | "ikon"; name: string; access: string };

export type Label = "Excellent" | "Good" | "OK" | "Poor" | "Not recommended" | "Closed" | "No data";

/** One day of the day-by-day snow model, as returned with every score. */
export type SnowDay = {
  base_cm: number | null;
  surface: string;
  surface_score: number;
  high_c: number | null;
  overnight_low_c: number | null;
  snows: boolean;
  melts: boolean;
  refreezes: boolean;
};

export type CompareDay = SnowDay & {
  date: string;
  score: number | null;
  label: Label;
  score_change: number | null;
  new_snow_cm: number | null;
  runs_open_pct?: number | null;
  lifts_open_pct?: number | null;
  caps?: string[];
  notes?: string[];
};
export type Week = {
  score: number | null;
  label: Label;
  best_day: string | null;
  best_day_score?: number;
  average?: number;
  good_days: number;
  open_days?: number;
};
export type CompareRow = {
  resort_id: string;
  name: string;
  state?: string;
  custom?: boolean;
  passes?: PassTag[];
  rank: number;
  local_date: string;
  starts_tomorrow: boolean;
  today: { score: number | null; label: Label; surface?: string | null };
  week: Week;
  base_cm: number | null;
  runs_open_pct?: number | null;
  lifts_open_pct?: number | null;
  season_open_date?: string | null;
  days: CompareDay[];
  confidence: number;
};
export type Compare = { ranked_by: string; pass_season?: string; resorts: CompareRow[] };

export type Resort = {
  id: string;
  name: string;
  state: string;
  lat: number;
  lon: number;
  timezone: string;
  elevation_m: { base: number; mid: number; summit: number };
  custom?: boolean;
  added_by?: string | null;
  onthesnow?: string | null;
  passes?: PassTag[];
};

export type Conditions = {
  status: "open" | "closed" | null;
  season_open_date: string | null;
  season_close_date: string | null;
  reported_at: string | null;
  base_depth_cm: number | null;
  mid_depth_cm: number | null;
  summit_depth_cm: number | null;
  new_snow_24h_cm: number | null;
  new_snow_72h_cm: number | null;
  runs_open: number | null;
  runs_total: number | null;
  lifts_open: number | null;
  lifts_total: number | null;
  runs_open_pct: number | null;
  lifts_open_pct: number | null;
  scoring_depth_cm: number | null;
  scoring_depth_from: string | null;
  natural_snow: { station: string; date: string | null; snow_depth_cm: number | null } | null;
  sources: string[];
  confidence: number;
  warnings: string[];
  source_errors?: Record<string, string>;
};

export type BandDay = {
  new_snow_cm: number;
  rain_mm: number;
  temp_mean_c: number;
  temp_min_c: number;
  temp_max_c: number;
  wind_gust_max_kmh: number | null;
  cloud_cover_pct: number | null;
  freezing_level_m: number | null;
  new_snow_range_cm: [number, number];
  models: string[];
};
export type ForecastDay = {
  date: string;
  bands: Partial<Record<"base" | "mid" | "summit", BandDay>>;
  nws_new_snow_cm?: number | null;
};
export type Forecast = { days: ForecastDay[]; recent: ForecastDay[]; source_errors?: Record<string, string> };

export type Adjustment = { points: number; reason: string };

export type DayScore = SnowDay & {
  date: string;
  score: number | null;
  label: Label;
  skiable?: boolean;
  score_change: number | null;
  new_snow_cm: number | null;
  rain_mm: number;
  surface_change: number;
  base_change_cm: number | null;
  adjustments: Adjustment[];
  components: Record<string, number | null>;
  caps: string[];
  notes?: string[];
  runs_open_pct?: number | null;
  lifts_open_pct?: number | null;
};
export type Score = {
  local_date: string;
  starts_tomorrow: boolean;
  today: {
    score: number | null;
    label: Label;
    surface?: string | null;
    components: Record<string, number | null>;
    notes: string[];
    caps: string[];
  };
  days: DayScore[];
  week: Week;
  confidence: number;
  warnings: string[];
};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new ApiError(res.status, `API ${path} returned ${res.status}`);
  return res.json() as Promise<T>;
}

// Conditions change a few times a day and the API caches upstream data for
// 30-60 minutes, so a 15-minute UI cache keeps pages fast without going stale.
const LIFE = { stale: 300, revalidate: 900, expire: 3600 };
// When an upstream source failed, keep the result only briefly so it is retried.
const DEGRADED_LIFE = { stale: 60, revalidate: 120, expire: 600 };

/** Scores for the given resorts (ids unknown to the API are skipped). Pass ids sorted for better caching. */
export async function getCompare(ids: string[]): Promise<Compare> {
  "use cache";
  cacheTag("compare");
  if (ids.length === 0) return { ranked_by: "week", resorts: [] };
  const data = await get<Compare>(`/compare?units=metric&ids=${ids.map(encodeURIComponent).join(",")}`);
  cacheLife(data.resorts.some((r) => r.days.length === 0) ? DEGRADED_LIFE : LIFE);
  return data;
}

/** Detail data for one resort, or null when the API doesn't know the id. */
export async function getResortDetail(id: string) {
  "use cache";
  cacheTag(`resort-${id}`);
  const q = "units=metric";
  const enc = encodeURIComponent(id);
  const paths = [`/resorts/${enc}/score?${q}`, `/resorts/${enc}/conditions?${q}`, `/resorts/${enc}/forecast?${q}`];
  const responses = await Promise.all(paths.map((p) => fetch(`${API_URL}${p}`, { headers: { Accept: "application/json" } })));
  if (responses.some((r) => r.status === 404)) {
    cacheLife(DEGRADED_LIFE);
    return null;
  }
  const bad = responses.findIndex((r) => !r.ok);
  if (bad >= 0) throw new ApiError(responses[bad].status, `API ${paths[bad]} returned ${responses[bad].status}`);
  const [score, conditions, forecast] = (await Promise.all(responses.map((r) => r.json()))) as [
    { resort: Resort } & Score,
    { resort: Resort; conditions: Conditions },
    { resort: Resort; forecast: Forecast },
  ];
  const degraded =
    Object.keys(conditions.conditions.source_errors ?? {}).length > 0 ||
    Object.keys(forecast.forecast.source_errors ?? {}).length > 0 ||
    forecast.forecast.days.length === 0;
  cacheLife(degraded ? DEGRADED_LIFE : LIFE);
  return { resort: score.resort, score, conditions: conditions.conditions, forecast: forecast.forecast };
}

// --- catalog: search, add and remove resorts ------------------------------

export type CatalogHit = {
  path: string;
  name: string;
  region: string;
  country: string;
  tracked_id: string | null;
  passes?: PassTag[];
};

export async function searchCatalog(q: string): Promise<CatalogHit[]> {
  const res = await fetch(`${API_URL}/catalog/search?q=${encodeURIComponent(q)}&limit=8`);
  if (!res.ok) return [];
  return (await res.json()).results as CatalogHit[];
}

async function detail(res: Response): Promise<string> {
  try {
    return (await res.json()).detail ?? `Request failed (${res.status})`;
  } catch {
    return `Request failed (${res.status})`;
  }
}

/** Who is making a change. The write key proves to the API that the request comes from this app. */
export type Writer = { userId: string; admin: boolean };

function writeHeaders(w: Writer): Record<string, string> {
  const h: Record<string, string> = { "X-PowPred-User": w.userId };
  if (w.admin) h["X-PowPred-Admin"] = "1";
  if (process.env.POWPRED_WRITE_KEY) h["X-PowPred-Write-Key"] = process.env.POWPRED_WRITE_KEY;
  return h;
}

export async function addResort(path: string, w: Writer): Promise<{ id: string; name: string } | { error: string }> {
  const res = await fetch(`${API_URL}/resorts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...writeHeaders(w) },
    body: JSON.stringify({ path }),
  });
  if (!res.ok) return { error: await detail(res) };
  const r = await res.json();
  return { id: r.id, name: r.name };
}

export async function removeResort(id: string, w: Writer): Promise<{ ok: true } | { error: string }> {
  const res = await fetch(`${API_URL}/resorts/${encodeURIComponent(id)}`, { method: "DELETE", headers: writeHeaders(w) });
  if (!res.ok) return { error: await detail(res) };
  return { ok: true };
}


export type Webcam = {
  id: string;
  title: string;
  taken_at: string | null;
  image: string;
  thumbnail: string;
  featured: boolean;
  video: string | null;
  age_hours: number | null;
  stale: boolean;
};
export type Webcams = { source: string | null; source_url: string | null; webcams: Webcam[] };

/** Latest webcam snapshots for a resort; null if they can't be loaded (cameras are optional). */
export async function getWebcams(id: string): Promise<Webcams | null> {
  "use cache";
  cacheTag(`resort-${id}`);
  // OnTheSnow refreshes snapshots about hourly.
  cacheLife({ stale: 300, revalidate: 900, expire: 3600 });
  try {
    return await get<Webcams>(`/resorts/${encodeURIComponent(id)}/webcams`);
  } catch {
    return null;
  }
}
