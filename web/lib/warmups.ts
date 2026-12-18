import type { Row, Variant } from "./types";

/**
 * The day's warm-up, and the ramp-up sets before a heavy lift.
 *
 * Two different things:
 *   - Warm-up drills: 3-4 short movements picked for what the day trains (a lower day
 *     gets glute bridges and light goblet squats, a push day gets pull-aparts and
 *     Cuban presses). The coach can name them in the brief; otherwise these rules pick.
 *   - Ramp-up sets: lighter sets of the anchor lift itself before the working sets
 *     (light x 10, 1/3 x 5, 2/3 x 3). Marked as warm-up sets in Hevy and on the
 *     Voltra, so they don't count as working sets.
 *
 * Pure and import-free (types only), so the Today screen can use it in the browser.
 */

export type Warmup = {
  id: string;
  name: string;
  /** How much, as shown on Today: "2 × 10 / side", "1 min". */
  dose: string;
  /** What Hevy gets: sets of reps, or a timed set. */
  hevy: {
    title: string;
    muscle_group: string;
    equipment_category: string;
    exercise_type: "reps_only" | "duration" | "weight_reps";
    sets: number;
    reps?: number;
    seconds?: number;
    lb?: number;
  };
};

const W = (id: string, name: string, dose: string, hevy: Warmup["hevy"]): Warmup => ({ id, name, dose, hevy });

/** Every drill the picker (or the coach) can choose from. */
export const WARMUPS: Warmup[] = [
  W("breathing_9090", "90/90 breathing", "1 min", {
    title: "90/90 Breathing",
    muscle_group: "abdominals",
    equipment_category: "none",
    exercise_type: "duration",
    sets: 1,
    seconds: 60,
  }),
  W("dead_bug", "Dead bugs", "2 × 8 / side", {
    title: "Dead Bug",
    muscle_group: "abdominals",
    equipment_category: "none",
    exercise_type: "reps_only",
    sets: 2,
    reps: 8,
  }),
  W("sl_glute_bridge", "Single-leg glute bridges", "2 × 10 / side", {
    title: "Single Leg Glute Bridge",
    muscle_group: "glutes",
    equipment_category: "none",
    exercise_type: "reps_only",
    sets: 2,
    reps: 10,
  }),
  W("goblet_squat", "Goblet squats, light", "2 × 8 @ 25 lb", {
    title: "Goblet Squat",
    muscle_group: "quadriceps",
    equipment_category: "kettlebell",
    exercise_type: "weight_reps",
    sets: 2,
    reps: 8,
    lb: 25,
  }),
  W("lateral_band_walk", "Lateral band walks", "2 × 10 / side", {
    title: "Lateral Band Walk",
    muscle_group: "abductors",
    equipment_category: "resistance_band",
    exercise_type: "reps_only",
    sets: 2,
    reps: 10,
  }),
  W("hip_9090", "90/90 hip switches", "1 min", {
    title: "90/90 Hip Switch",
    muscle_group: "glutes",
    equipment_category: "none",
    exercise_type: "duration",
    sets: 1,
    seconds: 60,
  }),
  W("band_pull_apart", "Band pull-aparts", "2 × 15", {
    title: "Band Pull Apart",
    muscle_group: "upper_back",
    equipment_category: "resistance_band",
    exercise_type: "reps_only",
    sets: 2,
    reps: 15,
  }),
  W("cuban_press", "Cuban press, light", "2 × 10 @ 5 lb", {
    title: "Cuban Press",
    muscle_group: "shoulders",
    equipment_category: "dumbbell",
    exercise_type: "weight_reps",
    sets: 2,
    reps: 10,
    lb: 5,
  }),
  W("push_up", "Push-ups", "2 × 8", {
    title: "Push Up",
    muscle_group: "chest",
    equipment_category: "none",
    exercise_type: "reps_only",
    sets: 2,
    reps: 8,
  }),
  W("scap_pull_up", "Scap pull-ups", "2 × 8", {
    title: "Scapular Pull Up",
    muscle_group: "lats",
    equipment_category: "none",
    exercise_type: "reps_only",
    sets: 2,
    reps: 8,
  }),
  W("bird_dog", "Bird dogs", "2 × 8 / side", {
    title: "Bird Dog",
    muscle_group: "lower_back",
    equipment_category: "none",
    exercise_type: "reps_only",
    sets: 2,
    reps: 8,
  }),
  W("worlds_greatest_stretch", "World's greatest stretch", "5 / side", {
    title: "World's Greatest Stretch",
    muscle_group: "full_body",
    equipment_category: "none",
    exercise_type: "reps_only",
    sets: 1,
    reps: 5,
  }),
];

const BY_KEY = new Map<string, Warmup>();
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
for (const w of WARMUPS) {
  BY_KEY.set(key(w.id), w);
  BY_KEY.set(key(w.name), w);
  BY_KEY.set(key(w.hevy.title), w);
}

/** "dead_bug", "Dead bugs" or "Dead Bug" -> the drill. */
export function findWarmup(name: string): Warmup | undefined {
  const k = key(name);
  return BY_KEY.get(k) ?? BY_KEY.get(k.replace(/s$/, "")) ?? BY_KEY.get(`${k}s`);
}

type Focus = "lower" | "push" | "pull" | "core";

