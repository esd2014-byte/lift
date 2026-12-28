import { applyCorrections, parseCorrections } from "./corrections";
import { combine } from "./history";
import { GUESS_PATHS, guessInputs } from "./loadGuess";
import type { DigestSession, VoltraSession } from "./metrics";
import { oldDates, parseOldLog } from "./oldLog";
import { plannedFor } from "./planned";
import { dayDetail, sessionDates, type DayDetail, type SessionDate } from "./recent";
import { readMany } from "./store";
import { parseLog } from "./workouts";

/**
 * Any past session, for the Session log tab. The page itself carries the last few days in
 * full and the dates of the rest; a day is read when it's picked, so opening Lift costs the
 * same however long the record gets.
 */

const HEVY = "logs/hevy/history";
const VOLTRA = "logs/voltra/history";
const OLD = "history";

const sessionsIn = <S>(raw: string | null | undefined): S[] => {
  try {
    return (JSON.parse(raw ?? "{}") as { sessions?: S[] }).sessions ?? [];
  } catch {
    return [];
  }
};

/** Every session on record, every year, with hand fixes applied, plus the files it came from. */
async function everything(more: string[] = []) {
  const { dirs } = await readMany([], [HEVY, VOLTRA]);
  const years = (dir: string) => (dirs[dir] ?? []).filter((f) => /^\d{4}\.json$/.test(f)).map((f) => `${dir}/${f}`);
  const { files } = await readMany([
    ...new Set([...GUESS_PATHS, "logs/corrections.json", ...years(HEVY), ...years(VOLTRA), ...more]),
  ]);
  const corrections = parseCorrections(files["logs/corrections.json"] ?? null);
  const all = applyCorrections(
    combine(
      "hevy",
      years(HEVY).flatMap((p) => sessionsIn<DigestSession & { start?: string }>(files[p])),
      sessionsIn(files["logs/hevy/recent.json"])
    ),
    combine(
      "voltra",
      years(VOLTRA).flatMap((p) => sessionsIn<VoltraSession & { id?: number }>(files[p])),
      sessionsIn(files["logs/voltra/recent.json"])
    ),
    corrections
  );
  return { all, corrections, files, workouts: parseLog(files["logs/workouts.json"] ?? null) };
}

/** One day, set by set, judged against the sessions before it and that day's own plan. */
export async function sessionDay(date: string): Promise<DayDetail | null> {
  const briefPath = `logs/briefs/${date}.json`;
  const { all, corrections, files, workouts } = await everything([briefPath]);
  const onDay = (s: { date: string }) => s.date === date;
  // A day whose last exercise he removed is still there to open, so it can be put back.
  if (![...all.hevy, ...all.voltra, ...workouts, ...corrections].some(onDay)) return null;
  const plan = plannedFor(
    { workouts: workouts.filter(onDay), hevyTitles: all.hevy.filter(onDay).map((s) => s.title) },
    files[briefPath],
    guessInputs(files)
  );
  return dayDetail(all.hevy, all.voltra, workouts, corrections, date, all, plan);
}

async function oldLog() {
  const { dirs } = await readMany([], [OLD]);
  const paths = (dirs[OLD] ?? []).filter((f) => f.endsWith(".csv")).map((f) => `${OLD}/${f}`);
  if (!paths.length) return new Map<string, DayDetail>();
  const { files } = await readMany(paths);
  return new Map(paths.flatMap((p) => [...parseOldLog(files[p])]));
}

/** One day from before Hevy. */
export const oldDay = async (date: string): Promise<DayDetail | null> => (await oldLog()).get(date) ?? null;

/** Every session there is, newest first: the full record, then the days from before Hevy. */
export async function allDates(today: string): Promise<SessionDate[]> {
  const [{ all, workouts }, old] = await Promise.all([everything(), oldLog()]);
  return [...sessionDates(all.hevy, all.voltra, workouts, today), ...oldDates(old)];
}
