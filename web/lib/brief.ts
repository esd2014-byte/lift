import { readMany } from "./store";
import { todayISO } from "./date";
import { rollingAverage } from "./bodyweight";
import { parseDayNames } from "./program";
import { resolveBrief } from "./dayBrief";
import { parseLog, type WorkoutEntry } from "./workouts";
import { fillLoads, guessInputs, GUESS_PATHS } from "./loadGuess";
import { voltraMaxLb } from "./voltraLimits";
import { applyCorrections, parseCorrections, type Correction } from "./corrections";
import type { BriefData } from "./types";
import type { DigestSession, VoltraSession } from "./metrics";
import { parseProgram, programBriefs, type Program } from "./programDay";
import { parseInjuries, type Injury } from "./injuries";
import { parseDayNotes, type DayNote } from "./dayNotes";
import { parseGoals, type Goals } from "./goals";
import { parsePlan, type PlanFile } from "./plan";
import type { Tape } from "./review";
import { parseTestLifts, type TestLift } from "./strengthTest";
import { ANCHORS } from "./metrics";
import { exerciseCards, tryItems, missingStations, readEquipment, type Equipment, type ExerciseCard } from "./gym";
import { combine, e1rmSeries, historyPath } from "./history";
import { CATALOG_PATH, TRY_PATH, type TryItem } from "./tryList";
import { travelSwaps } from "./travelSwaps";
import { atHome, type Swaps } from "./travel";
import { plannedFor, type Planned } from "./planned";
import { loggedDates } from "./recent";
import { parseTrips, tripRestDays, type Trip } from "./trips";

/**
 * Everything the home page needs, read from the repo.
 *
 * The morning routine writes two files per day: a .md of coaching prose and a
 * .json of structured session data. The JSON is what the variant buttons and the
 * program table run on. Older briefs are markdown-only, so structured data is
 * always optional and the page degrades to prose when it's missing.
 */

export type DayState = {
  today: string;
  briefDate: string | null;
  briefMarkdown: string | null;
  briefData: BriefData | null;
  stale: boolean;
  generatedAt: string | null;
  sessions: DigestSession[];
  hevySyncedAt: string | null;
  voltraSessions: VoltraSession[];
  voltraSyncedAt: string | null;
  voltraUnnamed: number;
  bodyweight: {
    logged: number | null;
    skipped: boolean;
    rolling7: number | null;
    days: number;
    /** The most recent weight before today, for a hint that can't be mistaken for today's entry. */
    last: { date: string; weight: number } | null;
    /** The first weight logged once the program started, the baseline for the goal. */
    atStart: { date: string; weight: number } | null;
  };
  measurements: { lastDate: string | null; daysSince: number | null };
  photos: { lastDate: string | null; daysSince: number | null };
  restDays: string[];
  /** { A: "Push", B: "Pull", ... } - used to name the Hevy routine a variant points at. */
  dayNames: Record<string, string>;
  workouts: WorkoutEntry[];
  /** Every program day, built from the program with loads from history: the off-plan choices. */
  programDays: Record<string, BriefData>;
  program: Program | null;
  goals: Goals | null;
  /** The 26-week plan (program/plan.yaml), parsed; the page measures it against what happened. */
  plan: PlanFile | null;
  /** Every tape measurement, for the Sunday review. */
  tape: Tape[];
  /** The isometric test's lifts, in the order they're done (program/testing.yaml). */
  testLifts: TestLift[];
  /** Every weigh-in, for the plan's bodyweight baseline. */
  weighIns: Array<{ date: string; lb: number }>;
  /** Each anchor's estimated 1RM per training day, from all history. */
  anchorSeries: Array<Array<{ date: string; e1rm: number }>>;
  injuries: Injury[];
  dayNotes: DayNote[];
  gym: { equipment: Equipment | null; exercises: ExerciseCard[]; tryList: TryItem[] };
  trips: Trip[];
  /** Traveling: the Hevy lift that stands in for each Voltra one. */
  travelSwaps: Swaps;
  /** What each of the last few logged days asked for, by date (lib/planned.ts). */
  planned: Record<string, Planned[] | null>;
  /** The athlete's fixes to the logs, already applied to `sessions` and `voltraSessions`. */
  corrections: Correction[];
  /** The Voltra's single-cable ceiling: above it the doubler is on and the device set to half. */
  voltraMaxLb: number;
  /** Every session there is (archive plus recent), with hand fixes applied. */
  history: { hevy: DigestSession[]; voltra: VoltraSession[] };
};

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
}

