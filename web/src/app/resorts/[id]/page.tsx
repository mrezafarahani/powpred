import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ApiError, getResortDetail, type DayScore, type ForecastDay } from "@/lib/api";
import { depth, elevation, localizeText, monthDay, parseUnits, pct, rain, snow, temp, weekday, wind, type Units } from "@/lib/format";
import { Bar, ErrorCard, ScoreChip, UnitToggle, levelClass } from "@/components/ui";

const RESORTS = ["park-city", "vail", "northstar", "heavenly", "mammoth"];

export function generateStaticParams() {
  return RESORTS.map((id) => ({ id }));
}

const COMPONENT_LABELS: Record<string, [string, string]> = {
  base_depth: ["Snow depth", "25%"],
  runs_open: ["Runs open", "25%"],
  lifts_open: ["Lifts open", "15%"],
  fresh_snow: ["Fresh snow (72h)", "15%"],
  snow_quality: ["Snow quality", "10%"],
  weather: ["Today's weather", "10%"],
};

export default function ResortPage({ params, searchParams }: PageProps<"/resorts/[id]">) {
  return (
    <>
      <Link href="/" className="back">
        ← All resorts
      </Link>
      <Suspense fallback={<DetailSkeleton />}>
        <Detail params={params} searchParams={searchParams} />
      </Suspense>
    </>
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
  if (!RESORTS.includes(id)) notFound();
  const units = parseUnits((await searchParams).units);
  let data;
  try {
    data = await getResortDetail(id);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    return <ErrorCard message={e instanceof Error ? e.message : "Unknown error"} />;
  }
  const { resort, score, conditions: c, forecast } = data;
  const fcByDate = new Map(forecast.days.map((d) => [d.date, d]));
  const maxSnow = Math.max(15, ...score.days.map((d) => d.new_snow_cm ?? 0));
  const depthNote =
    c.scoring_depth_from && c.scoring_depth_from !== "base_depth"
      ? `No base depth reported; showing ${c.scoring_depth_from === "snotel" ? "SNOTEL" : c.scoring_depth_from.replace("_depth", "")} depth`
      : `Mid ${depth(c.mid_depth_cm, units)} · summit ${depth(c.summit_depth_cm, units)}`;

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h1>{resort.name}</h1>
          <p className="lede">
            {resort.state} · base {elevation(resort.elevation_m.base, units)} · summit{" "}
            {elevation(resort.elevation_m.summit, units)}
          </p>
        </div>
        <UnitToggle path={`/resorts/${resort.id}`} units={units} />
      </div>

      {(c.warnings.length > 0 || score.today.notes.length > 0 || score.today.caps.length > 0) && (
        <div className="notice" role="status">
          <strong>Heads up</strong>
          <ul>
            {[...score.today.caps, ...score.today.notes, ...c.warnings].map((w) => (
              <li key={w}>{localizeText(w, units)}</li>
            ))}
          </ul>
        </div>
      )}

      <section className="tiles" aria-label="Current conditions">
        <div className="tile hero">
          <div className="k">Today&apos;s score</div>
          <div className="v">
            {score.today.score ?? "–"}
            <span className={`chip ${levelClass(score.today.score)}`}>{score.today.label}</span>
          </div>
          <div className="s">Week {score.week.score ?? "–"} · {score.week.label}</div>
        </div>
        <div className="tile">
          <div className="k">Snow depth</div>
          <div className="v">{depth(c.scoring_depth_cm, units)}</div>
          <div className="s">{depthNote}</div>
        </div>
        <div className="tile">
          <div className="k">Runs open</div>
          <div className="v">{pct(c.runs_open_pct)}</div>
          <div className="s">
            {c.runs_open ?? "–"} of {c.runs_total ?? "–"} runs
          </div>
        </div>
        <div className="tile">
          <div className="k">Lifts open</div>
          <div className="v">{pct(c.lifts_open_pct)}</div>
          <div className="s">
            {c.lifts_open ?? "–"} of {c.lifts_total ?? "–"} lifts
          </div>
        </div>
        <div className="tile">
          <div className="k">New snow, 72h</div>
          <div className="v">{snow(c.new_snow_72h_cm, units)}</div>
          <div className="s">Last 24h: {snow(c.new_snow_24h_cm, units)}</div>
        </div>
        {c.natural_snow?.snow_depth_cm != null && (
          <div className="tile">
            <div className="k">Natural snowpack</div>
            <div className="v">{depth(c.natural_snow.snow_depth_cm, units)}</div>
            <div className="s">SNOTEL station, {c.natural_snow.date}</div>
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="breakdown">
        <h2 id="breakdown">Why today scores {score.today.score ?? "–"}</h2>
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
        <p className="muted small" style={{ marginBottom: 0 }}>
          Each factor is scored 0–100, then weighted. Data confidence: {Math.round(c.confidence * 100)}% (sources:{" "}
          {c.sources.join(", ") || "none"}).
        </p>
      </section>

      <section className="card" aria-labelledby="forecast">
        <h2 id="forecast">Next 7 days</h2>
        <div className="fc-wrap">
          <table className="fc">
            <thead>
              <tr>
                <th>Day</th>
                <th>Score</th>
                <th>New snow</th>
                <th>Temp (mid)</th>
                <th>Rain (mid)</th>
                <th>Summit gusts</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              {score.days.map((d, i) => (
                <ForecastRow
                  key={d.date}
                  day={d}
                  fc={fcByDate.get(d.date)}
                  first={i === 0}
                  maxSnow={maxSnow}
                  units={units}
                />
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted small" style={{ marginBottom: 0 }}>
          New snow counts what falls from 4 pm the day before to 4 pm that day, averaged over mid-mountain and summit.
          The range shows the spread between weather models.
        </p>
      </section>

      <p className="muted small">
        Snow report updated {c.reported_at ? new Date(c.reported_at).toLocaleString("en-US", { timeZone: resort.timezone, dateStyle: "medium", timeStyle: "short" }) : "–"} (resort time).
      </p>
    </>
  );
}

function ForecastRow({
  day,
  fc,
  first,
  maxSnow,
  units,
}: {
  day: DayScore;
  fc: ForecastDay | undefined;
  first: boolean;
  maxSnow: number;
  units: Units;
}) {
  const mid = fc?.bands.mid;
  const summit = fc?.bands.summit;
  const range = mid?.new_snow_range_cm;
  return (
    <tr>
      <td>
        <strong>{first ? "Today" : weekday(day.date)}</strong> <span className="muted">{monthDay(day.date)}</span>
      </td>
      <td>
        <ScoreChip score={day.score} label={day.label} />
      </td>
      <td>
        <div className="snowbar" title={range ? `Models: ${snow(range[0], units)} – ${snow(range[1], units)} at mid` : undefined}>
          <Bar value={day.new_snow_cm ?? 0} max={maxSnow} />
          <span className="num">{snow(day.new_snow_cm, units)}</span>
        </div>
      </td>
      <td className="num">
        {temp(mid?.temp_mean_c, units)}{" "}
        <span className="muted small">
          ({temp(mid?.temp_min_c, units)} / {temp(mid?.temp_max_c, units)})
        </span>
      </td>
      <td className="num">{rain(mid?.rain_mm, units)}</td>
      <td className="num">{wind(summit?.wind_gust_max_kmh ?? mid?.wind_gust_max_kmh, units)}</td>
      <td className="caps">{day.caps.length ? localizeText(day.caps.join("; "), units) : day.score === null ? "" : "—"}</td>
    </tr>
  );
}

function DetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading resort">
      <div className="skeleton" style={{ height: 32, width: 260, marginBottom: 24 }} />
      <div className="tiles">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="skeleton" style={{ height: 96 }} />
        ))}
      </div>
      <div className="skeleton" style={{ height: 220, marginBottom: 20 }} />
      <div className="skeleton" style={{ height: 320 }} />
    </div>
  );
}
