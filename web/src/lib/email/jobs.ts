import "server-only";
import type { User } from "@clerk/backend";
import { getCompare, type CompareRow } from "../api";
import { FEATURED } from "../featured";
import { SITE_URL } from "../site";
import { clerk, emailState, type EmailState } from "./clerk";
import { powderEmail, weeklyEmail, type PowderHit } from "./templates";
import { sendEmail } from "./send";
import { signUser } from "./token";

/** 6 inches of new snow in a day triggers a powder alert. */
export const POWDER_CM = 15;
/** Powder alerts look this many days ahead (from the first forecast day). */
const ALERT_DAYS = 3;

type Recipient = { user: User; email: string; resorts: string[]; state: EmailState };

async function recipients(): Promise<Recipient[]> {
  const out: Recipient[] = [];
  for (let offset = 0; ; offset += 100) {
    const page = await clerk().users.getUserList({ limit: 100, offset });
    for (const user of page.data) {
      const meta = user.privateMetadata as Record<string, unknown>;
      const state = emailState(meta);
      const email = user.primaryEmailAddress?.emailAddress;
      if (!state.emailUpdates || !email) continue;
      const starred = Array.isArray(meta.starred) ? (meta.starred as string[]) : [...FEATURED];
      if (starred.length) out.push({ user, email, resorts: starred, state });
    }
    if (page.data.length < 100) break;
  }
  return out;
}

async function scoresFor(list: Recipient[]): Promise<Map<string, CompareRow>> {
  const ids = [...new Set(list.flatMap((r) => r.resorts))].sort();
  const data = await getCompare(ids);
  return new Map(data.resorts.map((r) => [r.resort_id, r]));
}

const unsubscribeUrl = (userId: string) => `${SITE_URL}/unsubscribe?u=${encodeURIComponent(userId)}&t=${signUser(userId)}`;

function isoWeek(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(week).padStart(2, "0")}`;
}

/** Weekly outlook for each user's resorts. Safe to run twice in a week: it sends once. */
export async function runWeekly(now = new Date()) {
  const week = isoWeek(now);
  const list = (await recipients()).filter((r) => r.state.lastWeekly !== week);
  const scores = await scoresFor(list);
  let sent = 0;
  for (const r of list) {
    const rows = r.resorts.map((id) => scores.get(id)).filter((x): x is CompareRow => !!x && x.days.length > 0);
    if (!rows.length) continue;
    const url = unsubscribeUrl(r.user.id);
    if (await sendEmail({ to: r.email, ...weeklyEmail(rows, url), unsubscribeUrl: url })) {
      sent++;
      await clerk().users.updateUserMetadata(r.user.id, { privateMetadata: { lastWeekly: week } });
    }
  }
  return { recipients: list.length, sent };
}

/** Powder alert when a user's resort is forecast 6"+ of new snow soon; at most one email a day each. */
export async function runPowder(now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const list = (await recipients()).filter((r) => r.state.lastAlertDay !== today);
  const scores = await scoresFor(list);
  let sent = 0;
  for (const r of list) {
    const already = new Set(r.state.alerted);
    const hits: PowderHit[] = [];
    for (const id of r.resorts) {
      const row = scores.get(id);
      const day = row?.days.slice(0, ALERT_DAYS).find((d) => (d.new_snow_cm ?? 0) >= POWDER_CM);
      if (row && day && !already.has(`${id}:${day.date}`)) hits.push({ row, date: day.date, cm: day.new_snow_cm! });
    }
    if (!hits.length) continue;
    hits.sort((a, b) => b.cm - a.cm);
    const url = unsubscribeUrl(r.user.id);
    if (await sendEmail({ to: r.email, ...powderEmail(hits, url), unsubscribeUrl: url })) {
      sent++;
      const alerted = [...(r.state.alerted ?? []), ...hits.map((h) => `${h.row.resort_id}:${h.date}`)].slice(-40);
      await clerk().users.updateUserMetadata(r.user.id, { privateMetadata: { alerted, lastAlertDay: today } });
    }
  }
  return { recipients: list.length, sent };
}

/** Turn a user's email updates on or off. */
export async function setEmailUpdates(userId: string, on: boolean) {
  await clerk().users.updateUserMetadata(userId, { privateMetadata: { emailUpdates: on } });
}

export async function getEmailUpdates(userId: string): Promise<boolean> {
  const u = await clerk().users.getUser(userId);
  return emailState(u.privateMetadata).emailUpdates !== false;
}
