/**
 * The Sunday review (lib/review.ts) and the isometric test results (lib/voltra.ts).
 * Synthetic dates and numbers.
 *
 *   npx tsx --test test/review.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePlan, planView } from "@/lib/plan";
import { isoTests, reviewWeeks, reviewedWeek, type WeekReview } from "@/lib/review";
import { isoPeaksLb } from "@/lib/voltra";
import type { VoltraSession } from "@/lib/metrics";

const plan = parsePlan(`meta: {starts: 2030-01-07, ends: 2030-07-07, sessions_per_week: 6}
goal: Test
phases:
  - {id: gain, name: Gain, weeks: 20, bodyweight_lb_per_week: 0.45, strength_pct_per_week: 0.75}
  - {id: cut, name: Cut, weeks: 6, bodyweight_lb_per_week: -0.75, strength_pct_per_week: 0}
blocks:
  - {name: B1, phase: gain, weeks: 4, deload_week: 4}
  - {name: B2, phase: gain, weeks: 16}
  - {name: C1, phase: cut, weeks: 6}
review:
  sessions: {pass: 6, watch: 5}
  bodyweight: {min_weigh_ins: 4, band_lb_per_week: {gain: [0.25, 0.65], cut: [-1.0, -0.5]}}
  tape: {waist_in_per_lb_gained: 0.1, noise_in: 0.25, arm_gain_in: 0.5}
  isometric: {gain_pct_per_block: 3, cut_max_drop_pct: 3}
  rules:
    - {id: eat_more, when: x, then: Eat more}
    - {id: eat_less, when: x, then: Eat less}
    - {id: waist, when: x, then: Waist rule}
    - {id: weigh_in, when: x, then: Weigh in}
    - {id: tape, when: x, then: Tape}
    - {id: iso_program, when: x, then: Change the program}
    - {id: iso_attendance, when: x, then: Fix attendance}
`)!;
const day = (from: string, n: number) =>
  new Date(Date.parse(`${from}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const week = (mon: string, lb: number) => [0, 1, 2, 3, 4].map((i) => ({ date: day(mon, i), lb }));
const trained = (mon: string, n: number) => Array.from({ length: n }, (_, i) => day(mon, i));

function run(
  today: string,
  o: { trainingDates?: string[]; weighIns?: Array<{ date: string; lb: number }>; tape?: object[]; tests?: object[] }
) {
  const v = planView(plan, {
    today,
    trainingDates: o.trainingDates ?? [],
    bodyweight: o.weighIns ?? [],
    rolling7: null,
    anchors: [],
  });
  return reviewWeeks(plan, v.weeks, {
    today,
    weighIns: o.weighIns ?? [],
    tape: (o.tape ?? []) as never,
    tests: (o.tests ?? []) as never,
  });
}
const row = (w: WeekReview, id: string) => w.rows.find((r) => r.id === id)!;

test("isoPeaksLb: newtons to lb, attempts without a result dropped", () => {
  assert.deepEqual(
    isoPeaksLb([
      { position: 1, isometricResult: { peakForceN: 889.6 } },
      { position: 2 },
      { position: 3, isometricResult: { peakForceN: 1000 } },
    ]),
    [200, 224.8]
  );
});

test("isoTests: by name when the Voltra names it, else by order that day", () => {
  const s = (start: string, peaks: number[], actions: string[] = []): VoltraSession & { start: string } => ({
    date: "2030-01-07",
    start,
    actions,
    unnamed: !actions.length,
    sets: 3,
    reps: 0,
    avg_force_lb: null,
    max_force_lb: null,
    isometric: true,
    iso_peaks_lb: peaks,
  });
  const lifts = ["voltra_deadlift", "voltra_row", "voltra_curl"];
  const t = isoTests(
    [
      s("2030-01-07T10:00", [300, 310]),
      s("2030-01-07T10:10", [150]),
      s("2030-01-07T10:20", [60], ["Cable Bicep Curl"]),
    ],
    lifts
  );
  assert.deepEqual(
    t.map((x) => [x.lift, x.peak]),
    [
      ["voltra_deadlift", 310],
      ["voltra_row", 150],
      ["voltra_curl", 60],
    ]
  );
});

test("a good gain week: 6 sessions, +0.5 lb/wk, waist inside its limit, nothing fires", () => {
  const weighIns = [...week("2030-01-07", 150), ...week("2030-01-14", 150.5), ...week("2030-01-21", 151)];
  const tape = [
    { date: "2030-01-13", waist: 32, arm: 14 },
    { date: "2030-01-27", waist: 32.2, arm: 14.1 },
  ];
  const all = run("2030-01-27", {
    trainingDates: [...trained("2030-01-07", 6), ...trained("2030-01-14", 6), ...trained("2030-01-21", 6)],
    weighIns,
    tape,
  });
  const w = reviewedWeek(all, "2030-01-27")!;
  assert.equal(w.n, 3);
  assert.equal(row(w, "sessions").status, "pass");
  assert.equal(w.rate, 0.5);
  assert.equal(row(w, "bodyweight").status, "pass");
  assert.equal(row(w, "waist").status, "pass");
  assert.deepEqual(w.fired, []);
});

test("two weeks under the band: eat more. Waist over the limit: the waist rule. Missing data: miss", () => {
  const weighIns = [
    ...week("2030-01-07", 150),
    ...week("2030-01-14", 150.1),
    ...week("2030-01-21", 150.2),
    ...week("2030-01-28", 150.3),
  ];
  const tape = [
    { date: "2030-01-13", waist: 32 },
    { date: "2030-02-03", waist: 33 },
  ];
  const all = run("2030-02-03", { weighIns, tape });
  const w = reviewedWeek(all, "2030-02-03")!;
  assert.equal(w.n, 4);
  assert.deepEqual(w.fired.map((f) => f.id).sort(), ["eat_more", "waist"]);
  assert.equal(row(w, "sessions").status, "miss");
  // Week 1 had weigh-ins but nothing to compare: no rate, no target judged.
  assert.equal(row(all[0], "bodyweight").status, "none");
  // Tuesday: the review shows the last full week.
  const tue = run("2030-02-05", { weighIns, tape });
  assert.equal(reviewedWeek(tue, "2030-02-05")?.n, 4);
});

test("no weigh-ins and no tape: those rules fire", () => {
  const w = reviewedWeek(run("2030-01-13", {}), "2030-01-13")!;
  assert.deepEqual(w.fired.map((f) => f.id).sort(), ["tape", "weigh_in"]);
});

test("isometric: under the block's +3% fires the program rule with full attendance, attendance without", () => {
  const tests = [
    { date: "2030-01-07", lift: "voltra_deadlift", peak: 300 },
    { date: "2030-02-04", lift: "voltra_deadlift", peak: 303 },
  ];
  const full = Array.from({ length: 4 }, (_, i) => trained(day("2030-01-07", i * 7), 6)).flat();
  const good = reviewedWeek(run("2030-02-10", { tests, trainingDates: full }), "2030-02-10")!;
  assert.equal(row(good, "iso:voltra_deadlift").status, "miss");
  assert.ok(good.fired.some((f) => f.id === "iso_program"));
  const poor = reviewedWeek(run("2030-02-10", { tests, trainingDates: full.slice(0, 12) }), "2030-02-10")!;
  assert.ok(poor.fired.some((f) => f.id === "iso_attendance"));
});
