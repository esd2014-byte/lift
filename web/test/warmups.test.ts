/**
 * Warm-up drills picked for the day, and ramp-up sets before heavy lifts, on the
 * screen and in what goes to Hevy and the Voltra. Synthetic data only.
 *
 *   npx tsx --test test/warmups.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { findWarmup, pickWarmups, rampRows, rampSets, WARMUPS } from "@/lib/warmups";
import { buildExercises, warmupExercises } from "@/lib/hevyRoutine";
import { sessionItem } from "@/lib/voltra";
import { checkBrief } from "@/lib/briefCheck";
import type { Row } from "@/lib/types";

const row = (name: string, load_lb?: number, extra: Partial<Row> = {}): Row => ({
  name,
  reps: "3 × 6-10",
  load_lb,
  ...extra,
});
const names = (rows: Row[], coach?: string[]) => pickWarmups(rows, coach).map((w) => w.name);

test("warm-ups follow what the day trains, breathing first", () => {
  const lower = [row("Voltra Belt Squat", 115), row("Voltra Deadlift", 215), row("Weighted Step-up", 65)];
  assert.deepEqual(names(lower), ["90/90 breathing", "Single-leg glute bridges", "Goblet squats, light", "Dead bugs"]);
  const push = [row("DB Bench Press", 65), row("Cable Single-Arm Press"), row("Triceps Rope Pushdown")];
  assert.deepEqual(names(push), ["90/90 breathing", "Band pull-aparts", "Cuban press, light", "Push-ups"]);
  const pull = [row("Cable Lat Pulldown"), row("DB Row", 55), row("Hammer Curl", 25)];
  assert.deepEqual(names(pull), ["90/90 breathing", "Band pull-aparts", "Scap pull-ups", "Dead bugs"]);
  // Mostly lower with one press: two for the legs, one for the shoulders.
  const mixed = [row("Goblet Squat", 50), row("Romanian Deadlift", 60), row("DB Shoulder Press", 35)];
  assert.deepEqual(names(mixed), [
    "90/90 breathing",
    "Single-leg glute bridges",
    "Goblet squats, light",
    "Band pull-aparts",
  ]);
  // Nothing recognisable: core work.
  assert.deepEqual(names([row("Front Plank")]), [
    "90/90 breathing",
    "Dead bugs",
    "Bird dogs",
    "World's greatest stretch",
  ]);
});

test("the coach's warm-up wins, matched loosely; unknown drills still show", () => {
  const w = pickWarmups([row("DB Bench Press", 65)], ["dead_bug", "Push-ups", "Couch stretch"]);
  assert.deepEqual(
    w.map((x) => [x.name, x.dose, Boolean(x.drill)]),
    [
      ["Dead bugs", "2 × 8 / side", true],
      ["Push-ups", "2 × 8", true],
      ["Couch stretch", "", false],
    ]
  );
  assert.equal(findWarmup("Dead Bug")?.id, "dead_bug");
  assert.equal(new Set(WARMUPS.map((x) => x.id)).size, WARMUPS.length, "ids are unique");
});

test("ramp-up: light x 10, then a third and two thirds of the way to the working weight", () => {
  assert.deepEqual(rampSets(215, "Voltra Deadlift"), [
    { lb: 135, reps: 10 },
    { lb: 160, reps: 5 },
    { lb: 190, reps: 3 },
  ]);
  assert.deepEqual(rampSets(300, "Voltra Deadlift"), [
    { lb: 135, reps: 10 },
    { lb: 190, reps: 5 },
    { lb: 245, reps: 3 },
  ]);
  assert.deepEqual(rampSets(180, "Belt squat"), [
    { lb: 45, reps: 10 },
    { lb: 90, reps: 5 },
    { lb: 135, reps: 3 },
  ]);
  // A per-hand dumbbell: 45 would be most of the working weight, so light is a third.
  assert.deepEqual(rampSets(65, "DB Bench Press"), [
    { lb: 20, reps: 10 },
    { lb: 35, reps: 5 },
    { lb: 50, reps: 3 },
  ]);
  // A deadlift barely over 135: steps that round onto each other are dropped.
  assert.deepEqual(rampSets(145, "Voltra Deadlift"), [
    { lb: 50, reps: 10 },
    { lb: 80, reps: 5 },
    { lb: 115, reps: 3 },
  ]);
  assert.deepEqual(rampSets(35, "DB Curl"), [], "light lifts aren't ramped");
});

test("which lifts ramp: the first heavy lift, anchors, deadlifts; the brief can say otherwise", () => {
  const rows = [
    row("Dead Bug"),
    row("Voltra Belt Squat", 115),
    row("Voltra Deadlift", 215),
    row("Step-up", 65, { note: "anchor" }),
    row("Calf Raise", 60),
    row("Lateral Raise", 15, { ramp: true }),
  ];
  assert.deepEqual([...rampRows(rows)], [1, 2, 3]);
  assert.deepEqual([...rampRows([row("Squat", 115, { ramp: false }), row("Calf", 60, { ramp: true })])], [1]);
});

test("Hevy: drills lead as warm-up sets; ramp sets go in as warm-up sets", () => {
  const drills = pickWarmups([row("DB Bench Press", 65)]);
  const ids = new Map(drills.map((d, i) => [d.drill!.hevy.title.toLowerCase(), `T${i}`]));
  const warmup = warmupExercises(drills, ids);
  assert.equal(warmup.length, 4);
  assert.deepEqual(warmup[0].sets, [{ type: "warmup", weight_kg: null, reps: null, duration_seconds: 60 }]);
  assert.ok(warmup.every((e) => e.sets.every((s) => s.type === "warmup")));

  const { exercises } = buildExercises({
    rows: [row("DB Bench Press", 65)],
    libraryIds: new Map([["db bench press", "db_bench"]]),
    hevyTitles: new Map([["db_bench", "Bench Press (Dumbbell)"]]),
    templateIds: new Map([["bench press (dumbbell)", "B"]]),
    warmup,
  });
  const bench = exercises.at(-1)!;
  assert.deepEqual(
    bench.sets.map((s) => [s.type, s.reps]),
    [
      ["warmup", 10],
      ["warmup", 5],
      ["warmup", 3],
      ["normal", 6],
      ["normal", 6],
      ["normal", 6],
    ]
  );
});

test("Voltra: ramp sets are tagged Warm-up, ahead of the working sets", () => {
  const item = sessionItem({
    position: 1,
    actionId: 1,
    lb: 180,
    sets: 3,
    reps: 6,
    restSec: 120,
    oneArm: false,
    ramp: rampSets(180),
  });
  assert.deepEqual(
    item.itemDetails.map((d) => [d.position, d.tag, d.modeConfig.baseValue, d.repCount, d.restTime]),
    [
      [1, 1, 45, 10, 60],
      [2, 1, 90, 5, 60],
      [3, 1, 135, 3, 60],
      [4, 0, 180, 6, 120],
      [5, 0, 180, 6, 120],
      [6, 0, 180, 6, 120],
    ]
  );
});

test("the brief can carry a warm-up list and ramp flags", () => {
  const { brief } = checkBrief({
    date: "2030-01-01",
    day: "A",
    variants: {
      full: {
        label: "As planned",
        warmup: ["dead_bug", "", 7, "push_up"],
        rows: [{ name: "Squat", reps: "3 × 5", load_lb: 100, ramp: false }],
      },
    },
  });
  assert.deepEqual(brief?.variants.full.warmup, ["dead_bug", "push_up"]);
  assert.equal(brief?.variants.full.rows[0].ramp, false);
});
