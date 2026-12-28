import { parse } from "yaml";
import { hevyTitles } from "./hevyRoutine";
import { isVoltraRow } from "./session";
import type { Swaps } from "./travel";
import type { BriefData } from "./types";
import { libraryIds, lookupId } from "./voltraSession";

export const SWAP_PATHS = ["program/travel.yaml", "scripts/hevy_mapping.yaml", "library/exercises.yaml"] as const;

/**
 * The Hevy stand-in for every Voltra lift in these briefs: program/travel.yaml
 * `hevy_swaps` (library id -> Hevy title) first, else the cable exercise the lift is
 * already mapped to. A lift with neither is left to lib/travel.ts to name.
 */
export function travelSwaps(files: Record<string, string | null | undefined>, briefs: Array<BriefData | null>): Swaps {
  let own: Record<string, unknown> = {};
  try {
    own = (parse(files["program/travel.yaml"] ?? "") as { hevy_swaps?: Record<string, unknown> })?.hevy_swaps ?? {};
  } catch {
    // A broken file costs the preferred swaps, not the workout.
  }
  const ids = libraryIds(files["library/exercises.yaml"] ?? null);
  const titles = hevyTitles(files["scripts/hevy_mapping.yaml"] ?? null);
  const out: Swaps = {};
  for (const b of briefs)
    for (const v of Object.values(b?.variants ?? {}))
      for (const r of v.rows) {
        if (!isVoltraRow(r) || out[r.name]) continue;
        const id = lookupId(ids, r.name) ?? "";
        const mapped = titles.get(id);
        const title =
          typeof own[id] === "string" ? (own[id] as string) : mapped && !/voltra/i.test(mapped) ? mapped : null;
        if (title) out[r.name] = title;
      }
  return out;
}