function parseJson<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** How far back to look for a brief. Older than this and it's no use as today's plan. */
const BRIEF_LOOKBACK_DAYS = 7;

function daysBefore(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/** The oldest day a digest covers: its first session, or two weeks back if that's earlier. */
const windowStart = (sessions: Array<{ date: string }> | undefined, today: string) =>
  (sessions ?? []).reduce((m, s) => (s.date < m ? s.date : m), daysBefore(today, 14));

export async function loadDay(): Promise<DayState> {
  const today = todayISO();

  // Everything the page needs in ONE request. The brief is found by asking for the
  // last week's files by name rather than listing logs/briefs, which grows by a
  // file a day and would eventually pass the listing API's cap.
  const briefDates = Array.from({ length: BRIEF_LOOKBACK_DAYS }, (_, i) => daysBefore(today, i));
  const briefPaths = briefDates.flatMap((d) => [`logs/briefs/${d}.md`, `logs/briefs/${d}.json`]);
  // The archive, for strength over time: this year and last.
  const years = [today.slice(0, 4), String(Number(today.slice(0, 4)) - 1)];
  const historyPaths = years.flatMap((y) => [historyPath("hevy", y), historyPath("voltra", y)]);
  const { files, dirs } = await readMany(
    [
      ...briefPaths,
      "logs/hevy/recent.json",
      "logs/voltra/recent.json",
      "logs/bodyweight.csv",
      "logs/measurements.csv",
      "logs/rest-days.json",
      "program/current.yaml",
      "program/plan.yaml",
      "program/testing.yaml",
      "logs/workouts.json",
      "logs/injuries.json",
      "logs/day-notes.json",
      "logs/corrections.json",
      "athlete/profile.yaml",
      "program/travel.yaml",
      "logs/trips.json",
      CATALOG_PATH,
      TRY_PATH,
      ...historyPaths,
      ...GUESS_PATHS,
    ],
    ["logs/photos"]
  );

  const hevy = parseJson<{ synced_at: string; sessions: DigestSession[] }>(files["logs/hevy/recent.json"]);
  const voltra = parseJson<{ synced_at: string; unnamed_count: number; sessions: VoltraSession[] }>(
    files["logs/voltra/recent.json"]
  );
  // What the athlete fixed by hand wins over what the apps recorded, everywhere.
  const corrections = parseCorrections(files["logs/corrections.json"] ?? null);
  // The recent window gets only the fixes inside it: one for an older day has no session to
  // land on here, and would come back as a workout with just that exercise in it.
  const oldest = {
    hevy: windowStart(hevy?.sessions, today),
    voltra: windowStart(voltra?.sessions, today),
  };
  const fixed = applyCorrections(
    hevy?.sessions ?? [],
    voltra?.sessions ?? [],
    corrections.filter((c) => c.date >= oldest[c.source])
  );
  // Archive plus the recent window, with the same hand fixes applied.
  const archived = <S>(source: "hevy" | "voltra") =>
    years.flatMap((y) => parseJson<{ sessions?: S[] }>(files[historyPath(source, y)])?.sessions ?? []);
  const everything = applyCorrections(
    combine("hevy", archived<DigestSession & { start?: string }>("hevy"), hevy?.sessions ?? []),
    combine("voltra", archived<VoltraSession & { id?: number }>("voltra"), voltra?.sessions ?? []),
    corrections
  );
  const bwCsv = files["logs/bodyweight.csv"];
  const measCsv = files["logs/measurements.csv"];
  const restLog = parseJson<Array<{ date: string; reason: string }>>(files["logs/rest-days.json"]);
  const programRaw = files["program/current.yaml"];
  const workoutsRaw = files["logs/workouts.json"];
  const photoFiles = dirs["logs/photos"];

  const dayNames = parseDayNames(programRaw);

  const briefDate = briefDates.find((d) => files[`logs/briefs/${d}.md`]) ?? null;
  const briefMarkdown = briefDate ? files[`logs/briefs/${briefDate}.md`] : null;
  // Model-written: checked and bounded before anything renders or pushes it.
  const checked = briefDate ? resolveBrief(parseJson<unknown>(files[`logs/briefs/${briefDate}.json`]), files) : null;
  // Voltra rows without a load get a calibration guess from lift history.
  const guesses = guessInputs(files);
  const equipment = readEquipment(files["gym/equipment.yaml"] ?? null);
  const trips = parseTrips(files["logs/trips.json"] ?? null);
  const briefData = checked?.brief
    ? fillLoads(checked.brief, guesses, { anyRow: checked.brief.source === "program" })
    : null;
  // Every program day as a full set of variants: the coach's for the full days he
  // wrote out, rule-built for the rest. Rule-built days get loads from history.
  const programDays = Object.fromEntries(
    Object.entries(
      programBriefs(programRaw, files["library/exercises.yaml"] ?? null, today, {
        brief: briefData,
        unavailable: missingStations(equipment),
      })
    ).map(([id, b]) => [id, fillLoads(b, guesses, { anyRow: b.source === "program" })])
  );
  if (checked?.problems.length) console.warn(`brief ${briefDate}: ${checked.problems.join("; ")}`);

  // The last few sessions are judged against what they asked for. Start records that;
  // for a day it didn't, read that day's brief, which can be older than the week above.
  const workouts = parseLog(workoutsRaw);
  // Progress and home weights leave out what was lifted on hotel equipment.
  const home = { ...everything, hevy: atHome(everything.hevy, workouts) };
  const shown = loggedDates(fixed.hevy, fixed.voltra, workouts, today);
  const missing = shown.filter(
    (d) =>
      !(`logs/briefs/${d}.json` in files) &&
      !(workouts.some((w) => w.date === d) && workouts.every((w) => w.date !== d || w.planned))
  );
  const older = missing.length
    ? (
        await readMany(
          missing.map((d) => `logs/briefs/${d}.json`),
          []
        )
      ).files
    : {};
  const planned = Object.fromEntries(
    shown.map((d) => [
      d,
      plannedFor(
        {
          workouts: workouts.filter((w) => w.date === d),
          hevyTitles: fixed.hevy.filter((s) => s.date === d).map((s) => s.title),
        },
        files[`logs/briefs/${d}.json`] ?? older[`logs/briefs/${d}.json`],
        guesses
      ),
    ])
  );

  // Bodyweight: one row per day; a skipped day is recorded as "skip" so the app
  // can tell "not asked yet" from "asked and declined".
  let logged: number | null = null;
  let skipped = false;
  let rolling7: number | null = null;
  let days = 0;
  let last: { date: string; weight: number } | null = null;
  let atStart: { date: string; weight: number } | null = null;
  const program = parseProgram(programRaw);
  const programStart = program?.meta.starts ? String(program.meta.starts).slice(0, 10) : null;
  if (bwCsv) {
    const rows = bwCsv.trimEnd().split("\n").slice(1).filter(Boolean);
    const mine = rows.find((r) => r.startsWith(`${today},`));
    if (mine) {
      const v = mine.split(",")[1];
      if (v === "skip") skipped = true;
      else logged = Number(v);
    }
    for (const row of [...rows].reverse()) {
      const [date, v] = row.split(",");
      if (date < today && Number(v) > 0) {
        last = { date, weight: Number(v) };
        break;
      }
    }
    if (programStart) {
      for (const row of rows) {
        const [date, v] = row.split(",");
        if (date >= programStart && Number(v) > 0) {
          atStart = { date, weight: Number(v) };
          break;
        }
      }
    }
    const r = rollingAverage(rows, today);
    rolling7 = r.avg;
    days = r.n;
  }

  const lastMeas = measCsv
    ? (measCsv.trimEnd().split("\n").slice(1).filter(Boolean).at(-1)?.split(",")[0] ?? null)
    : null;
  const lastPhoto = photoFiles.length
    ? (photoFiles
        .map((f) => f.slice(0, 10))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort()
        .at(-1) ?? null)
    : null;

  return {
    today,
    briefDate,
    briefMarkdown,
    briefData,
    stale: briefDate !== today,
    generatedAt: briefData?.generated_at ?? null,
    sessions: fixed.hevy,
    hevySyncedAt: hevy?.synced_at ?? null,
    voltraSessions: fixed.voltra,
    voltraSyncedAt: voltra?.synced_at ?? null,
    voltraUnnamed: voltra?.unnamed_count ?? 0,
    bodyweight: { logged, skipped, rolling7, days, last, atStart },
    measurements: { lastDate: lastMeas, daysSince: lastMeas ? daysBetween(lastMeas, today) : null },
    photos: { lastDate: lastPhoto, daysSince: lastPhoto ? daysBetween(lastPhoto, today) : null },
    // A planned rest day on a trip is rest too, not a miss.
    restDays: [...(restLog ?? []).map((r) => r.date), ...tripRestDays(trips, today)],
    dayNames,
    workouts,
    programDays,
    program,
    goals: parseGoals(files["athlete/profile.yaml"] ?? null),
    plan: parsePlan(files["program/plan.yaml"]),
    tape: parseTape(measCsv),
    testLifts: parseTestLifts(files["program/testing.yaml"], files["scripts/voltra_mapping.yaml"]),
    weighIns: (bwCsv ?? "")
      .trimEnd()
      .split("\n")
      .slice(1)
      .map((r) => r.split(","))
      .filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? "") && Number(v) > 0)
      .map(([d, v]) => ({ date: d, lb: Number(v) })),
    anchorSeries: ANCHORS.map((a) => anchorSeries(home, a)),
    injuries: parseInjuries(files["logs/injuries.json"] ?? null),
    dayNotes: parseDayNotes(files["logs/day-notes.json"] ?? null),
    corrections,
    history: everything,
    gym: {
      equipment,
      exercises: exerciseCards(files, home),
      tryList: tryItems(files, everything.hevy),
    },
    voltraMaxLb: voltraMaxLb(files["gym/equipment.yaml"]),
    trips,
    travelSwaps: travelSwaps(files, [briefData, ...Object.values(programDays)]),
    planned,
  };
}

