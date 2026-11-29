import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { clerkClient } from "@clerk/nextjs/server";

// Each person's starred resorts live in their Clerk account (private metadata),
// so no database is needed. Reads are cached per user and refreshed on change.

export const MAX_STARS = 50;

export const starsTag = (userId: string) => `stars-${userId}`;

function parse(meta: unknown): string[] {
  const s = (meta as { starred?: unknown } | undefined)?.starred;
  return Array.isArray(s) ? s.filter((x): x is string => typeof x === "string") : [];
}

export async function getStars(userId: string): Promise<string[]> {
  "use cache";
  cacheTag(starsTag(userId));
  cacheLife("hours");
  try {
    const user = await (await clerkClient()).users.getUser(userId);
    return parse(user.privateMetadata);
  } catch {
    return [];
  }
}

/** Star or unstar a resort; returns the new list. Reads fresh, not cached, before writing. */
export async function setStar(userId: string, resortId: string, on: boolean): Promise<string[]> {
  const client = await clerkClient();
  const current = parse((await client.users.getUser(userId)).privateMetadata);
  const next = on ? [...new Set([...current, resortId])].slice(-MAX_STARS) : current.filter((id) => id !== resortId);
  await client.users.updateUserMetadata(userId, { privateMetadata: { starred: next } });
  return next;
}
