import type { IsoTest, Status, WeekReview } from "@/lib/review";
import { liftName } from "@/lib/review";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
};
const MARK: Record<Status, string> = { pass: "✓", watch: "!", miss: "✗", none: "–" };
const SAID: Record<Status, string> = { pass: "pass", watch: "watch", miss: "miss", none: "no target yet" };

/**
 * The Sunday review on Progress: one plan week scored on numbers (lib/review.ts), the
 * rules it fired, every week so far in a table, and the isometric tests.
 */
export default function Review({
  week,
  all,
  tests,
  nextTest,
  firstSunday,
  today,
}: {
  week: WeekReview | null;
  all: WeekReview[];
  tests: IsoTest[];
  /** The next isometric test day (the first session of the next block). */
  nextTest: string | null;
  /** The first Sunday of the plan, for before it starts. */
  firstSunday: string;
  today: string;
}) {
  const isSunday = new Date(`${today}T12:00:00Z`).getUTCDay() === 0;
  const lifts = [...new Set(tests.map((t) => t.lift))];
  const past = all.filter((w) => !w.partial || w.to === today);

  return (
    <section>
      <div className="card review">
        <p className="eyebrow" style={{ margin: 0 }}>
          Sunday review
          {week && (
            <>
              {" "}
              · week <span className="num">{week.n}</span>, {md(week.from)}–{md(week.to)}
            </>
          )}
        </p>

        {!week ? (
          <p className="sub" style={{ marginTop: 8 }}>
            The first review is Sunday {md(firstSunday)}. It scores the week on numbers: sessions, the week&apos;s
            average weight (weigh in 4+ mornings), and a Sunday-morning tape of waist, arm and shoulders.
          </p>
        ) : (
          <>
            <table className="scorecard">
              <tbody>
                {week.rows.map((r) => (
                  <tr key={r.id} className={`st-${r.status}`}>
                    <td className="mark" aria-label={SAID[r.status]}>
                      {MARK[r.status]}
                    </td>
                    <th scope="row">
                      {r.label}
                      {r.target && <span className="tgt num">target {r.target}</span>}
                    </th>
                    <td className="num val">{r.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {week.fired.length ? (
              <ul className="fired">
                {week.fired.map((f) => (
                  <li key={f.id}>
                    <b>{f.then}</b> <span className="muted">({f.because})</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="sub" style={{ marginTop: 8 }}>
                No changes this week.
              </p>
            )}
          </>
        )}

        {isSunday && (
          <p className="hint" style={{ marginTop: 8 }}>
            Sunday: weigh in and tape before breakfast (Body, below), then this card scores the week.
          </p>
        )}

        {past.length > 1 && (
          <details style={{ marginTop: 12 }}>
            <summary>Every week so far</summary>
            <div className="tablewrap">
              <table className="weeks num">
                <thead>
                  <tr>
                    <th scope="col">Wk</th>
                    <th scope="col">Sess.</th>
                    <th scope="col">Avg lb</th>
                    <th scope="col">lb/wk</th>
                    <th scope="col">Waist</th>
                    <th scope="col">Arm</th>
                  </tr>
                </thead>
                <tbody>
                  {[...past].reverse().map((w) => (
                    <tr key={w.n}>
                      <td>{w.n}</td>
                      <td>{w.sessions}</td>
                      <td>{w.avg?.toFixed(1) ?? "–"}</td>
                      <td>{w.rate != null ? `${w.rate > 0 ? "+" : ""}${w.rate.toFixed(2)}` : "–"}</td>
                      <td>{w.waist ?? "–"}</td>
                      <td>{w.arm ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}

        <p className="eyebrow" style={{ marginTop: 14 }}>
          Isometric tests
        </p>
        {lifts.length ? (
          <div className="tablewrap">
            <table className="weeks num">
              <thead>
                <tr>
                  <th scope="col">Peak lb</th>
                  {lifts.map((l) => (
                    <th key={l} scope="col">
                      {liftName(l)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...new Set(tests.map((t) => t.date))].reverse().map((d) => (
                  <tr key={d}>
                    <td>{md(d)}</td>
                    {lifts.map((l) => (
                      <td key={l}>{tests.find((t) => t.date === d && t.lift === l)?.peak ?? "–"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="sub">No tests yet. Deadlift, row and curl, held 5 seconds at full effort, best of three.</p>
        )}
        {nextTest && (
          <p className="sub" style={{ marginTop: 6 }}>
            Next test: <b>{md(nextTest)}</b>, the first session of the next block.
            {nextTest === today && <> Today&apos;s workout opens with it.</>}
          </p>
        )}
      </div>
    </section>
  );
}
