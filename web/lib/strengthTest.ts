import { parse } from "yaml";
import type { VoltraSession } from "./metrics";
import type { PlanWeek } from "./plan";

/**
 * The isometric strength test (program/testing.yaml): which lifts, how each was set
 * up, what each last measured, and which are due.
 *
 * Due: the test is scheduled for the first session of every plan block and the plan's
 * last week. A lift is due from the latest scheduled date until it has a result on or
 * after that date - so a missed test keeps asking, and testing one or two lifts on a
 * day clears just those. Any exercise can be tested any time; one not on the list is
 * kept under its Voltra name.
 *
 * Pure.
 */

export type TestLift = { id: string; name: string; position?: string; note?: string; actionId?: number };
export type IsoTest = { date: string; lift: string; name: string; peak: number };

/** "voltra_bilateral_press" -> "Press": the word that names the movement. */
export const liftName = (id: string) => {
  const w =
    id
      .replace(/^voltra_/, "")
      .split("_")
      .at(-1) ?? id;
  return w.charAt(0).toUpperCase() + w.slice(1);
};

export function parseTestLifts(testingYaml: string | null | undefined, mappingYaml?: string | null): TestLift[] {
  try {
    const t = parse(testingYaml ?? "") as { lifts?: Array<{ id?: string; position?: string; note?: string }> } | null;
    const map = ((parse(mappingYaml ?? "") ?? {}) as { actions?: Record<string, number> }).actions ?? {};
    return (t?.lifts ?? [])
      .filter((l): l is { id: string; position?: string; note?: string } => typeof l?.id === "string")
      .map((l) => ({
        id: l.id,
        name: liftName(l.id),
        position: l.position,
        note: typeof l.note === "string" ? l.note.trim() : undefined,
        actionId: map[l.id],
      }));
  } catch {
    return [];
  }
}

/**
 * Every isometric result, one per lift per day (the best attempt). Matched to a test
 * lift by the Voltra's action id, then by name; any other named exercise is kept
 * under its own name. Unnamed tests are only matched by order when a whole set was
 * done that day; otherwise there's no telling which lift it was.
 */
export function isoTests(voltra: VoltraSession[], lifts: TestLift[]): IsoTest[] {
  const byDay = new Map<string, VoltraSession[]>();
  for (const s of voltra.filter((v) => v.isometric && v.iso_peaks_lb?.length))
    byDay.set(s.date, [...(byDay.get(s.date) ?? []), s]);
  const best = new Map<string, IsoTest>();
  const add = (t: IsoTest) => {
    const k = `${t.date}|${t.lift}`;
    if (!best.has(k) || best.get(k)!.peak < t.peak) best.set(k, t);
  };
  for (const [date, list] of byDay) {
    const ordered = [...list].sort((a, b) =>
      ((a as { start?: string }).start ?? "") < ((b as { start?: string }).start ?? "") ? -1 : 1
    );
    const unnamed = ordered.filter((s) => s.unnamed);
    for (const s of ordered) {
      const peak = Math.max(...s.iso_peaks_lb!);
      if (s.unnamed) {
        const i = unnamed.indexOf(s);
        const lift = unnamed.length === lifts.length ? lifts[i] : undefined;
        add(
          lift
            ? { date, lift: lift.id, name: lift.name, peak }
            : { date, lift: "unnamed", name: "No exercise picked", peak }
        );
        continue;
      }
      const id = s.action_ids?.[0];
      // By the Voltra's exercise number first. A name match is only a fallback for a
      // result with no number, or a lift with none on file: "Row" is in "One Arm
      // Seated Cable Row", which is a different test.
      const lift =
        lifts.find((l) => l.actionId != null && l.actionId === id) ??
        lifts.find(
          (l) => (id == null || l.actionId == null) && s.actions.some((a) => new RegExp(`\\b${l.name}\\b`, "i").test(a))
        );
      const other = s.actions[0] ?? "Isometric test";
      add(lift ? { date, lift: lift.id, name: lift.name, peak } : { date, lift: `action:${other}`, name: other, peak });
    }
  }
  return [...best.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** The scheduled test days: the first week of every block, and the last week. */
export function testSchedule(weeks: PlanWeek[]): string[] {
  return weeks.filter((w, i) => w.blockWeek === 1 || i === weeks.length - 1).map((w) => w.from);
}

export type TestStatus = {
  /** The scheduled date the due lifts are due from; null when nothing is due. */
  dueSince: string | null;
  due: TestLift[];
  /** The next scheduled test day after today. */
  next: string | null;
  last: Record<string, IsoTest | undefined>;
  /** Results for exercises that aren't on the test list. */
  others: IsoTest[];
};

export function testStatus(lifts: TestLift[], tests: IsoTest[], schedule: string[], today: string): TestStatus {
  const since = schedule.filter((d) => d <= today).at(-1) ?? null;
  const due = since ? lifts.filter((l) => !tests.some((t) => t.lift === l.id && t.date >= since)) : [];
  const last = Object.fromEntries(lifts.map((l) => [l.id, tests.filter((t) => t.lift === l.id).at(-1)]));
  return {
    dueSince: due.length ? since : null,
    due,
    next: schedule.find((d) => d > today) ?? null,
    last,
    others: tests.filter((t) => !lifts.some((l) => l.id === t.lift)),
  };
}
