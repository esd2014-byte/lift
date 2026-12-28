import { todayISO } from "./date";
import { readDayBrief } from "./dayBrief";
import { missingStations, readEquipment } from "./gym";
import { assessmentFor } from "./hevyNotes";
import { pushDayRoutines, pushHevyRoutine, type HevyPushResult } from "./hevyRoutine";
import { withGuessedLoads } from "./loadGuess";
import { parseDayNames } from "./program";
import { programBriefs } from "./programDay";
import { readFile } from "./store";
import { travelBrief } from "./travel";
import { travelSwaps } from "./travelSwaps";
import { activeTrip, parseTrips } from "./trips";
import type { BriefData } from "./types";

/**
 * After the morning brief lands, Hevy gets:
 *   - "Today: …": the coach's pick for today, the one routine to open. Pressing Start
 *     in Lift rewrites it with the step you chose; once you have, this leaves it alone.
 *   - "Day A — Push" … "Day F — …": each day's coach's pick, as a base workout to
 *     fall back on, with a short progress read as its notes.
 */
export async function morningHevy(): Promise<{ ok: boolean; today?: HevyPushResult; days: HevyPushResult[] }> {
  const today = todayISO();
  const [{ brief: checked }, md, programRaw, libraryRaw, travelRaw, mappingRaw, equipmentRaw, tripsRaw, variantsRaw] =
    await Promise.all([
      readDayBrief(today),
      readFile(`logs/briefs/${today}.md`),
      readFile("program/current.yaml"),
      readFile("library/exercises.yaml"),
      readFile("program/travel.yaml"),
      readFile("scripts/hevy_mapping.yaml"),
      readFile("gym/equipment.yaml"),
      readFile("logs/trips.json"),
      readFile("logs/variants.json"),
    ]);
  const assessment = assessmentFor(md, today);
  const dayNames = parseDayNames(programRaw);

  let started = false;
  try {
    const list = JSON.parse(variantsRaw ?? "[]");
    started = Array.isArray(list) && list.some((v) => v?.date === today);
  } catch {
    // An unreadable log only means we can't tell; writing the coach's pick is safe.
  }

  let todayResult: HevyPushResult | undefined;
  if (!started && checked?.variants.full) {
    const filled = await withGuessedLoads(checked, { anyRow: checked.source === "program" });
    // On a planned trip the switch starts on, so the routine to open is the swapped one.
    const away = activeTrip(parseTrips(tripsRaw), today) !== null;
    const swaps = travelSwaps(
      {
        "program/travel.yaml": travelRaw,
        "scripts/hevy_mapping.yaml": mappingRaw,
        "library/exercises.yaml": libraryRaw,
      },
      [filled]
    );
    todayResult = await pushHevyRoutine(away ? travelBrief(filled, swaps) : filled, "full", dayNames, assessment, away);
  }

  // The base workouts, as done at home. Today's day is the coach's brief itself; the
  // others are his alternates or the program.
  const plans = programBriefs(programRaw, libraryRaw, today, {
    brief: checked,
    unavailable: missingStations(readEquipment(equipmentRaw)),
  });
  if (checked && /^[A-Z]$/.test(checked.day)) {
    plans[checked.day] = checked;
  }
  const days: Array<{ letter: string; name: string; brief: BriefData }> = [];
  for (const letter of Object.keys(plans).sort()) {
    const plan = plans[letter];
    days.push({
      letter,
      name: dayNames[letter] ?? plan.day_name,
      brief: await withGuessedLoads(plan, { anyRow: plan.source === "program" }),
    });
  }
  const dayResults = await pushDayRoutines(days, assessment);
  return {
    ok: (todayResult?.ok ?? true) && dayResults.every((r) => r.ok),
    today: todayResult,
    days: dayResults,
  };
}
