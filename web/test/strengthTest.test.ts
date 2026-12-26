/**
 * The strength test (lib/strengthTest.ts): matching results to lifts, and what's due.
 * Synthetic data.
 *
 *   npx tsx --test test/strengthTest.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isoTests, liftName, parseTestLifts, testStatus } from "@/lib/strengthTest";
import type { VoltraSession } from "@/lib/metrics";

const lifts = parseTestLifts(
  `lifts:
  - {id: voltra_deadlift, position: below the knee}
  - {id: voltra_row}
  - {id: voltra_bilateral_press, note: Gibbon Arms}
  - {id: voltra_curl}
`,
  `actions: {voltra_deadlift: 3335, voltra_row: 3, voltra_bilateral_press: 72, voltra_curl: 5}`
);
const s = (date: string, start: string, peaks: number[], actions: string[] = [], ids: number[] = []) =>
  ({
    date,
    start,
    actions,
    action_ids: ids,
    unnamed: !actions.length,
    sets: peaks.length,
    reps: 0,
    avg_force_lb: null,
    max_force_lb: null,
    isometric: true,
    iso_peaks_lb: peaks,
  }) as VoltraSession;

test("parseTestLifts: names, setup and action ids", () => {
  assert.deepEqual(
    lifts.map((l) => [l.name, l.actionId]),
    [
      ["Deadlift", 3335],
      ["Row", 3],
      ["Press", 72],
      ["Curl", 5],
    ]
  );
  assert.equal(lifts[0].position, "below the knee");
  assert.equal(liftName("voltra_bilateral_press"), "Press");
});

test("isoTests: by action id, then name; other exercises kept; unnamed only by a full set", () => {
  const t = isoTests(
    [
      s("2030-01-07", "a", [300, 310], ["Voltra Deadlift Harness"], [3335]),
      s("2030-01-07", "b", [150], ["Standing Chest Press"], [72]),
      s("2030-01-07", "c", [60], ["Cable Lateral Raise"], [6]),
      s("2030-01-08", "a", [99]), // one unnamed test: can't tell which lift
    ],
    lifts
  );
  assert.deepEqual(
    t.map((x) => [x.date, x.lift, x.peak]),
    [
      ["2030-01-07", "voltra_deadlift", 310],
      ["2030-01-07", "voltra_bilateral_press", 150],
      ["2030-01-07", "action:Cable Lateral Raise", 60],
      ["2030-01-08", "unnamed", 99],
    ]
  );
  const full = isoTests(
    ["a", "b", "c", "d"].map((k, i) => s("2030-01-09", k, [100 + i])),
    lifts
  );
  assert.deepEqual(
    full.map((x) => x.name),
    ["Deadlift", "Row", "Press", "Curl"]
  );
});

test("isoTests: a one-arm row is its own test, not the row; a name with no id still matches", () => {
  const t = isoTests(
    [
      s("2030-01-07", "a", [328], ["Seated Cable Row"], [3]),
      s("2030-01-07", "b", [146], ["One Arm Seated Cable Row"], [21]),
      s("2030-01-07", "c", [148], ["One Arm Seated Cable Row"], [21]),
      s("2030-01-08", "a", [140], ["One Arm Seated Cable Row"], [21]),
      s("2030-01-09", "a", [62], ["Curl"]),
    ],
    lifts
  );
  assert.deepEqual(
    t.map((x) => [x.date, x.lift, x.peak]),
    [
      ["2030-01-07", "voltra_row", 328],
      ["2030-01-07", "action:One Arm Seated Cable Row", 148],
      ["2030-01-08", "action:One Arm Seated Cable Row", 140],
      ["2030-01-09", "voltra_curl", 62],
    ]
  );
});

test("due: from the latest scheduled day until each lift has a result; a missed test keeps asking", () => {
  const schedule = ["2030-01-07", "2030-02-04"];
  const none = testStatus(lifts, [], schedule, "2030-01-06");
  assert.equal(none.due.length, 0);
  assert.equal(none.next, "2030-01-07");
  const t = isoTests(
    [s("2030-01-10", "a", [300], ["Deadlift"], [3335]), s("2030-01-10", "b", [60], ["Curl"], [5])],
    lifts
  );
  const st = testStatus(lifts, t, schedule, "2030-01-20");
  assert.deepEqual(
    st.due.map((l) => l.name),
    ["Row", "Press"]
  );
  assert.equal(st.dueSince, "2030-01-07");
  assert.equal(st.last.voltra_deadlift?.peak, 300);
  // The next block starts: everything is due again.
  assert.equal(testStatus(lifts, t, schedule, "2030-02-04").due.length, 4);
});
