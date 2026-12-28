/**
 * The intensity slider's built steps (lib/variantSteps.ts). Synthetic data only.
 *
 *   npx tsx --test test/variantSteps.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { beastFloor, harder, shorter, withSteps } from "@/lib/variantSteps";
import type { Variant } from "@/lib/types";

const full: Variant = {
  label: "As planned",
  meta: "45-55 min · as programmed",
  duration: "45-55 min",
  rows: [
    { name: "Press", reps: "4 × 6-10", superset: null },
    { name: "Row", reps: "3 × 8-12", superset: "A" },
    { name: "Raise", reps: "3 × 10-15", superset: "A" },
    { name: "Curl", reps: "3 × 10-15", superset: "B" },
    { name: "Pushdown", reps: "3 × 10-15", superset: "B" },
  ],
};

test("shorter drops the last block, superset and all; duration follows the sets", () => {
  const s = shorter(full)!;
  assert.deepEqual(
    s.rows.map((r) => r.name),
    ["Press", "Row", "Raise"]
  );
  assert.equal(s.label, "Shorter");
  assert.equal(s.duration, "30-35 min"); // 10 of 16 sets
  assert.match(s.meta, /^30-35 min · the last block dropped$/);
});

test("shorter with one block takes a set off each lift, never below two", () => {
  const one: Variant = {
    ...full,
    duration: "15-20 min",
    rows: [
      { name: "Curl", reps: "3 × 10-15", superset: "A" },
      { name: "Raise", reps: "2 × 10-15", superset: "A" },
    ],
  };
  assert.deepEqual(
    shorter(one)!.rows.map((r) => r.reps),
    ["2 × 10-15", "2 × 10-15"]
  );
  const tiny: Variant = { ...one, rows: [{ name: "Curl", reps: "2 × 10", superset: null }] };
  assert.equal(shorter(tiny), null);
});

test("a long timed piece never gets a second set", () => {
  const row: Variant = {
    ...full,
    duration: "10-20 min",
    rows: [{ name: "Easy Row", reps: "1 × 1200s", superset: null }],
  };
  assert.equal(harder(row), null);
  assert.equal(beastFloor(row, row).rows[0].reps, "1 × 1200s");
  assert.equal(harder({ ...row, rows: [{ name: "Easy Row", reps: "1 × 1200 sec", superset: null }] }), null);
  assert.equal(harder({ ...row, rows: [{ name: "Easy Row", reps: "1 × 20 min", superset: null }] }), null);
  assert.equal(withSteps({ full: row, beast: { ...row, label: "Beast mode" } }).beast, undefined);
});

test("harder adds a set to every lift", () => {
  const h = harder(full)!;
  assert.deepEqual(
    h.rows.map((r) => r.reps),
    ["5 × 6-10", "4 × 8-12", "4 × 10-15", "4 × 10-15", "4 × 10-15"]
  );
  assert.equal(h.duration, "60-70 min"); // 21 of 16 sets
});

test("withSteps adds both only when there's a coach's pick", () => {
  assert.deepEqual(Object.keys(withSteps({ full })), ["full", "shorter", "harder"]);
  assert.deepEqual(Object.keys(withSteps({ minimum: full })), ["minimum"]);
});

const total = (v: Variant) => v.rows.reduce((n, r) => n + Number(r.reps.split(" ")[0]), 0);

test("every step is different and bigger than the last, even when the coach's steps crowd", () => {
  // Quick is the first two blocks, Beast only one set over the pick: the two cases
  // that made the slider look stuck.
  const minimum: Variant = { ...full, meta: "10 min · first blocks", rows: full.rows.slice(0, 3) };
  const beast: Variant = {
    ...full,
    meta: "50-60 min · +anchor set",
    rows: [{ ...full.rows[0], reps: "5 × 6-10" }, ...full.rows.slice(1)],
  };
  const v: Record<string, Variant> = withSteps({ full, minimum, beast });
  const order = ["minimum", "shorter", "full", "harder", "beast"] as const;
  const sets = order.map((k) => total(v[k]));
  for (let i = 1; i < sets.length; i++) assert.ok(sets[i] > sets[i - 1], `${order[i]} ${sets}`);
  assert.match(v.shorter!.meta, /one set fewer on every lift/); // dropping the last block = Quick
  assert.match(v.harder!.meta, /one more set on every lift$/);
  assert.match(v.beast.meta, /one more set on every lift, two on the first \(coach: \+anchor set\)/);
});

test("beastFloor keeps a big coach's Beast as written", () => {
  const big: Variant = { ...full, rows: full.rows.map((r) => ({ ...r, reps: r.reps.replace(/^\d+/, "6") })) };
  assert.equal(beastFloor(full, big), big);
});

test("an equal-ended range reads as one number", () => {
  const one: Variant = {
    ...full,
    duration: "30-40 min",
    rows: [
      { name: "Curl", reps: "3 × 10", superset: null },
      { name: "Raise", reps: "3 × 10", superset: null },
    ],
  };
  assert.equal(shorter(one)!.duration, "15-20 min");
  const tiny: Variant = { ...full, duration: "10-12 min", rows: [{ name: "Curl", reps: "4 × 10", superset: null }] };
  assert.equal(shorter(tiny)!.duration, "10 min");
});

test("a one-lift day still gets five different steps' worth: Beast goes past Harder", () => {
  const one: Variant = { ...full, rows: [{ name: "Row", reps: "4 × 8-12", superset: null }] };
  const v: Record<string, Variant> = withSteps({
    full: one,
    beast: { ...one, meta: "60 min · +1", rows: [{ name: "Row", reps: "5 × 8-12", superset: null }] },
  });
  assert.equal(v.harder.rows[0].reps, "5 × 8-12");
  assert.equal(v.beast.rows[0].reps, "6 × 8-12");
  assert.match(v.beast.meta, /two on the first/);
});
