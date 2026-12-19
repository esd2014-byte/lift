import type { DigestSession, LoggedSet, VoltraSession } from "./metrics";

/**
 * The permanent record: every session from Hevy and Beyond+, every set, never trimmed.
 *
 * logs/hevy/recent.json and logs/voltra/recent.json are windows sized for the coach to
 * read (the last 40 Hevy workouts, set detail for two weeks). The archive is what
 * those windows leave behind, one file per source per year:
 *
 *   logs/hevy/history/2026.json     { sessions: [...] }   keyed by start time
 *   logs/voltra/history/2026.json   { sessions: [...] }   keyed by workout id
 *
 * Each sync merges what it fetched into the year files it touches. Inside the span the
 * sync fetched, the apps are the truth (a workout deleted in Hevy goes from the
 * archive too); outside it, the archive keeps what it has. A set list, once captured,
 * is never replaced by nothing.
 *
 * Pure: no I/O here, so it can be tested without a data repo.
 */

export type HistorySource = "hevy" | "voltra";
export const historyPath = (source: HistorySource, year: string | number) => `logs/${source}/history/${year}.json`;

type Keyed = { date: string; start?: string; id?: number | string; set_list?: LoggedSet[] };
const keyOf = (source: HistorySource, s: Keyed) =>
  String(source === "voltra" ? (s.id ?? s.start) : (s.start ?? s.date));

/**
 * The new contents of one year file, or null if nothing changed.
 *
 * `incoming`: everything the sync fetched (any year; only `year`'s are used).
 * `since`: the start time of the oldest session fetched. Archived sessions from then
 * on that the app no longer has were deleted there, and go.
 */
export function mergeYear<S extends Keyed>(
  source: HistorySource,
  current: string | null,
  incoming: S[],
  year: string,
  since: string
): string | null {
  let old: S[] = [];
  try {
    old = current ? ((JSON.parse(current) as { sessions?: S[] }).sessions ?? []) : [];
  } catch {
    old = [];
  }
  const fresh = incoming.filter((s) => s.date.startsWith(year));
  const freshKeys = new Set(fresh.map((s) => keyOf(source, s)));
  const byKey = new Map(old.map((s) => [keyOf(source, s), s]));

  const kept = old.filter((s) => freshKeys.has(keyOf(source, s)) || (s.start ?? s.date) < since);
  const merged = new Map(kept.map((s) => [keyOf(source, s), s]));
  for (const s of fresh) {
    const prev = byKey.get(keyOf(source, s));
    merged.set(keyOf(source, s), keepSets(source, prev, s));
  }
  const sessions = [...merged.values()].sort((a, b) => ((a.start ?? a.date) < (b.start ?? b.date) ? 1 : -1));
  if (!sessions.length && !current) return null;
  const next = JSON.stringify({ sessions }, null, 1) + "\n";
  return next === current ? null : next;
}

/** A fetch that came back without set detail keeps the detail already archived. */
function keepSets<S extends Keyed>(source: HistorySource, prev: S | undefined, next: S): S {
  if (!prev) return next;
  if (source === "voltra")
    return next.set_list?.length || !prev.set_list?.length ? next : { ...next, set_list: prev.set_list };
  const n = next as unknown as DigestSession;
  const p = prev as unknown as DigestSession;
  return {
    ...next,
    exercises: n.exercises.map((e) => {
      if (e.set_list?.length) return e;
      const was = p.exercises?.find((x) => x.name === e.name);
      return was?.set_list?.length ? { ...e, set_list: was.set_list } : e;
    }),
  } as unknown as S;
}

/** The years a list of sessions falls in, newest first. */
export const yearsOf = (sessions: Array<{ date: string }>) =>
  [...new Set(sessions.map((s) => s.date.slice(0, 4)))].sort().reverse();

/** Archive plus window, one copy of each session: the window wins (it's newer). */
export function combine<S extends Keyed>(source: HistorySource, archive: S[], recent: S[]): S[] {
  const out = new Map(archive.map((s) => [keyOf(source, s), s]));
  for (const s of recent) out.set(keyOf(source, s), keepSets(source, out.get(keyOf(source, s)), s));
  return [...out.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// ---------------------------------------------------------------- strength over time

/** Epley. Past 12 reps it says more about endurance than strength, so those sets don't count. */
export const epley = (lb: number, reps: number) => Math.round(lb * (1 + reps / 30));
const counts = (s: { lb: number | null; reps: number | null; warmup?: boolean }) =>
  !s.warmup && typeof s.lb === "number" && s.lb > 0 && typeof s.reps === "number" && s.reps >= 1 && s.reps <= 12;

export type Point = { date: string; e1rm: number };

/**
 * One point per day: the best estimated 1RM of that day's working sets of this
 * exercise, from Hevy (by title) and from single-movement Voltra sessions (by action).
 */
export function e1rmSeries(
  hevy: DigestSession[],
  voltra: Array<VoltraSession & { id?: number }>,
  title: string | undefined,
  actionId: number | undefined
): Point[] {
  const best = new Map<string, number>();
  const add = (date: string, v: number) => best.set(date, Math.max(best.get(date) ?? 0, v));
  const want = title?.toLowerCase();

  if (want)
    for (const s of hevy)
      for (const e of s.exercises ?? []) {
        if (e.name?.toLowerCase() !== want) continue;
        const sets = e.set_list?.length ? e.set_list : e.top ? [e.top] : [];
        for (const x of sets) if (counts(x)) add(s.date, epley(x.lb!, x.reps!));
      }

  if (actionId !== undefined)
    for (const s of voltra) {
      const ids = s.action_ids ?? [];
      if (s.unnamed || s.isometric || ids.length !== 1 || ids[0] !== actionId) continue;
      const work = (s.set_list ?? []).filter(counts);
      if (work.length) for (const x of work) add(s.date, epley(x.lb!, x.reps!));
      else if (s.avg_force_lb && s.sets && s.reps) {
        const reps = Math.max(1, Math.round(s.reps / s.sets));
        if (reps <= 12) add(s.date, epley(Math.round(s.avg_force_lb), reps));
      }
    }

  return [...best].map(([date, e1rm]) => ({ date, e1rm })).sort((a, b) => (a.date < b.date ? -1 : 1));
}
