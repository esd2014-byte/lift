/**
 * A small line chart for one lift over time: one line, a dot per day, the first and
 * latest values labelled, dates at both ends. Each dot shows its date and value on
 * hover or long-press. Server-rendered SVG, no chart library.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
};
const DAY = 86_400_000;
const t = (iso: string) => Date.parse(`${iso}T12:00:00Z`);

export default function LineChart({
  points,
  unit = "lb",
  label,
}: {
  points: Array<{ date: string; value: number }>;
  unit?: string;
  /** What the chart shows, for screen readers: "Deadlift peak force". */
  label: string;
}) {
  if (points.length < 2) return null;
  const W = 300;
  const H = 86;
  const pad = { l: 6, r: 6, t: 16, b: 18 };
  const vs = points.map((p) => p.value);
  let lo = Math.min(...vs);
  let hi = Math.max(...vs);
  // A flat line sits in the middle rather than on an edge.
  if (hi - lo < 1) {
    lo -= 5;
    hi += 5;
  }
  const t0 = t(points[0].date);
  const span = Math.max(DAY, t(points.at(-1)!.date) - t0);
  const x = (iso: string) => pad.l + ((t(iso) - t0) / span) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const first = points[0];
  const last = points.at(-1)!;

  return (
    <svg
      className="linechart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`${label}: ${points.map((p) => `${md(p.date)} ${p.value} ${unit}`).join(", ")}`}
    >
      <line className="lc-base" x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} />
      <path className="lc-line" d={d} />
      {points.map((p) => (
        <g key={p.date}>
          <circle className="lc-dot" cx={x(p.date)} cy={y(p.value)} r={3.5} />
          <circle className="lc-hit" cx={x(p.date)} cy={y(p.value)} r={11}>
            <title>{`${md(p.date)}: ${p.value} ${unit}`}</title>
          </circle>
        </g>
      ))}
      <text className="lc-val" x={x(first.date)} y={y(first.value) - 7} textAnchor="start">
        {first.value}
      </text>
      <text className="lc-val lc-last" x={x(last.date)} y={y(last.value) - 7} textAnchor="end">
        {last.value} {unit}
      </text>
      <text className="lc-date" x={pad.l} y={H - 4} textAnchor="start">
        {md(first.date)}
      </text>
      <text className="lc-date" x={W - pad.r} y={H - 4} textAnchor="end">
        {md(last.date)}
      </text>
    </svg>
  );
}
