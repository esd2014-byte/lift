import { publicMessage } from "./errors";
import { listExerciseTemplates, listWorkouts as listHevy, workoutCount } from "./hevy";
import { isIsometric, isoPeaksLb, listWorkouts as listVoltra, listWorkoutSets, type VoltraSet } from "./voltra";
import type { LoggedSet } from "./metrics";
import { listDir, readFile, readMany, updateFile, writeFile } from "./store";
import { historyPath, mergeYear, yearsOf, type HistorySource } from "./history";
import { CATALOG_PATH, catalogEntry, catalogStale } from "./tryList";
import { localDateOf, todayISO } from "./date";

/**
 * Pull each source and commit a compact digest to the data repo.
 *
 * One implementation, three callers: the daily crons, the Refresh button, and
 * ending a workout in the app (so today's session counts today, not tomorrow).
 * The cloud routine reads these digests and never needs either API key.
 */

const KG_TO_LB = 2.20462;

/** A workout that ran this long was almost certainly left open, not trained. */
export const LEFT_OPEN_MINUTES = 240;

export type SyncResult = { source: "hevy" | "voltra"; ok: boolean; workouts?: number; error?: string };

/** How far back the digests keep every set; older sessions keep the summary only. */
export const SET_DETAIL_DAYS = 14;

const withinDays = (date: string, days: number) =>
  (Date.parse(`${todayISO()}T12:00:00Z`) - Date.parse(`${date}T12:00:00Z`)) / 86400000 < days;

/**
 * Beyond+ doesn't record which sets were warm-ups. Lift's ramp-up sets are the
 * lighter ones before the first set at the session's top weight, so those are marked.
 */
export function voltraSetList(sets: VoltraSet[]): LoggedSet[] {
  const lbs = sets.map((s) => s.baseWeightLbs ?? 0);
  const top = Math.max(0, ...lbs);
  const firstTop = lbs.findIndex((lb) => lb === top);
  return sets.map((s, i) => ({
    lb: s.baseWeightLbs ?? null,
    reps: s.repCount ?? null,
    ...(i < firstTop && (s.baseWeightLbs ?? 0) < top ? { warmup: true } : {}),
  }));
}

/**
 * Fold what a sync fetched into the permanent archive (lib/history.ts), one commit
 * per year file that changed. Never fails the sync: the digest is what today needs.
 */
async function archive<S extends { date: string; start?: string }>(source: HistorySource, sessions: S[]) {
  if (!sessions.length) return;
  const since = sessions.reduce(
    (m, s) => ((s.start ?? s.date) < m ? (s.start ?? s.date) : m),
    sessions[0].start ?? sessions[0].date
  );
  for (const year of yearsOf(sessions)) {
    try {
      await updateFile(
        historyPath(source, year),
        (cur) => mergeYear(source, cur, sessions, year, since),
        `${source === "hevy" ? "Hevy" : "Voltra"} history ${year}`
      );
    } catch (err) {
      console.warn(`${source} history ${year} failed`, err);
    }
  }
}

/** The whole history, once: when the archive is empty, fetch everything rather than a window. */
const archiveEmpty = (source: HistorySource) =>
  listDir(`logs/${source}/history`).then(
    (names) => !names.some((n) => n.endsWith(".json")),
    () => true
  );

/** Hevy's exercise catalogue, for the Gym tab's "Try from Hevy". Weekly is plenty. */
async function refreshCatalog() {
  try {
    if (!catalogStale(await readFile(CATALOG_PATH), todayISO())) return;
    const templates = (await listExerciseTemplates()).map(catalogEntry).filter((t) => t !== null);
    if (!templates.length) return;
    await writeFile(
      CATALOG_PATH,
      JSON.stringify({ updated: todayISO(), templates }, null, 1) + "\n",
      `Hevy catalogue ${todayISO()} (${templates.length} exercises)`
    );
  } catch (err) {
    console.warn("hevy catalogue failed", err);
  }
}

/** A copy without one key. */
function without<T extends object, K extends keyof T>(o: T, k: K): Omit<T, K> {
  const c = { ...o };
  delete c[k];
  return c;
}

