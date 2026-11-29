import { setEmailUpdates } from "@/lib/email/jobs";
import { verifyUser } from "@/lib/email/token";

// One-click unsubscribe from the mail app (List-Unsubscribe-Post, RFC 8058).
export async function POST(request: Request) {
  const url = new URL(request.url);
  const u = url.searchParams.get("u") ?? "";
  const t = url.searchParams.get("t") ?? "";
  if (!verifyUser(u, t)) return new Response("Invalid link", { status: 400 });
  await setEmailUpdates(u, false);
  return new Response("Unsubscribed", { status: 200 });
}
