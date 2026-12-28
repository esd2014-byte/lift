import { publicMessage } from "./errors";
import { parse } from "yaml";
import { readFile } from "./store";
import {
  createSession,
  updateSession,
  listSessions,
  clampLoad,
  sessionItem,
  sessionPayload,
  type SessionItem,
} from "./voltra";
import { dayTitle, findVoltraSession, isVoltraRow, voltraTitle } from "./session";
import { cableSetting } from "./stations";
import { rampRows, rampSets } from "./warmups";
import { voltraMaxLb } from "./voltraLimits";
import type { BriefData, Row } from "./types";

/**
 * Build today's Beyond+ session from the brief and push it to the device.
 *
 * The flow this serves: start the workout in Lift, and when the first cable
 * exercise comes up the session is already waiting on the device with the right
 * movements and loads, titled with the date and the day ("2026.12.25-Push"). Nothing is
 * programmed by hand.
 *
 * Only exercises present in scripts/voltra_mapping.yaml are pushed. An unmapped
 * exercise is skipped and reported, never guessed at - the action name is what makes
 * the logged workout identifiable later, and a wrong name is worse than a gap.
 *
 * Idempotent per day: a session already created for this date is updated, not
 * duplicated, even if the chosen variant or day changed.
 */

type Mapping = {
  actions: Record<string, number>;
  /** Library ids of one-arm movements. The device rejects these as bilateral. */
  unilateral?: string[];
  defaults: { workout_mode: 1 | 2 | 3 | 4; rest_sec: number; tag: 0 | 1 | 2; direction: 0 | 1 | 2 };
};

/** "3 × 8-12" -> 3 sets of 8; "ramp to 1 × 8" -> 1 set of 8. Bottom of the range. */
export function parseReps(reps: string): { sets: number; reps: number } {
  const m = /(\d+)\s*[×x]\s*(\d+)/.exec(reps);
  if (m) return { sets: Number(m[1]), reps: Number(m[2]) };
  const single = /(\d+)/.exec(reps);
  return { sets: 3, reps: single ? Number(single[1]) : 8 };
}

const PLACEHOLDER_LB = 60;

/**
 * The load to program, and whether we actually knew it.
 *
 * `load_lb` is the contract (docs/brief-schema.md). Scraping prose is a fallback for
 * briefs written before the field existed; a guessed weight is reported so it can be
 * fixed rather than silently shipped to the device.
 */
function resolveLoad(row: Row): { lb: number; guessed: boolean } {
  if (typeof row.load_lb === "number" && Number.isFinite(row.load_lb)) {
    return { lb: row.load_lb, guessed: false };
  }
  const hay = `${row.note ?? ""} ${row.station ?? ""} ${row.reps}`;
  const m = /(\d+(?:\.\d+)?)\s*lb/i.exec(hay);
  if (m) return { lb: Number(m[1]), guessed: true };
  return { lb: PLACEHOLDER_LB, guessed: true };
}

const ABBREVIATIONS: Record<string, string> = {
  ohp: "overhead press",
  db: "dumbbell",
  dbs: "dumbbell",
  rdl: "romanian deadlift",
  ext: "extension",
  kb: "kettlebell",
};

/**
 * A name reduced to what identifies the movement. The brief writes "NUOBELL Seated
 * OHP" where the library says "NUOBELL Seated Overhead Press"; both become
 * "nuobell seated overhead press".
 */
export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((w) => ABBREVIATIONS[w] ?? w)
    .join(" ");
}

/** Library id for a brief row's name: exact first, then abbreviation-insensitive. */
export function lookupId(ids: Map<string, string>, name: string): string | undefined {
  return ids.get(name.toLowerCase()) ?? ids.get(normalizeName(name));
}

/** Library display name -> library id, across every section of exercises.yaml. */
export function libraryIds(libRaw: string | null): Map<string, string> {
  const lib = parse(libRaw ?? "") as Record<string, unknown>;
  const byName = new Map<string, string>();
  for (const items of Object.values(lib ?? {})) {
    if (!Array.isArray(items)) continue;
    for (const ex of items as Array<Record<string, string>>) {
      if (!ex?.id || !ex?.name) continue;
      byName.set(ex.name.toLowerCase(), ex.id);
      byName.set(normalizeName(ex.name), ex.id);
    }
  }
  return byName;
}

export type VoltraPushResult = {
  ok: boolean;
  title?: string;
  action?: "created" | "updated" | "none";
  exercises?: number;
  skipped?: string[];
  guessedLoads?: string[];
  error?: string;
};

