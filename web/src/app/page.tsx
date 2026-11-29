import { Suspense } from "react";
import Link from "next/link";
import { getCompare, type CompareRow } from "@/lib/api";
import { monthDay, parseUnits, snow, weekday, type Units } from "@/lib/format";
import { ErrorCard, Legend, ScoreChip, UnitToggle, levelClass } from "@/components/ui";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <>
      <h1>Where to ski this week</h1>
      <p className="lede">
        Each day gets a 0–100 score from fresh snow, snowpack, open terrain, temperature, rain and wind at the
        resort&apos;s own elevation. Resorts are ranked by their week.
      </p>
      <Suspense fallback={<GridSkeleton />}>
        <Ranking searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Ranking({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const units = parseUnits((await searchParams).units);
  let data;
  try {
    data = await getCompare();
  } catch (e) {
    return <ErrorCard message={e instanceof Error ? e.message : "Unknown error"} />;
  }
  // Resorts in different time zones can start on different dates; use the union.
  const dates = [...new Set(data.resorts.flatMap((r) => r.days.map((d) => d.date)))].sort();
  const today = data.resorts[0]?.days[0]?.date;

  return (
    <section className="card" aria-labelledby="ranking">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <h2 id="ranking" style={{ margin: 0 }}>7-day ski scores</h2>
        <UnitToggle path="/" units={units} />
      </div>
      <p className="swipe-hint">Swipe the table to see all 7 days →</p>
      <div className="grid-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th className="rank">#</th>
              <th className="name-h">Resort</th>
              <th>Week</th>
              <th className="col-today">Today</th>
              {dates.map((d) => (
                <th key={d} className="day" scope="col">
                  <b>{d === today ? "Today" : weekday(d)}</b>
                  {monthDay(d)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.resorts.map((r) => (
              <Row key={r.resort_id} r={r} dates={dates} units={units} />
            ))}
          </tbody>
        </table>
      </div>
      <Legend />
      <p className="muted small" style={{ marginBottom: 0 }}>
        Cells show the day&apos;s score and the forecast new snow. A score of 50 or more means the day is skiable.
        Week score = 40% best day + 40% average + 20% share of days scoring 70+.
      </p>
    </section>
  );
}

function Row({ r, dates, units }: { r: CompareRow; dates: string[]; units: Units }) {
  const byDate = new Map(r.days.map((d) => [d.date, d]));
  const href = `/resorts/${r.resort_id}?units=${units}`;
  return (
    <tr>
      <td className="meta rank">{r.rank}</td>
      <td className="meta name">
        <Link href={href}>{r.name}</Link>
        {r.confidence < 0.8 && (
          <div className="muted small" title="Fewer sources or missing fields for this resort">
            Lower data confidence
          </div>
        )}
      </td>
      <td className="meta week">
        {r.week.score ?? "–"}
        <small>{r.week.label}</small>
      </td>
      <td className="meta col-today">
        <ScoreChip score={r.today.score} label={r.today.label} />
      </td>
      {dates.map((date) => {
        const d = byDate.get(date);
        if (!d) return <td key={date} aria-label="No forecast" />;
        const tip = `${r.name} · ${weekday(date)} ${monthDay(date)}\n${d.label}${d.score !== null ? ` (${d.score})` : ""}\nNew snow: ${snow(d.new_snow_cm, units)}`;
        return (
          <td key={date}>
            <Link
              href={href}
              className={`cell ${levelClass(d.score)}`}
              data-tip={tip}
              aria-label={tip.replace(/\n/g, ", ")}
            >
              <b>{d.score ?? "–"}</b>
              <span>{d.score === null ? d.label : `❄ ${snow(d.new_snow_cm, units)}`}</span>
            </Link>
          </td>
        );
      })}
    </tr>
  );
}

function GridSkeleton() {
  return (
    <div className="card" aria-busy="true" aria-label="Loading scores">
      <div className="skeleton" style={{ height: 24, width: 180, marginBottom: 16 }} />
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="skeleton" style={{ height: 56, marginBottom: 4 }} />
      ))}
    </div>
  );
}
