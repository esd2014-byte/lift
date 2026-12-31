import { bestE1rm, verdict, type Verdict } from "./verdict";
import type { DigestSession, LoggedSet, VoltraSession } from "./metrics";
import { voltraName, type Correction } from "./corrections";
import { standing, type WorkoutEntry } from "./workouts";
import type { Planned } from "./planned";
import { wasTraveling } from "./travel";
import type { DayNote } from "./dayNotes";

/**
 * Small read-only views of the recent logs for the Program tab: when each program
 * day was last trained, what the last session was, and what in the last few days
 * the logs can't explain on their own. Pure functions over data already loaded.
 */

/** "Day B — Pull", "Today: Day B — Pull · Beast mode" -> "B" */
export function dayLetter(title: string | undefined): string | null {
  const m = /\bDay\s+([A-Z])\b/.exec(title ?? "");
  return m ? m[1] : null;
}

/** Every program day logged on each date, in Lift's own log or a Hevy title. */
export function daysByDate(workouts: WorkoutEntry[], hevy: DigestSession[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const see = (date: string, title: string | undefined) => {
    const letter = dayLetter(title);
    if (letter && !out[date]?.includes(letter)) (out[date] ??= []).push(letter);
  };
  for (const w of workouts) see(w.date, w.day);
  for (const s of hevy) see(s.date, s.title);
  return out;
}

/**
 * Newest date each program day was trained, from Lift's own log and Hevy's titles.
 * `since` is the program's start: before it, the same letter was a different day.
 */
export function lastTrainedByDay(workouts: WorkoutEntry[], hevy: DigestSession[], today: string, since = "") {
  const out: Record<string, string> = {};
  const see = (letter: string | null, date: string) => {
    if (letter && date >= since && date <= today && (!out[letter] || date > out[letter])) out[letter] = date;
  };
  for (const w of workouts) see(dayLetter(w.day), w.date);
  for (const s of hevy) see(dayLetter(s.title), s.date);
  return out;
}

export type LastSession = {
  date: string;
  minutes: number | null;
  day: string | null;
  lines: string[];
  more: number;
};

const MAX_LINES = 6;

/** The most recent training day before or on today, summed across Hevy, Voltra and Lift. */
export function lastSession(
  hevy: DigestSession[],
  voltra: VoltraSession[],
  workouts: WorkoutEntry[],
  today: string
): LastSession | null {
  const dates = [...hevy.map((s) => s.date), ...voltra.map((v) => v.date), ...workouts.map((w) => w.date)]
    .filter((d) => d <= today)
    .sort();
  const date = dates.at(-1);
  if (!date) return null;

  const h = hevy.filter((s) => s.date === date);
  const v = voltra.filter((s) => s.date === date);
  const w = workouts.filter((x) => x.date === date);

  const lines: string[] = [];
  for (const s of h) {
    for (const e of s.exercises ?? []) {
      const t = e.top;
      if (t?.lb && t.reps) lines.push(`${e.name}: ${t.lb} lb × ${t.reps}`);
      else if (t?.reps) lines.push(`${e.name}: ${t.reps} reps`);
      else if (t?.seconds) lines.push(`${e.name}: ${t.seconds}s`);
      else lines.push(e.name);
    }
  }
  for (const s of v) {
    if (s.unnamed) lines.push(`Voltra free session: ${s.sets} sets`);
    else
      for (const name of s.actions)
        lines.push(
          `${name}: ${s.sets} × ${Math.max(1, Math.round(s.reps / Math.max(1, s.sets)))}${s.max_force_lb ? `, peak ${Math.round(s.max_force_lb)} lb` : ""}`
        );
  }

  const liftMinutes = w.map((x) => x.minutes).find((m) => typeof m === "number") ?? null;
  const hevyMinutes = h.reduce((n, s) => n + ((s as { minutes?: number }).minutes ?? 0), 0) || null;
  const day = w.at(-1)?.day ?? h.find((s) => dayLetter(s.title))?.title?.replace(/^Today:\s*/, "") ?? null;
  return {
    date,
    minutes: liftMinutes ?? hevyMinutes,
    day,
    lines: lines.slice(0, MAX_LINES),
    more: Math.max(0, lines.length - MAX_LINES),
  };
}

export type Question = { date: string; text: string };

const weekday = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

/** The dates a note can be written for: today and the two days before. */
export function noteDates(today: string, n = 3): string[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - i);
    return d.toISOString().slice(0, 10);
  });
}

