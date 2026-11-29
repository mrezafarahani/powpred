import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// Signs a user id for unsubscribe links, so a link only works for that user.
function secret(): string {
  const s = process.env.EMAIL_LINK_SECRET;
  if (!s) throw new Error("EMAIL_LINK_SECRET is not set");
  return s;
}

export function signUser(userId: string): string {
  return createHmac("sha256", secret()).update(`unsub:${userId}`).digest("base64url");
}

export function verifyUser(userId: string, token: string): boolean {
  if (!/^user_[A-Za-z0-9]+$/.test(userId) || !token) return false;
  const a = Buffer.from(signUser(userId));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
