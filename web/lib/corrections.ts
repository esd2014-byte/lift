import type { DigestSession, LoggedSet, VoltraSession } from "./metrics";

/**
 * Corrections: what actually happened, set by set, when the logs are wrong.
 *
 * Hevy and Beyond+ stay as they are. Beyond+ can't edit a saved workout at all, and
 * a Hevy edit made after the fact is easy to lose. Instead the athlete fixes the
 * exercise here, the fix is kept in logs/corrections.json, and everything that reads
 * the logs (this app's numbers, the morning coach) reads them with the fixes applied.
 *
 * One correction replaces one exercise on one day. No sets means it didn't happen.
 * An exercise the logs don't have at all is added. A newer correction for the same
 * exercise replaces the older one.
 */

export type Source = "hevy" | "voltra";

export type Correction = {
  date: string;
  source: Source;
  /** The exercise as the log names it (or the new one's name, for an added exercise). */
  exercise: string;
  /** The sets that actually happened. Empty: the exercise didn't happen. */
  sets: LoggedSet[];
  logged_at: string;
};

export const MAX_SETS = 20;

const sameKey = (a: Correction, b: Pick<Correction, "date" | "source" | "exercise">) =>
  a.date === b.date && a.source === b.source && a.exercise.toLowerCase() === b.exercise.toLowerCase();

export function parseCorrections(raw: string | null): Correction[] {
  try {
    const list = JSON.parse(raw ?? "[]");
    return Array.isArray(list)
      ? list.filter(
          (c) =>
            c &&
            typeof c.date === "string" &&
            (c.source === "hevy" || c.source === "voltra") &&
            typeof c.exercise === "string" &&
            Array.isArray(c.sets)
        )
      : [];
  } catch {
    return [];
  }
}

/** Add or replace the correction for one exercise on one day, keeping the file in date order. */
export function addCorrection(current: string | null, c: Correction): string {
  const list = [...parseCorrections(current).filter((x) => !sameKey(x, c)), c].sort((a, b) =>
    a.date === b.date ? (a.logged_at < b.logged_at ? -1 : 1) : a.date < b.date ? -1 : 1
  );
  return JSON.stringify(list, null, 2) + "\n";
}

/** A set from the outside world, bounded, or null. */
export function checkSet(v: unknown): LoggedSet | null {
  if (!v || typeof v !== "object") return null;
  const s = v as Record<string, unknown>;
  const num = (x: unknown, max: number) =>
    typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= max ? Math.round(x * 10) / 10 : null;
  const lb = num(s.lb, 1000);
  const reps = num(s.reps, 200);
  const seconds = num(s.seconds, 3600);
  if (reps === null && seconds === null) return null;
  return {
    lb,
    reps: reps === null ? null : Math.round(reps),
    ...(seconds !== null ? { seconds: Math.round(seconds) } : {}),
    ...(s.warmup === true ? { warmup: true } : {}),
  };
}

/** The summary fields the rest of the app reads, recomputed from a set list. */
function summarise(sets: LoggedSet[]) {
  const work = sets.filter((s) => !s.warmup);
  const top = work.reduce<LoggedSet | null>((best, s) => (!best || (s.lb ?? 0) > (best.lb ?? 0) ? s : best), null);
  return {
    sets: work.length,
    top: top ? { lb: top.lb, reps: top.reps, rpe: top.rpe ?? null, seconds: top.seconds ?? null } : null,
  };
}

/** The name a Voltra workout goes by: its action, or its actions joined. */
export const voltraName = (v: VoltraSession) => (v.unnamed ? "Free exercises" : v.actions.join(" + "));

/**
 * The logs with the fixes applied. Pure: returns new arrays and never touches the
 * inputs. Anything a correction can't place is added as a new exercise that day.
 */
export function applyCorrections(
  hevy: DigestSession[],
  voltra: VoltraSession[],
  corrections: Correction[]
): { hevy: DigestSession[]; voltra: VoltraSession[] } {
  let h = hevy.map((s) => ({ ...s, exercises: [...(s.exercises ?? [])] }));
  let v = [...voltra];
  const emptied = new Set<object>();

  for (const c of corrections) {
    const sum = summarise(c.sets);
    if (c.source === "hevy") {
      const session = h.find(
        (s) => s.date === c.date && s.exercises.some((e) => e.name.toLowerCase() === c.exercise.toLowerCase())
      );
      if (session) {
        const i = session.exercises.findIndex((e) => e.name.toLowerCase() === c.exercise.toLowerCase());
        if (!c.sets.length) {
          session.exercises.splice(i, 1);
          if (!session.exercises.length) emptied.add(session);
        } else session.exercises[i] = { ...session.exercises[i], ...sum, set_list: c.sets };
      } else if (c.sets.length) {
        const day = h.find((s) => s.date === c.date);
        const added = { name: c.exercise, ...sum, set_list: c.sets };
        if (day) {
          day.exercises.push(added);
          emptied.delete(day);
        } else h = [{ date: c.date, title: "Added in Lift", source: "hevy" as const, exercises: [added] }, ...h];
      }
    } else {
      const i = v.findIndex((s) => s.date === c.date && voltraName(s).toLowerCase() === c.exercise.toLowerCase());
      const top = sum.top?.lb ?? null;
      const fixed = {
        sets: sum.sets,
        reps: c.sets.filter((s) => !s.warmup).reduce((n, s) => n + (s.reps ?? 0), 0),
        // The device's force reading stands in for load elsewhere; a corrected weight replaces it.
        max_force_lb: top,
        set_list: c.sets,
      };
      if (i >= 0) {
        if (!c.sets.length) v = v.filter((_, j) => j !== i);
        else v = v.map((s, j) => (j === i ? { ...s, ...fixed } : s));
      } else if (c.sets.length) {
        v = [
          {
            date: c.date,
            actions: [c.exercise],
            unnamed: false,
            avg_force_lb: null,
            ...fixed,
          },
          ...v,
        ];
      }
    }
  }
  // A Hevy workout whose every exercise was removed is no longer a workout.
  return { hevy: h.filter((s) => !emptied.has(s)), voltra: v };
}
