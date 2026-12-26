import type { Row, Variant } from "./types";

/**
 * Today's intensity slider, five steps, each a real change and each more work than the
 * one before (by total working sets):
 *
 *   Quick · Shorter · Coach's pick · Harder · Beast mode
 *
 * The coach writes Quick, Coach's pick and Beast mode. Shorter and Harder are rules,
 * so every day has all five without the brief growing. The first candidate that sits
 * strictly between its neighbours and differs from both wins:
 *
 *   shorter  the coach's pick without its last block; else one set fewer on every
 *            lift (never below two); else without its last lift
 *   harder   one more set on every lift; else one more set on the first half of the
 *            session (the main lifts)
 *
 * And Beast mode is never less than Harder: when the coach's Beast is only a set or two
 * over the pick (as "+anchor set" days are), it becomes one more set on every lift plus
 * whatever the coach added.
 *
 * Built once, where a brief is read, so the screen, Hevy and the Voltra all see the
 * same version. Pure.
 */

export const STEPS = ["minimum", "shorter", "full", "harder", "beast"] as const;

const SETS = /^(\s*)(\d+)(\s*[×x])/;

function setsOf(r: Row): number {
  const m = SETS.exec(r.reps);
  return m ? Number(m[2]) : 3;
}

/** "1 × 1200s": a long piece by the clock. A second set would double the workout, not nudge it. */
function isLongTimed(r: Row): boolean {
  const m = /^\s*1\s*[×x]\s*(\d+)\s*(s|sec|secs|seconds|min|mins|minutes)\b/i.exec(r.reps);
  return m !== null && Number(m[1]) * (/^m/i.test(m[2]) ? 60 : 1) >= 300;
}

function withSets(r: Row, n: number): Row {
  if (isLongTimed(r)) return r;
  return SETS.test(r.reps) ? { ...r, reps: r.reps.replace(SETS, (_, a, _n, b) => `${a}${n}${b}`) } : r;
}

/** Rows grouped into blocks: a superset's rows together, a single lift on its own. */
function blocks(rows: Row[]): Row[][] {
  const out: Row[][] = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (r.superset && last?.[0]?.superset === r.superset) last.push(r);
    else out.push([r]);
  }
  return out;
}

/** "45-55 min" scaled by how many sets the step keeps, to the nearest 5. */
function scaleDuration(duration: string, ratio: number): string {
  const r5 = (n: number) => Math.max(5, Math.round((n * ratio) / 5) * 5);
  return duration.replace(/(\d+)(?:\s*[-–]\s*(\d+))?/, (_, a, b) => {
    if (!b) return `${r5(+a)}`;
    const [lo, hi] = [r5(+a), r5(+b)];
    return lo === hi ? `${lo}` : `${lo}-${hi}`;
  });
}

const total = (rows: Row[]) => rows.reduce((n, r) => n + setsOf(r), 0);

function step(full: Variant, rows: Row[], meta: string, label: string): Variant {
  const duration = scaleDuration(full.duration ?? "", total(rows) / Math.max(1, total(full.rows)));
  return { ...full, rows, duration, meta: duration ? `${duration} · ${meta}` : meta, label };
}

/** Same lifts, same sets: two steps that would look identical on screen. */
const sig = (rows: Row[]) => rows.map((r) => `${r.name}|${r.reps}`).join(";");

/** The first candidate strictly between `lo` and `hi` sets, and different from both. */
function between(cands: Array<Variant | null>, lo: Variant | undefined, hi: Variant | undefined) {
  return (
    cands.find(
      (c) =>
        c &&
        c.rows.length &&
        (!lo || (total(c.rows) > total(lo.rows) && sig(c.rows) !== sig(lo.rows))) &&
        (!hi || (total(c.rows) < total(hi.rows) && sig(c.rows) !== sig(hi.rows)))
    ) ?? null
  );
}

const plus = (rows: Row[], keep: (i: number) => boolean) =>
  rows.map((r, i) => (keep(i) ? withSets(r, setsOf(r) + 1) : r));

/** Shorter: between the coach's Quick and pick. */
export function shorter(full: Variant, minimum?: Variant): Variant | null {
  const bs = blocks(full.rows);
  return between(
    [
      bs.length >= 2 ? step(full, bs.slice(0, -1).flat(), "the last block dropped", "Shorter") : null,
      full.rows.some((r) => setsOf(r) > 2)
        ? step(
            full,
            full.rows.map((r) => withSets(r, Math.max(2, setsOf(r) - 1))),
            "one set fewer on every lift",
            "Shorter"
          )
        : null,
      full.rows.length >= 2 ? step(full, full.rows.slice(0, -1), "the last lift dropped", "Shorter") : null,
    ],
    minimum,
    full
  );
}

/** Harder: between the pick and Beast mode. */
export function harder(full: Variant, beast?: Variant): Variant | null {
  const bs = blocks(full.rows);
  const firstHalf = bs.slice(0, Math.ceil(bs.length / 2)).flat().length;
  return between(
    [
      step(
        full,
        plus(full.rows, () => true),
        "one more set on every lift",
        "Harder"
      ),
      step(
        full,
        plus(full.rows, (i) => i < firstHalf),
        "one more set on the main lifts",
        "Harder"
      ),
    ],
    full,
    beast
  );
}

/**
 * Beast mode, always more than Harder's "one more set on every lift". When the coach's
 * Beast is smaller, it becomes: one more set on every lift of the pick (or the coach's
 * count, if more), the coach's extra lifts after, and - if that still only ties Harder -
 * a second extra set on the first block.
 */
export function beastFloor(full: Variant, beast: Variant): Variant {
  const everyLift = plus(full.rows, () => true);
  if (total(beast.rows) > total(everyLift)) return beast;
  const coach = new Map(beast.rows.map((r) => [r.name, r]));
  let rows = [
    ...everyLift.map((r) => {
      const c = coach.get(r.name);
      return c && setsOf(c) > setsOf(r) ? withSets(r, setsOf(c)) : r;
    }),
    ...beast.rows.filter((r) => !full.rows.some((f) => f.name === r.name)),
  ];
  let what = "one more set on every lift";
  if (total(rows) <= total(everyLift)) {
    const first = blocks(full.rows)[0].length;
    rows = plus(rows, (i) => i < first);
    what += ", two on the first";
  }
  const desc = beast.meta?.split(" · ").slice(1).join(" · ");
  const built = step(full, rows, `${what}${desc ? ` (coach: ${desc})` : ""}`, beast.label);
  return { ...beast, rows, duration: built.duration, meta: built.meta };
}

/** Adds Shorter and Harder (and floors Beast mode) when the day has a coach's pick. */
export function withSteps<V extends Record<string, Variant>>(variants: V): V {
  const full = variants.full;
  if (!full?.rows?.length) return variants;
  const floored = variants.beast?.rows?.length ? beastFloor(full, variants.beast) : undefined;
  // A day that is one long timed piece has nothing to add, so it has no Beast mode.
  const beast = floored && sig(floored.rows) !== sig(full.rows) ? floored : undefined;
  const s = shorter(full, variants.minimum?.rows?.length ? variants.minimum : undefined);
  const h = harder(full, beast);
  const rest = { ...variants };
  if (!beast) delete rest.beast;
  return {
    ...rest,
    ...(beast ? { beast } : {}),
    ...(s ? { shorter: s } : {}),
    ...(h ? { harder: h } : {}),
  };
}
