import Link from "next/link";
import { LEVELS, level, type Units } from "@/lib/format";
import type { Label, PassTag } from "@/lib/api";
import { Cloud, Drop, Ice, Snowflake, Sun } from "./icons";

export function levelClass(score: number | null | undefined): string {
  const l = level(score);
  return l === null ? "lv lv-none" : `lv lv-${l}`;
}

export function ScoreChip({ score, label }: { score: number | null; label: Label }) {
  return (
    <span className={`chip ${levelClass(score)}`}>
      {score ?? "–"}
      <small>{label}</small>
    </span>
  );
}

export function UnitToggle({ path, units }: { path: string; units: Units }) {
  return (
    <nav className="toggle" aria-label="Units">
      <Link href={`${path}?units=imperial`} aria-current={units === "imperial"} scroll={false}>
        °F · in
      </Link>
      <Link href={`${path}?units=metric`} aria-current={units === "metric"} scroll={false}>
        °C · cm
      </Link>
    </nav>
  );
}

export function Legend() {
  return (
    <div className="legend" aria-label="Legend">
      {LEVELS.map((l, i) => (
        <span key={l.label}>
          <i className={`lv lv-${i}`} />
          {l.label} <span className="muted">{l.range}</span>
        </span>
      ))}
      <span className="k"><Snowflake size={14} /> new snow</span>
      <span className="k"><Sun size={14} /> above freezing</span>
      <span className="k"><Ice size={14} /> refrozen</span>
      <span className="k"><Drop size={14} /> rain</span>
      <span className="k"><Cloud size={14} /> no change</span>
      <span className="k"><span className="tr up">▲</span>/<span className="tr down">▼</span> vs day before</span>
    </div>
  );
}

export function Bar({ value, max }: { value: number; max: number }) {
  const w = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="track" aria-hidden="true">
      <div className="fill" style={{ width: `${w}%` }} />
    </div>
  );
}

export function ErrorCard({ message }: { message: string }) {
  return (
    <div className="card" role="alert">
      <h2 style={{ marginTop: 0 }}>Couldn&apos;t load data</h2>
      <p className="muted">{message}</p>
      <p className="muted small">The conditions service may be waking up. Reload the page in a few seconds.</p>
    </div>
  );
}

/** "Epic" / "Ikon" chips, or "No major pass". */
export function PassTags({ passes, compact = false }: { passes?: PassTag[]; compact?: boolean }) {
  if (!passes || passes.length === 0) {
    return <span className="pass pass-none">{compact ? "No pass" : "No major pass"}</span>;
  }
  return (
    <>
      {passes.map((p) => (
        <span key={p.pass} className={`pass pass-${p.pass}`} title={`${p.name}: ${p.access}`}>
          {p.pass === "epic" ? "Epic" : "Ikon"}
          {p.access.startsWith("up to") && <small> · 7 days</small>}
        </span>
      ))}
    </>
  );
}
