/**
 * Program days built by rule, and which dates the plan scores (lib/programDay.ts).
 * Synthetic program and dates.
 *
 *   npx tsx --test test/programDay.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProgram, planDates, programBriefs } from "@/lib/programDay";

const program = (extra = "  lifts_per_week: 3\n") => `meta: {starts: 2030-01-07}
structure:
  days_per_week: 6
${extra}days:
  A: {name: Press, type: real, minutes: [50, 60], blocks: [{exercise: press, sets: 3, reps: [6, 10], anchor: true}]}
  B: {name: Easy Cardio, type: short, minutes: [10, 20], blocks: [{exercise: row, sets: 1, time_sec: 1200}]}
  C: {name: Core, type: short, minutes: [10, 15], blocks: [{exercise: roller, sets: 3, reps: [8, 10]}]}
  D: {name: Reset, type: short, minutes: [10, 20], blocks: [{exercise: swing, sets: 8, reps: 10}, {exercise: flow, sets: 1, time_sec: 600}]}
`;
const library = `all:
  - {id: press, name: Press, station: nuobell}
  - {id: row, name: Easy Row, station: floor}
  - {id: roller, name: Roller, station: floor}
  - {id: swing, name: Swing, station: kettlebell}
  - {id: flow, name: Flow, station: floor}
`;
const reps = (day: string, variant: string) =>
  programBriefs(program(), library, "2030-01-08")[day].variants[variant]?.rows.map((r) => `${r.name} ${r.reps}`);

test("Quick does a long timed piece once, ten minutes at most", () => {
  assert.deepEqual(reps("B", "minimum"), ["Easy Row 1 × 600s"]);
  assert.deepEqual(reps("D", "minimum"), ["Swing 3 × 10", "Flow 1 × 600s"]);
  assert.equal(programBriefs(program(), library, "2030-01-08").B.variants.minimum?.duration, "10 min");
});

test("Beast mode's finisher is never twenty minutes of cardio", () => {
  assert.ok(reps("A", "beast")!.some((r) => r.startsWith("Roller")));
  assert.ok(!reps("A", "beast")!.some((r) => r.startsWith("Easy Row")));
});

test("the plan counts lifts, not short days", () => {
  const dates = ["2030-01-04", "2030-01-07", "2030-01-08", "2030-01-09", "2030-01-10"];
  const days = {
    "2030-01-04": ["B"], // before this program: the letter meant another day
    "2030-01-07": ["A"],
    "2030-01-08": ["B"],
    "2030-01-09": ["C", "A"], // both on one day
    // 2030-01-10 has no name: the athlete gets the benefit of the doubt
  };
  assert.deepEqual(planDates(dates, days, parseProgram(program())), [
    "2030-01-04",
    "2030-01-07",
    "2030-01-09",
    "2030-01-10",
  ]);
  assert.deepEqual(planDates(dates, days, parseProgram(program(""))), dates, "a program without lifts_per_week");
  assert.deepEqual(planDates(dates, days, null), dates);
});
