export type Units = "imperial" | "metric";

export function parseUnits(v: string | string[] | undefined): Units {
  return v === "metric" ? "metric" : "imperial";
}

const isNum = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

export function depth(cm: number | null | undefined, u: Units): string {
  if (!isNum(cm)) return "–";
  return u === "metric" ? `${Math.round(cm)} cm` : `${Math.round(cm / 2.54)}″`;
}

/** Snowfall: one decimal for small amounts. */
export function snow(cm: number | null | undefined, u: Units): string {
  if (!isNum(cm)) return "–";
  const v = u === "metric" ? cm : cm / 2.54;
  const s = v >= 10 ? Math.round(v).toString() : v.toFixed(1).replace(/\.0$/, "");
  return u === "metric" ? `${s} cm` : `${s}″`;
}

export function temp(c: number | null | undefined, u: Units): string {
  if (!isNum(c)) return "–";
  return u === "metric" ? `${Math.round(c)}°C` : `${Math.round((c * 9) / 5 + 32)}°F`;
}

export function wind(kmh: number | null | undefined, u: Units): string {
  if (!isNum(kmh)) return "–";
  return u === "metric" ? `${Math.round(kmh)} km/h` : `${Math.round(kmh / 1.609344)} mph`;
}

export function rain(mm: number | null | undefined, u: Units): string {
  if (!isNum(mm)) return "–";
  if (mm < 0.1) return u === "metric" ? "0 mm" : "0″";
  return u === "metric" ? `${mm.toFixed(1)} mm` : `${(mm / 25.4).toFixed(2)}″`;
}

export function elevation(m: number, u: Units): string {
  return u === "metric" ? `${m.toLocaleString("en-US")} m` : `${Math.round(m * 3.28084).toLocaleString("en-US")} ft`;
}

export function pct(v: number | null | undefined): string {
  return isNum(v) ? `${Math.round(v)}%` : "–";
}

const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const MONTHDAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Dates from the API are local resort dates (YYYY-MM-DD); format without shifting time zones. */
export function weekday(iso: string): string {
  return WEEKDAY.format(new Date(`${iso}T12:00:00Z`));
}
export function monthDay(iso: string): string {
  return MONTHDAY.format(new Date(`${iso}T12:00:00Z`));
}

/** Score level used for colour; null scores are closed or missing. */
export function level(score: number | null | undefined): 0 | 1 | 2 | 3 | 4 | null {
  if (!isNum(score)) return null;
  if (score >= 85) return 4;
  if (score >= 70) return 3;
  if (score >= 50) return 2;
  if (score >= 30) return 1;
  return 0;
}

export const LEVELS = [
  { label: "Not recommended", range: "0–29" },
  { label: "Poor", range: "30–49" },
  { label: "OK", range: "50–69" },
  { label: "Good", range: "70–84" },
  { label: "Excellent", range: "85–100" },
] as const;

/** Convert metric amounts inside API messages ("gusts 80.3 km/h", "6.2 mm", "25 cm"). */
export function localizeText(text: string, u: Units): string {
  if (u === "metric") return text;
  return text
    .replace(/(\d+(?:\.\d+)?) km\/h/g, (_, n) => wind(Number(n), u))
    .replace(/(\d+(?:\.\d+)?) mm/g, (_, n) => rain(Number(n), u))
    .replace(/(\d+(?:\.\d+)?) cm/g, (_, n) => snow(Number(n), u))
    .replace(/(-?\d+(?:\.\d+)?)°C/g, (_, n) => temp(Number(n), u));
}

/** "+12" / "−5" / "0" with a real minus sign. */
export function signed(n: number | null | undefined): string {
  if (!isNum(n)) return "";
  if (n > 0) return `+${n}`;
  if (n < 0) return `−${Math.abs(n)}`;
  return "0";
}

/** Signed snow amount, e.g. "+0.7″" or "−1.2 cm". */
export function signedSnow(cm: number | null | undefined, u: Units): string {
  if (!isNum(cm) || cm === 0) return "";
  return `${cm > 0 ? "+" : "−"}${snow(Math.abs(cm), u)}`;
}

/** "Today", "Tomorrow" or the weekday, relative to the resort's local date. */
export function dayName(iso: string, localDate: string | undefined): string {
  if (localDate) {
    if (iso === localDate) return "Today";
    const next = new Date(`${localDate}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    if (iso === next.toISOString().slice(0, 10)) return "Tomorrow";
  }
  return weekday(iso);
}
