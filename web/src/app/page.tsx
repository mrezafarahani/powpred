import { Suspense } from "react";
import Link from "next/link";
import { getCompare, type CompareDay, type CompareRow } from "@/lib/api";
import { dayName, depth, monthDay, parseUnits, signed, snow, temp, type Units } from "@/lib/format";
import { ErrorCard, Legend, levelClass } from "@/components/ui";
import { Hero } from "@/components/hero";
import { DayIcon, Layers, Snowflake, dayKind } from "@/components/icons";
import { AddResort } from "@/components/add-resort";
import { Controls } from "@/components/controls";
import { SORTS, parsePassFilter, type PassFilter, type SortKey } from "@/lib/sorts";
import { Bar, PassTags } from "@/components/ui";
import { TREND_ARROW, trendOf } from "@/lib/trend";
import { auth } from "@clerk/nextjs/server";
import { getEmailPref, getStars } from "@/lib/stars";
import { EmailToggle } from "@/components/email-toggle";
import { StarButton } from "@/components/star";
import { ShareButton } from "@/components/share";
import { shareLine } from "@/lib/share-text";
import { SITE_URL } from "@/lib/site";
import { FEATURED } from "@/lib/featured";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <HomeContent searchParams={searchParams} />
    </Suspense>
  );
}

const weekSnow = (r: CompareRow) => r.days.reduce((s, d) => s + (d.new_snow_cm ?? 0), 0);
const bestDay = (r: CompareRow) => Math.max(-1, ...r.days.map((d) => d.score ?? -1));
const trendValue = (r: CompareRow) => trendOf(r.days.map((d) => d.score))?.perDay ?? -99;

