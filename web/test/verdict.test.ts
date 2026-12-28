/**
 * The verdict under each exercise on Last session (lib/verdict.ts), and dayDetail
 * comparing against history. Synthetic data only.
 *
 *   npx tsx --test test/verdict.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { bestE1rm, verdict } from "@/lib/verdict";
import { epley } from "@/lib/history";
import { dayDetail } from "@/lib/recent";
import { plannedFor, plannedSets } from "@/lib/planned";
import { atHome } from "@/lib/travel";
import { lastLogged } from "@/lib/loadGuess";
import type { DigestSession, LoggedSet, VoltraSession } from "@/lib/metrics";

const sets = (lb: number, reps: number, n = 3, extra: Partial<LoggedSet> = {}): LoggedSet[] =>
  Array.from({ length: n }, () => ({ lb, reps, ...extra }));

test("bestE1rm: working sets of 1-12 reps only", () => {
  assert.equal(
    bestE1rm([
      { lb: 100, reps: 5, warmup: true },
      { lb: 60, reps: 10 },
      { lb: 40, reps: 20 },
    ]),
    epley(60, 10)
  );
  assert.equal(bestE1rm([{ lb: null, reps: 10 }]), null);
});

test("verdicts: first, new best, up, on track, down, phoned in", () => {
  assert.equal(verdict(sets(60, 10), null, null)?.kind, "first");
  assert.equal(verdict(sets(70, 10), sets(60, 10), epley(65, 10))?.kind, "new");
  assert.match(verdict(sets(70, 10), sets(60, 10), epley(65, 10))!.text, /New best: 1RM ~93, up from ~87/);
  assert.equal(verdict(sets(62, 10), sets(60, 10), epley(70, 10))?.kind, "up");
  assert.equal(verdict(sets(60, 10), sets(60, 10), epley(70, 10))?.kind, "ontrack");
  assert.equal(verdict(sets(60, 8), sets(60, 10), epley(70, 10))?.kind, "down");
  // Bodyweight: reps against last time.
  assert.equal(verdict(sets(0, 12), sets(0, 10), null)?.kind, "up");
  // No working sets: nothing to say.
  assert.equal(verdict([{ lb: 20, reps: 10, warmup: true }], sets(60, 10), null), null);
});

test("a session planned light isn't phoned in, unless it fell short of that too", () => {
  const best = epley(70, 10);
  const light = (now: LoggedSet[], before: LoggedSet[]) => verdict(now, before, best, { lighter: true });
  assert.equal(light(sets(55, 10, 2), sets(60, 10, 4))?.kind, "ontrack");
  assert.equal(light(sets(20, 12, 2, { rpe: 6 }), sets(25, 12, 3))?.kind, "ontrack");
  assert.match(light(sets(55, 10, 2), sets(60, 10, 3))!.text, /^Lighter on purpose: 2 sets, 3 last time$/);
  assert.equal(light(sets(12, 15, 2), sets(12, 15, 3))?.kind, "ontrack", "high reps: judged per set");
  // Not on track: the weight fell by two thirds, which the reps alone would hide.
  assert.doesNotMatch(light(sets(15, 15, 2), sets(45, 15, 3))!.text, /on purpose/);
  assert.doesNotMatch(light(sets(30, 10, 2), sets(60, 10, 3))!.text, /on purpose/, "half the weight");
  assert.equal(light(sets(80, 10, 2), sets(60, 10, 3))?.kind, "new");
});

test("phoned in means less than was programmed, never less than last time", () => {
  const best = epley(70, 10);
  const of = (planned: number | null, now: LoggedSet[], before = sets(60, 10, 5)) =>
    verdict(now, before, best, { planned });
  // All of it done: lighter, easier or fewer sets than last time is what the day asked for.
  assert.equal(of(3, sets(60, 10, 3))?.kind, "ontrack");
  assert.equal(of(3, sets(60, 10, 3, { rpe: 6 }))?.kind, "ontrack");
  assert.equal(of(3, sets(45, 10, 3))?.kind, "ontrack");
  assert.match(of(3, sets(45, 10, 3))!.text, /^All 3 planned sets done\. 1RM ~60 vs ~80 last time$/);
  // Short of it.
  assert.match(of(3, sets(60, 10, 1))!.text, /^Phoned it in: 1 of 3 planned sets$/);
  assert.equal(of(3, sets(45, 10, 2))?.kind, "phoned", "one short and much lighter");
  assert.equal(of(3, sets(60, 10, 2, { rpe: 6 }))?.kind, "phoned", "one short and easy");
  assert.equal(of(3, sets(60, 10, 2))?.kind, "ontrack", "one short at full weight");
  assert.notEqual(of(3, sets(0, 10, 2), sets(0, 10, 3))?.kind, "phoned", "same reps a set");
  // No plan known: say how it compares, accuse nobody.
  assert.equal(of(null, sets(45, 10, 1))?.kind, "down");
  // Away: whatever was there.
  assert.match(
    verdict(sets(20, 10, 2), sets(60, 10, 5), best, { away: true, planned: 4 })!.text,
    /^On the road: 2 sets/
  );
});

test("dayDetail: a light day is judged as one, and the next compares with the last full one", () => {
  const ex = (date: string, lb: number, n: number): DigestSession => ({
    date,
    title: "Day A",
    exercises: [{ name: "Bench", sets: n, top: { lb, reps: 10, rpe: null, seconds: null }, set_list: sets(lb, 10, n) }],
  });
  const hevy = [ex("2030-01-01", 70, 4), ex("2030-01-05", 60, 4), ex("2030-01-09", 55, 2), ex("2030-01-13", 60, 4)];
  const log = [{ date: "2030-01-09", variant: "full", day: "Day A — Push", started_at: "", deload: true }];
  const on = (date: string) => dayDetail(hevy, [], log, [], date, { hevy, voltra: [] }).exercises[0].verdict;
  assert.equal(on("2030-01-09")?.kind, "ontrack");
  assert.match(on("2030-01-13")!.text, /Stayed on track/);

  // A best set on a light day is still the best, and a lift done only then isn't new.
  const best = [ex("2030-01-05", 60, 4), ex("2030-01-09", 70, 2), ex("2030-01-13", 65, 4)];
  assert.equal(dayDetail(best, [], log, [], "2030-01-13").exercises[0].verdict?.kind, "up");
  assert.notEqual(dayDetail(best.slice(1), [], log, [], "2030-01-13").exercises[0].verdict?.kind, "first");
});

test("dayDetail: compares with the last earlier session from history", () => {
  const ex = (date: string, lb: number): DigestSession => ({
    date,
    title: "Day A",
    exercises: [{ name: "Bench", sets: 3, top: { lb, reps: 10, rpe: null, seconds: null }, set_list: sets(lb, 10) }],
  });
  const history = { hevy: [ex("2030-01-01", 70), ex("2030-01-05", 60), ex("2030-01-09", 62)], voltra: [] };
  const d = dayDetail(history.hevy, [], [], [], "2030-01-09", history);
  assert.equal(d.exercises[0].verdict?.kind, "up"); // vs Jan 5, under the Jan 1 best
  const first = dayDetail(history.hevy, [], [], [], "2030-01-01", history);
  assert.equal(first.exercises[0].verdict?.kind, "first");
});

const NAMES = {
  libraryIds: new Map([
    ["db press", "db_press"],
    ["voltra crunch", "crunch"],
  ]),
  hevyTitles: new Map([["db_press", "Bench Press (Dumbbell)"]]),
  voltraActions: { crunch: 9 },
};
const row = (name: string, reps: string, load_lb?: number) => ({ name, reps, load_lb, rpe: 8, superset: null });
const variants = (rows: unknown[]) => ({ full: { label: "", meta: "", duration: "", rows } });

test("the plan comes from the workout, else from that day's brief, else nowhere", () => {
  const brief = JSON.stringify({
    date: "2030-01-05",
    day: "B",
    variants: variants([row("DB Press", "4 × 8")]),
    alternates: {
      A: { day_name: "Push", variants: variants([row("DB Press", "3 × 8"), row("Voltra Crunch", "2 × 15", 30)]) },
    },
  });
  const w = { date: "2030-01-05", variant: "full", day: "Day B — Pull", started_at: "" };
  const get = (
    workouts: Parameters<typeof plannedFor>[0]["workouts"],
    titles: string[] = [],
    raw: string | null = brief
  ) => plannedFor({ workouts, hevyTitles: titles }, raw, NAMES);
  const press = { source: "hevy", key: "bench press (dumbbell)" };
  assert.deepEqual(get([w]), [{ ...press, sets: 4 }]);
  assert.deepEqual(get([{ ...w, planned: [{ source: "hevy", key: "x", sets: 1 }] }]), [
    { source: "hevy", key: "x", sets: 1 },
  ]);
  assert.deepEqual(get([w, w]), [{ ...press, sets: 4 }], "started twice isn't twice the work");
  const asked = (sets: number) => ({ ...w, planned: [{ ...press, source: "hevy" as const, sets }] });
  assert.equal(get([asked(5), asked(3)])![0].sets, 3, "the last start of a day is the one he did");
  assert.equal(get([w], ["Today: Day B — Pull"])![0].sets, 4);
  assert.equal(get([w], ["Day A — Push"]), null, "did another day than he started");
  // Opened from Hevy without Start: the title says which day.
  assert.deepEqual(get([], ["Day A — Push"]), [
    { ...press, sets: 3 },
    { source: "voltra", key: "9", sets: 2, lb: 30 },
  ]);
  assert.equal(get([], ["Morning workout"]), null);
  assert.equal(get([w], [], null), null);
});

test("dayDetail: Voltra sets at the programmed weight were work, and a trip is no yardstick", () => {
  const crunch = (date: string, lbs: number[], warm: number): VoltraSession => ({
    date,
    actions: ["Cable Crunch"],
    unnamed: false,
    action_ids: [9],
    sets: lbs.length - warm,
    reps: 20,
    avg_force_lb: null,
    max_force_lb: null,
    set_list: lbs.map((lb, i) => ({ lb, reps: 20, ...(i < warm ? { warmup: true } : {}) })),
  });
  // Climbing sets: the sync took the first two for warm-ups.
  const voltra = [crunch("2030-01-01", [60, 60, 60], 0), crunch("2030-01-05", [30, 45, 55], 2)];
  const plan = [{ source: "voltra" as const, key: "9", sets: 3, lb: 30 }];
  const e = dayDetail([], voltra, [], [], "2030-01-05", undefined, plan).exercises[0];
  assert.equal(e.sets.filter((s) => !s.warmup).length, 3);
  assert.equal(e.verdict?.kind, "ontrack");

  const away = { date: "2030-01-01", variant: "full", day: "Day A — Push", started_at: "", travel: true };
  assert.match(dayDetail([], voltra, [away], [], "2030-01-01").exercises[0].verdict!.text, /On the road/);
  assert.equal(dayDetail([], voltra, [away], [], "2030-01-05").exercises[0].verdict?.kind, "first");
  // Started traveling by mistake, then again at home.
  const home = { ...away, travel: undefined };
  assert.equal(dayDetail([], voltra, [away, home], [], "2030-01-01").exercises[0].verdict?.kind, "first");

  // A warm-up he marked himself stays one.
  const mine = [
    { date: "2030-01-05", source: "voltra" as const, exercise: "Cable Crunch", sets: [], logged_at: "2030-01-06" },
  ];
  const kept = dayDetail([], voltra, [], mine, "2030-01-05", undefined, plan).exercises[0];
  assert.equal(kept.sets.filter((s) => s.warmup).length, 2);

  // Done lighter than programmed and climbing: the "warm-ups" may be the missing sets.
  const heavy = dayDetail([], voltra, [], [], "2030-01-05", undefined, [{ ...plan[0], lb: 80 }]).exercises[0];
  assert.notEqual(heavy.verdict?.kind, "phoned");
});

test("the doubler halves what the device is set to, and the plan says so", () => {
  const rows = [row("Voltra Crunch", "3 × 5", 300)] as never;
  assert.equal(plannedSets(rows, { ...NAMES, maxLb: 250 })[0].lb, 150);
});

test("hotel weights stay out of home numbers, but the day still counts", () => {
  const ex = (date: string, lb: number): DigestSession => ({
    date,
    title: "Day A",
    exercises: [{ name: "Lat Pulldown (Cable)", sets: 3, top: { lb, reps: 10, rpe: null, seconds: null } }],
  });
  const trip = { date: "2030-01-05", variant: "full", day: "Day A — Push", started_at: "", travel: true };
  const kept = atHome([ex("2030-01-01", 70), ex("2030-01-05", 140)], [trip]);
  assert.equal(kept.length, 2);
  assert.equal(lastLogged(kept, "Lat Pulldown (Cable)")?.lb, 70);
});
