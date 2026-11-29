import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ApiError, getResortDetail, getWebcams, type DayScore, type ForecastDay } from "@/lib/api";
import { camAge, camTitle, freshCams } from "@/lib/webcams";
import { WebcamGrid } from "@/components/webcams";
import {
  dayName,
  depth,
  elevation,
  localizeText,
  monthDay,
  parseUnits,
  pct,
  rain,
  signed,
  signedSnow,
  snow,
  temp,
  wind,
  type Units,
} from "@/lib/format";
import { Bar, ErrorCard, PassTags, ScoreChip, levelClass } from "@/components/ui";
import { Hero } from "@/components/hero";
import { RemoveResort } from "@/components/add-resort";
import { StarButton } from "@/components/star";
import { ShareButton } from "@/components/share";
import { shareLine } from "@/lib/share-text";
import { SITE_URL } from "@/lib/site";
import { auth } from "@clerk/nextjs/server";
import { getStars } from "@/lib/stars";
import { TREND_ARROW, trendOf } from "@/lib/trend";
import { DayIcon, Layers, Lift, Snowflake, Thermo, Trail, Wind, dayKind } from "@/components/icons";

// Built-in resorts are prerendered; resorts added later render on demand.
const BUILT_IN = ["park-city", "vail", "northstar", "heavenly", "mammoth"];

export function generateStaticParams() {
  return BUILT_IN.map((id) => ({ id }));
}

const COMPONENT_LABELS: Record<string, [string, string]> = {
  base_depth: ["Snow depth", "25%"],
  runs_open: ["Runs open", "25%"],
  lifts_open: ["Lifts open", "15%"],
  fresh_snow: ["Fresh snow (72h)", "15%"],
  snow_quality: ["Snow surface", "10%"],
  weather: ["Today's weather", "10%"],
};

export async function generateMetadata({ params }: PageProps<"/resorts/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!/^[a-z0-9-]{1,80}$/.test(id)) return {};
  const data = await getResortDetail(id).catch(() => null);
  if (!data) return {};
  const line = shareLine({ name: data.resort.name, local_date: data.score.local_date, week: data.score.week, days: data.score.days }, "imperial");
  return {
    title: `${data.resort.name} ski forecast`,
    description: line.replace(/ Via PowPred:$/, ""),
  };
}

