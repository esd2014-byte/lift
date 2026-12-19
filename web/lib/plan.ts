import { parse } from "yaml";
import type { ReviewConfig } from "./review";

/**
 * The 26-week plan (program/plan.yaml in the data repo) against what actually happened:
 * which week it is, how each week went, and what the misses cost.
 *
 * The rule for misses, said once here and shown on the Progress tab:
 *   - A week plans `sessions_per_week` sessions. Every one not trained is missed.
 *   - The current week counts only days already gone, allowing one rest day.
 *   - Missed sessions / sessions per week = weeks behind. The projected finish moves
 *     that many weeks past the end date, and the gain the end date will deliver
 *     shrinks by the gain phase's weekly rate for each week behind in that phase.
 *   - The target date never moves. A planned rest day is still a missed session: the
 *     plan's arithmetic doesn't care why.
 *
 * Pure: no I/O, so it can be tested with made-up weeks.
 */

export type PlanPhase = {
  id: string;
  name: string;
  weeks: number;
  bodyweight_lb_per_week: number;
  strength_pct_per_week: number;
};
export type PlanBlock = { name: string; phase: string; weeks: number; deload_week?: number; focus?: string };
export type PlanFile = {
  meta: { starts: string; ends: string; sessions_per_week: number };
  goal: string;
  phases: PlanPhase[];
  blocks: PlanBlock[];
  /** The Sunday review's thresholds and rules (lib/review.ts). */
  review?: ReviewConfig;
};

export type PlanWeek = {
  n: number;
  from: string;
  to: string;
  phase: string;
  block: string;
  blockWeek: number;
  blockWeeks: number;
  deload: boolean;
  focus: string;
  done: number;
  planned: number;
  /** Sessions this week that can no longer happen. */
  missed: number;
  state: "past" | "current" | "future";
};

export type PlanView = {
  goal: string;
  starts: string;
  ends: string;
  perWeek: number;
  /** 1-based; 0 before the start, past the length after the end. */
  weekNo: number;
  total: number;
  phases: Array<PlanPhase & { from: string; to: string }>;
  weeks: PlanWeek[];
  missed: number;
  weeksBehind: number;
  projectedEnd: string;
  gain: { target: number; projected: number; phaseEnds: string } | null;
  bodyweight: {
    baseline: { date: string; lb: number } | null;
    now: number | null;
    /** Where the plan says you should be today, and at the end. */
    targetNow: number | null;
    targetEnd: number | null;
  };
  strength: { anchors: number; changePct: number | null; targetPct: number };
};

const DAY = 86400000;
const t = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(t(d) + n * DAY);
const days = (a: string, b: string) => Math.round((t(b) - t(a)) / DAY);
const dateOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));

export function parsePlan(raw: string | null | undefined): PlanFile | null {
  try {
    const p = parse(raw ?? "") as PlanFile | null;
    if (!p?.meta?.starts || !p.phases?.length || !p.blocks?.length) return null;
    return {
      ...p,
      meta: {
        ...p.meta,
        starts: dateOf(p.meta.starts),
        ends: dateOf(p.meta.ends),
        sessions_per_week: p.meta.sessions_per_week || 6,
      },
    };
  } catch {
    return null;
  }
}

/** Bodyweight change the plan expects `weeks` in (fractional), summed across phases. */
function plannedChange(phases: PlanPhase[], weeks: number, key: "bodyweight_lb_per_week" | "strength_pct_per_week") {
  let left = Math.max(0, weeks);
  let sum = 0;
  for (const p of phases) {
    const w = Math.min(left, p.weeks);
    sum += w * p[key];
    left -= w;
    if (left <= 0) break;
  }
  return sum;
}

