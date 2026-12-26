import type { Program as ProgramShape } from "@/lib/programDay";
import type { Metrics } from "@/lib/metrics";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
};
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const weekdayShort = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The program, on the Progress tab: the rotation with when each day was last trained,
 * where you are in the block, and the coach's short read of today.
 */
export default function Program({
  html,
  moreHtml,
  workoutDay,
  todayDay,
  program,
  metrics,
  lastByDay,
  today,
  hasPlan = false,
}: {
  /** The 26-week plan is shown above, so the old block line would only repeat (or contradict) it. */
  hasPlan?: boolean;
  html: string;
  /** The brief's optional "## More" section, shown collapsed. */
  moreHtml: string;
  workoutDay: string | null;
  /** Today's program day letter from the brief, to mark in the rotation. */
  todayDay: string | null;
  program: ProgramShape | null;
  metrics: Metrics;
  /** Program day letter -> date it was last trained. */
  lastByDay: Record<string, string>;
  today: string;
}) {
  const perWeek = program?.structure.days_per_week ?? program?.days.length ?? 0;
  const lifts = program?.structure.lifts_per_week ?? 0;
  const real = program?.days.filter((d) => d.type === "real") ?? [];
  const short = program?.days.filter((d) => d.type === "short") ?? [];
  const range = (days: typeof real) => {
    const m = days.flatMap((d) => d.minutes ?? []);
    return m.length ? `${Math.min(...m)}-${Math.max(...m)} min` : "";
  };

  const starts = program?.meta.starts ? String(program.meta.starts).slice(0, 10) : null;
  const blockWeeks = program?.meta.block_length_weeks ?? null;
  const week = starts && today >= starts ? Math.floor(daysBetween(starts, today) / 7) + 1 : null;
  const testIn = program?.nextTest ? daysBetween(today, program.nextTest) : null;

  return (
    <section>
      <div className="head">
        <h2>Program</h2>
      </div>

      {program && (
        <>
          <p className="eyebrow">The program</p>
          <p className="sub" style={{ marginTop: 0 }}>
            {(lifts
              ? [
                  `${lifts} lifts a week (${range(real)})`,
                  `short days between them (${range(short)})`,
                  `in the gym ${perWeek} days of 7`,
                ]
              : [
                  `${perWeek} training days a week`,
                  real.length ? `${real.length} full (${range(real)})` : "",
                  short.length ? `${short.length} short (${range(short)})` : "",
                  perWeek < 7 ? `${7 - perWeek} rest` : "",
                ]
            )
              .filter(Boolean)
              .join(" · ")}
            .{" "}
            {lifts
              ? "A lift that's due comes before a short day; a missed one waits, it isn't owed."
              : "Days run in order; a missed day waits, it isn't owed."}
          </p>
          <ol className="rotation">
            {program.days.map((d) => (
              <li key={d.id} className={`${d.type}${d.id === todayDay ? " now" : ""}`}>
                <span className="rletter">{d.id}</span>
                <span className="rname">
                  {d.name.replace(/\s*\(short\)$/i, "")}
                  <span className="rlast">
                    {lastByDay[d.id] ? `last ${weekdayShort(lastByDay[d.id])} ${md(lastByDay[d.id])}` : "not yet"}
                  </span>
                </span>
                <span className="rmeta num">
                  {d.id === todayDay
                    ? "today"
                    : d.type === "short"
                      ? "short"
                      : d.minutes
                        ? `${d.minutes[0]}-${d.minutes[1]}m`
                        : ""}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}

      {program && (
        <>
          <p className="eyebrow" style={{ marginTop: 20 }}>
            Where you are
          </p>
          <ul className="facts">
            {week !== null && !hasPlan && (!blockWeeks || week <= blockWeeks) && (
              <li>
                <b>{cap(program?.meta.block ?? "current")} block</b>, week <span className="num">{week}</span>
                {blockWeeks ? (
                  <>
                    {" "}
                    of <span className="num">{blockWeeks}</span>
                  </>
                ) : null}
              </li>
            )}
            <li>
              This week: <span className="num">{metrics.sessionsThisWeek}</span> of{" "}
              <span className="num">{metrics.weeklyTarget}</span> training days;{" "}
              <span className="num">{metrics.last28}</span> in the last four weeks.
            </li>
            {!hasPlan && testIn !== null && testIn >= 0 && program?.nextTest && (
              <li>
                Next strength test {md(program.nextTest)}, in <span className="num">{testIn}</span> day
                {testIn === 1 ? "" : "s"}.
              </li>
            )}
          </ul>
        </>
      )}

      <p className="eyebrow" style={{ marginTop: 22 }}>
        Why today{workoutDay && <> · </>}
        {workoutDay && <span className="plan">{workoutDay}</span>}
      </p>
      {html.trim() ? (
        <div className="coach" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <p className="empty">No coaching notes in today&apos;s brief.</p>
      )}
      {moreHtml.trim() && (
        <details className="adjust">
          <summary>
            <span>More reasoning</span>
            <span className="change">Show</span>
          </summary>
          <div className="coach" dangerouslySetInnerHTML={{ __html: moreHtml }} />
        </details>
      )}
    </section>
  );
}
