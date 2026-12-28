import { publicMessage } from "./errors";
import { parse } from "yaml";
import { readFile, writeFile } from "./store";
import {
  createExerciseTemplate,
  createRoutine,
  listExerciseTemplates,
  listRoutines,
  updateRoutine,
  type ExerciseTemplate,
  type Routine,
  type RoutineExercise,
} from "./hevy";
import { parseReps, libraryIds, lookupId } from "./voltraSession";
import { dayTitle, hevyTitle, isVoltraRow, voltraTitle, variantName } from "./session";
import { rampRows, rampSets, warmupsFor, type WarmupItem } from "./warmups";
import { assessmentFor, findDayRoutine } from "./hevyNotes";
import type { BriefData, Row } from "./types";

/**
 * Today's Hevy routine: the variant you actually chose, with today's target weights.
 *
 * Hevy has no public link that opens a specific routine in the app, so "open the
 * right workout" becomes "make the right workout the obvious one": one routine
 * titled "Today: …", rewritten when a workout is started and each morning. The
 * program's day routines ("Day A — Push" …) are kept as base workouts, each the
 * coach's pick for that day, rewritten each morning (lib/hevyMorning.ts).
 *
 * Voltra rows are left out on purpose. They're logged on the device, which records
 * force and velocity per rep; the routine's notes point there instead.
 */

const LB_PER_KG = 2.20462;
const STATE_PATH = "logs/hevy/today-routine.json";
/** Hevy template ids found outside the account's routines: title (lowercased) -> id. */
const TEMPLATES_PATH = "logs/hevy/templates.json";

type CustomSpec = { title: string; muscle_group: string; equipment_category: string; exercise_type?: string };
type HevyMapping = {
  stock?: Record<string, string>;
  custom?: Record<string, CustomSpec>;
};

