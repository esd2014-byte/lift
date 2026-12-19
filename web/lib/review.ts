import type { PlanFile, PlanWeek } from "./plan";
import type { VoltraSession } from "./metrics";

/**
 * The Sunday review: every plan week (Monday-Sunday) scored on numbers only, against
 * the thresholds in program/plan.yaml's `review`, and the rules those scores fire.
 * The morning brief reports the same scorecard from the same file, so they agree.
 *
 * Rows: sessions, bodyweight rate, waist, arm, shoulder, and an isometric row per
 * lift in a week that had a test. Each is pass / watch / miss, or "none" for a number
 * with nothing to judge it against yet.
 *
 * Pure: no I/O.
 */

export type ReviewConfig = {
  sessions: { pass: number; watch: number };
  bodyweight: { min_weigh_ins: number; band_lb_per_week: Record<string, [number, number]> };
  tape: { waist_in_per_lb_gained: number; noise_in: number; arm_gain_in: number };
  isometric: { gain_pct_per_block: number; cut_max_drop_pct: number };
  rules: Array<{ id: string; when: string; then: string }>;
};

/** `arm` is the average of left and right when they were taped apart. */
export type Tape = {
  date: string;
  waist?: number;
  arm?: number;
  armLeft?: number;
  armRight?: number;
  shoulder?: number;
};
export type IsoTest = { date: string; lift: string; peak: number };
export type Status = "pass" | "watch" | "miss" | "none";
export type Row = { id: string; label: string; value: string; target: string; status: Status };
export type Fired = { id: string; then: string; because: string };
export type WeekReview = {
  n: number;
  from: string;
  to: string;
  phase: string;
  /** True while the week is still running (it's scored on what's in so far). */
  partial: boolean;
  rows: Row[];
  fired: Fired[];
  /** Plain numbers for the history table. */
  sessions: number;
  avg: number | null;
  rate: number | null;
  waist: number | null;
  arm: number | null;
};

const DAY = 86400000;
const t = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const days = (a: string, b: string) => Math.round((t(b) - t(a)) / DAY);
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
/** "L 15.25 / R 15 in, avg 15.13" when the arms were taped apart. */
const sides = (x: Tape) =>
  x.armLeft != null && x.armRight != null ? `L ${x.armLeft} / R ${x.armRight}, avg ${x.arm}` : null;
