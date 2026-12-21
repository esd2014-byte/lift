import type { IsoTest, TestLift, TestStatus } from "@/lib/strengthTest";
import LineChart from "./LineChart";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
};
const pct = (a: number, b: number) => {
  const p = ((a - b) / b) * 100;
  return `${p > 0 ? "+" : p < 0 ? "−" : "±"}${Math.abs(p).toFixed(1)}%`;
};

/**
 * The strength test, on Progress, always there: due or not, each lift on its own, so
 * one or two can be tested on any day. Today's pumps links here when the test is due.
 *
 * Beyond's session API only takes weight, band, damper and isokinetic items, so a
 * test can't be pushed to the Voltra like a workout: it's started on the device.
 */
export default function StrengthTest({
  lifts,
  tests,
  status,
  today,
}: {
  lifts: TestLift[];
  tests: IsoTest[];
  status: TestStatus;
  today: string;
}) {
  const isDue = (id: string) => status.due.some((d) => d.id === id);
  const history = (id: string) => tests.filter((t) => t.lift === id);

  return (
    <section id="strength-test">
      <div className="card strengthtest">
        <p className="eyebrow" style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
          Strength test
          {status.due.length ? (
            <span className="pill due">
              {status.due.length === lifts.length ? "Due" : `${status.due.length} of ${lifts.length} due`}
              {status.dueSince && status.dueSince < today ? ` since ${md(status.dueSince)}` : ""}
            </span>
          ) : (
            status.next && <span className="pill ok">Next {md(status.next)}</span>
          )}
        </p>
        <p className="sub" style={{ marginTop: 6 }}>
          About 4 minutes a lift. Test any of them any day, one at a time; each counts on its own. Scheduled at the
          start of every block, on top of that day&apos;s workout.
        </p>

        <details className="guide" style={{ marginTop: 6 }}>
          <summary>How to run it on the Voltra</summary>
          <ol style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            <li>
              On the Voltra, switch to <b>Isometric Testing</b> and pick the exercise if it offers one. A named result
              is matched to its lift on its own; unnamed results only count when all {lifts.length} are tested that day,
              in this order.
            </li>
            <li>Set up exactly as below, the same every time, or the number is noise.</li>
            <li>Three maximal 5-second holds, 2 minutes apart. The best one counts. Ease into the first.</li>
            <li>Sync workouts afterwards; the result shows here.</li>
          </ol>
          <p className="hint" style={{ marginTop: 6 }}>
            Lift can&apos;t send a test to the Voltra the way it sends workouts. Beyond&apos;s session templates only
            take weight, band, damper and isokinetic exercises, and switching the device into isometric mode is a
            Bluetooth command from a phone or computer next to it, not something a website can do. So the test is
            started on the device.
          </p>
        </details>

        <ol className="testlifts">
          {lifts.map((l) => {
            const h = history(l.id);
            const last = h.at(-1);
            const prev = h.at(-2);
            const first = h[0];
            return (
              <li key={l.id} className={isDue(l.id) ? "due" : undefined}>
                <div className="testhead">
                  <b>{l.name}</b>
                  {isDue(l.id) ? (
                    <span className="pill due">Due</span>
                  ) : last ? (
                    <span className="pill ok">Done {md(last.date)}</span>
                  ) : null}
                  <span className="num testlast">
                    {last ? (
                      <>
                        <b>{last.peak}</b> lb
                        {prev ? <span className="muted"> ({pct(last.peak, prev.peak)})</span> : null}
                      </>
                    ) : (
                      <span className="muted">no test yet</span>
                    )}
                  </span>
                </div>
                {l.position && <p className="hint">{l.position}</p>}
                {l.note && <p className="hint">{l.note}</p>}
                <LineChart points={h.map((t) => ({ date: t.date, value: t.peak }))} label={`${l.name} peak force`} />
                {h.length > 0 && (
                  <p className="hint num">
                    {h.map((t) => `${md(t.date)} ${t.peak}`).join(" · ")}
                    {first && last && first !== last ? ` · ${pct(last.peak, first.peak)} since the first` : ""}
                  </p>
                )}
              </li>
            );
          })}
        </ol>

        {status.others.length > 0 && (
          <>
            <p className="eyebrow" style={{ marginTop: 12 }}>
              Other exercises tested
            </p>
            <ul className="facts">
              {[...new Set(status.others.map((t) => t.lift))].map((id) => {
                const h = status.others.filter((t) => t.lift === id);
                return (
                  <li key={id} className="num">
                    <b>{h[0].name}</b>: {h.map((t) => `${md(t.date)} ${t.peak} lb`).join(" · ")}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
