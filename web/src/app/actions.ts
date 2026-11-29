"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { addResort, removeResort } from "@/lib/api";

// These actions are public (the app has no accounts). The API limits what
// they can do: only catalog resorts can be added, at most 20, and built-in
// resorts can't be removed.

const PATH_RE = /^[a-z-]+\/[a-z0-9-]+$/;
const ID_RE = /^[a-z0-9-]+$/;

export async function addResortAction(path: string): Promise<{ id: string; name: string } | { error: string }> {
  if (typeof path !== "string" || !PATH_RE.test(path)) return { error: "Invalid resort." };
  const result = await addResort(path);
  if ("id" in result) {
    updateTag("compare");
    updateTag(`resort-${result.id}`);
  }
  return result;
}

export async function removeResortAction(id: string, units: string): Promise<{ error: string }> {
  if (typeof id !== "string" || !ID_RE.test(id)) return { error: "Invalid resort." };
  const result = await removeResort(id);
  if ("error" in result) return result;
  updateTag("compare");
  updateTag(`resort-${id}`);
  // Redirecting from the action sends the fresh home page in the same response.
  redirect(`/?units=${units === "metric" ? "metric" : "imperial"}`);
}