/**
 * What the last few days of logs can't settle on their own, as plain questions.
 * A day that already has a note is taken as explained.
 */
export function questions(
  hevy: DigestSession[],
  voltra: VoltraSession[],
  workouts: WorkoutEntry[],
  notes: DayNote[],
  today: string
): Question[] {
  const out: Question[] = [];
  for (const date of noteDates(today)) {
    if (notes.some((n) => n.date === date)) continue;
    const day = date === today ? "today" : weekday(date);
    const h = hevy.filter((s) => s.date === date);
    const v = voltra.filter((s) => s.date === date);
    const w = workouts.filter((x) => x.date === date);

    const named = v.filter((s) => !s.unnamed);
    if (named.length > 1)
      out.push({ date, text: `Beyond+ saved ${named.length} sessions ${on(day)}. One workout, or separate ones?` });
    if (v.some((s) => s.unnamed)) out.push({ date, text: `A "Free Exercises" session ${on(day)}: what did you do?` });
    if (h.some((s) => (s as { left_open?: boolean }).left_open))
      out.push({ date, text: `Your Hevy workout ${on(day)} was left open. Roughly how long did you train?` });

    // Finished workouts only: one still running today hasn't had a chance to sync.
    const done = w.filter((x) => x.ended_at || x.closed_unended);
    if (done.length && !h.length && !v.length)
      out.push({
        date,
        text: `You started ${done.at(-1)!.day} in Lift ${on(day)}, but nothing synced. Did it happen?`,
      });

    const started = dayLetter(w.at(-1)?.day);
    const logged = h.map((s) => dayLetter(s.title)).find(Boolean);
    if (started && logged && started !== logged)
      out.push({
        date,
        text: `You started Day ${started} in Lift ${on(day)} but logged Day ${logged} in Hevy. Which was it?`,
      });
  }
  return out;
}

const on = (day: string) => (day === "today" ? "today" : `on ${day}`);

// ---------------------------------------------------------------- one day, set by set

export type DayExercise = {
  /** "old": the app used before Hevy (lib/oldLog.ts), to look at only. */
  source: "hevy" | "voltra" | "old";
  name: string;
  sets: LoggedSet[];
  /** No per-set detail in the log (older than two weeks): sets rebuilt from the summary. */
  summary: boolean;
  corrected: boolean;
  /** How it went against your own history (lib/verdict.ts). */
  verdict: Verdict | null;
};

export type DayDetail = {
  date: string;
  day: string | null;
  minutes: number | null;
  exercises: DayExercise[];
};

/** The most recent days anything was logged, newest first. */
export function loggedDates(
  hevy: DigestSession[],
  voltra: VoltraSession[],
  workouts: WorkoutEntry[],
  today: string,
  n = 3
) {
  return [...new Set([...hevy.map((s) => s.date), ...voltra.map((v) => v.date), ...workouts.map((w) => w.date)])]
    .filter((d) => d <= today)
    .sort()
    .reverse()
    .slice(0, n);
}

/** One entry in the Session log's list. `old`: from the app used before Hevy. */
export type SessionDate = { date: string; day: string | null; old?: boolean };

/** Every day anything was logged, newest first, each with what it was called. */
export function sessionDates(
  hevy: DigestSession[],
  voltra: VoltraSession[],
  workouts: WorkoutEntry[],
  today: string
): SessionDate[] {
  const names = new Map<string, string>();
  for (const v of voltra) names.set(v.date, "Voltra only");
  for (const s of hevy) names.set(s.date, s.title?.replace(/^Today:\s*/, "") || "Hevy");
  for (const w of workouts) names.set(w.date, w.day);
  return loggedDates(hevy, voltra, workouts, today, Infinity).map((date) => ({ date, day: names.get(date) ?? null }));
}

