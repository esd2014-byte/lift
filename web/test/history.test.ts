/**
 * The permanent archive (lib/history.ts), strength over time, and the "Try from Hevy"
 * list (lib/tryList.ts). Synthetic data only.
 *
 *   npx tsx --test test/history.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { combine, e1rmSeries, epley, mergeYear, yearsOf } from "@/lib/history";
import { catalogEntry, catalogStale, rateTry, tryList } from "@/lib/tryList";
import type { DigestSession, VoltraSession } from "@/lib/metrics";

const hs = (date: string, lb: number, extra: Partial<DigestSession["exercises"][number]> = {}) => ({
  date,
  start: `${date}T18:00:00Z`,
  title: "Day A",
  exercises: [{ name: "Bench Press (Dumbbell)", sets: 3, top: { lb, reps: 8, rpe: null, seconds: null }, ...extra }],
});

test("archive: adds new sessions, keeps old ones the window no longer reaches", () => {
  const first = mergeYear("hevy", null, [hs("2030-01-05", 50), hs("2030-01-10", 55)], "2030", "2030-01-05T18:00:00Z");
  assert.ok(first);
  // Next sync's window starts later: the Jan 5 session isn't fetched again, and stays.
  const second = mergeYear("hevy", first, [hs("2030-01-10", 55), hs("2030-01-15", 60)], "2030", "2030-01-10T18:00:00Z");
  const dates = (JSON.parse(second!) as { sessions: Array<{ date: string }> }).sessions.map((s) => s.date);
  assert.deepEqual(dates, ["2030-01-15", "2030-01-10", "2030-01-05"]);
  // Nothing new: no commit.
  assert.equal(
    mergeYear("hevy", second, [hs("2030-01-10", 55), hs("2030-01-15", 60)], "2030", "2030-01-10T18:00:00Z"),
    null
  );
});

test("archive: a session deleted in the app goes, inside the span fetched", () => {
  const a = mergeYear("hevy", null, [hs("2030-01-10", 55), hs("2030-01-15", 60)], "2030", "2030-01-10T18:00:00Z");
  const b = mergeYear("hevy", a, [hs("2030-01-15", 60)], "2030", "2030-01-10T18:00:00Z");
  assert.deepEqual(
    (JSON.parse(b!) as { sessions: Array<{ date: string }> }).sessions.map((s) => s.date),
    ["2030-01-15"]
  );
});

test("archive: only that year's sessions, and set detail is never lost", () => {
  const sets = [{ lb: 50, reps: 8 }];
  const a = mergeYear("hevy", null, [hs("2029-12-30", 45), hs("2030-01-02", 50, { set_list: sets })], "2030", "2029");
  const b = mergeYear("hevy", a, [hs("2030-01-02", 50)], "2030", "2029");
  // The refetch had no set list: unchanged.
  assert.equal(b, null);
  const only = JSON.parse(a!) as { sessions: DigestSession[] };
  assert.equal(only.sessions.length, 1);
  assert.deepEqual(only.sessions[0].exercises[0].set_list, sets);

  const v = (setList?: Array<{ lb: number; reps: number }>) => ({
    date: "2030-01-02",
    start: "2030-01-02T18:00",
    id: 7,
    set_list: setList,
  });
  const va = mergeYear("voltra", null, [v(sets)], "2030", "2030");
  assert.equal(mergeYear("voltra", va, [v()], "2030", "2030"), null);
  assert.deepEqual(yearsOf([{ date: "2029-12-30" }, { date: "2030-01-02" }]), ["2030", "2029"]);
});

test("combine: archive plus window, one copy each, oldest first", () => {
  const out = combine(
    "hevy",
    [hs("2030-01-05", 50), hs("2030-01-10", 52)],
    [hs("2030-01-10", 55), hs("2030-01-15", 60)]
  );
  assert.deepEqual(
    out.map((s) => [s.date, s.exercises[0].top!.lb]),
    [
      ["2030-01-05", 50],
      ["2030-01-10", 55],
      ["2030-01-15", 60],
    ]
  );
});

test("e1RM series: best working set a day, warm-ups and 13+ rep sets left out, Voltra by action", () => {
  const hevy = [
    hs("2030-01-05", 50),
    hs("2030-01-10", 0, {
      set_list: [
        { lb: 80, reps: 3, warmup: true },
        { lb: 55, reps: 8 },
        { lb: 40, reps: 20 },
      ],
    }),
  ] as DigestSession[];
  const voltra = [
    {
      date: "2030-01-07",
      actions: ["Squat"],
      action_ids: [9],
      unnamed: false,
      sets: 3,
      reps: 24,
      avg_force_lb: 100,
      max_force_lb: 110,
      set_list: [{ lb: 120, reps: 8 }],
    },
    {
      date: "2030-01-08",
      actions: ["Squat", "Row"],
      action_ids: [9, 4],
      unnamed: false,
      sets: 6,
      reps: 48,
      avg_force_lb: 90,
      max_force_lb: 100,
    },
  ] as VoltraSession[];
  assert.deepEqual(e1rmSeries(hevy, voltra, "bench press (dumbbell)", undefined), [
    { date: "2030-01-05", e1rm: epley(50, 8) },
    { date: "2030-01-10", e1rm: epley(55, 8) },
  ]);
  assert.deepEqual(e1rmSeries(hevy, voltra, undefined, 9), [{ date: "2030-01-07", e1rm: epley(120, 8) }]);
});

test("try list: gym equipment only, library exercises left out, logged ones first, ratings shown", () => {
  assert.equal(catalogEntry({ title: "Barbell Squat", equipment: "barbell" }), null);
  assert.equal(catalogEntry({ title: "Mine", equipment: "dumbbell", is_custom: true }), null);
  assert.deepEqual(catalogEntry({ title: "Face Pull", equipment: "cable", primary_muscle_group: "shoulders" }), {
    title: "Face Pull",
    equipment: "cable",
    muscle: "shoulders",
    type: undefined,
  });
  const catalog = JSON.stringify({
    templates: [
      { title: "Arnold Press (Dumbbell)", equipment: "dumbbell", muscle: "shoulders" },
      { title: "Face Pull", equipment: "cable", muscle: "shoulders" },
      { title: "Goblet Squat", equipment: "kettlebell", muscle: "quadriceps" },
    ],
  });
  const ratings = rateTry(null, "Arnold Press (Dumbbell)", "loved", "2030-01-10");
  const list = tryList(catalog, ratings, ["Goblet squat"], ["Face Pull", "Face Pull"]);
  assert.deepEqual(
    list.map((i) => [i.title, i.logged, i.rating]),
    [
      ["Face Pull", 2, undefined],
      ["Arnold Press (Dumbbell)", 0, "loved"],
    ]
  );
  // "untested" clears a rating.
  assert.deepEqual(JSON.parse(rateTry(ratings, "Arnold Press (Dumbbell)", "untested", "2030-01-11")).ratings, {});
  assert.equal(catalogStale(null, "2030-01-10"), true);
  assert.equal(catalogStale(JSON.stringify({ updated: "2030-01-05" }), "2030-01-10"), false);
  assert.equal(catalogStale(JSON.stringify({ updated: "2030-01-01" }), "2030-01-10"), true);
});
