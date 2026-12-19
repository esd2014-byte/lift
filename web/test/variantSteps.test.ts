/**
 * The intensity slider's built steps (lib/variantSteps.ts). Synthetic data only.
 *
 *   npx tsx --test test/variantSteps.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { harder, shorter, withSteps } from "@/lib/variantSteps";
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

test("harder adds a set to every lift", () => {
  const h = harder(full);
  assert.deepEqual(
    h.rows.map((r) => r.reps),
    ["5 × 6-10", "4 × 8-12", "4 × 10-15", "4 × 10-15", "4 × 10-15"]
  );
  assert.equal(h.duration, "60-70 min"); // 21 of 16 sets
});

test("withSteps adds both only when there's a coach's pick", () => {
  assert.deepEqual(Object.keys(withSteps({ full })), ["full", "shorter", "harder"]);
  assert.deepEqual(Object.keys(withSteps({ travel: full })), ["travel"]);
});
