import type { Status, WeekReview } from "@/lib/review";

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
  firstSunday,
  today,
}: {
  week: WeekReview | null;
  all: WeekReview[];
  /** The first Sunday of the plan, for before it starts. */
  firstSunday: string;
  today: string;
}) {
  const isSunday = new Date(`${today}T12:00:00Z`).getUTCDay() === 0;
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
            Sunday: weigh in and tape before breakfast (<a href="#injury">Body</a> tab), then this card scores the week.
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

        <p className="hint" style={{ marginTop: 10 }}>
          Strength test results and setup: <a href="#progress:strength-test">Strength test</a>, above.
        </p>
      </div>
    </section>
  );
}
