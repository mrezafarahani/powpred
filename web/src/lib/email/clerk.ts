import "server-only";
import { createClerkClient } from "@clerk/nextjs/server";

/** Backend Clerk client that works outside a request (scheduled jobs, cached reads). */
export const clerk = () => createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });

/** Email settings kept in each user's Clerk private metadata. */
export type EmailState = {
  /** Updates are on unless the user turned them off. */
  emailUpdates?: boolean;
  /** ISO week ("2026-W48") of the last weekly email, so a job that runs twice doesn't send twice. */
  lastWeekly?: string;
  /** "resortId:date" keys already sent as powder alerts (kept short). */
  alerted?: string[];
  /** Date (YYYY-MM-DD, UTC) of the last powder alert: at most one a day. */
  lastAlertDay?: string;
};

export function emailState(meta: unknown): EmailState {
  const m = (meta ?? {}) as Record<string, unknown>;
  return {
    emailUpdates: m.emailUpdates !== false,
    lastWeekly: typeof m.lastWeekly === "string" ? m.lastWeekly : undefined,
    alerted: Array.isArray(m.alerted) ? m.alerted.filter((x): x is string => typeof x === "string") : [],
    lastAlertDay: typeof m.lastAlertDay === "string" ? m.lastAlertDay : undefined,
  };
}
