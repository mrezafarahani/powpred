import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createClerkClient } from "@clerk/nextjs/server";
import { FEATURED } from "./featured";

// Each person's own resort list ("My resorts") lives in their Clerk account
// (private metadata), so no database is needed. Until someone changes it, their
// list is the featured resorts. Reads are cached per user and refreshed on change.

export const MAX_STARS = 50;

// A plain backend client: Clerk's request-aware clerkClient() reads request headers,
// which isn't allowed inside "use cache" and made every cached read come back empty.
const clerk = () => createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });

export const starsTag = (userId: string) => `stars-${userId}`;

function parse(meta: unknown): string[] {
  const s = (meta as { starred?: unknown } | undefined)?.starred;
  return Array.isArray(s) ? s.filter((x): x is string => typeof x === "string") : [...FEATURED];
}

export async function getStars(userId: string): Promise<string[]> {
  "use cache";
  cacheTag(starsTag(userId));
  cacheLife("hours");
  try {
    const user = await clerk().users.getUser(userId);
    return parse(user.privateMetadata);
  } catch (e) {
    console.error("Reading saved resorts failed", e);
    return [...FEATURED];
  }
}

/** Star or unstar a resort; returns the new list. Reads fresh, not cached, before writing. */
export async function setStar(userId: string, resortId: string, on: boolean): Promise<string[]> {
  const client = clerk();
  const current = parse((await client.users.getUser(userId)).privateMetadata);
  const next = on ? [...new Set([...current, resortId])].slice(-MAX_STARS) : current.filter((id) => id !== resortId);
  await client.users.updateUserMetadata(userId, { privateMetadata: { starred: next } });
  return next;
}

/** Whether the user gets update emails (on unless they turned it off). Cached with their list. */
export async function getEmailPref(userId: string): Promise<boolean> {
  "use cache";
  cacheTag(starsTag(userId));
  cacheLife("hours");
  try {
    const user = await clerk().users.getUser(userId);
    return (user.privateMetadata as { emailUpdates?: unknown }).emailUpdates !== false;
  } catch {
    return true;
  }
}
