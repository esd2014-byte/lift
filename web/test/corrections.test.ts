/**
 * Fixing the logs: corrections applied over the Hevy and Voltra digests, the day's
 * set-by-set view, and which Voltra sets read as warm-ups. Synthetic data only.
 *
 *   npx tsx --test test/corrections.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { addCorrection, applyCorrections, checkSet, parseCorrections, type Correction } from "@/lib/corrections";
import { dayDetail, loggedDates } from "@/lib/recent";
import { voltraSetList } from "@/lib/sync";
import type { DigestSession, VoltraSession } from "@/lib/metrics";

const D = "2030-01-10";
const hevy: DigestSession[] = [
  {
    date: D,
    title: "Day A — Push",
    minutes: 50,
    exercises: [
      {
        name: "Bench Press (Dumbbell)",
        sets: 3,
        top: { lb: 65, reps: 8, rpe: null, seconds: null },
        set_list: [
          { lb: 20, reps: 10, warmup: true },
          { lb: 65, reps: 8 },
          { lb: 65, reps: 8 },
          { lb: 65, reps: 7 },
        ],
      },
      { name: "Plank", sets: 2, top: { lb: null, reps: null, rpe: null, seconds: 45 } },
    ],
  },
];
const voltra: VoltraSession[] = [
  {
    date: D,
    actions: ["Voltra Deadlift Harness"],
    unnamed: false,
    sets: 6,
    reps: 38,
    avg_force_lb: 190,
    max_force_lb: 216,
    set_list: [
      { lb: 135, reps: 10, warmup: true },
      { lb: 215, reps: 7 },
    ],
  },
];
const fix = (c: Partial<Correction>): Correction => ({
  date: D,
  source: "hevy",
  exercise: "Bench Press (Dumbbell)",
  sets: [],
  logged_at: "2030-01-10T20:00:00Z",
  ...c,
});

test("a fix replaces one exercise's sets and recomputes its summary", () => {
  const out = applyCorrections(hevy, voltra, [
    fix({
      sets: [
        { lb: 70, reps: 8 },
        { lb: 70, reps: 6 },
      ],
    }),
  ]);
  const bench = out.hevy[0].exercises[0];
  assert.deepEqual([bench.sets, bench.top?.lb, bench.top?.reps, bench.set_list?.length], [2, 70, 8, 2]);
  assert.equal(hevy[0].exercises[0].sets, 3, "the inputs aren't touched");
});

test("no sets removes it; an emptied workout goes; a missing exercise is added", () => {
  const gone = applyCorrections(hevy, voltra, [fix({})]);
  assert.deepEqual(
    gone.hevy[0].exercises.map((e) => e.name),
    ["Plank"]
  );
  const empty = applyCorrections(hevy, voltra, [fix({}), fix({ exercise: "plank" })]);
  assert.equal(empty.hevy.length, 0);
  const added = applyCorrections(hevy, voltra, [fix({ exercise: "Push Up", sets: [{ lb: null, reps: 20 }] })]);
  assert.deepEqual(
    added.hevy[0].exercises.map((e) => e.name),
    ["Bench Press (Dumbbell)", "Plank", "Push Up"]
  );
  const newDay = applyCorrections(hevy, voltra, [
    fix({ date: "2030-01-11", exercise: "Push Up", sets: [{ lb: null, reps: 20 }] }),
  ]);
  assert.equal(newDay.hevy[0].title, "Added in Lift");
});

test("Voltra fixes: corrected weight stands in for the force reading", () => {
  const out = applyCorrections(hevy, voltra, [
    fix({
      source: "voltra",
      exercise: "Voltra Deadlift Harness",
      sets: [
        { lb: 135, reps: 10, warmup: true },
        { lb: 225, reps: 5 },
        { lb: 225, reps: 5 },
      ],
    }),
  ]);
  assert.deepEqual([out.voltra[0].sets, out.voltra[0].reps, out.voltra[0].max_force_lb], [2, 10, 225]);
  assert.equal(
    applyCorrections(hevy, voltra, [fix({ source: "voltra", exercise: "Voltra Deadlift Harness" })]).voltra.length,
    0
  );
});

test("the newest correction for an exercise replaces the older; bad sets are refused", () => {
  let raw = addCorrection(null, fix({ sets: [{ lb: 60, reps: 8 }] }));
  raw = addCorrection(
    raw,
    fix({ exercise: "bench press (dumbbell)", sets: [{ lb: 70, reps: 8 }], logged_at: "2030-01-10T21:00:00Z" })
  );
  const list = parseCorrections(raw);
  assert.equal(list.length, 1);
  assert.equal(list[0].sets[0].lb, 70);
  assert.equal(checkSet({ lb: 50 }), null);
  assert.equal(checkSet({ lb: -5, reps: 5 })?.lb, null);
  assert.deepEqual(checkSet({ lb: 52.25, reps: 8.4, warmup: true }), { lb: 52.3, reps: 8, warmup: true });
  assert.deepEqual(parseCorrections("not json"), []);
});

test("the day's view: both apps, every set, summaries where there's no detail, fixes marked", () => {
  const out = applyCorrections(hevy, voltra, [fix({ sets: [{ lb: 70, reps: 8 }] })]);
  const day = dayDetail(out.hevy, out.voltra, [], [fix({ sets: [{ lb: 70, reps: 8 }] })], D);
  assert.deepEqual(
    day.exercises.map((e) => [e.source, e.name, e.sets.length, e.summary, e.corrected]),
    [
      ["hevy", "Bench Press (Dumbbell)", 1, false, true],
      ["hevy", "Plank", 2, true, false],
      ["voltra", "Voltra Deadlift Harness", 2, false, false],
    ]
  );
  assert.deepEqual([day.day, day.minutes], ["Day A — Push", 50]);
  assert.deepEqual(loggedDates(hevy, voltra, [], "2030-01-31"), [D]);
});

test("Voltra sets: the lighter ones before the top weight are the ramp-up", () => {
  const sets = [95, 145, 170, 190, 190, 190].map((lb, i) => ({ position: i + 1, baseWeightLbs: lb, repCount: 5 }));
  assert.deepEqual(
    voltraSetList(sets).map((s) => !!s.warmup),
    [true, true, true, false, false, false]
  );
  // A drop set after the top weight isn't a warm-up.
  assert.deepEqual(
    voltraSetList([200, 200, 150].map((lb, i) => ({ position: i + 1, baseWeightLbs: lb, repCount: 8 }))).map(
      (s) => !!s.warmup
    ),
    [false, false, false]
  );
});
