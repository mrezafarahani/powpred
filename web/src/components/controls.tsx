"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { PASS_OPTIONS, SORTS, type PassFilter, type SortKey } from "@/lib/sorts";
import { track } from "@vercel/analytics";
import { AddResort } from "./add-resort";

type Filters = { sort: SortKey; day: string; state: string; pass: PassFilter[]; view: string };

export function Controls({
  units,
  sort,
  day,
  state,
  pass,
  days,
  states,
  passCounts,
  shown,
  total,
  view,
  signedIn,
  myCount,
  featuredCount,
  mine,
}: Filters & {
  mine: string[];
  signedIn: boolean;
  myCount: number;
  featuredCount: number;
  units: string;
  days: { value: string; label: string }[];
  states: string[];
  passCounts: Record<PassFilter, number>;
  shown: number;
  total: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Show the new choices immediately while the filtered page loads.
  const [shownFilters, setShownFilters] = useOptimistic<Filters>({ sort, day, state, pass, view });

  function go(next: Partial<Filters>) {
    const v = { ...shownFilters, ...next };
    for (const [k, val] of Object.entries(next)) track("filter_change", { control: k, value: Array.isArray(val) ? val.join(",") || "any" : val || "any" });
    const p = new URLSearchParams({ units });
    if (v.sort !== "week") p.set("sort", v.sort);
    if (v.day) p.set("day", v.day);
    if (v.state) p.set("state", v.state);
    if (v.pass.length) p.set("pass", v.pass.join(","));
    if (v.view) p.set("view", v.view);
    startTransition(() => {
      setShownFilters(v);
      router.replace(`/?${p.toString()}`, { scroll: false });
    });
  }

  function togglePass(key: PassFilter, on: boolean) {
    const cur = shownFilters.pass;
    const nextPass = on ? [...cur, key] : cur.filter((k) => k !== key);
    go({ pass: PASS_OPTIONS.map((o) => o.key).filter((k) => nextPass.includes(k)) });
  }

  const f = shownFilters;
  const passSummary =
    f.pass.length === 0 ? "Any pass" : PASS_OPTIONS.filter((o) => f.pass.includes(o.key)).map((o) => o.label).join(", ");
  const filtered = f.day || f.state || f.pass.length > 0;

  return (
    <form className="controls" aria-busy={pending} onSubmit={(e) => e.preventDefault()}>
      <AddResort units={units} mine={mine} />
      {signedIn && (
        <label>
          Show
          <select value={f.view} onChange={(e) => go({ view: e.target.value })}>
            <option value="">My resorts ({myCount})</option>
            <option value="featured">Featured ({featuredCount})</option>
          </select>
        </label>
      )}
      <label>
        Sort by
        <select value={f.sort} onChange={(e) => go({ sort: e.target.value as SortKey })}>
          {SORTS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Skiable on
        <select value={f.day} onChange={(e) => go({ day: e.target.value })}>
          <option value="">Any day</option>
          {days.map((d) => (
            <option key={d.value} value={d.value}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        State / province
        <select value={f.state} onChange={(e) => go({ state: e.target.value })}>
          <option value="">All</option>
          {states.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      <div className="ctl">
        <span className="ctl-label" id="pass-label">
          Pass
        </span>
        <details className="multi">
          <summary aria-labelledby="pass-label">{passSummary}</summary>
          <fieldset aria-labelledby="pass-label">
            {PASS_OPTIONS.map((o) => (
              <label key={o.key} className="check">
                <input
                  type="checkbox"
                  checked={f.pass.includes(o.key)}
                  onChange={(e) => togglePass(o.key, e.target.checked)}
                />
                <span className={`pass pass-${o.key}`}>{o.label}</span>
                <span className="muted small">{passCounts[o.key]}</span>
              </label>
            ))}
          </fieldset>
        </details>
      </div>
      {filtered && (
        <button type="button" className="btn ghost reset" onClick={() => go({ day: "", state: "", pass: [] })}>
          Clear filters
        </button>
      )}
      <span className="count">{shown === total ? `${total} resorts` : `${shown} of ${total} resorts`}</span>
    </form>
  );
}