export default function ResortPage({ params, searchParams }: PageProps<"/resorts/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <Detail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Detail({
  params,
  searchParams,
}: {
  params: PageProps<"/resorts/[id]">["params"];
  searchParams: PageProps<"/resorts/[id]">["searchParams"];
}) {
  const { id } = await params;
  if (!/^[a-z0-9-]{1,80}$/.test(id)) notFound();
  const units = parseUnits((await searchParams).units);
  const { userId } = await auth();
  let data;
  let stars: string[] = [];
  const camsPromise = getWebcams(id);
  try {
    [data, stars] = await Promise.all([getResortDetail(id), userId ? getStars(userId) : Promise.resolve([])]);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    return (
      <>
        <Hero path={`/resorts/${id}`} units={units} title="Resort" back />
        <div className="container body">
          <ErrorCard message={e instanceof Error ? e.message : "Unknown error"} />
        </div>
      </>
    );
  }
  if (!data) notFound();
  const { resort, score, conditions: c, forecast } = data;
  const fcByDate = new Map(forecast.days.map((d) => [d.date, d]));
  const depthNote =
    c.scoring_depth_from && c.scoring_depth_from !== "base_depth"
      ? `No base depth reported; mid-mountain`
      : `Mid ${depth(c.mid_depth_cm, units)} · summit ${depth(c.summit_depth_cm, units)}`;
  const warnings = [...score.today.caps, ...score.today.notes, ...c.warnings];
  const weekSnow = score.days.reduce((s, d) => s + (d.new_snow_cm ?? 0), 0);
  const best = score.days.find((d) => d.date === score.week.best_day);
  const trend = trendOf(score.days.map((d) => d.score));
  const camData = await camsPromise;
  const fresh = freshCams(camData?.webcams);
  const cams = fresh.map((c) => ({
    id: c.id,
    title: camTitle(c.title, resort.name),
    age: camAge(c.age_hours),
    image: c.image,
    thumbnail: c.thumbnail,
    video: c.video,
  }));
  const lead = cams[0];

  return (
    <>
      <Hero
        path={`/resorts/${resort.id}`}
        units={units}
        back
        eyebrow={`${resort.state} · ${elevation(resort.elevation_m.base, units)} → ${elevation(resort.elevation_m.summit, units)}`}
        title={resort.name}
        photo={lead ? { src: lead.image, caption: `${lead.title} · ${lead.age}` } : undefined}
      >
        <div className="hero-passes">
          <PassTags passes={resort.passes} />
          <StarButton resortId={resort.id} name={resort.name} starred={stars.includes(resort.id)} />
          <ShareButton
            resortId={resort.id}
            url={`${SITE_URL}/resorts/${resort.id}?units=${units}`}
            title={`${resort.name} ski forecast`}
            text={shareLine({ name: resort.name, local_date: score.local_date, week: score.week, days: score.days }, units)}
            className="on-hero"
          />
        </div>
        <div className="highlight">
          <div>
            <div className="label">This week</div>
            <div className="big">
              {score.week.score ?? "–"} · {score.week.label}
            </div>
          </div>
          {best && (
            <span className="stat">
              Best day {dayName(best.date, score.local_date)} · {best.score}
            </span>
          )}
          <span className="stat">
            <Snowflake size={16} /> {snow(weekSnow, units)} of new snow
          </span>
          {trend && (
            <span className="stat">
              {TREND_ARROW[trend.dir]} {trend.label} ({trend.perDay >= 0 ? "+" : ""}
              {trend.perDay.toFixed(1)} a day)
            </span>
          )}
        </div>
      </Hero>

      <main className="container body">
        <section className="stats" aria-label="Current conditions">
          <div className="stat-tile">
            <div className="k">Today</div>
            <div className="v">
              {score.today.score ?? "–"}
              <span className={`chip ${levelClass(score.today.score)}`}>{score.today.label}</span>
            </div>
            <div className="s">{score.today.surface ?? "—"}</div>
            {lead && (
              <figure className="today-cam">
                {/* eslint-disable-next-line @next/next/no-img-element -- hotlinked webcam snapshot */}
                <img src={lead.thumbnail} alt={`${lead.title} webcam`} loading="lazy" />
                <figcaption>
                  {lead.title} · {lead.age}
                </figcaption>
              </figure>
            )}
          </div>
          <div className="stat-tile">
            <div className="k"><Layers size={14} /> Snow depth</div>
            <div className="v">{depth(c.scoring_depth_cm, units)}</div>
            <div className="s">{depthNote}</div>
          </div>
          <div className="stat-tile">
            <div className="k"><Trail size={14} /> Runs open</div>
            <div className="v">{pct(c.runs_open_pct)}</div>
            <div className="s">
              {c.runs_open ?? "–"} of {c.runs_total ?? "–"}
            </div>
          </div>
          <div className="stat-tile">
            <div className="k"><Lift size={14} /> Lifts open</div>
            <div className="v">{pct(c.lifts_open_pct)}</div>
            <div className="s">
              {c.lifts_open ?? "–"} of {c.lifts_total ?? "–"}
            </div>
          </div>
          <div className="stat-tile">
            <div className="k"><Snowflake size={14} /> Last 72 hours</div>
            <div className="v">{snow(c.new_snow_72h_cm, units)}</div>
            <div className="s">24h: {snow(c.new_snow_24h_cm, units)}</div>
          </div>
          {c.natural_snow?.snow_depth_cm != null && (
            <div className="stat-tile">
              <div className="k">Natural snowpack</div>
              <div className="v">{depth(c.natural_snow.snow_depth_cm, units)}</div>
              <div className="s">SNOTEL, {c.natural_snow.date ? monthDay(c.natural_snow.date) : "–"}</div>
            </div>
          )}
        </section>

        {warnings.length > 0 && (
          <div className="notice" role="status">
            <strong>Heads up</strong>
            <ul>
              {warnings.map((w) => (
                <li key={w}>{localizeText(w, units).replace(/^(\d{4}-\d{2}-\d{2}):/, (_, d) => `${dayName(d, score.local_date)} ${monthDay(d)}:`)}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="section-head">
          <h2>Next 7 days, one day at a time</h2>
          <span className="muted small">
            {score.starts_tomorrow ? "Starts tomorrow; tonight is already counted" : "Starting today"}
          </span>
        </div>
        <div className="days">
          {score.days.map((d) => (
            <DayCard key={d.date} day={d} fc={fcByDate.get(d.date)} localDate={score.local_date} units={units} />
          ))}
        </div>
        <p className="note">
          Each day starts from the snow surface the day before. New snow adds points; a day above freezing followed by
          a cold night refreezes the snow and takes points away; grooming and skier traffic move the surface back
          toward packed powder. Surface and temperatures are at mid-mountain; new snow is 4 pm to 4 pm.
        </p>

        {cams.length > 0 && (
          <>
            <div className="section-head">
              <h2>Live cams</h2>
              <span className="muted small">
                {cams.length} camera{cams.length === 1 ? "" : "s"} · newest {cams[0].age}
              </span>
            </div>
            <WebcamGrid cams={cams} sourceUrl={camData?.source_url ?? null} hidden={(camData?.webcams.length ?? 0) - fresh.length} />
          </>
        )}

        <div className="section-head">
          <h2>Why today scores {score.today.score ?? "–"}</h2>
          <span className="muted small">Confidence {Math.round(c.confidence * 100)}% · {c.sources.join(", ")}</span>
        </div>
        <section className="card">
          <div className="bars">
            {Object.entries(COMPONENT_LABELS).map(([key, [label, weight]]) => {
              const v = score.today.components[key];
              return (
                <div key={key} style={{ display: "contents" }}>
                  <div className="lab">
                    {label}
                    <small>{weight}</small>
                  </div>
                  <Bar value={v ?? 0} max={100} />
                  <div className="val">{v ?? "–"}</div>
                </div>
              );
            })}
          </div>
        </section>
        {resort.custom && <RemoveResort id={resort.id} name={resort.name} units={units} />}
        <p className="note">
          Snow report updated{" "}
          {c.reported_at
            ? new Date(c.reported_at).toLocaleString("en-US", { timeZone: resort.timezone, dateStyle: "medium", timeStyle: "short" })
            : "–"}{" "}
          (resort time).
        </p>
      </main>
    </>
  );
}

function DayCard({
  day,
  fc,
  localDate,
  units,
}: {
  day: DayScore;
  fc: ForecastDay | undefined;
  localDate: string;
  units: Units;
}) {
  const kind = dayKind(day);
  const gust = fc?.bands.summit?.wind_gust_max_kmh ?? fc?.bands.mid?.wind_gust_max_kmh;
  const range = fc?.bands.mid?.new_snow_range_cm;
  return (
    <article className="day" aria-label={`${dayName(day.date, localDate)} ${monthDay(day.date)}`}>
      <div className="date">
        <div className="wd">{dayName(day.date, localDate)}</div>
        <div className="md">{monthDay(day.date)}</div>
      </div>
      <div className={`kind k-${kind}`}>
        <DayIcon kind={kind} size={22} />
      </div>
      <div className="surface">
        <div className="surface-name">{day.surface}</div>
        <div className="sbar" title="Snow surface score, carried from the day before">
          <Bar value={day.surface_score} max={100} />
          <span className="num">
            {day.surface_score} ({signed(day.surface_change)})
          </span>
        </div>
      </div>
      <div className="metrics">
        <div className="m" title={range ? `Weather models at mid: ${snow(range[0], units)} – ${snow(range[1], units)}` : undefined}>
          <span><Snowflake size={12} /> New snow</span>
          <b>{snow(day.new_snow_cm, units)}</b>
        </div>
        <div className="m">
          <span><Thermo size={12} /> High · low</span>
          <b>
            {temp(day.high_c, units)} · {temp(day.overnight_low_c, units)}
          </b>
        </div>
        <div className="m">
          <span><Layers size={12} /> Base</span>
          <b>
            {depth(day.base_cm, units)}
            {day.base_change_cm ? (
              <>
                {" "}
                <span className="muted small">({signedSnow(day.base_change_cm, units)})</span>
              </>
            ) : null}
          </b>
        </div>
        <div className="m">
          <span><Wind size={12} /> Gusts</span>
          <b>{wind(gust, units)}</b>
        </div>
      </div>
      <div className="score-col">
        <ScoreChip score={day.score} label={day.label} />
        {day.score_change !== null && (
          <div className="delta">
            {day.score_change > 0 ? "▲" : day.score_change < 0 ? "▼" : "•"} {signed(day.score_change)} vs day before
          </div>
        )}
      </div>
      {(day.adjustments.length > 0 || day.caps.length > 0 || (day.notes?.length ?? 0) > 0 || day.rain_mm >= 0.5) && (
        <div className="why">
          {day.adjustments.map((a) => (
            <span key={a.reason}>
              <b>{signed(a.points)}</b> {localizeText(a.reason, units)}
            </span>
          ))}
          {day.caps.map((cap) => (
            <span key={cap}>
              <b>Capped</b> {localizeText(cap, units)}
            </span>
          ))}
          {(day.notes ?? []).map((n) => (
            <span key={n}>{n}</span>
          ))}
          {day.rain_mm >= 0.5 && !day.adjustments.some((a) => a.reason.startsWith("Rain")) && (
            <span>Rain {rain(day.rain_mm, units)}</span>
          )}
        </div>
      )}
    </article>
  );
}

function DetailSkeleton() {
  return (
    <>
      <header className="hero" aria-busy="true">
        <div className="hero-inner container">
          <div className="hero-bar">
            <span className="brand">PowPred</span>
          </div>
          <div className="skeleton" style={{ height: 44, width: 280, opacity: 0.3 }} />
          <div style={{ height: 70 }} />
        </div>
      </header>
      <main className="container body">
        <div className="stats">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 100 }} />
          ))}
        </div>
        <div className="days" style={{ marginTop: 28 }}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 96 }} />
          ))}
        </div>
      </main>
    </>
  );
}