/** A Hevy exercise's sets, or rebuilt from the summary when the log kept no detail. */
export function hevySets(e: DigestSession["exercises"][number]): LoggedSet[] {
  return (
    e.set_list ??
    Array.from({ length: e.sets }, () => ({
      lb: e.top?.lb ?? null,
      reps: e.top?.reps ?? null,
      seconds: e.top?.seconds ?? null,
    }))
  );
}

/** One earlier session of an exercise, and whether the coach had planned that day light. */
type Earlier = { sets: LoggedSet[]; light: boolean };
/** Corrections saved before this carry the sync's warm-up guesses, not his own marks. */
const WARMUPS_SHOWN_RIGHT = "2026-12-29";
/** What this session was up against. */
type Asked = { lighter: boolean; away: boolean; planned: number | null };

/**
 * The verdict from every earlier session of the same thing. `earlier` is oldest first.
 * A light session still counts toward the best, but the comparison is with the last full
 * one, unless light ones are all there is.
 */
function judge(sets: LoggedSet[], earlier: Earlier[], asked: Asked): Verdict | null {
  const best = earlier.reduce<number | null>((m, s) => {
    const e = bestE1rm(s.sets);
    return e != null && (m == null || e > m) ? e : m;
  }, null);
  const previous = earlier.filter((s) => !s.light).at(-1) ?? earlier.at(-1);
  return verdict(sets, previous?.sets ?? null, best, asked);
}

/**
 * Everything logged on a day, across Hevy and the Voltra, set by set, each with a
 * verdict. `history` (archive plus recent) is what the verdicts compare against;
 * without it, the sessions passed in. `plan` is what the day asked for; without it,
 * nothing is said about missed sets. Sessions done traveling are left out of the
 * comparisons at home: a hotel's 100 lb isn't the home gym's.
 */
