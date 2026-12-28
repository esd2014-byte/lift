import { checkBrief } from "./briefCheck";
import { missingStations, readEquipment } from "./gym";
import { programBriefs } from "./programDay";
import { readMany } from "./store";
import type { BriefData } from "./types";

/**
 * The brief to train from. Normally that's the coach's, checked. When the coach named
 * a day but left its workout out (Dec 25 2026: alternates for every other day, nothing
 * for today's), the day is built from the program instead, tagged `source: "program"`,
 * so there is always something to start. The alternates that did arrive are kept.
 *
 * The page, Start, the Voltra push and the morning Hevy routines all go through here,
 * so they can't disagree about what today is.
 */
export const DAY_BRIEF_PATHS = ["program/current.yaml", "library/exercises.yaml", "gym/equipment.yaml"];

export function resolveBrief(
  raw: unknown,
  files: Record<string, string | null | undefined>
): { brief: BriefData | null; problems: string[] } {
  const { brief, outline, problems } = checkBrief(raw);
  if (brief || !outline) return { brief, problems };
  const built = programBriefs(
    files["program/current.yaml"] ?? null,
    files["library/exercises.yaml"] ?? null,
    outline.date,
    {
      unavailable: missingStations(readEquipment(files["gym/equipment.yaml"] ?? null)),
    }
  )[outline.day];
  if (!built || !Object.keys(built.variants).length) return { brief: null, problems };
  return {
    brief: {
      ...outline,
      day_name: built.day_name,
      day_type: built.day_type,
      source: "program",
      deload: undefined, // the program's own sets, not the coach's lighter ones
      headline: "The coach left today's workout out of the brief, so this is the day straight from your program.",
      variants: built.variants,
    },
    problems: [...problems, `Day ${outline.day} built from the program`],
  };
}

/** The same, for the routes: reads what it needs. `found` is false when there's no brief file. */
export async function readDayBrief(date: string): Promise<{ found: boolean; brief: BriefData | null }> {
  const path = `logs/briefs/${date}.json`;
  const { files } = await readMany([path, ...DAY_BRIEF_PATHS], []);
  const text = files[path];
  if (!text) return { found: false, brief: null };
  let raw: unknown = null;
  try {
    raw = JSON.parse(text);
  } catch {
    // Not JSON: no day to build from, so the same "couldn't be read" as any broken brief.
  }
  return { found: true, brief: resolveBrief(raw, files).brief };
}