function cachedTemplates(raw: string | null): Record<string, string> {
  try {
    const v = JSON.parse(raw ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export type TemplateApi = {
  list: () => Promise<ExerciseTemplate[]>;
  create: (spec: CustomSpec) => Promise<void>;
};

/**
 * Template ids for titles no routine in the account uses yet: a lift that isn't in
 * the program's per-day routines (a travel-only kettlebell lift, a new ABX exercise).
 * Looks in the full catalogue, creates a missing `custom:` exercise from the mapping,
 * and returns only what it newly found, for the cache. Runs only when something is
 * missing, so an ordinary push costs no extra calls.
 */
export async function resolveMissingTemplates(
  needed: string[],
  known: Map<string, string>,
  mappingRaw: string | null,
  api: TemplateApi,
  /** More exercises it may create when the catalogue lacks them: the warm-up drills. */
  extraCustom: CustomSpec[] = []
): Promise<Record<string, string>> {
  const missing = [...new Set(needed.map((t) => t.toLowerCase()))].filter((t) => !known.has(t));
  if (!missing.length) return {};
  const found: Record<string, string> = {};
  const take = (catalogue: ExerciseTemplate[]) => {
    for (const t of catalogue) {
      const k = t.title?.toLowerCase();
      if (k && missing.includes(k) && !found[k]) found[k] = t.id;
    }
  };
  take(await api.list());

  const custom = [...Object.values(((parse(mappingRaw ?? "") ?? {}) as HevyMapping).custom ?? {}), ...extraCustom];
  const toCreate = custom.filter(
    (c) => c?.title && missing.includes(c.title.toLowerCase()) && !found[c.title.toLowerCase()]
  );
  if (toCreate.length) {
    for (const spec of toCreate) await api.create(spec);
    // Creating doesn't reliably return the id; read the catalogue again, as the sync script does.
    take(await api.list());
  }
  return found;
}

/** Library id -> the Hevy exercise title it's logged under. */
export function hevyTitles(mappingRaw: string | null): Map<string, string> {
  const m = (parse(mappingRaw ?? "") ?? {}) as HevyMapping;
  const out = new Map<string, string>();
  for (const [id, title] of Object.entries(m.stock ?? {})) out.set(id, title);
  for (const [id, spec] of Object.entries(m.custom ?? {})) if (spec?.title) out.set(id, spec.title);
  return out;
}

/**
 * Coaching notes without internal ids. "[nuobell]" and "[small_db]" meant something
 * to the program generator and nothing to a person holding a dumbbell.
 */
export function cleanNote(text: string | undefined): string {
  return (text ?? "")
    .split(/\s+—\s+/)
    .map((part) =>
      part
        .replace(/\[[a-z0-9_]+\]/gi, "")
        .replace(/\s{2,}/g, " ")
        .trim()
    )
    .filter(Boolean)
    .join(" — ");
}

function exerciseNote(row: Row): string {
  const parts: string[] = [];
  if (row.rpe !== undefined && row.rpe !== null && row.rpe !== "") parts.push(`RPE ${row.rpe}`);
  parts.push(row.reps);
  if (row.calibration) parts.push(`CALIBRATION: ${row.load_lb} lb is a guess, adjust after set 1`);
  else if (typeof row.load_lb === "number") parts.push(`target ${row.load_lb} lb`);
  const note = cleanNote(row.note);
  if (note) parts.push(note);
  return parts.join(" · ");
}

export type BuildInput = {
  rows: Row[];
  /** Library display name (lowercased) -> library id. */
  libraryIds: Map<string, string>;
  /** Library id -> Hevy exercise title. */
  hevyTitles: Map<string, string>;
  /** Hevy exercise title -> template id, learned from the account's routines. */
  templateIds: Map<string, string>;
  /** Warm-up drills to lead with (lib/warmups.ts), already resolved to templates. */
  warmup: RoutineExercise[];
};

/** Pure: brief rows in, Hevy exercises out, plus what couldn't be mapped. */
export function buildExercises(input: BuildInput): { exercises: RoutineExercise[]; skipped: string[]; voltra: number } {
  const exercises: RoutineExercise[] = [...input.warmup];
  const skipped: string[] = [];
  let voltra = 0;

  // Superset letters -> Hevy superset ids, only for letters that keep 2+ exercises
  // once Voltra rows are removed. A lone exercise carrying a superset id renders as
  // a broken pair in Hevy.
  const iron = input.rows.filter((r) => {
    if (isVoltraRow(r)) {
      voltra++;
      return false;
    }
    return true;
  });
  const counts = new Map<string, number>();
  for (const r of iron) if (r.superset) counts.set(r.superset, (counts.get(r.superset) ?? 0) + 1);
  const ssIds = new Map<string, number>();
  for (const [letter, n] of counts) if (n > 1) ssIds.set(letter, ssIds.size);

  const ramped = rampRows(input.rows);
  for (const row of iron) {
    const libId = lookupId(input.libraryIds, row.name);
    const title = row.hevy_title ?? (libId ? input.hevyTitles.get(libId) : undefined);
    const templateId = title ? input.templateIds.get(title.toLowerCase()) : undefined;
    if (!templateId) {
      skipped.push(row.name);
      continue;
    }

    const { sets, reps } = parseReps(row.reps);
    const seconds = /(\d+)\s*(s|sec|secs|seconds)\b/i.exec(row.reps);
    const weightKg =
      typeof row.load_lb === "number" && row.load_lb > 0 ? Math.round((row.load_lb / LB_PER_KG) * 10) / 10 : null;

    exercises.push({
      exercise_template_id: templateId,
      superset_id: row.superset ? (ssIds.get(row.superset) ?? null) : null,
      notes: exerciseNote(row),
      sets: [
        // Ramp-up sets ride along as Hevy warm-up sets, so they don't count as work.
        ...(ramped.has(input.rows.indexOf(row)) && typeof row.load_lb === "number" && !seconds
          ? rampSets(row.load_lb, row.name).map((r) => ({
              type: "warmup" as const,
              weight_kg: toKg(r.lb),
              reps: r.reps,
            }))
          : []),
        ...Array.from({ length: sets }, () =>
          seconds
            ? { type: "normal" as const, weight_kg: weightKg, reps: null, duration_seconds: Number(seconds[1]) }
            : { type: "normal" as const, weight_kg: weightKg, reps }
        ),
      ],
    });
  }
  return { exercises, skipped, voltra };
}

const toKg = (lb: number) => Math.round((lb / LB_PER_KG) * 10) / 10;

/** The day's drills as Hevy warm-up entries. Drills with no template are left out. */
export function warmupExercises(items: WarmupItem[], templateIds: Map<string, string>): RoutineExercise[] {
  const out: RoutineExercise[] = [];
  for (const { drill } of items) {
    const id = drill ? templateIds.get(drill.hevy.title.toLowerCase()) : undefined;
    if (!drill || !id) continue;
    const h = drill.hevy;
    out.push({
      exercise_template_id: id,
      superset_id: null,
      notes: `Warm-up · ${drill.dose}`,
      sets: Array.from({ length: h.sets }, () =>
        h.seconds
          ? { type: "warmup" as const, weight_kg: null, reps: null, duration_seconds: h.seconds }
          : { type: "warmup" as const, weight_kg: h.lb ? toKg(h.lb) : null, reps: h.reps ?? null }
      ),
    });
  }
  return out;
}

export type HevyPushResult = {
  ok: boolean;
  title?: string;
  action?: "created" | "updated" | "none";
  exercises?: number;
  skipped?: string[];
  error?: string;
};

/** What every push needs: the account's routines and the exercise template ids. */
type HevyContext = {
  routines: Routine[];
  state: { id?: string };
  templateIds: Map<string, string>;
  /** Template ids found this run, saved to the cache once at the end. */
  found: Record<string, string>;
  templatesRaw: string | null;
  mappingRaw: string | null;
  ids: Map<string, string>;
  titles: Map<string, string>;
};

async function loadContext(): Promise<HevyContext> {
  const [libRaw, mappingRaw, stateRaw, templatesRaw, routines] = await Promise.all([
    readFile("library/exercises.yaml"),
    readFile("scripts/hevy_mapping.yaml"),
    readFile(STATE_PATH),
    readFile(TEMPLATES_PATH),
    listRoutines(),
  ]);
  // Template ids come from the routines already in the account, then from the cache
  // of ones found before, and only then from the catalogue.
  const templateIds = new Map<string, string>(Object.entries(cachedTemplates(templatesRaw)));
  for (const r of routines) {
    for (const e of r.exercises ?? []) {
      if (e.title && e.exercise_template_id) templateIds.set(e.title.toLowerCase(), e.exercise_template_id);
    }
  }
  return {
    routines,
    state: stateRaw ? (JSON.parse(stateRaw) as { id?: string }) : {},
    templateIds,
    found: {},
    templatesRaw,
    mappingRaw,
    ids: libraryIds(libRaw),
    titles: hevyTitles(mappingRaw),
  };
}

async function saveFoundTemplates(ctx: HevyContext) {
  const n = Object.keys(ctx.found).length;
  if (!n) return;
  await writeFile(
    TEMPLATES_PATH,
    JSON.stringify({ ...cachedTemplates(ctx.templatesRaw), ...ctx.found }, null, 2) + "\n",
    `Hevy: remember ${n} exercise template id(s)`
  );
}

/** One variant as a Hevy routine body: warm-up drills, ramp-up sets, targets. */
async function routineFor(
  ctx: HevyContext,
  brief: BriefData,
  variantKey: string,
  title: string,
  head: string[],
  /** The Beyond+ session the cable lifts are in, when there is one today. */
  voltraSession?: string
): Promise<{ routine: { title: string; notes: string; exercises: RoutineExercise[] }; skipped: string[] } | null> {
  const variant = brief.variants?.[variantKey];
  if (!variant) return null;

  // Lifts no routine uses yet: find (or create) them once, and remember the ids.
  const drills = warmupsFor(variant);
  const drillSpecs = drills.flatMap(({ drill }) =>
    drill
      ? [
          {
            title: drill.hevy.title,
            muscle_group: drill.hevy.muscle_group,
            equipment_category: drill.hevy.equipment_category,
            exercise_type: drill.hevy.exercise_type,
          },
        ]
      : []
  );
  const needed = [
    ...drillSpecs.map((d) => d.title),
    ...variant.rows
      .filter((r) => !isVoltraRow(r))
      .map((r) => r.hevy_title ?? ctx.titles.get(lookupId(ctx.ids, r.name) ?? ""))
      .filter((t): t is string => Boolean(t)),
  ];
  try {
    const found = await resolveMissingTemplates(
      needed,
      ctx.templateIds,
      ctx.mappingRaw,
      {
        list: () => listExerciseTemplates(),
        create: (spec) => createExerciseTemplate(spec),
      },
      drillSpecs
    );
    for (const [t, id] of Object.entries(found)) {
      ctx.templateIds.set(t, id);
      ctx.found[t] = id;
    }
  } catch (err) {
    // A missing lift is skipped and reported, as before; it never blocks the push.
    console.warn("hevy template lookup failed", err);
  }

  const { exercises, skipped, voltra } = buildExercises({
    rows: variant.rows,
    libraryIds: ctx.ids,
    hevyTitles: ctx.titles,
    templateIds: ctx.templateIds,
    warmup: warmupExercises(drills, ctx.templateIds),
  });
  if (!exercises.length) return null;

  const notes = [
    ...head,
    voltra
      ? `${voltra} cable exercise${voltra === 1 ? " is" : "s are"} on the Voltra${voltraSession ? `: Beyond+ session "${voltraSession}"` : ""}. Full running order is in Lift.`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  return { routine: { title, notes, exercises }, skipped };
}

/**
 * Today's workout, as the one routine to open: "Today: Day E — …". Written when a
 * workout is started in Lift (the step you chose) and each morning (the coach's pick).
 * The title keeps the day so Hevy's history still says which day it was.
 */
export async function pushHevyRoutine(
  brief: BriefData,
  variantKey: string,
  dayNames: Record<string, string>,
  /** The routine notes' progress line; read from the day's brief when left out. */
  assessment?: string,
  /** Away from home: the title says so, and the Voltra rows are already swapped. */
  travel = false
): Promise<HevyPushResult> {
  try {
    const variant = brief.variants?.[variantKey];
    if (!variant) return { ok: false, error: `no variant ${variantKey}` };
    const [ctx, briefMd] = await Promise.all([
      loadContext(),
      assessment === undefined ? readFile(`logs/briefs/${brief.date}.md`) : Promise.resolve(null),
    ]);
    const day = dayTitle(brief, variant, dayNames);
    const title = hevyTitle(day, variantKey, variant, travel);
    const built = await routineFor(
      ctx,
      brief,
      variantKey,
      title,
      [
        assessment ?? assessmentFor(briefMd, brief.date),
        `${variantName(variantKey)} · ${variant.duration} · written by Lift`,
      ],
      // Only a started workout has a Beyond+ session to point at; the morning push
      // (which passes its own assessment) doesn't send one.
      assessment === undefined ? voltraTitle(brief.date, day) : undefined
    );
    await saveFoundTemplates(ctx);
    if (!built) return { ok: true, action: "none", exercises: 0, skipped: [] };
    const { routine, skipped } = built;

    let action: "created" | "updated" = "updated";
    let id = ctx.state.id;
    if (id && ctx.routines.some((r) => r.id === id)) {
      await updateRoutine(id, routine);
    } else {
      // First run, or the routine was deleted in Hevy: make a new one.
      id = (await createRoutine(routine)).id;
      action = "created";
    }
    if (id !== ctx.state.id) {
      await writeFile(STATE_PATH, JSON.stringify({ id }, null, 2) + "\n", "Hevy: track today's routine");
    }
    return { ok: true, title, action, exercises: routine.exercises.length, skipped };
  } catch (err) {
    console.error("hevy routine push failed", err);
    return { ok: false, error: publicMessage(err) };
  }
}

/**
 * The program's day routines ("Day A — Push" … "Day F — …"), each the coach's pick
 * for that day: a base workout to fall back on, rewritten each morning so its
 * warm-up, targets and notes are current. A day with no routine in Hevy gets one.
 */
export async function pushDayRoutines(
  plans: Array<{ letter: string; name: string; brief: BriefData }>,
  assessment: string
): Promise<HevyPushResult[]> {
  let ctx: HevyContext;
  try {
    ctx = await loadContext();
  } catch (err) {
    console.error("hevy day routines failed", err);
    return [{ ok: false, error: publicMessage(err) }];
  }
  const out: HevyPushResult[] = [];
  for (const { letter, name, brief } of plans) {
    const title = `Day ${letter} — ${name}`;
    try {
      const variant = brief.variants.full;
      const built = variant
        ? await routineFor(ctx, brief, "full", title, [
            assessment,
            `Coach's pick${variant.duration ? ` · ${variant.duration}` : ""} · base workout, rewritten each morning by Lift. Today's workout is in the Today routine.`,
          ])
        : null;
      if (!built) {
        out.push({ ok: true, title, action: "none", exercises: 0, skipped: [] });
        continue;
      }
      const existing = findDayRoutine(
        ctx.routines.filter((r) => r.id !== ctx.state.id),
        letter
      );
      if (existing) await updateRoutine(existing.id, built.routine);
      else await createRoutine(built.routine);
      out.push({
        ok: true,
        title,
        action: existing ? "updated" : "created",
        exercises: built.routine.exercises.length,
        skipped: built.skipped,
      });
    } catch (err) {
      // One day Hevy won't take never stops the rest.
      console.error(`hevy day routine ${title} failed`, err);
      out.push({ ok: false, title, error: publicMessage(err) });
    }
  }
  try {
    await saveFoundTemplates(ctx);
  } catch (err) {
    console.warn("hevy template cache write failed", err);
  }
  return out;
}
