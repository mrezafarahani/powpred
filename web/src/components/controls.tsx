"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { SORTS, type SortKey } from "@/lib/sorts";

export function Controls({
  units,
  sort,
  day,
  state,
  days,
  states,
  shown,
  total,
}: {
  units: string;
  sort: SortKey;
  day: string;
  state: string;
  days: { value: string; label: string }[];
  states: string[];
  shown: number;
  total: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function go(next: { sort?: string; day?: string; state?: string }) {
    const p = new URLSearchParams({ units });
    const v = { sort, day, state, ...next };
    if (v.sort && v.sort !== "week") p.set("sort", v.sort);
    if (v.day) p.set("day", v.day);
    if (v.state) p.set("state", v.state);
    startTransition(() => router.replace(`/?${p.toString()}`, { scroll: false }));
  }

  const filtered = day || state;
  return (
    <form className="controls" aria-busy={pending} onSubmit={(e) => e.preventDefault()}>
      <label>
        Sort by
        <select value={sort} onChange={(e) => go({ sort: e.target.value })}>
          {SORTS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Skiable on
        <select value={day} onChange={(e) => go({ day: e.target.value })}>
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
        <select value={state} onChange={(e) => go({ state: e.target.value })}>
          <option value="">All</option>
          {states.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      {filtered && (
        <button type="button" className="btn ghost reset" onClick={() => go({ day: "", state: "" })}>
          Clear filters
        </button>
      )}
      <span className="count">
        {shown === total ? `${total} resorts` : `${shown} of ${total} resorts`}
      </span>
    </form>
  );
}
