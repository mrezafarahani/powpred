import { dayName, snow, type Units } from "./format";

/** One line describing a resort's week, for share messages. */
type Shareable = {
  name: string;
  local_date?: string;
  week: { score: number | null; label: string; best_day?: string | null };
  days: { date: string; score: number | null; new_snow_cm?: number | null }[];
};

export function shareLine(r: Shareable, units: Units): string {
  const best = r.days.find((d) => d.date === r.week.best_day);
  const total = r.days.reduce((s, d) => s + (d.new_snow_cm ?? 0), 0);
  const parts = [`${r.name}: ${r.week.label.toLowerCase()} week for skiing (${r.week.score ?? "–"}/100)`];
  if (best?.score != null) parts.push(`best day ${dayName(best.date, r.local_date)} (${best.score})`);
  if (total >= 1) parts.push(`${snow(total, units)} of new snow`);
  return parts.join(", ") + ". Via PowPred:";
}
