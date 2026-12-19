/**
 * Weigh-ins from Apple Health. Apple doesn't let a website read Health, so an iPhone
 * Shortcut finds the recent Weight samples and posts them here (docs/apple-health.md).
 * Pure: parsing and merging only; the route does the I/O.
 */

const KG_TO_LB = 2.2046226218;

/**
 * What the Shortcut sends: `{ "text": "<one sample per line>" }`, each line a date (ISO
 * 8601, as Shortcuts formats it) and the value, e.g. "2026-12-21T07:02:00-05:00 152.4".
 * A line saying "kg" is converted. `{ "samples": [{ date, lb }] }` works too.
 * Several readings on one day: the earliest is kept, the morning one.
 */
export function parseHealthWeights(body: unknown): Array<{ date: string; lb: number }> {
  const raw: Array<{ stamp: string; lb: number }> = [];
  const b = (body ?? {}) as { text?: unknown; samples?: unknown };
  if (typeof b.text === "string")
    for (const line of b.text.split(/\r?\n/).slice(0, 500)) {
      const stamp = line.match(/\d{4}-\d{2}-\d{2}(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?/)?.[0];
      const rest = stamp ? line.slice(line.indexOf(stamp) + stamp.length) : "";
      const nums = rest.replace(/[+-]\d{2}:?\d{2}\b/, "").match(/\d+(?:[.,]\d+)?/g);
      if (!stamp || !nums) continue;
      let v = Number(nums.at(-1)!.replace(",", "."));
      if (/\bkg\b/i.test(rest)) v *= KG_TO_LB;
      raw.push({ stamp: stamp.replace(" ", "T"), lb: v });
    }
  if (Array.isArray(b.samples))
    for (const s of b.samples.slice(0, 500) as Array<{ date?: unknown; lb?: unknown }>)
      if (typeof s?.date === "string" && typeof s.lb === "number") raw.push({ stamp: s.date, lb: s.lb });

  const byDay = new Map<string, { stamp: string; lb: number }>();
  for (const r of raw) {
    const date = r.stamp.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(r.lb >= 80 && r.lb <= 400)) continue;
    const had = byDay.get(date);
    if (!had || r.stamp < had.stamp) byDay.set(date, r);
  }
  return [...byDay]
    .map(([date, r]) => ({ date, lb: Math.round(r.lb * 10) / 10 }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/**
 * Fold Health weigh-ins into logs/bodyweight.csv. Fills days with no number (or a
 * "skip"); a weight typed into Lift that day is kept. Only the last 60 days, and
 * nothing after today.
 */
export function mergeHealthWeights(
  csv: string | null,
  entries: Array<{ date: string; lb: number }>,
  today: string
): { text: string; added: string[] } {
  const header = "date,weight_lb";
  const lines = (csv ?? header + "\n").trimEnd().split("\n");
  const head = lines[0] || header;
  const rows = new Map(
    lines
      .slice(1)
      .filter(Boolean)
      .map((r) => [r.slice(0, 10), r] as const)
  );
  const oldest = new Date(Date.parse(`${today}T12:00:00Z`) - 60 * 86400000).toISOString().slice(0, 10);
  const added: string[] = [];
  for (const e of entries) {
    if (e.date > today || e.date < oldest) continue;
    const had = rows.get(e.date);
    if (had && had.split(",")[1] !== "skip") continue;
    rows.set(e.date, `${e.date},${e.lb}`);
    added.push(e.date);
  }
  return { text: [head, ...[...rows.values()].sort()].join("\n") + "\n", added };
}
