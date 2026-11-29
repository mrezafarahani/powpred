import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { setEmailUpdates } from "@/lib/email/jobs";
import { verifyUser } from "@/lib/email/token";

export const metadata = { title: "Email settings", robots: { index: false } };

// The link in each email opens this page; a button confirms, so mail scanners that
// follow links can't unsubscribe anyone by accident.
export default function Unsubscribe({ searchParams }: PageProps<"/unsubscribe">) {
  return (
    <main className="container body" style={{ maxWidth: 560, paddingTop: 48 }}>
      <Suspense fallback={<div className="card">Loading…</div>}>
        <Content searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/unsubscribe">["searchParams"] }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const u = one(sp.u);
  const t = one(sp.t);
  const done = one(sp.done);
  const valid = verifyUser(u, t);

  async function update(formData: FormData) {
    "use server";
    const user = String(formData.get("u") ?? "");
    const token = String(formData.get("t") ?? "");
    const on = formData.get("on") === "1";
    if (!verifyUser(user, token)) return;
    await setEmailUpdates(user, on);
    redirect(`/unsubscribe?u=${encodeURIComponent(user)}&t=${encodeURIComponent(token)}&done=${on ? "on" : "off"}`);
  }

  if (!valid) {
    return (
      <div className="card">
        <h1 style={{ marginTop: 0 }}>Link not valid</h1>
        <p>Turn emails off from the switch on your page instead.</p>
        <Link className="btn" href="/">Go to PowPred</Link>
      </div>
    );
  }
  return (
    <div className="card">
      <h1 style={{ marginTop: 0 }}>Email settings</h1>
      {done === "off" && <p className="status info">You&apos;re unsubscribed. PowPred won&apos;t email you any more.</p>}
      {done === "on" && <p className="status info">Emails are back on: the weekly outlook and powder alerts.</p>}
      {!done && <p>Stop the weekly ski outlook and powder alerts for your resorts?</p>}
      <form action={update} style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16 }}>
        <input type="hidden" name="u" value={u} />
        <input type="hidden" name="t" value={t} />
        {done === "off" ? (
          <button className="btn ghost" name="on" value="1">Turn emails back on</button>
        ) : (
          <button className="btn" name="on" value="0">Unsubscribe</button>
        )}
        <Link className="btn ghost" href="/">Back to PowPred</Link>
      </form>
    </div>
  );
}
