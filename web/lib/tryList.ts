/**
 * "Try from Hevy": exercises outside the library that could suit this gym, for the
 * athlete to rate. Loved and fine ones are the coach's to try; never ones stay out.
 *
 *   logs/hevy/catalog.json    Hevy's stock catalogue, trimmed to what this gym can do
 *                             (written weekly by the sync)
 *   library/hevy-try.json     the ratings: { ratings: { "<Hevy title>": "loved" | ... } }
 *
 * Pure, and safe in the browser.
 */

export const CATALOG_PATH = "logs/hevy/catalog.json";
export const TRY_PATH = "library/hevy-try.json";

/** Hevy equipment this gym has: dumbbells, bells, bands, bodyweight, and the Voltra as a cable. */
export const GYM_EQUIPMENT = new Set(["dumbbell", "kettlebell", "resistance_band", "none", "cable"]);

export type CatalogEntry = { title: string; equipment: string; muscle: string; type?: string };

/** One Hevy template, or null when it's custom or needs equipment this gym hasn't got. */
export function catalogEntry(t: {
  title?: string;
  is_custom?: boolean;
  equipment?: string;
  primary_muscle_group?: string;
  type?: string;
}): CatalogEntry | null {
  if (!t.title || t.is_custom || !t.equipment || !GYM_EQUIPMENT.has(t.equipment)) return null;
  return { title: t.title, equipment: t.equipment, muscle: t.primary_muscle_group ?? "other", type: t.type };
}

export function catalogStale(raw: string | null, today: string): boolean {
  try {
    const updated = (JSON.parse(raw ?? "") as { updated?: string }).updated;
    return !updated || (Date.parse(today) - Date.parse(updated)) / 86400000 >= 7;
  } catch {
    return true;
  }
}

export type TryItem = CatalogEntry & {
  rating?: string;
  /** Times it shows up in the logs: done in Hevy but not in the program's library. */
  logged: number;
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const EQUIPMENT_NAMES: Record<string, string> = {
  dumbbell: "Dumbbells",
  kettlebell: "Kettlebell",
  resistance_band: "Band",
  none: "Bodyweight",
  cable: "Voltra (cable)",
};

/**
 * The list to rate. Exercises already in the library (by Hevy title or by name) are
 * left out: those are rated on their own cards. Ones he has logged come first.
 */
export function tryList(
  catalogRaw: string | null | undefined,
  ratingsRaw: string | null | undefined,
  known: Iterable<string>,
  loggedNames: string[]
): TryItem[] {
  let catalog: CatalogEntry[] = [];
  let ratings: Record<string, string> = {};
  try {
    catalog = (JSON.parse(catalogRaw ?? "{}") as { templates?: CatalogEntry[] }).templates ?? [];
  } catch {
    catalog = [];
  }
  try {
    ratings = (JSON.parse(ratingsRaw ?? "{}") as { ratings?: Record<string, string> }).ratings ?? {};
  } catch {
    ratings = {};
  }
  const skip = new Set([...known].map(norm));
  const times = new Map<string, number>();
  for (const n of loggedNames) times.set(norm(n), (times.get(norm(n)) ?? 0) + 1);

  return catalog
    .filter((c) => !skip.has(norm(c.title)))
    .map((c) => ({
      ...c,
      logged: times.get(norm(c.title)) ?? 0,
      ...(ratings[c.title] ? { rating: ratings[c.title] } : {}),
    }))
    .sort((a, b) => b.logged - a.logged || a.title.localeCompare(b.title));
}

/** Set or clear one rating ("untested" clears it). Returns the new file. */
export function rateTry(raw: string | null, title: string, rating: string, today: string): string {
  let file: { updated?: string; ratings?: Record<string, string> } = {};
  try {
    file = JSON.parse(raw ?? "{}");
  } catch {
    file = {};
  }
  const ratings = { ...(file.ratings ?? {}) };
  if (rating === "untested") delete ratings[title];
  else ratings[title] = rating;
  const sorted = Object.fromEntries(Object.entries(ratings).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify({ updated: today, ratings: sorted }, null, 2) + "\n";
}
