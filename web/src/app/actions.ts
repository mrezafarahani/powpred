"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { addResort, removeResort } from "@/lib/api";
import { auth } from "@clerk/nextjs/server";
import { getWriter } from "@/lib/auth";
import { setStar, starsTag } from "@/lib/stars";
import { setEmailUpdates } from "@/lib/email/jobs";

// Adding and removing resorts needs a signed-in user. The API also checks that the
// request comes from this app (write key) and that only the person who added a
// resort, or an admin, removes it.

const PATH_RE = /^[a-z-]+\/[a-z0-9-]+$/;
const ID_RE = /^[a-z0-9-]+$/;
const SIGN_IN = "Sign in to add or remove resorts.";

export async function addResortAction(path: string): Promise<{ id: string; name: string } | { error: string }> {
  if (typeof path !== "string" || !PATH_RE.test(path)) return { error: "Invalid resort." };
  const writer = await getWriter();
  if (!writer) return { error: SIGN_IN };
  const result = await addResort(path, writer);
  if ("id" in result) {
    updateTag("compare");
    updateTag(`resort-${result.id}`);
  }
  return result;
}

export async function removeResortAction(id: string, units: string): Promise<{ error: string }> {
  if (typeof id !== "string" || !ID_RE.test(id)) return { error: "Invalid resort." };
  const writer = await getWriter();
  if (!writer) return { error: SIGN_IN };
  const result = await removeResort(id, writer);
  if ("error" in result) return result;
  updateTag("compare");
  updateTag(`resort-${id}`);
  // Redirecting from the action sends the fresh home page in the same response.
  redirect(`/?units=${units === "metric" ? "metric" : "imperial"}`);
}

/** Whether the signed-in user may stop tracking a resort for everyone (admins only). */
export async function canRemoveAction(): Promise<boolean> {
  return !!(await getWriter())?.admin;
}

/**
 * Add a resort to the signed-in user's page. A resort nobody tracks yet is first
 * added to the shared forecasts, then saved to the user's list.
 */
export async function addToMyResortsAction(
  path: string,
  trackedId: string | null,
): Promise<{ id: string; name?: string } | { error: string }> {
  const writer = await getWriter();
  if (!writer) return { error: "Sign in to build your own page." };
  let id = trackedId;
  let name: string | undefined;
  if (id) {
    if (typeof id !== "string" || !ID_RE.test(id)) return { error: "Invalid resort." };
  } else {
    if (typeof path !== "string" || !PATH_RE.test(path)) return { error: "Invalid resort." };
    const added = await addResort(path, writer);
    if ("error" in added) return added;
    ({ id, name } = added);
    updateTag("compare");
  }
  try {
    await setStar(writer.userId, id, true);
  } catch {
    return { error: "Couldn't save to your page. Try again." };
  }
  updateTag(starsTag(writer.userId));
  return { id, name };
}

/** Star or unstar a resort for the signed-in user ("My resorts"). */
export async function toggleStarAction(resortId: string, on: boolean): Promise<{ error: string } | { ok: true }> {
  if (typeof resortId !== "string" || !ID_RE.test(resortId)) return { error: "Invalid resort." };
  const { userId } = await auth();
  if (!userId) return { error: "Sign in to save resorts." };
  try {
    await setStar(userId, resortId, !!on);
  } catch {
    return { error: "Couldn't save. Try again." };
  }
  updateTag(starsTag(userId));
  return { ok: true };
}

/** Turn the signed-in user's email updates on or off. */
export async function setEmailUpdatesAction(on: boolean): Promise<{ ok: true } | { error: string }> {
  const { userId } = await auth();
  if (!userId) return { error: "Sign in first." };
  try {
    await setEmailUpdates(userId, !!on);
  } catch {
    return { error: "Couldn't save. Try again." };
  }
  updateTag(starsTag(userId));
  return { ok: true };
}
