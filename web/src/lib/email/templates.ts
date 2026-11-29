import type { CompareRow } from "../api";
import { dayName, monthDay, snow } from "../format";
import { SITE_URL } from "../site";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const LEVEL_BG = (s: number | null) =>
  s == null ? "#e5e8ec" : s >= 85 ? "#1c5fae" : s >= 70 ? "#6aa3d8" : s >= 50 ? "#a7b1bc" : s >= 30 ? "#ef9f86" : "#c8402d";
const LEVEL_INK = (s: number | null) => (s != null && (s >= 85 || s < 30) ? "#ffffff" : "#0b121b");
const weekSnow = (r: CompareRow) => r.days.reduce((t, d) => t + (d.new_snow_cm ?? 0), 0);

function layout(title: string, intro: string, body: string, unsubscribeUrl: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f2f5f8;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0b121b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5f8"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:#0d1d31;color:#ffffff;padding:22px 24px"><div style="font-size:13px;letter-spacing:1px;opacity:.8">POWPRED</div>
<div style="font-size:24px;font-weight:800;margin-top:4px">${esc(title)}</div><div style="font-size:15px;opacity:.85;margin-top:6px">${esc(intro)}</div></td></tr>
<tr><td style="padding:8px 16px 4px">${body}</td></tr>
<tr><td style="padding:12px 24px 24px"><a href="${SITE_URL}/" style="display:inline-block;background:#1c5fae;color:#fff;text-decoration:none;font-weight:700;padding:11px 18px;border-radius:999px">Open your page</a></td></tr>
<tr><td style="padding:14px 24px 22px;border-top:1px solid #e5e8ec;font-size:12px;color:#5b6573">You get this because you have an account on PowPred. Scores are 0–100; 50+ is skiable.<br>
<a href="${unsubscribeUrl}" style="color:#5b6573">Unsubscribe from PowPred emails</a></td></tr>
</table></td></tr></table></body></html>`;
}

function resortBlock(r: CompareRow, highlight?: (d: CompareRow["days"][number]) => boolean): string {
  const best = r.days.find((d) => d.date === r.week.best_day);
  const total = weekSnow(r);
  const cells = r.days
    .map((d) => {
      const hl = highlight?.(d);
      return `<td align="center" style="padding:3px"><div style="font-size:11px;color:#5b6573;font-weight:700">${esc(dayName(d.date, r.local_date).replace("Tomorrow", "Tmrw").slice(0, 5).toUpperCase())}</div>
<div style="margin-top:3px;background:${LEVEL_BG(d.score)};color:${LEVEL_INK(d.score)};border-radius:8px;font-weight:800;font-size:14px;padding:4px 0;${hl ? "outline:2px solid #1c5fae;" : ""}">${d.score ?? "–"}</div>
<div style="font-size:11px;color:#5b6573;margin-top:2px">${(d.new_snow_cm ?? 0) >= 1 ? esc(snow(d.new_snow_cm, "imperial")) : "&nbsp;"}</div></td>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:10px 0;border:1px solid #e5e8ec;border-radius:12px"><tr><td style="padding:14px 14px 6px">
<table role="presentation" width="100%"><tr><td><a href="${SITE_URL}/resorts/${r.resort_id}" style="color:#0b121b;text-decoration:none;font-weight:800;font-size:17px">${esc(r.name)}</a>
<div style="font-size:13px;color:#5b6573;margin-top:2px">${best?.score != null ? `Best day ${esc(dayName(best.date, r.local_date))} ${esc(monthDay(best.date))} (${best.score})` : ""}${total >= 1 ? ` · ${esc(snow(total, "imperial"))} new snow` : ""}</div></td>
<td align="right" style="white-space:nowrap"><div style="font-size:26px;font-weight:800">${r.week.score ?? "–"}</div><div style="font-size:11px;color:#5b6573;font-weight:700">WEEK · ${esc(r.week.label.toUpperCase())}</div></td></tr></table>
</td></tr><tr><td style="padding:0 10px 10px"><table role="presentation" width="100%" style="table-layout:fixed"><tr>${cells}</tr></table></td></tr></table>`;
}

const textLine = (r: CompareRow) => {
  const best = r.days.find((d) => d.date === r.week.best_day);
  const total = weekSnow(r);
  return `- ${r.name}: week ${r.week.score ?? "–"} (${r.week.label})${best?.score != null ? `, best day ${dayName(best.date, r.local_date)} (${best.score})` : ""}${total >= 1 ? `, ${snow(total, "imperial")} new snow` : ""}\n  ${SITE_URL}/resorts/${r.resort_id}`;
};

export function weeklyEmail(rows: CompareRow[], unsubscribeUrl: string) {
  const sorted = [...rows].sort((a, b) => (b.week.score ?? -1) - (a.week.score ?? -1));
  const top = sorted[0];
  const subject = top?.week.score != null ? `Your ski week: ${top.name} leads at ${top.week.score}` : "Your ski week on PowPred";
  const intro = top ? `The next 7 days at your ${rows.length} resort${rows.length === 1 ? "" : "s"}, best first.` : "";
  const html = layout("Your ski week", intro, sorted.map((r) => resortBlock(r)).join(""), unsubscribeUrl);
  const text = `Your ski week on PowPred\n\n${sorted.map(textLine).join("\n")}\n\nOpen your page: ${SITE_URL}/\nUnsubscribe: ${unsubscribeUrl}\n`;
  return { subject, html, text };
}

export type PowderHit = { row: CompareRow; date: string; cm: number };

export function powderEmail(hits: PowderHit[], unsubscribeUrl: string) {
  const first = hits[0];
  const when = (h: PowderHit) => `${dayName(h.date, h.row.local_date)} ${monthDay(h.date)}`;
  const subject = `Powder alert: ${snow(first.cm, "imperial")} at ${first.row.name} ${when(first)}`;
  const intro = hits.map((h) => `${h.row.name}: ${snow(h.cm, "imperial")} ${when(h)}`).join(" · ");
  const html = layout("Powder alert", intro, hits.map((h) => resortBlock(h.row, (d) => d.date === h.date)).join(""), unsubscribeUrl);
  const text = `Powder alert\n\n${hits.map((h) => `- ${h.row.name}: ${snow(h.cm, "imperial")} of new snow ${when(h)}\n  ${SITE_URL}/resorts/${h.row.resort_id}`).join("\n")}\n\nUnsubscribe: ${unsubscribeUrl}\n`;
  return { subject, html, text };
}
