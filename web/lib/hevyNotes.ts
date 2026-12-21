import { publicMessage } from "./errors";
import { listRoutines, updateRoutine, type Routine, type RoutineExercise } from "./hevy";

/**
 * The notes on the program's Hevy routines ("Day A — Push" … "Day E — …").
 *
 * They used to carry whatever the program generator wrote months ago: old targets,
 * old cues, internal ids. Now every morning, once the brief is in, each Day routine's
 * notes become one short progress read from that brief, and the per-exercise notes
 * are cleared. The routine for the day you train gets its exercise notes back when
 * Lift writes the workout (lib/hevyRoutine.ts): today's targets, which are current.
 */

/** "Day E — Upper Hypertrophy" is a program routine; "Today: Day E — …" is not. */
export const isDayRoutine = (title: string | undefined) => /^Day\s+[A-Z]\b/.test(title ?? "");

/** The program's routine for a day letter, if the account has one. */
export function findDayRoutine<R extends { title: string }>(routines: R[], letter: string | null): R | undefined {
  if (!letter) return undefined;
  return routines.find((r) => new RegExp(`^Day\\s+${letter}\\b`).test(r.title ?? ""));
}

const shortDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const MAX_BULLETS = 3;
const MAX_CHARS = 400;

const plain = (s: string) =>
  s
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * One short progress read from the morning brief: the first few bullets of its
 * "Today" section (the coach's top line), as plain text. Empty when there's no brief,
 * so stale words never replace stale words.
 */
export function assessmentFor(markdown: string | null | undefined, date: string): string {
  if (!markdown) return "";
  const lines = markdown.split("\n");
  let start = lines.findIndex((l) => /^##\s+Today\b/i.test(l));
  if (start < 0) start = lines.findIndex((l) => /^##\s+/.test(l));
  if (start < 0) return "";
  const bullets: string[] = [];
  for (const l of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(l)) break;
    const m = /^\s*[-*]\s+(.*)$/.exec(l);
    if (m && plain(m[1])) bullets.push(plain(m[1]));
    if (bullets.length >= MAX_BULLETS) break;
  }
  if (!bullets.length) return "";
  let text = `Progress as of ${shortDate(date)}: ${bullets.join(" ")}`;
  if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS - 1).replace(/\s+\S*$/, "") + "…";
  return text;
}

/** A routine as read, ready to write back with new notes and no exercise notes. */
export function withFreshNotes(r: Routine, notes: string) {
  return {
    title: r.title,
    notes,
    exercises: (r.exercises ?? []).map((e): RoutineExercise => ({
      exercise_template_id: e.exercise_template_id,
      superset_id: e.superset_id ?? e.supersets_id ?? null,
      rest_seconds: e.rest_seconds ?? null,
      notes: "",
      sets: (e.sets ?? []).map((s) => ({
        type: s.type,
        weight_kg: s.weight_kg ?? null,
        reps: s.reps ?? null,
        ...(s.duration_seconds != null ? { duration_seconds: s.duration_seconds } : {}),
        ...(s.distance_meters != null ? { distance_meters: s.distance_meters } : {}),
        ...(s.rep_range ? { rep_range: s.rep_range } : {}),
      })),
    })),
  };
}

export type NotesResult = { ok: boolean; updated: number; skipped?: string; error?: string };

/**
 * Rewrite the notes on every Day routine except today's (day letter `except`),
 * which Lift writes in full. Does nothing without a progress read, so a missing brief
 * leaves the routines as they are.
 */
export async function refreshDayNotes(assessment: string, except?: string | null): Promise<NotesResult> {
  if (!assessment) return { ok: true, updated: 0, skipped: "no brief today" };
  try {
    const routines = await listRoutines();
    let updated = 0;
    const failed: string[] = [];
    for (const r of routines) {
      if (!isDayRoutine(r.title) || (except && findDayRoutine([r], except))) continue;
      try {
        await updateRoutine(r.id, withFreshNotes(r, assessment));
        updated++;
      } catch (err) {
        // One routine Hevy won't take never stops the rest.
        console.error(`hevy notes: ${r.title}`, err);
        failed.push(r.title);
      }
    }
    return failed.length ? { ok: false, updated, error: `Hevy refused: ${failed.join(", ")}` } : { ok: true, updated };
  } catch (err) {
    console.error("hevy notes refresh failed", err);
    return { ok: false, updated: 0, error: publicMessage(err) };
  }
}
