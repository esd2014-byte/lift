/**
 * Hevy's Day routines (lib/hevyNotes.ts) and the brief's day-level warm-up.
 * Synthetic data.
 *
 *   npx tsx --test test/hevyNotes.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { assessmentFor, findDayRoutine, isDayRoutine, withFreshNotes } from "@/lib/hevyNotes";
import { checkBrief } from "@/lib/briefCheck";
import type { Routine } from "@/lib/hevy";

const BRIEF_MD = `# Sunday

## Today
- **Day E** is next, last run three weeks ago.
- Loads hold: nothing's moved since.
- Plan starts tomorrow.
- A fourth line that is left out.

## More
- Not part of the read.
`;

test("the progress read is the brief's Today bullets, plain and short", () => {
  const a = assessmentFor(BRIEF_MD, "2026-12-20");
  assert.equal(
    a,
    "Progress as of Dec 20: Day E is next, last run three weeks ago. Loads hold: nothing's moved since. Plan starts tomorrow."
  );
  assert.equal(assessmentFor(null, "2026-12-20"), "", "no brief, no new words");
  assert.ok(assessmentFor(`## Today\n- ${"word ".repeat(200)}`, "2026-12-20").length <= 400);
});

test("Day routines are the program's, not the Today one", () => {
  assert.equal(isDayRoutine("Day E — Upper Hypertrophy"), true);
  assert.equal(isDayRoutine("Today: Day E — Upper Hypertrophy"), false);
  const rs = [{ title: "Today: Day E — X" }, { title: "Day D — Arms" }, { title: "Day E — Upper" }];
  assert.equal(findDayRoutine(rs, "E")?.title, "Day E — Upper");
  assert.equal(findDayRoutine(rs, "C"), undefined);
  assert.equal(findDayRoutine(rs, null), undefined);
});

test("fresh notes keep the sets and drop the old exercise notes", () => {
  const r: Routine = {
    id: "r1",
    title: "Day E — Upper",
    notes: "old program notes",
    exercises: [
      {
        title: "Cat / Cow",
        exercise_template_id: "t1",
        supersets_id: 0,
        rest_seconds: 60,
        notes: "[nuobell] stale cue",
        sets: [{ type: "warmup", weight_kg: null, reps: 8, rep_range: null }],
      },
    ],
  };
  const out = withFreshNotes(r, "Progress as of Dec 20: fine.");
  assert.equal(out.title, "Day E — Upper");
  assert.equal(out.notes, "Progress as of Dec 20: fine.");
  assert.equal(out.exercises[0].notes, "");
  assert.equal(out.exercises[0].superset_id, 0, "GET's supersets_id becomes PUT's superset_id");
  assert.deepEqual(out.exercises[0].sets, [{ type: "warmup", weight_kg: null, reps: 8 }]);
});

test("a warm-up written for the whole day reaches every variant", () => {
  const row = { name: "Incline DB press", reps: "3 x 10", load_lb: 45 };
  const { brief } = checkBrief({
    date: "2026-12-20",
    day: "E",
    warmup: ["breathing_9090", "band_pull_apart", "cuban_press"],
    variants: {
      full: { label: "Full", rows: [row, { ...row, name: "Lateral raise" }] },
      minimum: { label: "Quick", warmup: ["dead_bug"], rows: [row] },
    },
  });
  assert.deepEqual(brief?.variants.full.warmup, ["breathing_9090", "band_pull_apart", "cuban_press"]);
  assert.deepEqual(brief?.variants.minimum.warmup, ["dead_bug"], "a variant's own list wins");
  assert.deepEqual(brief?.variants.harder?.warmup, ["breathing_9090", "band_pull_apart", "cuban_press"]);
});
