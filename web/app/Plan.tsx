import type { PlanView, PlanWeek } from "@/lib/plan";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
};
const one = (n: number) => (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, "");
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${one(Math.abs(n))}`;
const plural = (n: number, w: string) => `${one(n)} ${w}${n === 1 ? "" : "s"}`;

/** Each week's state, for the cell's colour and its spoken label. */
function weekState(w: PlanWeek): { cls: string; said: string } {
  const tag = `${w.block}, week ${w.blockWeek} of ${w.blockWeeks}${w.deload ? " (deload)" : ""}`;
  if (w.state === "future") return { cls: "future", said: `Week ${w.n}, ${md(w.from)}: ${tag}. Ahead.` };
  if (w.state === "current")
    return {
      cls: `current${w.missed ? " short" : ""}`,
      said: `Week ${w.n}, this week: ${tag}. ${w.done} of ${w.planned} so far${w.missed ? `, ${w.missed} missed` : ""}.`,
    };
  const cls = w.missed === 0 ? "full" : w.missed <= 1 ? "near" : "short";
  return { cls, said: `Week ${w.n}, ${md(w.from)}: ${tag}. ${w.done} of ${w.planned} sessions.` };
}

/**
 * The whole plan on one card: 26 weeks as a strip of cells, where this week sits, and
 * what the missed sessions have cost. The target date never moves; the projection does.
 */
export default function Plan({ v, today }: { v: PlanView; today: string }) {
  const started = v.weekNo >= 1;
  const done = v.weekNo > v.total;
  const now = v.weeks.find((w) => w.state === "current") ?? null;
  const next = !started ? v.weeks[0] : null;
  const behind = v.weeksBehind;
  const slipped = v.projectedEnd > v.ends;
  const bw = v.bodyweight;
  const bwGap = bw.now != null && bw.targetNow != null ? bw.now - bw.targetNow : null;
  const sessionsSoFar = v.weeks.filter((w) => w.state !== "future").reduce((n, w) => n + w.done, 0);

  return (
    <section>
      <div className="card plan">
        <p className="eyebrow" style={{ margin: 0 }}>
          The plan ·{" "}
          {done ? (
            "finished"
          ) : started ? (
            <>
              week <span className="num">{v.weekNo}</span> of <span className="num">{v.total}</span>
            </>
          ) : (
            <>starts {md(v.starts)}</>
          )}
        </p>
        <p className="goal-text">{v.goal}</p>

        <ol className="planstrip" aria-label={`${v.total} weeks, ${md(v.starts)} to ${md(v.ends)}`}>
          {v.weeks.map((w, i) => {
            const s = weekState(w);
            const newBlock = i > 0 && v.weeks[i - 1].block !== w.block;
            return (
              <li
                key={w.n}
                className={`pw ${s.cls}${w.deload ? " deload" : ""}${newBlock ? " newblock" : ""}`}
                title={s.said}
                aria-label={s.said}
              />
            );
          })}
        </ol>
        <div className="planphases" aria-hidden>
          {v.phases.map((p) => (
            <span key={p.id} style={{ flex: p.weeks }}>
              <b>{p.name}</b> {md(p.from)}–{md(p.to)}
            </span>
          ))}
        </div>
        <p className="planlegend" aria-hidden>
          <i className="pw full" /> all sessions <i className="pw near" /> 1 missed <i className="pw short" /> 2+ missed{" "}
          <i className="pw future deload" /> deload
        </p>

        {(now ?? next) && (
          <p className="sub" style={{ marginTop: 10 }}>
            <b>
              {(now ?? next)!.block}, week {(now ?? next)!.blockWeek} of {(now ?? next)!.blockWeeks}
            </b>
            {(now ?? next)!.deload && <> · deload week</>}
            {(now ?? next)!.focus && <>: {(now ?? next)!.focus}</>}
          </p>
        )}

        {started && (
          <p className={`planverdict ${slipped ? "bad" : "ok"}`}>
            {slipped ? (
              <>
                {v.missed} planned session{v.missed === 1 ? "" : "s"} missed: you&apos;re{" "}
                <b className="num">{plural(behind, "week")}</b> behind.{" "}
                {v.gain && v.gain.projected < v.gain.target && (
                  <>
                    At this rate the gain phase adds <b className="num">{signed(v.gain.projected)} lb</b>, not{" "}
                    <span className="num">{signed(v.gain.target)}</span>.{" "}
                  </>
                )}
                Finishing <b className="num">{md(v.projectedEnd)}</b>, not {md(v.ends)}.
              </>
            ) : (
              <>
                On schedule: every planned session so far. Finishing <b className="num">{md(v.ends)}</b>.
              </>
            )}
          </p>
        )}

        <ul className="facts planfacts">
          <li>
            Sessions: <b className="num">{sessionsSoFar}</b> trained
            {started && (
              <>
                , <b className="num">{v.missed}</b> missed
              </>
            )}{" "}
            of <span className="num">{v.total * v.perWeek}</span> planned ({v.perWeek} a week).
          </li>
          <li>
            Bodyweight:{" "}
            {bw.baseline ? (
              <>
                {bw.now != null && (
                  <>
                    <b className="num">{one(bw.now)}</b> lb now (7-day average);{" "}
                  </>
                )}
                plan says <b className="num">{one(bw.targetNow ?? bw.baseline.lb)}</b> today
                {bwGap != null && Math.abs(bwGap) >= 0.5 && (
                  <span className={bwGap < 0 ? "bad" : "ok"}> ({signed(bwGap)} lb)</span>
                )}
                , <span className="num">{one(bw.targetEnd ?? bw.baseline.lb)}</span> by {md(v.ends)}. Baseline{" "}
                <span className="num">{one(bw.baseline.lb)}</span> on {md(bw.baseline.date)}.
              </>
            ) : (
              <>
                no baseline yet. <b>Weigh in {today < v.starts ? `on ${md(v.starts)}` : "tomorrow morning"}</b>: the
                plan&apos;s targets start from that number.
              </>
            )}
          </li>
          <li>
            Strength:{" "}
            {v.strength.changePct != null ? (
              <>
                anchors <b className="num">{signed(v.strength.changePct)}%</b> estimated 1RM since the start; plan says{" "}
                <span className="num">{signed(v.strength.targetPct)}%</span> by now
                {v.strength.changePct < v.strength.targetPct - 2 && <span className="bad"> (behind)</span>}.
              </>
            ) : (
              <>
                {started
                  ? "not enough anchor sessions yet"
                  : "measured from your anchors' best 1RM in the four weeks before"}
                ; the plan asks for about{" "}
                {signed(
                  v.phases
                    .filter((p) => p.strength_pct_per_week > 0)
                    .reduce((n, p) => n + p.weeks * p.strength_pct_per_week, 0)
                )}
                % by the end of the gain, then holding it through the cut.
              </>
            )}
          </li>
        </ul>
      </div>
    </section>
  );
}
