import { epley } from "./history";
import type { LoggedSet } from "./metrics";

/**
 * One line under each exercise in the Session log: how it went against your own history, and
 * against what the day asked for.
 *
 *   new      a best estimated 1RM, over every earlier session of this exercise
 *   up       better than last time (1RM up 3% or more, or more reps when unweighted)
 *   ontrack  within 3% of last time
 *   down     more than 3% under last time, when there's no plan to say that was fine
 *   phoned   fewer sets than programmed, and by two or more, or 10%+ lighter, or every set
 *            at RPE 6 or less. Never when the programmed sets were done, and never when
 *            there's no telling what was programmed.
 *   first    nothing to compare with yet
 *
 * A session the coach made lighter on purpose is on track when it kept at least half the
 * sets and most of the weight or reps; below that it's judged like any other.
 *
 * Working sets only: warm-ups and ramp-ups never count. Pure.
 */

export type VerdictKind = "new" | "up" | "ontrack" | "down" | "phoned" | "first";
export type Verdict = { kind: VerdictKind; text: string };

const work = (sets: LoggedSet[]) => sets.filter((s) => !s.warmup && ((s.reps ?? 0) > 0 || (s.seconds ?? 0) > 0));

/** Best Epley over working sets of 1-12 reps with a weight; null when none had one. */
export function bestE1rm(sets: LoggedSet[]): number | null {
  let best: number | null = null;
  for (const s of work(sets))
    if ((s.lb ?? 0) > 0 && (s.reps ?? 0) >= 1 && (s.reps ?? 0) <= 12) best = Math.max(best ?? 0, epley(s.lb!, s.reps!));
  return best;
}

const totalReps = (sets: LoggedSet[]) => work(sets).reduce((n, s) => n + (s.reps ?? 0), 0);
const totalSeconds = (sets: LoggedSet[]) => work(sets).reduce((n, s) => n + (s.seconds ?? 0), 0);

/** A planned lighter session drops about 10%; rounding to a real dumbbell can make it 20%. */
const LIGHTER_MAX_DROP = 0.25;

/** At least half the sets, each near last time's: by 1RM, or by the weight and the reps or seconds per set. */
function keptEnough(now: LoggedSet[], before: LoggedSet[]): boolean {
  if (now.length < before.length / 2) return false;
  const perSet = (sets: LoggedSet[]) => (totalReps(sets) || totalSeconds(sets)) / sets.length;
  const [a, b] = [bestE1rm(now), bestE1rm(before)];
  const top = (sets: LoggedSet[]) => Math.max(0, ...sets.map((s) => s.lb ?? 0));
  const near = (x: number, y: number) => x >= y * (1 - LIGHTER_MAX_DROP);
  if (a && b) return near(a, b);
  // Over 12 reps there's no 1RM to compare; a set with no weight logged says nothing about it.
  return near(perSet(now), perSet(before)) && (!top(now) || near(top(now), top(before)));
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * `previous`: the last earlier session of this exercise (null if none).
 * `bestBefore`: the best estimated 1RM in every earlier session.
 * `asked.lighter`: the coach planned this session light (a deload, or after time off).
 * `asked.away`: done traveling, on whatever was there, so it isn't compared with anything.
 * `asked.planned`: how many sets were programmed, when that's known.
 */
export function verdict(
  sets: LoggedSet[],
  previous: LoggedSet[] | null,
  bestBefore: number | null,
  asked: { lighter?: boolean; away?: boolean; planned?: number | null } = {}
): Verdict | null {
  const now = work(sets);
  if (!now.length) return null;
  if (asked.away) return { kind: "ontrack", text: `On the road: ${plural(now.length, "set")} done` };
  if (!previous || !work(previous).length) return { kind: "first", text: "First time logged: this is the baseline" };

  const before = work(previous);
  const e1 = bestE1rm(now);
  const pe1 = bestE1rm(before);

  if (e1 && bestBefore && e1 > bestBefore) return { kind: "new", text: `New best: 1RM ~${e1}, up from ~${bestBefore}` };

  if (asked.lighter && keptEnough(now, before))
    return { kind: "ontrack", text: `Lighter on purpose: ${plural(now.length, "set")}, ${before.length} last time` };

  const planned = asked.planned ?? null;
  const short = planned != null && now.length < planned;
  const all =
    planned != null && !short ? (planned === 1 ? "The planned set is done" : `All ${planned} planned sets done`) : null;
  if (short) {
    const rpes = now.map((s) => s.rpe).filter((r): r is number => typeof r === "number");
    if (now.length <= planned - 2)
      return { kind: "phoned", text: `Phoned it in: ${now.length} of ${planned} planned sets` };
    if (rpes.length === now.length && rpes.every((r) => r <= 6))
      return {
        kind: "phoned",
        text: `Phoned it in: ${now.length} of ${planned} planned sets, all at RPE 6 or less. Go heavier next time`,
      };
  }

  // Weighted: 1RM against last time. Otherwise reps (or time) against last time.
  const [a, b, unit] =
    e1 && pe1
      ? [e1, pe1, "1RM"]
      : totalSeconds(now) && !totalReps(now)
        ? [totalSeconds(now), totalSeconds(before), "s"]
        : [totalReps(now), totalReps(before), "reps"];
  if (!b) return { kind: "ontrack", text: "Logged" };
  const d = (a - b) / b;
  const said = (n: number) => (unit === "1RM" ? `~${n}` : `${n} ${unit}`);
  const vs = unit === "1RM" ? `1RM ${said(a)} vs ${said(b)}` : `${said(a)} vs ${said(b)}`;
  if (d >= 0.03) return { kind: "up", text: `Up from last time: ${vs}` };
  // Reps and seconds are totals, so a missing set isn't also counted as lighter work.
  const lighterWork = unit === "1RM" ? d : (a / now.length - b / before.length) / (b / before.length);
  if (short && lighterWork <= -0.1)
    return { kind: "phoned", text: `Phoned it in: ${now.length} of ${planned} planned sets, ${vs} last time` };
  if (d < -0.03)
    return all
      ? { kind: "ontrack", text: `${all}. ${vs} last time` }
      : { kind: "down", text: `${d <= -0.1 ? "Under" : "A bit under"} last time: ${vs}` };
  return { kind: "ontrack", text: `Stayed on track: ${vs}` };
}
