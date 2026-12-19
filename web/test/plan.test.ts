/**
 * The 26-week plan against what happened (lib/plan.ts). Synthetic dates and numbers.
 *
 *   npx tsx --test test/plan.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePlan, planView } from "@/lib/plan";

const raw = `meta:
  starts: 2030-01-07
  ends: 2030-07-07
  sessions_per_week: 6
goal: Test goal
phases:
  - {id: gain, name: Lean gain, weeks: 20, bodyweight_lb_per_week: 0.5, strength_pct_per_week: 0.75}
  - {id: cut, name: Cut, weeks: 6, bodyweight_lb_per_week: -0.75, strength_pct_per_week: 0}
blocks:
  - {name: Build 1, phase: gain, weeks: 4, deload_week: 4}
  - {name: Build 2, phase: gain, weeks: 4, deload_week: 4}
  - {name: Build 3, phase: gain, weeks: 4, deload_week: 4}
  - {name: Build 4, phase: gain, weeks: 4, deload_week: 4}
  - {name: Build 5, phase: gain, weeks: 4, deload_week: 4}
  - {name: Cut 1, phase: cut, weeks: 4}
  - {name: Finish, phase: cut, weeks: 2}
`;
const plan = parsePlan(raw)!;
const range = (from: string, n: number) =>
  Array.from({ length: n }, (_, i) =>
    new Date(Date.parse(`${from}T12:00:00Z`) + i * 86400000).toISOString().slice(0, 10)
  );
const base = { bodyweight: [], rolling7: null, anchors: [] };

test("parsePlan: reads the file, rejects junk", () => {
  assert.equal(plan.blocks.length, 7);
  assert.equal(plan.meta.starts, "2030-01-07");
  assert.equal(parsePlan("nope: 1"), null);
  assert.equal(parsePlan(null), null);
});

test("before the start: week 0, nothing missed, finish on the target", () => {
  const v = planView(plan, { ...base, today: "2030-01-05", trainingDates: [] });
  assert.equal(v.weekNo, 0);
  assert.equal(v.total, 26);
  assert.equal(v.missed, 0);
  assert.equal(v.projectedEnd, "2030-07-07");
  assert.equal(v.weeks[3].deload, true);
  assert.equal(v.weeks[0].state, "future");
});

test("a full week, then one with three missed: the finish slips half a week", () => {
  // Week 1 trained Mon-Sat; week 2 only Mon-Wed. Today is week 3's Monday.
  const dates = [...range("2030-01-07", 6), ...range("2030-01-14", 3)];
  const v = planView(plan, { ...base, today: "2030-01-21", trainingDates: dates });
  assert.equal(v.weekNo, 3);
  assert.equal(v.weeks[0].missed, 0);
  assert.equal(v.weeks[1].missed, 3);
  assert.equal(v.weeks[2].state, "current");
  assert.equal(v.missed, 3);
  assert.equal(v.weeksBehind, 0.5);
  assert.equal(v.projectedEnd, "2030-07-11"); // 3.5 days, rounded to 4
  assert.equal(v.gain?.target, 10);
  assert.equal(v.gain?.projected, 9.8);
});

test("this week: one rest day is free, a second missed day counts", () => {
  // Thursday of week 1, trained Mon only: Tue and Wed gone, one of them allowed.
  const v = planView(plan, { ...base, today: "2030-01-10", trainingDates: ["2030-01-07"] });
  assert.equal(v.weeks[0].missed, 1);
  const fresh = planView(plan, { ...base, today: "2030-01-09", trainingDates: ["2030-01-07"] });
  assert.equal(fresh.weeks[0].missed, 0);
});

test("bodyweight and strength against the plan", () => {
  const v = planView(plan, {
    today: "2030-02-04", // 4 weeks in
    trainingDates: [],
    bodyweight: [
      { date: "2030-01-01", lb: 150 },
      { date: "2030-01-08", lb: 152 },
    ],
    rolling7: 153,
    anchors: [
      [
        { date: "2029-12-20", e1rm: 200 },
        { date: "2030-02-01", e1rm: 210 },
      ],
    ],
  });
  assert.deepEqual(v.bodyweight.baseline, { date: "2030-01-08", lb: 152 });
  assert.equal(v.bodyweight.targetNow, 154);
  assert.equal(v.bodyweight.targetEnd, 157.5); // +10, then -4.5
  assert.equal(v.strength.changePct, 5);
  assert.equal(v.strength.targetPct, 3);
});