/** At most `n` at a time: a dozen workouts' sets shouldn't be a dozen calls at once. */
async function mapLimit<T, U>(items: T[], n: number, fn: (x: T) => Promise<U>): Promise<U[]> {
  const out: U[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

export async function syncHevy(why: string): Promise<SyncResult> {
  try {
    const [total, backfill] = await Promise.all([workoutCount().catch(() => null), archiveEmpty("hevy")]);
    const workouts = await listHevy(backfill ? Math.max(total ?? 0, 40) : 40);
    workouts.sort((a, b) => (a.start_time < b.start_time ? 1 : -1));

    // A readable digest, not the raw dump: the routine reads this with an LLM, so
    // compactness and legibility matter more than completeness. Full detail stays
    // in Hevy, which remains the system of record.
    const full = workouts.map((w) => {
      const minutes = w.end_time ? Math.round((Date.parse(w.end_time) - Date.parse(w.start_time)) / 60000) : null;
      const date = localDateOf(w.start_time);
      const detail = withinDays(date, SET_DETAIL_DAYS);
      return {
        date,
        start: w.start_time,
        minutes,
        // Hevy's timer keeps running until the workout is finished in the app. A
        // 16-hour "session" is a workout left open overnight - flag it so nothing
        // treats that duration as real.
        ...(minutes !== null && minutes > LEFT_OPEN_MINUTES ? { left_open: true } : {}),
        title: w.title,
        note: w.description || undefined,
        exercises: (w.exercises ?? []).map((e) => {
          const done = (e.sets ?? []).filter((s) => s.reps || s.duration_seconds);
          const top = done.reduce<(typeof done)[number] | null>(
            (best, s) => (!best || (s.weight_kg ?? 0) > (best.weight_kg ?? 0) ? s : best),
            null
          );
          return {
            name: e.title,
            // Working sets: warm-up and ramp-up sets aren't work.
            sets: done.filter((s) => s.type !== "warmup").length,
            top: top
              ? {
                  lb: top.weight_kg ? Math.round(top.weight_kg * KG_TO_LB) : null,
                  reps: top.reps ?? null,
                  rpe: top.rpe ?? null,
                  seconds: top.duration_seconds ?? null,
                }
              : null,
            notes: e.notes || undefined,
            set_list: done.map((s) => ({
              lb: s.weight_kg ? Math.round(s.weight_kg * KG_TO_LB) : null,
              reps: s.reps ?? null,
              ...(s.rpe != null ? { rpe: s.rpe } : {}),
              ...(s.duration_seconds != null ? { seconds: s.duration_seconds } : {}),
              ...(s.type === "warmup" ? { warmup: true } : {}),
            })),
          };
        }),
        detail,
      };
    });

    // The archive keeps everything; the digest is the last 40, with every set for two weeks.
    await archive(
      "hevy",
      full.map((s) => without(s, "detail"))
    );
    await refreshCatalog();
    const sessions = full
      .slice(0, 40)
      .map((s) =>
        s.detail
          ? without(s, "detail")
          : { ...without(s, "detail"), exercises: s.exercises.map((e) => without(e, "set_list")) }
      );

    const payload = {
      synced_at: new Date().toISOString(),
      local_date: todayISO(),
      workout_count: total ?? workouts.length,
      last_session: sessions[0]?.date ?? null,
      sessions,
    };
    await writeFile(
      "logs/hevy/recent.json",
      JSON.stringify(payload, null, 2) + "\n",
      `Hevy sync ${todayISO()} (${payload.workout_count} workouts, ${why})`
    );
    return { source: "hevy", ok: true, workouts: payload.workout_count };
  } catch (err) {
    console.error("hevy sync failed", err);
    return { source: "hevy", ok: false, error: publicMessage(err) };
  }
}

export async function syncVoltra(why: string): Promise<SyncResult> {
  try {
    const workouts = await listVoltra();
    workouts.sort((a, b) => (a.startTime < b.startTime ? 1 : -1));

    const all = workouts.map((w) => ({
      date: localDateOf(w.startTime),
      start: w.startTime,
      id: w.id,
      // "Free Exercises" means nothing was selected on the device, so the movement
      // is unknown. Flag it rather than guessing from the force profile.
      actions: w.actionNames ?? [],
      // Ids too: they're what scripts/voltra_mapping.yaml speaks, so a lift's history
      // can be found without matching names.
      action_ids: w.actionIds ?? [],
      unnamed: !w.actionNames?.length || w.actionNames.every((n) => /free exercise/i.test(n)),
      sets: w.setCount,
      reps: w.repCount,
      duration_sec: w.durationSec,
      avg_force_lb: w.avgPullForceLbs ?? null,
      max_force_lb: w.maxPullForceLbs ?? null,
      avg_power_w: w.avgPullPowerW ?? null,
      max_power_w: w.maxPullPowerW ?? null,
      avg_velocity_mm_s: w.avgPullVelocityMmS ?? null,
      volume_lb: w.totalPullVolumeLbs ?? null,
      ...(isIsometric(w) ? { isometric: true } : {}),
    }));

    // Every set: always for the last two weeks, and for any older workout the archive
    // doesn't have sets for yet (a bounded number a run, so the first sync stays quick).
    // A workout whose sets can't be read keeps its summary; it never fails the sync.
    const { files } = await readMany(yearsOf(all).map((y) => historyPath("voltra", y))).catch(() => ({
      files: {} as Record<string, string | null>,
    }));
    const haveSets = new Set<string>();
    for (const raw of Object.values(files))
      try {
        for (const s of (
          JSON.parse(raw ?? "{}") as {
            sessions?: Array<{ id: number; set_list?: unknown[]; iso_peaks_lb?: unknown[] }>;
          }
        ).sessions ?? [])
          if (s.set_list?.length || s.iso_peaks_lb?.length) haveSets.add(String(s.id));
      } catch {
        /* a bad archive file just means fetching again */
      }
    const recent = all.filter((s) => withinDays(s.date, SET_DETAIL_DAYS));
    const older = all.filter((s) => !withinDays(s.date, SET_DETAIL_DAYS) && !haveSets.has(String(s.id))).slice(0, 25);
    // Tests are rare and they're the plan's strength numbers: always fetch any not yet
    // archived, however old.
    const tests = all.filter(
      (s) => s.isometric && !haveSets.has(String(s.id)) && !recent.includes(s) && !older.includes(s)
    );
    const fetchFor = [...recent, ...older, ...tests];
    const lists = await mapLimit(fetchFor, 4, (s) =>
      listWorkoutSets(s.id).catch((err: unknown) => {
        console.warn("voltra sets failed", s.id, err);
        return null;
      })
    );
    fetchFor.forEach((s, i) => {
      const raw = lists[i];
      if (!raw?.length) return;
      if (s.isometric) {
        const peaks = isoPeaksLb(raw);
        if (peaks.length) (s as typeof s & { iso_peaks_lb?: number[] }).iso_peaks_lb = peaks;
      } else (s as typeof s & { set_list?: LoggedSet[] }).set_list = voltraSetList(raw);
    });
    await archive("voltra", all);
    const sessions = all
      .slice(0, 60)
      .map((s) =>
        withinDays(s.date, SET_DETAIL_DAYS) ? s : without(s as typeof s & { set_list?: LoggedSet[] }, "set_list")
      );

    const payload = {
      synced_at: new Date().toISOString(),
      local_date: todayISO(),
      workout_count: workouts.length,
      last_session: sessions[0]?.date ?? null,
      unnamed_count: sessions.filter((s) => s.unnamed).length,
      sessions,
    };
    await writeFile(
      "logs/voltra/recent.json",
      JSON.stringify(payload, null, 2) + "\n",
      `Voltra sync ${todayISO()} (${workouts.length} workouts, ${why})`
    );
    return { source: "voltra", ok: true, workouts: workouts.length };
  } catch (err) {
    console.error("voltra sync failed", err);
    return { source: "voltra", ok: false, error: publicMessage(err) };
  }
}

/** Both, in parallel. Each reports on its own; one failing doesn't stop the other. */
export function syncAll(why: string) {
  return Promise.all([syncHevy(why), syncVoltra(why)]);
}