export function planView(
  plan: PlanFile,
  {
    today,
    trainingDates,
    bodyweight,
    rolling7,
    anchors,
  }: {
    today: string;
    /** Every date anything was trained (Hevy, the Voltra, Lift). */
    trainingDates: Iterable<string>;
    /** Daily weigh-ins, any order. */
    bodyweight: Array<{ date: string; lb: number }>;
    /** The 7-day average now, if there is one. */
    rolling7: number | null;
    /** Each anchor's estimated 1RM per training day, oldest first. */
    anchors: Array<Array<{ date: string; e1rm: number }>>;
  }
): PlanView {
  const { starts, sessions_per_week: perWeek } = plan.meta;
  const total = plan.blocks.reduce((n, b) => n + b.weeks, 0);
  const ends = plan.meta.ends || addDays(starts, total * 7 - 1);
  const trained = new Set(trainingDates);

  const weeks: PlanWeek[] = [];
  let n = 0;
  for (const b of plan.blocks)
    for (let i = 1; i <= b.weeks; i++) {
      const from = addDays(starts, n * 7);
      const to = addDays(from, 6);
      n++;
      let done = 0;
      let doneBefore = 0;
      for (let d = 0; d < 7; d++) {
        const day = addDays(from, d);
        if (trained.has(day)) {
          done++;
          if (day < today) doneBefore++;
        }
      }
      const state = to < today ? "past" : from <= today ? "current" : "future";
      // Days already gone this week, one of them allowed as rest.
      const gone = state === "current" ? days(from, today) : state === "past" ? 7 : 0;
      const expected = Math.min(perWeek, Math.max(0, gone - (7 - perWeek)));
      const missed = state === "past" ? Math.max(0, perWeek - done) : Math.max(0, expected - doneBefore);
      weeks.push({
        n,
        from,
        to,
        phase: b.phase,
        block: b.name,
        blockWeek: i,
        blockWeeks: b.weeks,
        deload: b.deload_week === i,
        focus: b.focus ?? "",
        done,
        planned: perWeek,
        missed,
        state,
      });
    }

  const weekNo = today < starts ? 0 : Math.floor(days(starts, today) / 7) + 1;
  const missed = weeks.reduce((s, w) => s + w.missed, 0);
  const weeksBehind = missed / perWeek;
  const projectedEnd = addDays(ends, Math.round(weeksBehind * 7));

  let from = starts;
  const phases = plan.phases.map((p) => {
    const out = { ...p, from, to: addDays(from, p.weeks * 7 - 1) };
    from = addDays(from, p.weeks * 7);
    return out;
  });

  const gainPhase = phases.find((p) => p.bodyweight_lb_per_week > 0);
  const gain = gainPhase
    ? (() => {
        const target = gainPhase.weeks * gainPhase.bodyweight_lb_per_week;
        const behind = weeks.filter((w) => w.phase === gainPhase.id).reduce((s, w) => s + w.missed, 0) / perWeek;
        return {
          target: Math.round(target * 10) / 10,
          projected: Math.round(Math.max(0, target - behind * gainPhase.bodyweight_lb_per_week) * 10) / 10,
          phaseEnds: gainPhase.to,
        };
      })()
    : null;

  const sorted = [...bodyweight].filter((b) => b.lb > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
  const first = sorted.find((b) => b.date >= starts) ?? null;
  const baseline = first ? { date: first.date, lb: first.lb } : null;
  const elapsedWeeks = today < starts ? 0 : Math.min(total, days(starts, today) / 7);
  const targetNow = baseline ? baseline.lb + plannedChange(plan.phases, elapsedWeeks, "bodyweight_lb_per_week") : null;
  const targetEnd = baseline ? baseline.lb + plannedChange(plan.phases, total, "bodyweight_lb_per_week") : null;

  // Strength: each anchor's best in the four weeks before the start against its best in
  // the last three weeks. Averaged over the anchors that have both.
  const changes: number[] = [];
  if (today >= starts)
    for (const series of anchors) {
      const base = Math.max(
        0,
        ...series.filter((p) => p.date < starts && days(p.date, starts) <= 28).map((p) => p.e1rm)
      );
      const now = Math.max(
        0,
        ...series.filter((p) => p.date >= starts && days(p.date, today) <= 21).map((p) => p.e1rm)
      );
      if (base && now) changes.push(((now - base) / base) * 100);
    }

  return {
    goal: plan.goal,
    starts,
    ends,
    perWeek,
    weekNo,
    total,
    phases,
    weeks,
    missed,
    weeksBehind,
    projectedEnd,
    gain,
    bodyweight: {
      baseline,
      now: rolling7,
      targetNow: targetNow != null ? Math.round(targetNow * 10) / 10 : null,
      targetEnd: targetEnd != null ? Math.round(targetEnd * 10) / 10 : null,
    },
    strength: {
      anchors: changes.length,
      changePct: changes.length ? Math.round((changes.reduce((a, b) => a + b, 0) / changes.length) * 10) / 10 : null,
      targetPct: Math.round(plannedChange(plan.phases, elapsedWeeks, "strength_pct_per_week") * 10) / 10,
    },
  };
}
