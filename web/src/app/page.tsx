import { Suspense } from "react";
import Link from "next/link";
import { getCompare, type CompareDay, type CompareRow } from "@/lib/api";
import { dayName, depth, monthDay, parseUnits, signed, snow, temp, type Units } from "@/lib/format";
import { ErrorCard, Legend, levelClass } from "@/components/ui";
import { Hero } from "@/components/hero";
import { DayIcon, Layers, Snowflake, dayKind } from "@/components/icons";
import { AddResort } from "@/components/add-resort";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <HomeContent searchParams={searchParams} />
    </Suspense>
  );
}

const weekSnow = (r: CompareRow) => r.days.reduce((s, d) => s + (d.new_snow_cm ?? 0), 0);

async function HomeContent({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const units = parseUnits((await searchParams).units);
  let data;
  try {
    data = await getCompare();
  } catch (e) {
    return (
      <>
        <Hero path="/" units={units} title="Where to ski this week" />
        <div className="container body">
          <ErrorCard message={e instanceof Error ? e.message : "Unknown error"} />
        </div>
      </>
    );
  }

  const localDate = data.resorts[0]?.local_date;
  const first = data.resorts[0]?.days[0]?.date;
  const last = data.resorts[0]?.days.at(-1)?.date;
  const top = data.resorts[0];
  const topBest = top?.days.find((d) => d.date === top.week.best_day);
  const snowiest = [...data.resorts].sort((a, b) => weekSnow(b) - weekSnow(a))[0];

  return (
    <>
      <Hero
        path="/"
        units={units}
        eyebrow={first && last ? `7-day ski forecast · ${monthDay(first)} – ${monthDay(last)}` : "7-day ski forecast"}
        title="Where to ski this week"
      >
        <p className="hero-lede">
          Every day is scored from the day before: overnight snow lifts the next day, a warm day followed by a hard
          freeze leaves the snow icy. Forecasts are taken at each resort&apos;s own base, mid and summit.
        </p>
        {top && (
          <div className="highlight">
            <div>
              <div className="label">Best this week</div>
              <div className="big">
                <Link href={`/resorts/${top.resort_id}?units=${units}`}>{top.name}</Link> · {top.week.score}
              </div>
            </div>
            {topBest && (
              <span className="stat">
                Best day {dayName(topBest.date, localDate)} · {topBest.score}
              </span>
            )}
            {snowiest && weekSnow(snowiest) >= 1 && (
              <span className="stat">
                <Snowflake size={16} /> Most snow: {snowiest.name}, {snow(weekSnow(snowiest), units)}
              </span>
            )}
          </div>
        )}
      </Hero>

      <main className="container body">
        {data.resorts.some((r) => r.starts_tomorrow) && (
          <p className="note" style={{ margin: "0 2px 12px", color: "var(--hero-ink-2)" }}>
            Today&apos;s ski day is over, so the week starts tomorrow. Tonight&apos;s weather is already counted.
          </p>
        )}
        <div className="resort-grid">
          {data.resorts.map((r) => (
            <ResortCard key={r.resort_id} r={r} units={units} localDate={localDate} />
          ))}
        </div>
        <Legend />
        <p className="note">
          Score 50+ is skiable. Week score = 40% best day + 40% average + 20% share of days scoring 70+. Hover a day
          for details, or open a resort for the day-by-day breakdown.
        </p>
        <AddResort units={units} />
      </main>
    </>
  );
}

function ResortCard({ r, units, localDate }: { r: CompareRow; units: Units; localDate?: string }) {
  const total = weekSnow(r);
  return (
    <Link href={`/resorts/${r.resort_id}?units=${units}`} className="card resort-card">
      <div className="rc-top">
        <div className={`rank${r.rank === 1 ? " first" : ""}`}>{r.rank}</div>
        <div>
          <div className="rc-name">{r.name}</div>
          <div className="rc-sub">
            {r.state}
            {r.confidence < 0.8 ? " · fewer data sources" : ""}
            {r.custom && <span className="badge">Added</span>}
          </div>
        </div>
        <div className="week">
          <div className="n">{r.week.score ?? "–"}</div>
          <div className="l">Week · {r.week.label}</div>
        </div>
      </div>
      <div className="rc-meta">
        <span>
          <Layers size={15} /> Base <b>{depth(r.base_cm, units)}</b>
        </span>
        <span>
          Today <b>{r.today.score ?? "–"}</b> {r.today.surface ? `· ${r.today.surface.toLowerCase()}` : ""}
        </span>
        <span>
          <Snowflake size={15} /> 7-day snow <b>{snow(total, units)}</b>
        </span>
      </div>
      <div className="strip" role="list" aria-label={`${r.name} next 7 days`}>
        {r.days.map((d) => (
          <StripDay key={d.date} d={d} units={units} localDate={localDate} name={r.name} />
        ))}
      </div>
    </Link>
  );
}

function StripDay({ d, units, localDate, name }: { d: CompareDay; units: Units; localDate?: string; name: string }) {
  const kind = dayKind(d);
  const day = dayName(d.date, localDate);
  const short = day === "Tomorrow" ? "Tmrw" : day === "Today" ? "Today" : day;
  const extra = d.snows ? snow(d.new_snow_cm, units) : d.melts ? temp(d.high_c, units) : "";
  const tip = [
    `${name} · ${day} ${monthDay(d.date)}`,
    `${d.label}${d.score !== null ? ` ${d.score}` : ""}${d.score_change !== null ? ` (${signed(d.score_change)})` : ""}`,
    `Surface: ${d.surface}`,
    `New snow ${snow(d.new_snow_cm, units)} · base ${depth(d.base_cm, units)}`,
    `High ${temp(d.high_c, units)} · overnight ${temp(d.overnight_low_c, units)}`,
  ].join("\n");
  return (
    <div className={`sday k-${kind}`} role="listitem" data-tip={tip} aria-label={tip.replace(/\n/g, ", ")}>
      <span className="wd">{short}</span>
      <span className="ic">
        <DayIcon kind={kind} size={18} />
      </span>
      <span className={`sc ${levelClass(d.score)}`}>{d.score ?? "–"}</span>
      <span className="ex">{extra || " "}</span>
    </div>
  );
}

function HomeSkeleton() {
  return (
    <>
      <header className="hero" aria-busy="true">
        <div className="hero-inner container">
          <div className="hero-bar">
            <span className="brand">PowPred</span>
          </div>
          <h1 className="hero-title">Where to ski this week</h1>
          <div style={{ height: 80 }} />
        </div>
      </header>
      <main className="container body">
        <div className="resort-grid">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 230 }} />
          ))}
        </div>
      </main>
    </>
  );
}