/** Rough pattern of a lift from its name. */
export function focusOf(name: string): Focus {
  const n = name.toLowerCase();
  if (
    /squat|deadlift|lunge|step-?up|hinge|rdl|romanian|thrust|bridge|swing|leg |calf|glute|split|nordic|good ?morning/.test(
      n
    )
  )
    return "lower";
  if (/row|pull|curl|lat |pulldown|chin|shrug|rear delt|reverse fly/.test(n)) return "pull";
  if (/press|bench|push|dip|fly|tricep|pushdown|extension|raise|skull/.test(n)) return "push";
  return "core";
}

/** Best drills for each pattern, best first. */
const FOR: Record<Focus, string[]> = {
  lower: ["sl_glute_bridge", "goblet_squat", "dead_bug", "lateral_band_walk", "hip_9090"],
  push: ["band_pull_apart", "cuban_press", "push_up", "worlds_greatest_stretch"],
  pull: ["band_pull_apart", "scap_pull_up", "dead_bug", "bird_dog"],
  core: ["dead_bug", "bird_dog", "worlds_greatest_stretch"],
};

/** What the warm-up shows: a drill from the list, or one the coach named that isn't on it. */
export type WarmupItem = { name: string; dose: string; drill?: Warmup };

/**
 * The day's warm-up: 90/90 breathing, then three drills for what the day trains.
 * The main pattern gets two, the next one gets one. The coach's list wins when
 * the brief has one.
 */
export function pickWarmups(rows: Row[], coach?: string[] | null): WarmupItem[] {
  if (coach?.length) {
    return coach.slice(0, 6).map((name) => {
      const drill = findWarmup(name);
      return drill ? { name: drill.name, dose: drill.dose, drill } : { name, dose: "" };
    });
  }
  const counts = new Map<Focus, number>();
  for (const r of rows) counts.set(focusOf(r.name), (counts.get(focusOf(r.name)) ?? 0) + 1);
  const ranked = [...counts.entries()].filter(([f]) => f !== "core").sort((a, b) => b[1] - a[1]);
  const order: Focus[] = ranked.length ? ranked.map(([f]) => f) : ["core"];

  const ids: string[] = [];
  const take = (f: Focus, n: number) => {
    for (const id of FOR[f]) {
      if (n <= 0) return;
      if (!ids.includes(id)) {
        ids.push(id);
        n--;
      }
    }
  };
  if (order.length === 1) take(order[0], 3);
  else {
    take(order[0], 2);
    take(order[1], 1);
  }
  take("core", 3 - ids.length);
  return ["breathing_9090", ...ids].map((id) => {
    const drill = WARMUPS.find((w) => w.id === id)!;
    return { name: drill.name, dose: drill.dose, drill };
  });
}

/** The variant's warm-up: its own list, else the day's, else the rules. */
export function warmupsFor(variant: Pick<Variant, "rows" | "warmup">, dayWarmup?: string[] | null): WarmupItem[] {
  return pickWarmups(variant.rows, variant.warmup ?? dayWarmup);
}

// ---------------------------------------------------------------- ramp-up sets

export type RampSet = { lb: number; reps: number };

/** Below this, a lift doesn't need ramping: the first working set is the warm-up. */
export const RAMP_MIN_LB = 40;

/**
 * Which rows get ramp-up sets: the brief can say so either way; otherwise the
 * session's first loaded lift (the anchor, in this program), anything called the
 * anchor, and any deadlift.
 */
export function rampRows(rows: Row[]): Set<number> {
  const out = new Set<number>();
  const first = rows.findIndex((r) => typeof r.load_lb === "number" && r.load_lb >= RAMP_MIN_LB);
  rows.forEach((r, i) => {
    if (r.ramp === false) return;
    if (typeof r.load_lb !== "number" || r.load_lb < RAMP_MIN_LB) return;
    if (r.ramp === true || i === first || /\banchor\b/i.test(r.note ?? "") || /deadlift/i.test(r.name)) out.add(i);
  });
  return out;
}

/**
 * Light x 10, then 1/3 x 5, then 2/3 x 3, then the working sets. "Light" is 45 lb
 * (135 for a deadlift), unless that's already most of the working weight, in which
 * case it's a third. Each set is heavier than the last and lighter than the working
 * weight; a set that isn't is dropped. Rounded to 5 lb.
 */
export function rampSets(workingLb: number, name = ""): RampSet[] {
  if (!(workingLb >= RAMP_MIN_LB)) return [];
  const r5 = (x: number) => Math.max(5, Math.round(x / 5) * 5);
  let light = /deadlift/i.test(name) ? 135 : 45;
  if (light >= (workingLb * 2) / 3) light = workingLb / 3;
  const plan = [
    { lb: r5(light), reps: 10 },
    { lb: r5(workingLb / 3), reps: 5 },
    { lb: r5((workingLb * 2) / 3), reps: 3 },
  ];
  const out: RampSet[] = [];
  for (const s of plan) {
    if (s.lb >= workingLb) continue;
    if (out.length && s.lb <= out[out.length - 1].lb) continue;
    out.push(s);
  }
  return out;
}

/** "45×10 · 75×5 · 145×3" */
export function rampText(sets: RampSet[]): string {
  return sets.map((s) => `${s.lb}×${s.reps}`).join(" · ");
}