export function dayDetail(
  hevy: DigestSession[],
  voltra: VoltraSession[],
  workouts: WorkoutEntry[],
  corrections: Correction[],
  date: string,
  history?: { hevy: DigestSession[]; voltra: VoltraSession[] },
  plan?: Planned[] | null
): DayDetail {
  const stood = standing(workouts);
  const onTrip = new Set(stood.filter(wasTraveling).map((w) => w.date));
  const away = onTrip.has(date);
  const light = new Set(stood.filter((w) => w.deload).map((w) => w.date));
  const lighter = light.has(date);
  const pastHevy = [...(history?.hevy ?? hevy)]
    .filter((s) => s.date < date && !onTrip.has(s.date))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const pastVoltra = [...(history?.voltra ?? voltra)]
    .filter((s) => s.date < date && !onTrip.has(s.date))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const fixed = (source: "hevy" | "voltra", name: string) =>
    corrections.some((c) => c.date === date && c.source === source && c.exercise.toLowerCase() === name.toLowerCase());
  const h = hevy.filter((s) => s.date === date);
  const v = voltra.filter((s) => s.date === date);
  const w = workouts.filter((x) => x.date === date);

  // Sets logged across the whole day: an exercise split in two entries is still one ask.
  const asks = new Map((plan ?? []).map((p) => [`${p.source}:${p.key}`, p]));
  /** `unsure`: warm-ups the sync only guessed. If they'd fill the gap, there's no telling. */
  const askedOf = (key: string, elsewhere: number, done = 0, unsure = 0): Asked => {
    const p = asks.get(key);
    const planned = p ? Math.max(1, p.sets - elsewhere) : null;
    const known = planned === null || done >= planned || done + unsure < planned;
    return { lighter, away, planned: known ? planned : null };
  };
  const working = (sets: LoggedSet[]) => sets.filter((s) => !s.warmup).length;
  /** The device can't mark a warm-up, so the sync guesses. At the programmed weight it was work. */
  const unguess = (sets: LoggedSet[], lb: number | undefined) =>
    lb == null ? sets : sets.map((s) => (s.warmup && s.lb != null && s.lb >= lb ? { ...s, warmup: undefined } : s));

  const marked = (name: string) =>
    corrections.some(
      (c) =>
        c.date === date &&
        c.source === "voltra" &&
        c.exercise.toLowerCase() === name.toLowerCase() &&
        c.logged_at >= WARMUPS_SHOWN_RIGHT
    );

  const exercises: DayExercise[] = [];
  for (const s of h)
    for (const e of s.exercises ?? []) {
      const sets = hevySets(e);
      const want = e.name.toLowerCase();
      const earlier = pastHevy.flatMap((p) =>
        (p.exercises ?? [])
          .filter((x) => x.name?.toLowerCase() === want)
          .map((x) => ({ sets: hevySets(x), light: light.has(p.date) }))
      );
      exercises.push({
        source: "hevy",
        name: e.name,
        sets,
        summary: !e.set_list,
        corrected: fixed("hevy", e.name),
        verdict: judge(
          sets,
          earlier,
          askedOf(
            `hevy:${want}`,
            h
              .flatMap((x) => x.exercises ?? [])
              .filter((x) => x !== e && x.name.toLowerCase() === want)
              .reduce((n, x) => n + working(hevySets(x)), 0)
          )
        ),
      });
    }
  for (const s of v) {
    if (s.isometric) {
      // The test: each attempt's peak force, held 5 seconds.
      const name = `${s.unnamed ? "Isometric test" : `${voltraName(s)}, isometric test`}`;
      const sets: LoggedSet[] = (s.iso_peaks_lb ?? []).map((lb) => ({ lb, reps: null, seconds: 5 }));
      exercises.push({ source: "voltra", name, sets, summary: false, corrected: false, verdict: null });
      continue;
    }
    const name = voltraName(s);
    const perSet = Math.max(1, Math.round(s.reps / Math.max(1, s.sets)));
    // Only a session of one named movement can be compared: "Free exercises" could be anything.
    const idOf = (x: VoltraSession) => (!x.unnamed && x.action_ids?.length === 1 ? x.action_ids[0] : null);
    const id = idOf(s);
    // A warm-up he marked himself stays one.
    const lb = id == null || marked(name) ? undefined : asks.get(`voltra:${id}`)?.lb;
    const sets: LoggedSet[] = unguess(
      s.set_list ?? Array.from({ length: s.sets }, () => ({ lb: null, reps: perSet })),
      lb
    );
    const earlier =
      id == null
        ? null
        : pastVoltra
            .filter((p) => !p.unnamed && !p.isometric && p.action_ids?.length === 1 && p.action_ids[0] === id)
            .map((p) => ({
              light: light.has(p.date),
              sets:
                p.set_list ??
                Array.from({ length: p.sets }, () => ({
                  lb: null,
                  reps: Math.max(1, Math.round(p.reps / Math.max(1, p.sets))),
                })),
            }));
    exercises.push({
      source: "voltra",
      name,
      sets,
      summary: !s.set_list,
      corrected: fixed("voltra", name),
      verdict: earlier
        ? judge(
            sets,
            earlier,
            askedOf(
              `voltra:${id}`,
              v
                .filter((x) => x !== s && !x.isometric && idOf(x) === id)
                .reduce((n, x) => n + (x.set_list ? working(unguess(x.set_list, lb)) : x.sets), 0),
              working(sets),
              marked(name) ? 0 : sets.length - working(sets)
            )
          )
        : null,
    });
  }

  const liftMinutes = w.map((x) => x.minutes).find((m) => typeof m === "number") ?? null;
  const hevyMinutes = h.reduce((n, s) => n + (s.minutes ?? 0), 0) || null;
  const day = w.at(-1)?.day ?? h.find((s) => dayLetter(s.title))?.title?.replace(/^Today:\s*/, "") ?? null;
  return { date, day, minutes: liftMinutes ?? hevyMinutes, exercises };
}
