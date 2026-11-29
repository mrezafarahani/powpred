import "server-only";
import { auth, currentUser } from "@clerk/nextjs/server";
import type { Writer } from "./api";

/** Emails (comma separated, env POWPRED_ADMIN_EMAILS) allowed to remove any added resort. */
function adminEmails(): Set<string> {
  return new Set(
    (process.env.POWPRED_ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** The signed-in user, or null. Admin comes from a verified email on the admin list. */
export async function getWriter(): Promise<Writer | null> {
  const { userId } = await auth();
  if (!userId) return null;
  const admins = adminEmails();
  if (admins.size === 0) return { userId, admin: false };
  const user = await currentUser();
  const admin = !!user?.emailAddresses.some(
    (e) => e.verification?.status === "verified" && admins.has(e.emailAddress.toLowerCase()),
  );
  return { userId, admin };
}
