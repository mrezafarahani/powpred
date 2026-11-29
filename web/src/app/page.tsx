import { Suspense } from "react";
import Link from "next/link";
import { getCompare, type CompareDay, type CompareRow } from "@/lib/api";
import { dayName, depth, monthDay, parseUnits, signed, snow, temp, weekday, type Units } from "@/lib/format";
import { ErrorCard, Legend, ScoreChip, UnitToggle, levelClass } from "@/components/ui";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <>
      <h1>Where to ski this week</h1>
      <p className="lede">
        Each day gets a 0–100 score, worked out one day at a time from the day before: new snow, melting and
        overnight refreezing change the snow surface, then base depth, open terrain, wind and visibility are added.
        Resorts are ranked by their week.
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
  const localDate = data.resorts[0]?.local_date;
  const startsTomorrow = data.resorts.some((r) => r.starts_tomorrow);

  return (
    <section className="card" aria-labelledby="ranking">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <h2 id="ranking" style={{ margin: 0 }}>7-day ski scores</h2>
        <UnitToggle path="/" units={units} />
      </div>
      {startsTomorrow && (
        <p className="muted small" style={{ marginTop: 0 }}>
          Today&apos;s ski day is over, so the 7 days start tomorrow. Tonight&apos;s weather is already counted.
        </p>
      )}
      <p className="swipe-hint">Swipe the table to see all 7 days →</p>
      <div className="grid-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th className="rank">#</th>
              <th className="name-h">Resort</th>
              <th>Base</th>
              <th>Week</th>
              <th className="col-today">Today</th>
              {dates.map((d) => (
                <th key={d} className="day" scope="col">
                  <b>{dayName(d, localDate)}</b>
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
        Each day is worked out from the day before: overnight snow raises the next day&apos;s score, while a day above
        freezing followed by a cold night leaves the snow firm or icy and lowers it. Cells show the score and what
        happens that day (❄ new snow, ☀ melting, ◆ refrozen surface). 50 or more means the day is skiable. Week
        score = 40% best day + 40% average + 20% share of days scoring 70+.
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
      <td className="meta">{depth(r.base_cm, units)}</td>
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
        const change = d.score_change !== null ? ` ${signed(d.score_change)} vs day before` : "";
        const tip = [
          `${r.name} · ${weekday(date)} ${monthDay(date)}`,
          `${d.label}${d.score !== null ? ` (${d.score})` : ""}${change}`,
          `Surface: ${d.surface}`,
          `New snow: ${snow(d.new_snow_cm, units)}`,
          `High ${temp(d.high_c, units)} · overnight low ${temp(d.overnight_low_c, units)}`,
          `Base: ${depth(d.base_cm, units)}`,
        ].join("\n");
        return (
          <td key={date}>
            <Link
              href={href}
              className={`cell ${levelClass(d.score)}`}
              data-tip={tip}
              aria-label={tip.replace(/\n/g, ", ")}
            >
              <b>{d.score ?? "–"}</b>
              <span>{d.score === null ? d.label : dayEvent(d, units)}</span>
            </Link>
          </td>
        );
      })}
    </tr>
  );
}

/** The one thing that matters most that day, for the small line in the cell. */
function dayEvent(d: CompareDay, units: Units): string {
  if (d.snows) return `❄ ${snow(d.new_snow_cm, units)}`;
  if (d.refreezes) return "◆ refrozen";
  if (d.melts) return `☀ ${temp(d.high_c, units)}`;
  return d.surface.split(" ")[0].replace(",", "");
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
