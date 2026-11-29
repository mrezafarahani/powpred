"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { addResort, removeResort } from "@/lib/api";
import { auth } from "@clerk/nextjs/server";
import { getWriter } from "@/lib/auth";
import { setStar, starsTag } from "@/lib/stars";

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

/** Whether the signed-in user may remove the resort added by `addedBy`. */
export async function canRemoveAction(addedBy: string | null): Promise<boolean> {
  const writer = await getWriter();
  return !!writer && (writer.admin || (!!addedBy && writer.userId === addedBy));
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
