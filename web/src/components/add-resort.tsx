"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { SignInButton, useAuth } from "@clerk/nextjs";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addToMyResortsAction, canRemoveAction, removeResortAction } from "@/app/actions";
import { PassTags } from "./ui";
import { track } from "@vercel/analytics";
import type { PassTag } from "@/lib/api";

type Hit = {
  path: string;
  name: string;
  region: string;
  country: string;
  tracked_id: string | null;
  passes?: PassTag[];
};

export function AddResort({ units, mine }: { units: string; mine: string[] }) {
  const router = useRouter();
  const { isSignedIn } = useAuth();
  const inputId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<Hit[]>([]);
  const [searching, setSearching] = useState(false);
  const [status, setStatus] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Close the results when the user clicks or taps outside the search box.
  useEffect(() => {
    function onDown(e: PointerEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  // Debounced search, run from the input's change handler.
  function onQuery(value: string) {
    setQ(value);
    setOpen(true);
    setStatus(null);
    if (timer.current) clearTimeout(timer.current);
    const term = value.trim();
    const mineSeq = ++seq.current;
    if (term.length < 2) {
      setHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    timer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/catalog?q=${encodeURIComponent(term)}`);
        const data = await res.json();
        if (mineSeq === seq.current) setHits(data.results ?? []);
      } catch {
        if (mineSeq === seq.current) setHits([]);
      } finally {
        if (mineSeq === seq.current) setSearching(false);
      }
    }, 250);
  }

  function add(hit: Hit) {
    setAdding(hit.path);
    setStatus({
      kind: "info",
      text: hit.tracked_id ? `Adding ${hit.name} to your page…` : `Adding ${hit.name}: reading its location and elevations…`,
    });
    startTransition(async () => {
      const result = await addToMyResortsAction(hit.path, hit.tracked_id);
      setAdding(null);
      if ("error" in result) {
        setStatus({ kind: "error", text: result.error });
        return;
      }
      track("resort_added", { resort: result.id, new_to_app: !hit.tracked_id });
      setStatus({ kind: "info", text: `${result.name ?? hit.name} is on your page.` });
      setQ("");
      setHits([]);
      router.refresh();
    });
  }

  const showList = open && q.trim().length >= 2;

  return (
    <div className="ctl search-ctl" ref={boxRef} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <label htmlFor={inputId} className="ctl-label">
        Find a resort
      </label>
      <input
        id={inputId}
        className="search"
        type="search"
        placeholder="Resort, state or province"
        value={q}
        onChange={(e) => onQuery(e.target.value)}
        onFocus={() => setOpen(true)}
        autoComplete="off"
        aria-controls={`${inputId}-list`}
      />
      {status && (
        <p className={`status ${status.kind}`} role={status.kind === "error" ? "alert" : "status"}>
          {status.text}
        </p>
      )}
      {showList && (
        <ul className="hits" id={`${inputId}-list`} aria-busy={searching}>
          {searching && hits.length === 0 && <li className="muted small">Searching…</li>}
          {hits.length === 0 && !searching && <li className="muted small">No resorts match “{q.trim()}”.</li>}
          {hits.map((h) => (
            <li key={h.path}>
              <div>
                <div className="hit-name">
                  {h.tracked_id ? <Link href={`/resorts/${h.tracked_id}?units=${units}`}>{h.name}</Link> : h.name}
                </div>
                <div className="muted small">
                  {h.region}, {h.country === "CA" ? "Canada" : "USA"} <PassTags passes={h.passes} compact />
                </div>
              </div>
              {h.tracked_id && mine.includes(h.tracked_id) ? (
                <Link className="btn ghost" href={`/resorts/${h.tracked_id}?units=${units}`}>
                  View
                </Link>
              ) : isSignedIn ? (
                <button type="button" className="btn" onClick={() => add(h)} disabled={adding !== null}>
                  {adding === h.path ? "Adding…" : "Add"}
                </button>
              ) : (
                <SignInButton mode="modal">
                  <button type="button" className="btn ghost" onClick={() => track("sign_in_click", { from: "search_add" })}>
                    Sign in to add
                  </button>
                </SignInButton>
              )}
            </li>
          ))}
          {!isSignedIn && hits.length > 0 && (
            <li className="hits-foot muted small">Sign in with Google or Apple to build your own list. Only you see it.</li>
          )}
        </ul>
      )}
    </div>
  );
}

export function RemoveResort({
  id,
  name,
  units,
}: {
  id: string;
  name: string;
  units: string;
}) {
  const { isSignedIn } = useAuth();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Stops tracking the resort for everyone, so only admins (checked on the server) see it.
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    if (!isSignedIn) return;
    let live = true;
    canRemoveAction().then((ok) => live && setAdmin(ok));
    return () => {
      live = false;
    };
  }, [isSignedIn]);
  if (!isSignedIn || !admin) return null;
  return (
    <div className="remove">
      <button
        className="btn ghost danger"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(`Stop tracking ${name} for everyone?`)) return;
          startTransition(async () => {
            const result = await removeResortAction(id, units);
            if (result?.error) setError(result.error);
          });
        }}
      >
        {pending ? "Removing…" : "Admin: stop tracking for everyone"}
      </button>
      {error && (
        <span className="status error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
