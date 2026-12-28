/**
 * Trips: proposing a session per day, changing them, coming home early, and the
 * Traveling switch. Synthetic data only.
 *
 *   npx tsx --test test/trips.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activeTrip,
  addTrip,
  checkTrip,
  endTrip,
  nextInRotation,
  parseTrips,
  proposeDays,
  setTripDay,
  tripRestDays,
} from "@/lib/trips";
import { programRows, type ProgramDay } from "@/lib/programDay";
import { hevyTitle, isVoltraRow } from "@/lib/session";
import { travelVariant } from "@/lib/travel";

const ROT = ["A", "B", "C", "D", "E", "F"];

test("proposal: the rotation continues, with a rest every seventh day", () => {
  const days = proposeDays("2030-01-01", "2030-01-09", ROT, "C");
  assert.deepEqual(
    days.map((d) => d.day),
    ["C", "D", "E", "F", "A", "B", "rest", "C", "D"]
  );
  assert.equal(nextInRotation(ROT, { A: "2030-01-01", B: "2030-01-03" }), "C");
  assert.equal(nextInRotation(ROT, { F: "2030-01-03" }), "A", "wraps around");
  assert.equal(nextInRotation(ROT, {}), "A");
});

test("trip lifecycle: add, overlap refused, change a day, home early", () => {
  const input = { from: "2030-01-05", to: "2030-01-08" };
  const a = addTrip(null, input, proposeDays(input.from, input.to, ROT, "A"), "now");
  assert.ok(a.text && a.trip);
  assert.equal(addTrip(a.text, { ...input, from: "2030-01-08", to: "2030-01-10" }, [], "now").text, null);

  const changed = setTripDay(a.text, a.trip!.id, "2030-01-06", "rest")!;
  assert.equal(changed.trip!.days[1].day, "rest");
  assert.throws(() => setTripDay(a.text, a.trip!.id, "2031-01-01", "A"), /isn't on the trip/);
  assert.deepEqual(tripRestDays(parseTrips(changed.text), "2030-01-07"), ["2030-01-06"]);
  assert.equal(activeTrip(parseTrips(changed.text), "2030-01-07")?.id, a.trip!.id);
  assert.equal(activeTrip(parseTrips(changed.text), "2030-01-09"), null);

  const home = endTrip(changed.text, a.trip!.id, "2030-01-07")!;
  assert.equal(home.trip!.to, "2030-01-06");
  assert.deepEqual(
    home.trip!.days.map((d) => d.date),
    ["2030-01-05", "2030-01-06"]
  );
  const cancelled = endTrip(a.text, a.trip!.id, "2030-01-02")!;
  assert.equal(cancelled.trip, null);
  assert.deepEqual(parseTrips(cancelled.text), []);
});

test("trip checks name the problem", () => {
  const ok = { from: "2030-01-05", to: "2030-01-08" };
  assert.equal(checkTrip(ok, "2030-01-01"), null);
  assert.match(checkTrip({ ...ok, to: "2030-01-01" }, "2030-01-01")!, /ends before/);
  assert.match(checkTrip({ ...ok, to: "2030-03-01" }, "2030-01-01")!, /up to/);
  assert.match(checkTrip(ok, "2030-02-01")!, /already over/);
});

const LIB = new Map([
  ["db_press", { name: "DB Press", station: "nuobell" }],
  ["swing", { name: "KB Swing", station: "kettlebell" }],
  ["snatch", { name: "KB Snatch", station: "kettlebell", location: "travel_only" }],
  ["v_row", { name: "Voltra Row", station: "voltra_platform" }],
]);
const DAY: ProgramDay = {
  id: "A",
  name: "Test",
  type: "real",
  minutes: [40, 50],
  blocks: [
    { exercise: "db_press", sets: 3, reps: [8, 12] },
    { exercise: "swing", sets: 3, reps: [15, 20] },
    { exercise: "snatch", sets: 3, reps: [8, 8] },
    { exercise: "v_row", sets: 3, reps: [10, 12] },
  ],
};

test("travel-only lifts stay out of home sessions", () => {
  assert.deepEqual(
    programRows(DAY.blocks, LIB).map((r) => r.name),
    ["DB Press", "KB Swing", "Voltra Row"]
  );
});

test("traveling swaps only the Voltra lifts, for Hevy ones with no weight", () => {
  const v = {
    label: "",
    meta: "",
    duration: "",
    rows: [
      { name: "DB Press", reps: "3 × 8-12", rpe: 8, load_lb: 50, superset: "A" },
      { name: "Voltra Row", station: "Voltra @ platform", reps: "4 × 10-12", rpe: 8, load_lb: 90, superset: "A" },
      { name: "Voltra Mystery Lift", station: "Voltra", reps: "2 × 10", rpe: 7, load_lb: 30 },
    ],
  };
  const t = travelVariant(v, { "Voltra Row": "Seated Row (Cable)" });
  assert.deepEqual(t.rows[0], v.rows[0], "a dumbbell lift stays as it was");
  assert.equal(t.rows[1].name, "Seated Row (Cable)");
  assert.equal(t.rows[1].reps, "4 × 10-12", "same sets and reps");
  assert.equal(t.rows[1].superset, "A");
  assert.equal(t.rows[1].load_lb, undefined);
  assert.equal(t.rows[2].name, "Mystery Lift", "no swap known: the plain movement");
  assert.equal(t.rows.some(isVoltraRow), false, 'not even one named "(Cable)"');
  assert.equal(hevyTitle("Day A — Test", "harder", t, true), "Today: Day A — Test · Harder · Traveling");
});
