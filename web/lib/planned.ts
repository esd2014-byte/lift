import { checkBrief } from "./briefCheck";
import { dayLetter } from "./recent";
import { isVoltraRow } from "./session";
import type { Row } from "./types";
import { lookupId, parseReps } from "./voltraSession";
import type { WorkoutEntry } from "./workouts";

/**
 * What a workout asked for, in the words the logs use, so a finished session is judged
 * against its own plan and not against whatever was done last time.
 */
export type Planned = {
  source: "hevy" | "voltra";
  /** Hevy: the exercise title, lowercased. Voltra: the action id. */
  key: string;
  sets: number;
  /** The programmed weight, when there was one. */
  lb?: number;
};

export type PlanNames = {
  libraryIds: Map<string, string>;
  hevyTitles: Map<string, string>;
  voltraActions: Record<string, number>;
};

export function plannedSets(rows: Row[], names: PlanNames): Planned[] {
  const out: Planned[] = [];
  for (const r of rows) {
    const id = lookupId(names.libraryIds, r.name) ?? "";
    const voltra = isVoltraRow(r);
    const key = voltra
      ? names.voltraActions[id]?.toString()
      : (r.hevy_title ?? names.hevyTitles.get(id) ?? r.name).toLowerCase();
    if (!key) continue;
    const source = voltra ? "voltra" : "hevy";
    const { sets } = parseReps(r.reps);
    const same = out.find((p) => p.source === source && p.key === key);
    if (same) same.sets += sets;
    else out.push({ source, key, sets, ...(typeof r.load_lb === "number" ? { lb: r.load_lb } : {}) });
  }
  return out;
}

/** Two workouts on one day: for each lift, the bigger ask. Restarting doesn't double it. */
function merge(plans: Planned[][]): Planned[] {
  const out = new Map<string, Planned>();
  for (const p of plans.flat()) {
    const k = `${p.source}:${p.key}`;
    const had = out.get(k);
    if (!had || p.sets > had.sets) out.set(k, p);
  }
  return [...out.values()];
}

/**
 * The plan for one day. Start records it on the workout; before that existed, and for a
 * routine opened straight from Hevy, it's read back out of that day's brief. Null when
 * there's no telling, and then nothing is said about missed sets.
 */
export function plannedFor(
  day: { workouts: WorkoutEntry[]; hevyTitles: Array<string | undefined> },
  briefRaw: string | null | undefined,
  names: PlanNames
): Planned[] | null {
  let raw: unknown = null;
  try {
    raw = JSON.parse(briefRaw ?? "null");
  } catch {
    // An unreadable brief is the same as none.
  }
  const { brief: whole, outline } = checkBrief(raw);
  const brief = whole ?? outline ?? null;
  const rowsOf = (letter: string | null, variant: string, offPlan: boolean): Row[] | undefined =>
    offPlan && letter !== brief?.day
      ? brief?.alternates?.[letter ?? ""]?.variants[variant]?.rows
      : brief?.variants?.[variant]?.rows;

  const plans: Planned[][] = [];
  for (const w of day.workouts) {
    if (w.planned) plans.push(w.planned);
    else {
      const rows = rowsOf(dayLetter(w.day), w.variant, w.off_plan === true);
      if (rows) plans.push(plannedSets(rows, names));
    }
  }
  if (!day.workouts.length)
    for (const t of day.hevyTitles) {
      const letter = dayLetter(t);
      const rows = letter ? rowsOf(letter, "full", letter !== brief?.day) : undefined;
      if (rows) plans.push(plannedSets(rows, names));
    }
  return plans.length ? merge(plans) : null;
}
