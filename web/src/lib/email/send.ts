import "server-only";

export type Email = { to: string; subject: string; html: string; text: string; unsubscribeUrl: string };

const FROM = process.env.EMAIL_FROM ?? "PowPred <updates@powpred.app>";

/** Send one email through Resend. Returns false (and logs) instead of throwing. */
export async function sendEmail(e: Email): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.warn("RESEND_API_KEY is not set; email not sent:", e.subject);
    return false;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: FROM,
      to: [e.to],
      subject: e.subject,
      html: e.html,
      text: e.text,
      // One-click unsubscribe in Gmail and Apple Mail (RFC 8058).
      headers: { "List-Unsubscribe": `<${e.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    }),
  });
  if (!res.ok) {
    console.error("Email send failed", res.status, await res.text().catch(() => ""));
    return false;
  }
  return true;
}