export async function pushVoltraSession(
  brief: BriefData,
  variantKey: string,
  /** Program day letter -> name, to title the session with the day it trains. */
  dayNames: Record<string, string>
): Promise<VoltraPushResult> {
  try {
    const [mapRaw, libRaw, equipRaw] = await Promise.all([
      readFile("scripts/voltra_mapping.yaml"),
      readFile("library/exercises.yaml"),
      readFile("gym/equipment.yaml"),
    ]);
    // Over the single-cable ceiling the doubler is on, so the device is set to half.
    const maxLb = voltraMaxLb(equipRaw);
    if (!mapRaw) return { ok: false, error: "voltra_mapping.yaml missing" };
    const mapping = parse(mapRaw) as Mapping;
    const byName = libraryIds(libRaw);

    const variant = brief.variants?.[variantKey];
    const items: SessionItem[] = [];
    const skipped: string[] = [];
    const guessedLoads: string[] = [];
    let position = 1;
    const rows = variant?.rows ?? [];
    const ramped = rampRows(rows);

    for (const [index, row] of rows.entries()) {
      if (row.hevy_title) continue; // traveling: this one is done in Hevy
      const exId = lookupId(byName, row.name);
      const actionId = exId ? mapping.actions[exId] : undefined;
      if (!actionId) {
        // Only report Voltra-looking rows; dumbbell work is skipped by design.
        if (isVoltraRow(row)) skipped.push(row.name);
        continue;
      }
      const { sets, reps } = parseReps(row.reps);
      const { lb, guessed } = resolveLoad(row);
      const cable = cableSetting(lb, maxLb);
      const load = clampLoad(cable.deviceLb);
      // Ramp-up sets are worked out on the total, then halved like the working sets
      // when the doubler is on (it stays on for the whole exercise).
      const ramp = ramped.has(index)
        ? rampSets(lb, row.name).map((r) => ({ reps: r.reps, lb: cable.doubled ? Math.round(r.lb / 2) : r.lb }))
        : [];
      if (guessed) guessedLoads.push(`${row.name} @ ${load} lb`);

      items.push(
        sessionItem({
          position: position++,
          actionId,
          lb: load,
          sets,
          reps,
          restSec: mapping.defaults.rest_sec,
          oneArm: mapping.unilateral?.includes(exId!) ?? false,
          ramp,
        })
      );
    }

    if (!items.length) return { ok: true, action: "none", exercises: 0, skipped };

    const title = voltraTitle(brief.date, dayTitle(brief, variant, dayNames));
    const payload = sessionPayload(title, items);

    // One session per date. A session Lift already made for today (another variant,
    // another day, a second Start) is updated, and renamed if the day changed.
    const before = await listSessions();
    const existing = findVoltraSession(before.sessions, brief.date, title, dayNames);

    let action: "created" | "updated" = "created";
    let reply: unknown;
    if (existing) {
      try {
        reply = await updateSession(existing.id, payload);
        action = "updated";
      } catch (err) {
        // The session there may be stale or empty, so this is a failure, with the
        // one-step way out.
        console.warn(`voltra session update failed for "${existing.title}"`, err);
        return {
          ok: false,
          title,
          skipped,
          guessedLoads,
          error: `couldn't update "${existing.title}" (${publicMessage(err)}). Delete it in Beyond+ and tap Start again`,
        };
      }
    } else {
      reply = await createSession(payload);
    }
    const replyText = JSON.stringify(reply ?? {}).slice(0, 300);
    console.info(`voltra session ${action} "${title}": ${replyText}`);
    // What was sent, for comparing with a session made in Beyond+ (no secrets in it).
    console.info(`voltra session payload: ${JSON.stringify(payload).slice(0, 3000)}`);

    // Read it back. The device API can answer a request it didn't act on with a
    // success status (a rejected payload looks like a normal reply), so the only
    // proof a session exists is finding it in the list.
    const after = await listSessions();
    const saved = after.sessions.some((s) => s.title === title);
    if (!saved) {
      console.error(
        `voltra session "${title}" not found after ${action}. ` +
          `Reply: ${replyText}. List had ${after.sessions.length} session(s) ` +
          `[${after.sessions
            .slice(0, 5)
            .map((s) => s.title)
            .join(" | ")}], shape ${after.shape}`
      );
      return {
        ok: false,
        title,
        error: `Beyond+ didn't save "${title}". It replied: ${replyText.slice(0, 160)}`,
        skipped,
        guessedLoads,
      };
    }

    return {
      ok: true,
      title,
      action,
      exercises: items.length,
      skipped,
      // Anything here means the brief omitted load_lb - fix the brief, not the device.
      guessedLoads,
    };
  } catch (err) {
    console.error("voltra session push failed", err);
    return { ok: false, error: publicMessage(err) };
  }
}
