"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { SignInButton, useAuth } from "@clerk/nextjs";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addResortAction, canRemoveAction, removeResortAction } from "@/app/actions";
import { PassTags } from "./ui";
import type { PassTag } from "@/lib/api";

type Hit = {
  path: string;
  name: string;
  region: string;
  country: string;
  tracked_id: string | null;
  passes?: PassTag[];
};

export function AddResort({ units }: { units: string }) {
  const router = useRouter();
  const { isSignedIn } = useAuth();
  const inputId = useId();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [searching, setSearching] = useState(false);
  const [status, setStatus] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const seq = useRef(0);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounced search, run from the input's change handler.
  function onQuery(value: string) {
    setQ(value);
    if (timer.current) clearTimeout(timer.current);
    const term = value.trim();
    const mine = ++seq.current;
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
        if (mine === seq.current) setHits(data.results ?? []);
      } catch {
        if (mine === seq.current) setHits([]);
      } finally {
        if (mine === seq.current) setSearching(false);
      }
    }, 250);
  }

  function add(hit: Hit) {
    setAdding(hit.path);
    setStatus({ kind: "info", text: `Adding ${hit.name}: reading its location and elevations…` });
    startTransition(async () => {
      const result = await addResortAction(hit.path);
      setAdding(null);
      if ("error" in result) {
        setStatus({ kind: "error", text: result.error });
        return;
      }
      setStatus({ kind: "info", text: `${result.name} added. Its forecast is being scored now.` });
      onQuery("");
      router.refresh();
    });
  }

  return (
    <section className="card add-resort" aria-labelledby={`${inputId}-h`}>
      <h2 id={`${inputId}-h`}>Add a resort</h2>
      <p className="muted small">
        Search 389 resorts in the US and Canada. Added resorts get the same 7-day forecast and scores.
        {isSignedIn === false && " Sign in with Google or Apple to add one."}
      </p>
      <label htmlFor={inputId} className="sr-only">
        Resort name or state
      </label>
      <input
        id={inputId}
        className="search"
        type="search"
        placeholder="Search by resort, state or province, e.g. Jackson Hole, Whistler, Vermont"
        value={q}
        onChange={(e) => onQuery(e.target.value)}
        autoComplete="off"
      />
      {status && (
        <p className={`status ${status.kind}`} role={status.kind === "error" ? "alert" : "status"}>
          {status.text}
        </p>
      )}
      {q.trim().length >= 2 && (
        <ul className="hits" aria-busy={searching}>
          {hits.length === 0 && !searching && <li className="muted small">No resorts match “{q.trim()}”.</li>}
          {hits.map((h) => (
            <li key={h.path}>
              <div>
                <div className="hit-name">{h.name}</div>
                <div className="muted small">
                  {h.region}, {h.country === "CA" ? "Canada" : "USA"} <PassTags passes={h.passes} compact />
                </div>
              </div>
              {h.tracked_id ? (
                <Link className="btn ghost" href={`/resorts/${h.tracked_id}?units=${units}`}>
                  Tracked · view
                </Link>
              ) : isSignedIn ? (
                <button className="btn" onClick={() => add(h)} disabled={adding !== null}>
                  {adding === h.path ? "Adding…" : "Add"}
                </button>
              ) : (
                <SignInButton mode="modal">
                  <button className="btn ghost">Sign in to add</button>
                </SignInButton>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function RemoveResort({
  id,
  name,
  units,
  addedBy,
}: {
  id: string;
  name: string;
  units: string;
  addedBy: string | null;
}) {
  const { isSignedIn, userId } = useAuth();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // The person who added the resort can remove it; admins are checked on the server.
  const [admin, setAdmin] = useState(false);
  const mine = !!userId && userId === addedBy;
  useEffect(() => {
    if (!isSignedIn || mine) return;
    let live = true;
    canRemoveAction(addedBy).then((ok) => live && setAdmin(ok));
    return () => {
      live = false;
    };
  }, [isSignedIn, mine, addedBy]);
  if (!isSignedIn || !(mine || admin)) return null;
  return (
    <div className="remove">
      <button
        className="btn ghost danger"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(`Remove ${name} from PowPred?`)) return;
          startTransition(async () => {
            const result = await removeResortAction(id, units);
            if (result?.error) setError(result.error);
          });
        }}
      >
        {pending ? "Removing…" : "Remove this resort"}
      </button>
      {error && (
        <span className="status error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
