import { checkBrief } from "./briefCheck";
import { dayLetter } from "./recent";
import { cableSetting } from "./stations";
import { isVoltraRow } from "./session";
import type { Row } from "./types";
import { lookupId, parseReps } from "./voltraSession";
import { standing, type WorkoutEntry } from "./workouts";

/**
 * What a workout asked for, in the words the logs use, so a finished session is judged
 * against its own plan and not against whatever was done last time.
 */
export type Planned = {
  source: "hevy" | "voltra";
  /** Hevy: the exercise title, lowercased. Voltra: the action id. */
  key: string;
  sets: number;
  /** The programmed weight, when there was one. Voltra: as set on the device, half with the doubler. */
  lb?: number;
};

export type PlanNames = {
  libraryIds: Map<string, string>;
  hevyTitles: Map<string, string>;
  voltraActions: Record<string, number>;
  maxLb?: number;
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
    else {
      const lb =
        typeof r.load_lb !== "number" ? null : voltra ? cableSetting(r.load_lb, names.maxLb).deviceLb : r.load_lb;
      out.push({ source, key, sets, ...(lb === null ? {} : { lb }) });
    }
  }
  return out;
}

/** Two program days on one date: for each lift, the bigger ask. */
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

  const workouts = standing(day.workouts);
  const started = workouts.map((w) => dayLetter(w.day));
  const logged = day.hevyTitles.map(dayLetter).filter(Boolean);
  // Started one day in Lift, did another in Hevy: neither plan can be trusted.
  if (workouts.length && logged.some((l) => !started.includes(l))) return null;

  const plans: Planned[][] = [];
  for (const w of workouts) {
    if (w.planned) plans.push(w.planned);
    else {
      const rows = rowsOf(dayLetter(w.day), w.variant, w.off_plan === true);
      if (rows) plans.push(plannedSets(rows, names));
    }
  }
  if (!workouts.length)
    for (const t of day.hevyTitles) {
      const letter = dayLetter(t);
      const rows = letter ? rowsOf(letter, "full", letter !== brief?.day) : undefined;
      if (rows) plans.push(plannedSets(rows, names));
    }
  return plans.length ? merge(plans) : null;
}
