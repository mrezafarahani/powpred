/** Direction of a resort's 7-day scores: the slope of a straight line
 * fitted through the open days, in score points per day. */
export type Trend = { dir: "up" | "down" | "flat"; perDay: number; label: string };

const THRESHOLD = 1.5; // points per day

export function trendOf(scores: (number | null)[]): Trend | null {
  const pts = scores.map((y, x) => [x, y] as const).filter((p): p is readonly [number, number] => p[1] !== null);
  if (pts.length < 3) return null;
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p[0], 0) / n;
  const my = pts.reduce((s, p) => s + p[1], 0) / n;
  const num = pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0);
  const den = pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  const perDay = den ? num / den : 0;
  if (perDay >= THRESHOLD) return { dir: "up", perDay, label: "Improving" };
  if (perDay <= -THRESHOLD) return { dir: "down", perDay, label: "Getting worse" };
  return { dir: "flat", perDay, label: "Steady" };
}

export const TREND_ARROW = { up: "▲", down: "▼", flat: "→" } as const;
