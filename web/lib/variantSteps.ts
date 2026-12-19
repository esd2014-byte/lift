import type { Row, Variant } from "./types";

/**
 * The two in-between steps on Today's intensity slider, built from the coach's pick:
 *
 *   Quick · Shorter · Coach's pick · Harder · Beast mode
 *
 * The coach writes Quick, Coach's pick and Beast mode. Shorter and Harder are rules,
 * so every day has all five without the brief growing:
 *
 *   shorter  the coach's pick without its last block (a superset or a single lift),
 *            or one set fewer on every lift when there's only one block
 *   harder   one more set on every lift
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

function withSets(r: Row, n: number): Row {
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
  return duration.replace(/(\d+)(?:\s*[-–]\s*(\d+))?/, (_, a, b) => (b ? `${r5(+a)}-${r5(+b)}` : `${r5(+a)}`));
}

const total = (rows: Row[]) => rows.reduce((n, r) => n + setsOf(r), 0);

function step(full: Variant, rows: Row[], meta: string, label: string): Variant {
  const duration = scaleDuration(full.duration ?? "", total(rows) / Math.max(1, total(full.rows)));
  return { ...full, rows, duration, meta: duration ? `${duration} · ${meta}` : meta, label };
}

export function shorter(full: Variant): Variant | null {
  const bs = blocks(full.rows);
  if (bs.length >= 2) return step(full, bs.slice(0, -1).flat(), "the last block dropped", "Shorter");
  if (full.rows.every((r) => setsOf(r) <= 2)) return null;
  return step(
    full,
    full.rows.map((r) => withSets(r, Math.max(2, setsOf(r) - 1))),
    "one set fewer on every lift",
    "Shorter"
  );
}

export function harder(full: Variant): Variant {
  return step(
    full,
    full.rows.map((r) => withSets(r, setsOf(r) + 1)),
    "one more set on every lift",
    "Harder"
  );
}

/** Adds Shorter and Harder to a day's variants when it has a coach's pick to build them from. */
export function withSteps<V extends Record<string, Variant>>(variants: V): V {
  const full = variants.full;
  if (!full?.rows?.length) return variants;
  const s = shorter(full);
  return { ...variants, ...(s ? { shorter: s } : {}), harder: harder(full) };
}
