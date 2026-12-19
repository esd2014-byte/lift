/**
 * The verdict under each exercise on Last session (lib/verdict.ts), and dayDetail
 * comparing against history. Synthetic data only.
 *
 *   npx tsx --test test/verdict.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { bestE1rm, verdict } from "@/lib/verdict";
import { epley } from "@/lib/history";
import { dayDetail } from "@/lib/recent";
import type { DigestSession, LoggedSet } from "@/lib/metrics";

const sets = (lb: number, reps: number, n = 3, extra: Partial<LoggedSet> = {}): LoggedSet[] =>
  Array.from({ length: n }, () => ({ lb, reps, ...extra }));

test("bestE1rm: working sets of 1-12 reps only", () => {
  assert.equal(
    bestE1rm([
      { lb: 100, reps: 5, warmup: true },
      { lb: 60, reps: 10 },
      { lb: 40, reps: 20 },
    ]),
    epley(60, 10)
  );
  assert.equal(bestE1rm([{ lb: null, reps: 10 }]), null);
});

test("verdicts: first, new best, up, on track, down, phoned in", () => {
  assert.equal(verdict(sets(60, 10), null, null)?.kind, "first");
  assert.equal(verdict(sets(70, 10), sets(60, 10), epley(65, 10))?.kind, "new");
  assert.match(verdict(sets(70, 10), sets(60, 10), epley(65, 10))!.text, /New best: 1RM ~93, up from ~87/);
  assert.equal(verdict(sets(62, 10), sets(60, 10), epley(70, 10))?.kind, "up");
  assert.equal(verdict(sets(60, 10), sets(60, 10), epley(70, 10))?.kind, "ontrack");
  assert.equal(verdict(sets(60, 8), sets(60, 10), epley(70, 10))?.kind, "down");
  assert.equal(verdict(sets(50, 8), sets(60, 10), epley(70, 10))?.kind, "phoned");
  assert.equal(verdict(sets(60, 10, 2), sets(60, 10, 4), epley(70, 10))?.kind, "phoned");
  assert.equal(verdict(sets(60, 10, 3, { rpe: 6 }), sets(60, 10), epley(70, 10))?.kind, "phoned");
  // Bodyweight: reps against last time.
  assert.equal(verdict(sets(0, 12), sets(0, 10), null)?.kind, "up");
  // No working sets: nothing to say.
  assert.equal(verdict([{ lb: 20, reps: 10, warmup: true }], sets(60, 10), null), null);
});

test("dayDetail: compares with the last earlier session from history", () => {
  const ex = (date: string, lb: number): DigestSession => ({
    date,
    title: "Day A",
    exercises: [{ name: "Bench", sets: 3, top: { lb, reps: 10, rpe: null, seconds: null }, set_list: sets(lb, 10) }],
  });
  const history = { hevy: [ex("2030-01-01", 70), ex("2030-01-05", 60), ex("2030-01-09", 62)], voltra: [] };
  const d = dayDetail(history.hevy, [], [], [], "2030-01-09", history);
  assert.equal(d.exercises[0].verdict?.kind, "up"); // vs Jan 5, under the Jan 1 best
  const first = dayDetail(history.hevy, [], [], [], "2030-01-01", history);
  assert.equal(first.exercises[0].verdict?.kind, "first");
});
