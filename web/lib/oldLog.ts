import type { DayDetail, SessionDate } from "./recent";
import type { LoggedSet } from "./metrics";

/**
 * Workouts from before Hevy: a CSV export of an older app, one row per set, kept in the
 * data repo's `history/` folder. Shown in the Session log to look back at, and nowhere
 * else: its exercise names aren't Hevy's, so nothing is compared with it or edited in it.
 *
 *   date, block, exercise name, weight, unit, reps, rpe, rir, bodyweight, banded
 *   Fri Jan 04 2030 05:18:48 GMT-0700, strength, Bench, 135, lb, 5, 7.5, N/A, N/A, N/A
 *
 * Pure.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LB_PER_KG = 2.20462;

/** The calendar day as written, which is the day it was where he trained. */
function dayOf(stamp: string): string | null {
  const m = /^\w{3} (\w{3}) (\d{2}) (\d{4})\b/.exec(stamp);
  const month = m ? MONTHS.indexOf(m[1]) + 1 : 0;
  return m && month ? `${m[3]}-${String(month).padStart(2, "0")}-${m[2]}` : null;
}

export function parseOldLog(csv: string | null | undefined): Map<string, DayDetail> {
  const out = new Map<string, DayDetail>();
  const [head, ...rows] = (csv ?? "").trimEnd().split(/\r?\n/);
  const cols = (head ?? "").split(",").map((c) => c.trim());
  const at = (name: string) => cols.indexOf(name);
  const [iDate, iName, iWeight, iUnit, iReps, iRpe] = ["date", "exercise name", "weight", "unit", "reps", "rpe"].map(
    at
  );
  if (iDate < 0 || iName < 0 || iReps < 0) return out;

  for (const line of rows) {
    const r = line.split(",").map((c) => c.trim());
    const date = dayOf(r[iDate] ?? "");
    const name = r[iName];
    // Number("") is 0, which would turn a blank into a real-looking zero.
    const num = (i: number) => (r[i] && Number.isFinite(Number(r[i])) ? Number(r[i]) : null);
    const reps = num(iReps);
    if (!date || !name || reps === null) continue;
    // It logs a bodyweight set as 0.
    const weight = num(iWeight);
    const rpe = num(iRpe);
    const set: LoggedSet = {
      lb: !weight ? null : r[iUnit] === "kg" ? Math.round(weight * LB_PER_KG) : weight,
      reps,
      ...(rpe !== null ? { rpe } : {}),
    };
    const day = out.get(date) ?? { date, day: null, minutes: null, exercises: [] };
    out.set(date, day);
    const same = day.exercises.find((e) => e.name === name);
    if (same) same.sets.push(set);
    else day.exercises.push({ source: "old", name, sets: [set], summary: false, corrected: false, verdict: null });
  }
  return out;
}

export const oldDates = (log: Map<string, DayDetail>): SessionDate[] =>
  [...log.keys()]
    .sort()
    .reverse()
    .map((date) => ({ date, day: null, old: true }));
