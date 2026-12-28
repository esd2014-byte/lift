import type { DigestSession } from "./metrics";
import { isVoltraRow } from "./session";
import type { BriefData, Row, Variant } from "./types";
import { standing, type WorkoutEntry } from "./workouts";

/**
 * Traveling is a switch, not a variant: the same workout at the same intensity, with the
 * Voltra lifts swapped for ones that can be done and logged in Hevy. Nobody is asked what
 * the hotel gym has. If a swap can't be done there either, he replaces it in Hevy, and
 * that's him making do, not a change of plan.
 *
 * Shared by the Today screen and the routes, so the screen shows what Hevy will get.
 * Pure. The swaps come from lib/travelSwaps.ts.
 */

/** Voltra lift, by the name its row carries -> the Hevy exercise that stands in for it. */
export type Swaps = Record<string, string>;

function travelRow(r: Row, swaps: Swaps): Row {
  if (!isVoltraRow(r)) return r;
  const title = swaps[r.name] ?? r.name.replace(/^Voltra\s+/i, "");
  return {
    superset: r.superset,
    name: title,
    hevy_title: title,
    reps: r.reps,
    rpe: r.rpe,
    // No weight: different equipment, so the first set finds it. No ramp-up sets either.
    ramp: false,
    note: `in place of ${r.name}`,
  };
}

export const travelVariant = (v: Variant, swaps: Swaps): Variant => ({
  ...v,
  rows: v.rows.map((r) => travelRow(r, swaps)),
});

export const travelBrief = (b: BriefData, swaps: Swaps): BriefData => ({
  ...b,
  variants: Object.fromEntries(Object.entries(b.variants).map(([k, v]) => [k, travelVariant(v, swaps)])),
});

/** Done away from home? Until 2026-12, Traveling was a variant of its own. */
export const wasTraveling = (w: { variant: string; travel?: boolean }) => w.travel === true || w.variant === "travel";

/**
 * Hevy's log with the lifts done traveling left out, for anything that sets a home weight
 * or charts progress: 140 lb on a hotel's stack says nothing about the cable at home. The
 * session itself stays, because it was a training day.
 */
export function atHome(hevy: DigestSession[], workouts: WorkoutEntry[]): DigestSession[] {
  const away = new Set(
    standing(workouts)
      .filter(wasTraveling)
      .map((w) => w.date)
  );
  return away.size ? hevy.map((s) => (away.has(s.date) ? { ...s, exercises: [] } : s)) : hevy;
}
