/**
 * The Today screen's station names, Voltra mounts, the doubler, and Quick's minimum.
 * Synthetic data only.
 *
 *   npx tsx --test test/stations.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cableSetting, shortStation, voltraMount } from "@/lib/stations";
import { SESSION_MAX_LB, SINGLE_CABLE_MAX_LB, voltraMaxLb } from "@/lib/voltraLimits";
import { clampLoad } from "@/lib/voltra";
import { isVoltraRow } from "@/lib/session";
import { quickBlocks } from "@/lib/programDay";

test("short station names: what the athlete calls them", () => {
  assert.equal(shortStation("NUOBELL adjustable dumbbells"), "Nuobells");
  assert.equal(shortStation("Fixed dumbbells 3 / 5 / 10 / 15 / 20 lb"), "Fixed DB");
  assert.equal(shortStation("Fixed dumbbells 3/5/10/15/20 lb"), "Fixed DB");
  assert.equal(shortStation("Kettlebells (fixed 25 / 35 / 35, adjustable 26.5-70.5 in 4.4 lb steps)"), "KB");
  assert.equal(shortStation("Resistance bands"), "Bands");
  assert.equal(shortStation("ABX bench attachments"), "ABX");
  assert.equal(shortStation("Rack / bodyweight"), "Rack");
  assert.equal(shortStation("Floor / open space"), "Floor");
  assert.equal(shortStation("Voltra @ travel platform"), "Voltra");
  assert.equal(shortStation("Something new"), "Something new");
});

test("the platform is the Voltra's, whatever the label says", () => {
  assert.equal(isVoltraRow({ name: "Belt Squat", station: "Travel platform", reps: "3 × 8" }), true);
  assert.equal(isVoltraRow({ name: "Weighted Pull-up", station: "Rack / bodyweight", reps: "3 × 8" }), false);
  assert.equal(voltraMount("Voltra @ travel platform"), "platform");
  assert.equal(voltraMount("Voltra @ Adaptive Bar Mount (pull-up bar)"), "pull-up bar");
  assert.equal(voltraMount("Voltra @ VoltraMounts pin mount"), "pin mount");
  // The rack's own pull-up bar isn't a Voltra mount.
  assert.equal(voltraMount("Rack / bodyweight"), null);
});

test("doubler: over the single-cable ceiling, the device is set to half", () => {
  assert.deepEqual(cableSetting(300), { deviceLb: 150, doubled: true });
  assert.deepEqual(cableSetting(250), { deviceLb: 250, doubled: false });
  assert.deepEqual(cableSetting(215), { deviceLb: 215, doubled: false });
  assert.deepEqual(cableSetting(265, 200), { deviceLb: 133, doubled: true });
  // A session can't hold more than 230, so 231-250 is dialed up by hand.
  assert.equal(clampLoad(cableSetting(245).deviceLb), SESSION_MAX_LB);
  assert.equal(clampLoad(cableSetting(300).deviceLb), 150);
});

test("the ceiling comes from gym/equipment.yaml, with a safe default", () => {
  assert.equal(voltraMaxLb("voltra:\n  resistance_lb: [5, 250]\n"), 250);
  assert.equal(voltraMaxLb("voltra:\n  resistance_lb: [5, 200]\n"), 200);
  assert.equal(voltraMaxLb(null), SINGLE_CABLE_MAX_LB);
  assert.equal(voltraMaxLb("not: [valid"), SINGLE_CABLE_MAX_LB);
});

test("Quick keeps at least two lifts", () => {
  const anchor = { exercise: "squat" };
  const pair = { superset: ["step_up", "calf_raise"] };
  const single = { exercise: "deadlift" };
  assert.deepEqual(quickBlocks([anchor, single, pair]), [anchor, single]);
  assert.deepEqual(quickBlocks([anchor, pair, single]), [anchor, pair]);
  assert.deepEqual(quickBlocks([pair, single]), [pair]);
  assert.deepEqual(quickBlocks([anchor]), [anchor]);
});