const sg = (n: number, d = 1) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(n).toFixed(d)}`;

/** Which tested lift a Voltra isometric session was, by its name, or by order that day. */
export function isoTests(voltra: VoltraSession[], lifts: string[]): IsoTest[] {
  const word = (id: string) => id.replace(/^voltra_/, "").replace(/_/g, " ");
  const byDay = new Map<string, VoltraSession[]>();
  for (const s of voltra.filter((v) => v.isometric && v.iso_peaks_lb?.length))
    byDay.set(s.date, [...(byDay.get(s.date) ?? []), s]);
  const out: IsoTest[] = [];
  for (const [date, list] of byDay) {
    const ordered = [...list].sort((a, b) =>
      ((a as { start?: string }).start ?? "") < ((b as { start?: string }).start ?? "") ? -1 : 1
    );
    const taken = new Set<string>();
    ordered.forEach((s, i) => {
      const named = !s.unnamed && lifts.find((l) => s.actions.some((a) => new RegExp(word(l), "i").test(a)));
      const lift = named || lifts.filter((l) => !taken.has(l))[0] || lifts[i];
      if (!lift) return;
      taken.add(lift);
      out.push({ date, lift, peak: Math.max(...s.iso_peaks_lb!) });
    });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

export const liftName = (id: string) =>
  id
    .replace(/^voltra_/, "")
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase());

export function reviewWeeks(
  plan: PlanFile & { review?: ReviewConfig },
  weeks: PlanWeek[],
  {
    today,
    weighIns,
    tape,
    tests,
  }: { today: string; weighIns: Array<{ date: string; lb: number }>; tape: Tape[]; tests: IsoTest[] }
): WeekReview[] {
  const cfg = plan.review;
  if (!cfg) return [];
  const then = (id: string) => cfg.rules.find((r) => r.id === id)?.then ?? id;
  const inWeek = (d: string, w: PlanWeek) => d >= w.from && d <= w.to && d <= today;
  const phaseOf = Object.fromEntries(plan.phases.map((p) => [p.id, p]));
  const gainPhase = plan.phases.find((p) => p.bodyweight_lb_per_week > 0);
  const starts = plan.meta.starts;

  const bw = [...weighIns].filter((b) => b.date >= starts).sort((a, b) => (a.date < b.date ? -1 : 1));
  const baseWeight = bw[0]?.lb ?? null;
  const tapes = [...tape].filter((x) => x.date >= starts).sort((a, b) => (a.date < b.date ? -1 : 1));
  const firstOf = (k: "waist" | "arm" | "shoulder") => tapes.find((x) => x[k] != null)?.[k] ?? null;
  const base = { waist: firstOf("waist"), arm: firstOf("arm"), shoulder: firstOf("shoulder") };

  const avgs: Array<number | null> = [];
  const rates: Array<number | null> = [];
  const out: WeekReview[] = [];

  weeks.forEach((w, i) => {
    if (w.from > today) return;
    const partial = w.to > today;
    const rows: Row[] = [];
    const fired: Fired[] = [];

    // Sessions.
    const s = cfg.sessions;
    rows.push({
      id: "sessions",
      label: "Sessions",
      value: `${w.done} of ${w.planned}`,
      target: `${s.pass}`,
      status: w.done >= s.pass ? "pass" : partial ? "none" : w.done >= s.watch ? "watch" : "miss",
    });

    // Bodyweight: the week's average, and the two-week rate.
    const ins = bw.filter((b) => inWeek(b.date, w));
    const avg = ins.length >= cfg.bodyweight.min_weigh_ins ? r1(ins.reduce((n, b) => n + b.lb, 0) / ins.length) : null;
    avgs[i] = avg;
    const back2 = i >= 2 ? avgs[i - 2] : null;
    const back1 = i >= 1 ? avgs[i - 1] : null;
    const rate = avg == null ? null : back2 != null ? r2((avg - back2) / 2) : back1 != null ? r2(avg - back1) : null;
    rates[i] = rate;
    const band = cfg.bodyweight.band_lb_per_week[w.phase] ?? [0, 0];
    const under = rate != null && rate < band[0];
    const over = rate != null && rate > band[1];
    rows.push({
      id: "bodyweight",
      label: "Bodyweight",
      value:
        avg == null
          ? `${ins.length} weigh-in${ins.length === 1 ? "" : "s"}`
          : `${avg.toFixed(1)} lb avg${rate != null ? `, ${sg(rate, 2)} lb/wk` : ""}`,
      target: `${sg(band[0], 2)} to ${sg(band[1], 2)} lb/wk`,
      status:
        avg == null
          ? partial
            ? "none"
            : "miss"
          : rate == null
            ? "none"
            : under || over
              ? Math.min(Math.abs(rate - band[0]), Math.abs(rate - band[1])) <= 0.1
                ? "watch"
                : "miss"
              : "pass",
    });
    if (!partial || w.to === today) {
      if (avg == null)
        fired.push({ id: "weigh_in", then: then("weigh_in"), because: `${ins.length} weigh-ins this week` });
      const prev = i >= 1 ? rates[i - 1] : null;
      if (under && prev != null && prev < band[0])
        fired.push({ id: "eat_more", then: then("eat_more"), because: `${sg(prev, 2)} then ${sg(rate!, 2)} lb/wk` });
      if (over && prev != null && prev > band[1])
        fired.push({ id: "eat_less", then: then("eat_less"), because: `${sg(prev, 2)} then ${sg(rate!, 2)} lb/wk` });
    }

    // Tape: the latest of the week.
    const tw = tapes.filter((x) => inWeek(x.date, w)).at(-1) ?? null;
    const gained = avg != null && baseWeight != null ? avg - baseWeight : null;
    const tp = cfg.tape;
    if (tw?.waist != null && base.waist != null) {
      const inCut = !phaseOf[w.phase] || phaseOf[w.phase].bodyweight_lb_per_week < 0;
      const prevWaist = out.findLast((x) => x.waist != null)?.waist ?? base.waist;
      const limit = inCut
        ? prevWaist + tp.noise_in
        : base.waist + Math.max(0, gained ?? 0) * tp.waist_in_per_lb_gained + tp.noise_in;
      const ok = tw.waist <= limit;
      rows.push({
        id: "waist",
        label: "Waist",
        value: `${tw.waist} in (${sg(tw.waist - base.waist, 2)})`,
        target: `≤ ${limit.toFixed(2)} in`,
        status: ok ? "pass" : "miss",
      });
      if (!ok) fired.push({ id: "waist", then: then("waist"), because: `${tw.waist} in, limit ${limit.toFixed(2)}` });
    } else {
      rows.push({
        id: "waist",
        label: "Waist",
        value: tw?.waist != null ? `${tw.waist} in (baseline)` : "not taped",
        target: "",
        status: tw?.waist != null ? "none" : partial ? "none" : "miss",
      });
      if (!tw && (!partial || w.to === today))
        fired.push({ id: "tape", then: then("tape"), because: "no tape this week" });
    }
    if (tw?.arm != null && base.arm != null) {
      const gainWeeks = gainPhase ? Math.min(gainPhase.weeks, w.n) : 0;
      const target = base.arm + (gainPhase ? (tp.arm_gain_in * gainWeeks) / gainPhase.weeks : 0);
      rows.push({
        id: "arm",
        label: "Arm",
        value: `${sides(tw) ?? `${tw.arm} in`} (${sg(tw.arm - base.arm, 2)})`,
        target: `≥ ${target.toFixed(2)} in`,
        status: tw.arm >= target - tp.noise_in ? "pass" : "watch",
      });
    } else if (tw?.arm != null)
      rows.push({ id: "arm", label: "Arm", value: `${tw.arm} in (baseline)`, target: "", status: "none" });
    if (tw?.shoulder != null)
      rows.push({
        id: "shoulder",
        label: "Shoulders",
        value: `${tw.shoulder} in${base.shoulder != null && base.shoulder !== tw.shoulder ? ` (${sg(tw.shoulder - base.shoulder, 2)})` : ""}`,
        target: "",
        status: "none",
      });

    // Isometric tests this week, each against the same lift's previous test.
    for (const test of tests.filter((x) => inWeek(x.date, w))) {
      const prev = tests.filter((x) => x.lift === test.lift && x.date < test.date).at(-1);
      if (!prev) {
        rows.push({
          id: `iso:${test.lift}`,
          label: `${liftName(test.lift)} test`,
          value: `${test.peak} lb (baseline)`,
          target: "",
          status: "none",
        });
        continue;
      }
      const pct = ((test.peak - prev.peak) / prev.peak) * 100;
      const blocks = days(prev.date, test.date) / 28;
      const inCut = (phaseOf[w.phase]?.bodyweight_lb_per_week ?? 0) < 0;
      const target = inCut
        ? -plan.review!.isometric.cut_max_drop_pct
        : plan.review!.isometric.gain_pct_per_block * blocks;
      const ok = pct >= target;
      rows.push({
        id: `iso:${test.lift}`,
        label: `${liftName(test.lift)} test`,
        value: `${test.peak} lb (${sg(pct)}%)`,
        target: `${sg(target)}%`,
        status: ok ? "pass" : "miss",
      });
      if (!ok) {
        const since = weeks.filter((x) => x.from >= prev.date && x.to < test.date);
        const planned = since.reduce((n, x) => n + x.planned, 0);
        const done = since.reduce((n, x) => n + x.done, 0);
        const attended = planned ? done / planned : 1;
        const id = attended >= 0.9 ? "iso_program" : "iso_attendance";
        fired.push({
          id,
          then: then(id),
          because: `${liftName(test.lift)} ${sg(pct)}%, ${Math.round(attended * 100)}% of sessions since the last test`,
        });
      }
    }

    // One line per rule: two lifts under target is one decision, with both numbers.
    const merged: Fired[] = [];
    for (const f of fired) {
      const same = merged.find((m) => m.id === f.id);
      if (same) same.because += `; ${f.because}`;
      else merged.push({ ...f });
    }

    out.push({
      n: w.n,
      from: w.from,
      to: w.to,
      phase: w.phase,
      partial,
      rows,
      fired: merged,
      sessions: w.done,
      avg,
      rate,
      waist: tw?.waist ?? null,
      arm: tw?.arm ?? null,
    });
  });
  return out;
}

/** Which week the review card shows: this week on Sunday, otherwise the last full one. */
export function reviewedWeek(all: WeekReview[], today: string): WeekReview | null {
  const sunday = all.find((w) => w.to === today);
  return sunday ?? all.filter((w) => !w.partial).at(-1) ?? null;
}