/** One anchor's estimated 1RM by day, matched the way the strength index matches it. */
function anchorSeries(
  all: { hevy: DigestSession[]; voltra: VoltraSession[] },
  a: (typeof ANCHORS)[number]
): Array<{ date: string; e1rm: number }> {
  if (a.source === "hevy") {
    const title = all.hevy.flatMap((s) => s.exercises ?? []).find((e) => a.match.test(e.name ?? ""))?.name;
    return e1rmSeries(all.hevy, [], title, undefined);
  }
  const s = all.voltra.find((v) => !v.unnamed && v.actions?.length === 1 && a.match.test(v.actions[0]));
  return e1rmSeries([], all.voltra, undefined, s?.action_ids?.[0]);
}

/**
 * logs/measurements.csv, read by its header so old files (one arm column) and new ones
 * (left and right) both work; any field may be blank. `arm` is the average of left and
 * right when either was taped, else the old single number.
 */
export function parseTape(csv: string | null | undefined): Tape[] {
  const num = (v: string | undefined) => (v && Number(v) > 0 ? Number(v) : undefined);
  const [head, ...rows] = (csv ?? "").trimEnd().split("\n");
  const col = (head ?? "").split(",");
  const at = (r: string[], name: string) => num(r[col.indexOf(name)]);
  return rows
    .map((r) => r.split(","))
    .filter(([d]) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? ""))
    .map((r) => {
      const left = at(r, "arm_left_in");
      const right = at(r, "arm_right_in");
      const both = [left, right].filter((x): x is number => x != null);
      return {
        date: r[0],
        waist: at(r, "waist_in"),
        arm: both.length ? Math.round((both.reduce((a, b) => a + b, 0) / both.length) * 100) / 100 : at(r, "arm_in"),
        armLeft: left,
        armRight: right,
        shoulder: at(r, "shoulder_in"),
      };
    });
}
