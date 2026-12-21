import { checkBrief } from "./briefCheck";
import { todayISO } from "./date";
import { assessmentFor, refreshDayNotes, type NotesResult } from "./hevyNotes";
import { pushHevyRoutine, type HevyPushResult } from "./hevyRoutine";
import { withGuessedLoads } from "./loadGuess";
import { parseDayNames } from "./program";
import { dayLetter } from "./recent";
import { dayTitle } from "./session";
import { readFile } from "./store";

/**
 * After the morning brief lands: today's Day routine in Hevy gets the coach's pick
 * (warm-up, ramp-up sets, targets), and every other Day routine gets a short
 * progress read in place of its old notes. Pressing Start in Lift rewrites today's
 * routine again with the step you chose; once you have, this leaves it alone.
 */
export async function morningHevy(): Promise<{ ok: boolean; routine?: HevyPushResult; notes: NotesResult }> {
  const today = todayISO();
  const [jsonRaw, md, programRaw, variantsRaw] = await Promise.all([
    readFile(`logs/briefs/${today}.json`),
    readFile(`logs/briefs/${today}.md`),
    readFile("program/current.yaml"),
    readFile("logs/variants.json"),
  ]);
  const assessment = assessmentFor(md, today);
  const checked = jsonRaw ? checkBrief(JSON.parse(jsonRaw)).brief : null;
  const dayNames = parseDayNames(programRaw);

  let started: { day?: string } | undefined;
  try {
    const list = JSON.parse(variantsRaw ?? "[]");
    if (Array.isArray(list)) started = list.find((v) => v?.date === today);
  } catch {
    // An unreadable log only means we can't tell; writing the coach's pick is safe.
  }

  let routine: HevyPushResult | undefined;
  let letter: string | null = null;
  if (started) {
    letter = dayLetter(started.day);
  } else if (checked?.variants.full && /^[A-Z]$/.test(checked.day)) {
    const brief = await withGuessedLoads(checked);
    letter = dayLetter(dayTitle(brief, brief.variants.full, dayNames));
    routine = await pushHevyRoutine(brief, "full", dayNames, assessment);
  }
  const notes = await refreshDayNotes(assessment, letter);
  return { ok: notes.ok && (routine?.ok ?? true), routine, notes };
}