const SORT_VALUE: Record<SortKey, (r: CompareRow) => number> = {
  week: (r) => r.week.score ?? -1,
  next: (r) => r.days[0]?.score ?? -1,
  best: bestDay,
  snow: weekSnow,
  base: (r) => r.base_cm ?? -1,
  terrain: (r) => r.runs_open_pct ?? -1,
  trend: trendValue,
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function HomeContent({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const sp = await searchParams;
  const units = parseUnits(sp.units);
  const sortParam = one(sp.sort);
  const sort: SortKey = SORTS.some((s) => s.key === sortParam) ? (sortParam as SortKey) : "week";
  const dayFilter = one(sp.day);
  const stateFilter = one(sp.state);
  const passFilter = parsePassFilter(one(sp.pass));
  const { userId } = await auth();
  const [stars, emailOn] = userId ? await Promise.all([getStars(userId), getEmailPref(userId)]) : [[], false];
  // Signed out: the featured resorts. Signed in: your own page, or the featured ones on request.
  const mineView = !!userId && one(sp.view) !== "featured";
  const ids = mineView ? stars : FEATURED;
  let data;
  try {
    data = await getCompare([...ids].sort());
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

  const starred = new Set(stars);
  const pool = data.resorts;
  const localDate = pool[0]?.local_date;
  const first = pool[0]?.days[0]?.date;
  const last = pool[0]?.days.at(-1)?.date;
  const top = pool[0];
  const topBest = top?.days.find((d) => d.date === top.week.best_day);
  const snowiest = [...pool].sort((a, b) => weekSnow(b) - weekSnow(a))[0];

  const allDates = [...new Set(pool.flatMap((r) => r.days.map((d) => d.date)))].sort();
  const statesOf = (r: CompareRow) => (r.state ?? "").split("/").map((x) => x.trim()).filter(Boolean);
  const states = [...new Set(pool.flatMap(statesOf))].sort();
  const passKeys = (r: CompareRow): PassFilter[] =>
    r.passes && r.passes.length ? r.passes.map((p) => p.pass) : ["none"];
  const passCounts = { epic: 0, ikon: 0, none: 0 } as Record<PassFilter, number>;
  pool.forEach((r) => passKeys(r).forEach((k) => passCounts[k]++));
  const shown = pool
    .filter((r) => !stateFilter || statesOf(r).includes(stateFilter))
    .filter((r) => passFilter.length === 0 || passKeys(r).some((k) => passFilter.includes(k)))
    .filter((r) => !dayFilter || (r.days.find((d) => d.date === dayFilter)?.score ?? 0) >= 50)
    .sort((a, b) => SORT_VALUE[sort](b) - SORT_VALUE[sort](a) || a.rank - b.rank);
  const dayLabel = dayFilter ? `${dayName(dayFilter, localDate)} ${monthDay(dayFilter)}` : "";

  return (
    <>
      <Hero
        path="/"
        units={units}
        eyebrow={first && last ? `7-day ski forecast · ${monthDay(first)} – ${monthDay(last)}` : "7-day ski forecast"}
        title={mineView ? "Your resorts this week" : "Where to ski this week"}
      >
        <p className="hero-lede">
          Every day is scored from the day before: overnight snow lifts the next day, a warm day followed by a hard
          freeze leaves the snow icy. Forecasts are taken at each resort&apos;s own base, mid and summit.
        </p>
        {top && (
          <div className="highlight">
            <div>
              <div className="label">{mineView ? "Best of your resorts" : "Best this week"}</div>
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
        {pool.some((r) => r.starts_tomorrow) && (
          <p className="note" style={{ margin: "0 2px 12px", color: "var(--hero-ink-2)" }}>
            Today&apos;s ski day is over, so the week starts tomorrow. Tonight&apos;s weather is already counted.
          </p>
        )}
        <Controls
          units={units}
          sort={sort}
          day={dayFilter}
          state={stateFilter}
          pass={passFilter}
          passCounts={passCounts}
          days={allDates.map((d) => ({ value: d, label: `${dayName(d, localDate)} ${monthDay(d)}` }))}
          states={states}
          shown={shown.length}
          total={pool.length}
          view={mineView ? "" : "featured"}
          signedIn={!!userId}
          myCount={mineView ? pool.length : stars.length}
          featuredCount={FEATURED.length}
        />
        {mineView && pool.length === 0 ? (
          <div className="card empty">
            Your page is empty. Search below to add resorts, or switch Show to Featured.
          </div>
        ) : shown.length === 0 ? (
          <div className="card empty">
            No resorts match{dayLabel ? ` — none score 50+ on ${dayLabel}` : ""}. Try another day or clear the filters.
          </div>
        ) : (
          <div className="resort-grid">
            {shown.map((r, i) => (
              <ResortCard
                key={r.resort_id}
                r={r}
                position={i + 1}
                units={units}
                localDate={localDate}
                highlight={dayFilter}
                starred={starred.has(r.resort_id)}
              />
            ))}
          </div>
        )}
        <Legend />
        <p className="note">
          Score 50+ is skiable. ▲/▼ show a rise or fall of 3+ points from the day before; the badge shows the direction
          of the whole week. Week score = 40% best day + 40% average + 20% share of days scoring 70+.
        </p>
        <AddResort units={units} mine={stars} />
        {userId && <EmailToggle on={emailOn} />}
      </main>
    </>
  );
}

function ResortCard({
  r,
  position,
  units,
  localDate,
  highlight,
  starred,
}: {
  r: CompareRow;
  position: number;
  units: Units;
  localDate?: string;
  highlight?: string;
  starred: boolean;
}) {
  const total = weekSnow(r);
  const trend = trendOf(r.days.map((d) => d.score));
  const notOpen = r.season_open_date && localDate && r.season_open_date.slice(0, 10) > localDate;
  return (
    <div className="rc-wrap">
    <Link href={`/resorts/${r.resort_id}?units=${units}`} className="card resort-card">
      <div className="rc-top">
        <div className={`rank${position === 1 ? " first" : ""}`}>{position}</div>
        <div>
          <div className="rc-name">{r.name}</div>
          <div className="rc-sub">
            {r.state}
            {r.confidence < 0.8 ? " · fewer data sources" : ""}
            {r.custom && <span className="badge">Added</span>}
          </div>
          <div className="rc-passes">
            <PassTags passes={r.passes} />
          </div>
        </div>
        <div className="week">
          <div className="n">{r.week.score ?? "–"}</div>
          <div className="l">Week · {r.week.label}</div>
          {trend && (
            <span
              className={`trend ${trend.dir}`}
              title={`Scores change by ${trend.perDay >= 0 ? "+" : ""}${trend.perDay.toFixed(1)} points a day on average over the 7 days`}
            >
              {TREND_ARROW[trend.dir]} {trend.label}
            </span>
          )}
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
      <div className="rc-terrain" title={notOpen ? "Not open yet: latest report" : "From the latest snow report"}>
        <span>Runs</span>
        <Bar value={r.runs_open_pct ?? 0} max={100} />
        <b>{r.runs_open_pct != null ? `${Math.round(r.runs_open_pct)}%` : "–"}</b>
        <span>Lifts</span>
        <Bar value={r.lifts_open_pct ?? 0} max={100} />
        <b>{r.lifts_open_pct != null ? `${Math.round(r.lifts_open_pct)}%` : "–"}</b>
      </div>
      {notOpen && (
        <div className="rc-sub" style={{ margin: "-6px 0 12px" }}>
          Opens {monthDay(r.season_open_date!.slice(0, 10))}
        </div>
      )}
      <div className="strip" role="list" aria-label={`${r.name} next 7 days`}>
        {r.days.map((d) => (
          <StripDay key={d.date} d={d} units={units} localDate={localDate} name={r.name} highlight={d.date === highlight} />
        ))}
      </div>
    </Link>
    <StarButton resortId={r.resort_id} name={r.name} starred={starred} className="rc-star" />
    <div className="rc-actions">
      <ShareButton
        resortId={r.resort_id}
        url={`${SITE_URL}/resorts/${r.resort_id}?units=${units}`}
        title={`${r.name} ski forecast`}
        text={shareLine(r, units)}
      />
    </div>
    </div>
  );
}

function StripDay({
  d,
  units,
  localDate,
  name,
  highlight,
}: {
  d: CompareDay;
  units: Units;
  localDate?: string;
  name: string;
  highlight?: boolean;
}) {
  const ch = d.score_change;
  const dir = ch === null || ch === undefined || Math.abs(ch) < 3 ? null : ch > 0 ? "up" : "down";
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
    ...(d.caps ?? []).map((c) => `Capped: ${c}`),
    ...(d.notes ?? []),
  ].join("\n");
  return (
    <div
      className={`sday k-${kind}`}
      role="listitem"
      data-tip={tip}
      aria-label={tip.replace(/\n/g, ", ")}
      style={highlight ? { outline: "2px solid var(--accent)", outlineOffset: -2 } : undefined}
    >
      <span className="wd">{short}</span>
      <span className="ic">
        <DayIcon kind={kind} size={18} />
      </span>
      <span className={`sc ${levelClass(d.score)}`}>{d.score ?? "–"}</span>
      <span className={`tr ${dir ?? ""}`} aria-hidden="true">
        {dir ? `${dir === "up" ? "▲" : "▼"}${Math.abs(ch!)}` : ""}
      </span>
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
