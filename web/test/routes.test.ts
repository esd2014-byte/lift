/**
 * The API routes and the page's data, end to end, against a folder of synthetic
 * data (test/fixtures/data) instead of GitHub. Each test gets a fresh copy.
 *
 * No network: no Hevy or Beyond+ keys are set, and fetch throws if anything tries.
 *
 *   npx tsx --test test/routes.test.ts
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { issueSession } from "@/lib/auth";
import { todayISO } from "@/lib/date";
import { loadDay } from "@/lib/brief";
import { readFile as storeRead } from "@/lib/store";
import { POST as bodyweight } from "@/app/api/bodyweight/route";
import { POST as measurements } from "@/app/api/measurements/route";
import { POST as restDay } from "@/app/api/rest-day/route";
import { POST as injuries } from "@/app/api/injuries/route";
import { POST as dayNote } from "@/app/api/day-note/route";
import { POST as gym } from "@/app/api/gym/route";
import { POST as trips } from "@/app/api/trips/route";
import { POST as tolerance } from "@/app/api/tolerance/route";
import { POST as workout } from "@/app/api/workout/route";
import { POST as photo } from "@/app/api/photo/route";
import { POST as correction } from "@/app/api/correction/route";
import { GET as sessionLog } from "@/app/api/session-log/route";

// Nothing reads these at import time, only when a test calls in.
process.env.APP_SECRET = "test secret, not a real one";
delete process.env.HEVY_API_KEY;
delete process.env.VOLTRA_API_KEY;
delete process.env.DATA_REPO;
delete process.env.DATA_TOKEN;
globalThis.fetch = (async (url: unknown) => {
  throw new Error(`test tried to reach the network: ${String(url)}`);
}) as typeof fetch;

const FIXTURES = join(__dirname, "fixtures");
const today = todayISO();
let dir = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lift-data-"));
  cpSync(join(FIXTURES, "data"), dir, { recursive: true });
  mkdirSync(join(dir, "logs/briefs"), { recursive: true });
  const brief = readFileSync(join(FIXTURES, "brief-template.json"), "utf8").replaceAll("{{DATE}}", today);
  writeFileSync(join(dir, `logs/briefs/${today}.json`), brief);
  writeFileSync(join(dir, `logs/briefs/${today}.md`), readFileSync(join(FIXTURES, "brief-template.md"), "utf8"));
  process.env.DATA_DIR = dir;
  delete process.env.DATA_READONLY;
});

const file = (p: string) => readFileSync(join(dir, p), "utf8");

function req(body: unknown, { authed = true } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (authed) headers.cookie = `pt_session=${issueSession()}`;
  return new NextRequest("http://localhost/api/x", { method: "POST", headers, body: JSON.stringify(body) });
}

async function call(
  handler: (r: NextRequest, ctx: unknown) => Response | Promise<Response>,
  body: unknown,
  opts?: { authed?: boolean }
) {
  const res = await handler(req(body, opts), {});
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, id: res.headers.get("x-request-id") };
}

// ---- auth: every write route refuses a request without a session --------------------
test("every write route 404s without a session", async () => {
  for (const h of [
    bodyweight,
    measurements,
    restDay,
    injuries,
    dayNote,
    gym,
    trips,
    tolerance,
    workout,
    photo,
    correction,
  ]) {
    const r = await call(h, {}, { authed: false });
    assert.equal(r.status, 404);
  }
  assert.equal(file("logs/bodyweight.csv").includes(today), false, "nothing was written");
});

test("responses carry a request id for matching to the logs", async () => {
  const r = await call(bodyweight, { weight: 181 });
  assert.match(r.id ?? "", /^[0-9a-f]{8}$/);
});

// ---- bodyweight ---------------------------------------------------------------------
test("bodyweight: one row per day, a second entry replaces the first", async () => {
  assert.equal((await call(bodyweight, { weight: 181 })).status, 200);
  const r = await call(bodyweight, { weight: 182.4 });
  assert.equal(r.status, 200);
  const rows = file("logs/bodyweight.csv")
    .trim()
    .split("\n")
    .filter((l) => l.startsWith(`${today},`));
  assert.deepEqual(rows, [`${today},182.4`]);
  assert.equal(typeof r.json.rolling7, "number");
});

test("bodyweight: a skipped day is recorded as skip", async () => {
  await call(bodyweight, { skip: true });
  assert.ok(file("logs/bodyweight.csv").includes(`${today},skip`));
});

test("bodyweight: nonsense is refused and nothing is written", async () => {
  for (const weight of [5, 900, "181", null]) {
    assert.equal((await call(bodyweight, { weight })).status, 400);
  }
  assert.equal(file("logs/bodyweight.csv").includes(today), false);
});

// ---- measurements, rest days, injury notes -------------------------------------------
test("measurements: partial entries keep the columns aligned", async () => {
  assert.equal((await call(measurements, { waist: 33.5, shoulder: 48.5 })).status, 200);
  assert.ok(file("logs/measurements.csv").includes(`${today},33.5,,48.5,,`));
  assert.equal((await call(measurements, { waist: 33.5, arm_left: 15.25, arm_right: 15 })).status, 200);
  assert.ok(file("logs/measurements.csv").startsWith("date,waist_in,arm_in,shoulder_in,arm_left_in,arm_right_in\n"));
  assert.ok(file("logs/measurements.csv").includes(`${today},33.5,,,15.25,15`));
  assert.equal((await call(measurements, {})).status, 400);
  assert.equal((await call(measurements, { arm: 400 })).status, 400);
});

test("rest day: stored with the reason, one per day", async () => {
  await call(restDay, { reason: "travel" });
  await call(restDay, { reason: "kid was sick" });
  const log = JSON.parse(file("logs/rest-days.json"));
  assert.equal(log.length, 1);
  assert.equal(log[0].reason, "kid was sick");
  assert.equal((await call(restDay, { reason: "  " })).status, 400);
});

test("injuries: report, update, resolve and reopen one card", async () => {
  const r = await call(injuries, { action: "create", text: "Right elbow sore after curls. Sharp at the bottom." });
  assert.equal(r.status, 200);
  const id = (r.json.injury as { id: string }).id;
  assert.equal(id, `${today}-1`);
  await call(injuries, { action: "create", text: "Left knee clicks." });
  await call(injuries, { action: "update", id, text: "Better with hammer grip." });
  await call(injuries, { action: "resolve", id });
  let list = JSON.parse(file("logs/injuries.json"));
  assert.equal(list.length, 2);
  assert.equal(list[0].title, "Right elbow sore after curls");
  assert.equal(list[0].status, "resolved");
  assert.deepEqual(
    list[0].updates.map((u: { text: string }) => u.text),
    ["Right elbow sore after curls. Sharp at the bottom.", "Better with hammer grip.", "Marked resolved."]
  );
  assert.equal(list[1].id, `${today}-2`, "ids don't collide on the same day");
  await call(injuries, { action: "reopen", id });
  list = JSON.parse(file("logs/injuries.json"));
  assert.equal(list[0].status, "active");
  assert.equal(list[0].resolved_at, null);
});

test("injuries: bad requests are refused", async () => {
  assert.equal((await call(injuries, { action: "create", text: " " })).status, 400);
  assert.equal((await call(injuries, { action: "update", id: "nope", text: "x" })).status, 404);
  assert.equal((await call(injuries, { action: "resolve", id: "nope" })).status, 404);
  assert.equal((await call(injuries, { action: "delete", id: "x" })).status, 400);
  assert.equal((await call(injuries, { action: "create", text: "x".repeat(2001) })).status, 400);
});

test("corrections: a fix replaces the logged sets everywhere; bad input is refused", async () => {
  const before = await loadDay();
  const s = before.sessions.find((x) => x.exercises.length)!;
  const ex = s.exercises[0].name;
  const sets = [
    { lb: 20, reps: 10, warmup: true },
    { lb: 70, reps: 8 },
    { lb: 70, reps: 7 },
  ];
  const r = await call(correction, { date: s.date, source: "hevy", exercise: ex, sets });
  // The fixture's sessions are dated 2030, which hasn't happened yet.
  assert.equal(r.status, 400);

  // An exercise missing from today's log is added, and everything reads it.
  const add = { date: today, source: "hevy", exercise: "Push Up", sets: sets.slice(1) };
  assert.equal((await call(correction, add)).status, 200);
  const after = await loadDay();
  const added = after.sessions.find((x) => x.date === today)!.exercises.find((e) => e.name === "Push Up")!;
  assert.deepEqual([added.sets, added.top?.lb, added.set_list?.length], [2, 70, 2]);
  assert.equal(after.corrections.length, 1);

  const ok = { date: today, source: "voltra", exercise: "Voltra Deadlift", sets: [{ lb: 215, reps: 5 }] };
  assert.equal((await call(correction, ok)).status, 200);
  assert.equal((await call(correction, { ...ok, sets: [] })).status, 200, "no sets: it didn't happen");
  assert.equal(
    JSON.parse(file("logs/corrections.json")).filter((c: { exercise: string }) => c.exercise === "Voltra Deadlift")
      .length,
    1,
    "newest replaces"
  );
  assert.equal((await call(correction, { ...ok, date: "2026-02-30" })).status, 400, "not a real date");
  assert.equal((await call(correction, { ...ok, source: "strava" })).status, 400);
  assert.equal((await call(correction, { ...ok, exercise: "" })).status, 400);
  assert.equal((await call(correction, { ...ok, sets: [{ lb: 50 }] })).status, 400, "a set needs reps");
  assert.equal((await call(correction, { ...ok, sets: Array(21).fill({ reps: 5 }) })).status, 400);
});

// ---- session log ------------------------------------------------------------------------
async function look(query: string, authed = true) {
  const headers: Record<string, string> = authed ? { cookie: `pt_session=${issueSession()}` } : {};
  const res = await sessionLog(new NextRequest(`http://localhost/api/session-log${query}`, { headers }), {});
  return { status: res.status, json: JSON.parse((await res.text()).replace(/^Not found$/, "{}")) };
}

test("session log: any past session opens and can be fixed, without touching the recent window", async () => {
  // Three years back: in no recent window, and in a year file the page itself doesn't read.
  const D = "2023-03-04";
  const set_list = [
    { lb: 50, reps: 10 },
    { lb: 50, reps: 9 },
  ];
  const press = { name: "Bench Press (Dumbbell)", sets: 2, top: { lb: 50, reps: 10 }, set_list };
  const row = { name: "Dumbbell Row", sets: 2, top: { lb: 50, reps: 10 }, set_list };
  mkdirSync(join(dir, "logs/hevy/history"), { recursive: true });
  writeFileSync(
    join(dir, "logs/hevy/history/2023.json"),
    JSON.stringify({ sessions: [{ date: D, start: `${D}T12:00:00Z`, title: "Upper", exercises: [press, row] }] })
  );
  mkdirSync(join(dir, "history"));
  writeFileSync(
    join(dir, "history/old-app.csv"),
    [
      "date, block, exercise name, weight, unit, reps, rpe, rir, bodyweight, banded",
      // Late evening in California is the next day in UTC and New York; it was still Tuesday.
      "Tue Jan 04 2022 22:18:48 GMT-0800, strength, Bench, 135, lb, 5, 7.5, N/A,  N/A, N/A",
      "Tue Jan 04 2022 22:18:48 GMT-0800, strength, Bench, 60, kg, 5, N/A, N/A,  N/A, N/A",
      "Tue Jan 04 2022 22:18:48 GMT-0800, strength, Push Up, 0, lb, 12, N/A, N/A,  N/A, N/A",
      "Tue Jan 04 2022 22:18:48 GMT-0800, strength, Bench, 135, lb, , N/A, N/A,  N/A, N/A",
    ].join("\n")
  );

  const { dates } = (await look("")).json;
  assert.deepEqual(dates.slice(-2), [
    { date: D, day: "Upper" },
    { date: "2022-01-04", day: null, old: true },
  ]);

  const day = (await look(`?date=${D}`)).json.day;
  assert.deepEqual(
    day.exercises.map((e: { name: string; sets: unknown[] }) => [e.name, e.sets.length]),
    [
      ["Bench Press (Dumbbell)", 2],
      ["Dumbbell Row", 2],
    ]
  );

  const recent = (await loadDay()).sessions.length;
  const sets = [{ lb: 60, reps: 8 }];
  const fix = { date: D, source: "hevy", exercise: "Bench Press (Dumbbell)", sets };
  assert.equal((await call(correction, fix)).status, 200);
  const after = (await look(`?date=${D}`)).json.day;
  assert.deepEqual(after.exercises[0].sets, sets);
  assert.equal(after.exercises[0].corrected, true);
  assert.equal(after.exercises.length, 2, "the rest of the day is still there");
  assert.equal((await loadDay()).sessions.length, recent, "no made-up session among the recent ones");

  // Everything removed: the day opens empty, not as an error, so it can be put back.
  for (const exercise of [press.name, row.name])
    assert.equal((await call(correction, { ...fix, exercise, sets: [] })).status, 200);
  const emptied = await look(`?date=${D}`);
  assert.equal(emptied.status, 200);
  assert.deepEqual(emptied.json.day.exercises, []);
  assert.equal((await call(correction, fix)).status, 200);
  assert.equal((await look(`?date=${D}`)).json.day.exercises.length, 1);

  const old = (await look("?date=2022-01-04&old=1")).json.day;
  assert.deepEqual(
    old.exercises.map((e: { name: string; sets: unknown }) => [e.name, e.sets]),
    [
      [
        "Bench",
        [
          { lb: 135, reps: 5, rpe: 7.5 },
          { lb: 132, reps: 5 },
        ],
      ],
      ["Push Up", [{ lb: null, reps: 12 }]],
    ]
  );

  assert.equal((await look("?date=2023-03-05")).status, 404);
  assert.equal((await look("?date=2023-02-30")).status, 400);
  assert.equal((await look("?date=../../x")).status, 400);
  assert.equal((await look("", false)).status, 404, "nothing without a session");
});

test("day notes: appended; a trained note counts toward the streak", async () => {
  await call(dayNote, { text: "Beyond+ split one calibration workout into four sessions." });
  const r = await call(dayNote, { text: "Pushups at home, not logged.", when: "yesterday", trained: true });
  assert.equal(r.status, 200);
  const notes = JSON.parse(file("logs/day-notes.json"));
  assert.equal(notes.length, 2);
  assert.equal(notes[0].date < notes[1].date, true, "kept in date order");
  assert.equal(notes[0].trained, true);
  assert.equal(notes[1].trained, false);
  const day = await loadDay();
  assert.equal(day.dayNotes.length, 2);
  assert.equal((await call(dayNote, { text: "" })).status, 400);
  assert.equal((await call(dayNote, { text: "x", when: "last week" })).status, 400);
  const twoBack = new Date(Date.parse(`${today}T12:00:00Z`) - 2 * 86400000).toISOString().slice(0, 10);
  const r3 = await call(dayNote, { text: "one workout", date: twoBack, question: "One workout, or several?" });
  assert.equal(r3.status, 200);
  assert.equal((r3.json.note as { question: string }).question, "One workout, or several?");
  const threeBack = new Date(Date.parse(`${today}T12:00:00Z`) - 3 * 86400000).toISOString().slice(0, 10);
  assert.equal((await call(dayNote, { text: "x", date: threeBack })).status, 200, "any past day");
  const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
  assert.equal((await call(dayNote, { text: "x", date: tomorrow })).status, 400);
});

// ---- gym ---------------------------------------------------------------------------------
test("gym: deactivating an exercise drops it from app-built days; history untouched", async () => {
  const hevyBefore = file("logs/hevy/recent.json");
  assert.equal((await call(gym, { action: "exercise", id: "db_row", status: "inactive" })).status, 200);
  assert.match(file("library/exercises.yaml"), /id: db_row,[^\n]*\n[^\n]*tolerance: fine, status: inactive\}/);
  let day = await loadDay();
  assert.ok(!day.programDays.B.variants.full.rows.some((r) => r.name === "DB Row"));
  assert.equal(day.gym.exercises.find((c) => c.id === "db_row")!.status, "inactive");
  assert.equal(file("logs/hevy/recent.json"), hevyBefore, "history is never touched");

  assert.equal((await call(gym, { action: "exercise", id: "db_row", status: "active" })).status, 200);
  day = await loadDay();
  assert.ok(day.programDays.B.variants.full.rows.some((r) => r.name === "DB Row"));
  assert.equal((await call(gym, { action: "exercise", id: "no_such", status: "inactive" })).status, 404);
  assert.equal((await call(gym, { action: "exercise", id: "db_row", status: "gone" })).status, 400);
});

test("gym: equipment edits keep the file's comments, and bad ones are refused", async () => {
  assert.equal((await call(gym, { action: "list_add", list: "accessories", item: "step-up blocks" })).status, 200);
  assert.equal((await call(gym, { action: "kettlebells", sizes: [25, 35, 53] })).status, 200);
  const yaml = file("gym/equipment.yaml");
  assert.ok(yaml.includes("# A comment the editor must keep."));
  const day = await loadDay();
  assert.deepEqual(day.gym.equipment!.lists.accessories, ["ab roller", "jump rope", "step-up blocks"]);
  assert.deepEqual(day.gym.equipment!.kettlebells, [25, 35, 53]);
  assert.equal((await call(gym, { action: "nuobell", min: 90, max: 80, step: 5 })).status, 400);
  assert.equal((await call(gym, { action: "list_remove", list: "accessories", item: "anvil" })).status, 400);
  assert.equal((await call(gym, { action: "explode" })).status, 400);
});

// ---- trips --------------------------------------------------------------------------------
test("trips: a trip from today starts at today's coach pick; nobody asks about the gym", async () => {
  const to = new Date(Date.parse(`${today}T12:00:00Z`) + 3 * 86400000).toISOString().slice(0, 10);
  const r = await call(trips, {
    action: "create",
    from: today,
    to,
    place: "Denver",
  });
  assert.equal(r.status, 200);
  const trip = r.json.trip as { id: string; days: Array<{ date: string; day: string }> };
  // Today's brief is Day A; the rotation is A, B, C.
  assert.deepEqual(
    trip.days.map((d) => d.day),
    ["A", "B", "C", "A"]
  );
  const overlap = await call(trips, { action: "create", from: to, to });
  assert.equal(overlap.status, 409);

  assert.equal((await call(trips, { action: "set_day", id: trip.id, date: today, day: "rest" })).status, 200);
  assert.equal((await call(trips, { action: "set_day", id: trip.id, date: today, day: "Z" })).status, 400);
  const day = await loadDay();
  assert.equal(day.trips.length, 1);
  assert.ok(day.restDays.includes(today), "a planned rest day on a trip is rest");

  // Started today, so "back home" cancels it outright.
  assert.equal((await call(trips, { action: "end", id: trip.id })).status, 200);
  assert.deepEqual(JSON.parse(file("logs/trips.json")), []);
  assert.equal((await call(trips, { action: "end", id: "nope" })).status, 404);
});

// ---- tolerance ratings ----------------------------------------------------------------
test("tolerance: rewrites just the one value in the library", async () => {
  const before = file("library/exercises.yaml");
  const r = await call(tolerance, { updates: { dead_bug: "loved" } });
  assert.equal(r.status, 200);
  const after = file("library/exercises.yaml");
  assert.ok(
    after.includes("tolerance: loved}") &&
      !after.includes(
        "pattern: anti_extension,\n     muscles: {primary: [abs]}, progression: reps, tolerance: untested"
      )
  );
  assert.equal(after.split("\n").length, before.split("\n").length, "comments and layout survive");
  assert.equal((await call(tolerance, { updates: { dead_bug: "meh" } })).status, 400);
});

test("tolerance: rates Hevy exercises outside the library in their own file", async () => {
  assert.equal((await call(tolerance, { try: { "Face Pull": "loved" } })).status, 200);
  assert.deepEqual(JSON.parse(file("library/hevy-try.json")).ratings, { "Face Pull": "loved" });
  assert.equal((await call(tolerance, { try: { "Face Pull": "untested" } })).status, 200);
  assert.deepEqual(JSON.parse(file("library/hevy-try.json")).ratings, {});
  assert.equal((await call(tolerance, { try: { "Face Pull": "meh" } })).status, 400);
  assert.equal((await call(tolerance, { try: { "": "fine" } })).status, 400);
});

// ---- workout start / end ---------------------------------------------------------------
test("workout: start logs the variant; pushes report failure without breaking the start", async () => {
  const r = await call(workout, { action: "start", variant: "full", briefDate: today });
  assert.equal(r.status, 200);
  const log = JSON.parse(file("logs/workouts.json"));
  assert.equal(log.length, 1);
  assert.equal(log[0].variant, "full");
  assert.equal(JSON.parse(file("logs/variants.json"))[0].variant, "full");
  // No keys in tests: both pushes fail, and say so, but the start still counts.
  assert.equal((r.json.hevy as { ok: boolean }).ok, false);
  assert.equal((r.json.voltra as { ok: boolean }).ok, false);
});

test("workout: a day the coach planned light is logged as one; the program's own day isn't", async () => {
  const p = join(dir, `logs/briefs/${today}.json`);
  writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), deload: true, alternates: {} }));
  await call(workout, { action: "start", variant: "full", briefDate: today });
  assert.equal(JSON.parse(file("logs/workouts.json")).at(-1).deload, true);
  assert.equal((await call(workout, { action: "start", variant: "beast", briefDate: today })).status, 200);
  assert.equal("deload" in JSON.parse(file("logs/workouts.json")).at(-1), false, "Beast mode isn't light");
  await call(workout, { action: "start", variant: "full", day: "B" });
  assert.equal("deload" in JSON.parse(file("logs/workouts.json")).at(-1), false);
});

test("workout: end closes the running workout; ending again is a 409", async () => {
  await call(workout, { action: "start", variant: "minimum", briefDate: today });
  const r = await call(workout, { action: "end" });
  assert.equal(r.status, 200);
  assert.ok(JSON.parse(file("logs/workouts.json"))[0].ended_at);
  assert.equal((await call(workout, { action: "end" })).status, 409);
});

test("workout: an off-plan program day starts from the program, and the log says so", async () => {
  const r = await call(workout, { action: "start", variant: "full", day: "B" });
  assert.equal(r.status, 200);
  const log = JSON.parse(file("logs/workouts.json"));
  assert.equal(log[0].day, "Day B — Pull");
  assert.equal(log[0].off_plan, true);
  const chosen = JSON.parse(file("logs/variants.json"))[0];
  assert.equal(chosen.day, "Day B — Pull");
  assert.equal(chosen.off_plan, true);
  assert.equal((await call(workout, { action: "start", variant: "full", day: "Q" })).status, 404);
  await call(workout, { action: "end" });
  assert.equal((await call(workout, { action: "start", variant: "minimum", day: "C" })).status, 200);
});

test("workout: traveling keeps the intensity, puts everything in Hevy, and is logged", async () => {
  await call(workout, { action: "start", variant: "beast", briefDate: today });
  const home = JSON.parse(file("logs/workouts.json")).at(-1);
  assert.equal("travel" in home, false);
  assert.ok(home.planned.some((p: { source: string }) => p.source === "voltra"));

  const r = await call(workout, { action: "start", variant: "beast", briefDate: today, travel: true });
  assert.equal(r.status, 200);
  assert.equal((r.json.voltra as { action?: string }).action, "none", "nothing goes to the Voltra");
  const away = JSON.parse(file("logs/workouts.json")).at(-1);
  assert.equal(away.variant, "beast");
  assert.equal(away.travel, true);
  assert.equal(JSON.parse(file("logs/variants.json"))[0].travel, true);
  assert.ok(away.planned.every((p: { source: string }) => p.source === "hevy"));
  const sets = (w: { planned: Array<{ sets: number }> }) => w.planned.reduce((n, p) => n + p.sets, 0);
  assert.equal(sets(away), sets(home), "the same amount of work");

  // A page from before the switch.
  await call(workout, { action: "start", variant: "travel", briefDate: today });
  const old = JSON.parse(file("logs/workouts.json")).at(-1);
  assert.deepEqual([old.variant, old.travel], ["full", true]);
});

test("page data: the program's own swaps win, then the cable exercise already mapped", async () => {
  const day = await loadDay();
  assert.equal(day.travelSwaps["Cable Lat Pulldown"], "Pull Up");
  assert.equal(day.travelSwaps["Cable Pushdown"], "Triceps Rope Pushdown");
  assert.equal(day.travelSwaps["DB Bench Press"], undefined);
});

/** Dec 25 2026: the coach wrote the other days' workouts and left today's out. */
function dropTodaysWorkout(day: string) {
  const p = join(dir, `logs/briefs/${today}.json`);
  const b = JSON.parse(readFileSync(p, "utf8"));
  const alternates = { B: { day_name: "Pull", day_type: "real", headline: "Coach's Pull", variants: b.variants } };
  delete b.variants;
  writeFileSync(p, JSON.stringify({ ...b, day, day_type: "short", alternates }));
}

test("a brief with no workout for today: the page builds the day from the program", async () => {
  dropTodaysWorkout("C");
  const day = await loadDay();
  assert.equal(day.briefData?.day, "C");
  assert.equal(day.briefData?.source, "program");
  assert.equal(day.stale, false);
  assert.ok(day.briefData!.variants.full.rows.length > 0);
  assert.match(day.briefData!.headline ?? "", /left today's workout out/);
  assert.equal(day.programDays.B.source, "coach", "the coach's other days survive");
});

test("a brief with no workout for today: Start works and isn't off-plan", async () => {
  dropTodaysWorkout("A");
  const r = await call(workout, { action: "start", variant: "full", briefDate: today });
  assert.equal(r.status, 200);
  const log = JSON.parse(file("logs/workouts.json"));
  assert.equal(log[0].day, "Day A — Push");
  assert.equal(log[0].off_plan, undefined);
});

test("a brief with no workout and no such program day is still refused", async () => {
  dropTodaysWorkout("Q");
  assert.equal((await loadDay()).briefData, null);
  assert.equal((await call(workout, { action: "start", variant: "full", briefDate: today })).status, 422);
});

test("workout: bad requests are refused", async () => {
  assert.equal((await call(workout, { action: "start", variant: "turbo" })).status, 400);
  assert.equal((await call(workout, { action: "start", variant: "full", briefDate: "2031-12-31" })).status, 404);
  assert.equal((await call(workout, { action: "dance" })).status, 400);
});

// ---- photos -----------------------------------------------------------------------------
test("photo: stored under today's date; non-images refused", async () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
  const r = await call(photo, { dataUrl: `data:image/png;base64,${png}` });
  assert.equal(r.status, 200);
  assert.ok(existsSync(join(dir, String(r.json.path))));
  assert.equal((await call(photo, { dataUrl: "data:text/html;base64,PGgxPg==" })).status, 400);
});

// ---- read-only demo -------------------------------------------------------------------
test("read-only data: writes are refused with a plain message", async () => {
  process.env.DATA_READONLY = "1";
  const r = await call(bodyweight, { weight: 181 });
  assert.equal(r.status, 500);
  assert.match(String(r.json.error), /read-only demo/);
  assert.equal(file("logs/bodyweight.csv").includes(today), false);
});

// ---- the page's data ---------------------------------------------------------------------
test("page data: today's brief, with Voltra loads guessed as calibration", async () => {
  const day = await loadDay();
  assert.equal(day.briefDate, today);
  assert.equal(day.stale, false);
  const rows = day.briefData!.variants.full.rows;
  const press = rows.find((r) => r.name === "Cable Single-Arm Press")!;
  const pushdown = rows.find((r) => r.name === "Cable Pushdown")!;
  // No history for the press: DB bench 60 x 10 carried to 15 reps + 2 in reserve is
  // 51 lb; 80% of that is 40.8, rounded down to 40.
  assert.equal(press.calibration?.source, "related");
  assert.equal(press.load_lb, 40);
  // Pushdown: Voltra 01-01 (35 lb) is older than Hevy 01-05 (40 x 12), so Hevy wins.
  assert.equal(pushdown.calibration?.source, "history");
  assert.match(pushdown.calibration!.basis, /Triceps Rope Pushdown/);
  // Rows with a load, and non-Voltra rows, are left alone.
  assert.equal(rows.find((r) => r.name === "DB Bench Press")!.calibration, undefined);
  assert.equal(rows.find((r) => r.name === "Dead Bug")!.calibration, undefined);
});

test("page data: every program day, with loads from history", async () => {
  const day = await loadDay();
  assert.deepEqual(Object.keys(day.programDays), ["A", "B", "C"]);
  assert.equal(day.programDays.B.source, "program", "no alternate in the brief: built by rule");
  const pull = day.programDays.B.variants.full;
  assert.equal(pull.hevy_routine, "Day B — Pull");
  assert.deepEqual(
    pull.rows.map((r) => [r.superset, r.name, r.reps]),
    [
      ["A", "Cable Lat Pulldown", "4 × 8-12"],
      ["A", "DB Row", "4 × 8-12"],
      [null, "Dead Bug", "3 × 10"],
    ]
  );
  // DB Row: a free-weight row gets a number from its own history only (55 x 10).
  const row = pull.rows.find((r) => r.name === "DB Row")!;
  assert.equal(row.calibration?.source, "history");
  assert.equal(typeof row.load_lb, "number");
  // Pulldown: a Voltra row, guessed the usual way from its device history.
  assert.equal(pull.rows[0].calibration?.source, "history");
  // Dead Bug: no history, bodyweight - no invented number.
  assert.equal(pull.rows[2].load_lb, undefined);
  // Rule-built variants: Beast adds a set to anchors and the short day's opener; Quick
  // keeps blocks from the top until there are two lifts; no Traveling, which is a switch.
  const push = day.programDays.A.variants;
  // No Shorter: Quick is only one set under the pick, so there's nothing between them.
  assert.deepEqual(Object.keys(push), ["full", "beast", "minimum", "harder"]);
  assert.equal(push.beast.rows[0].reps, "5 × 6-10");
  assert.match(push.beast.rows.at(-1)!.note ?? "", /finisher from Day C/);
  assert.deepEqual(
    push.minimum.rows.slice(0, 2).map((r) => [r.name, r.reps]),
    [
      ["DB Bench Press", "3 × 6-10"],
      ["Cable Single-Arm Press", "3 × 10-15"],
    ]
  );
  assert.ok(push.minimum.rows.length >= 2, "Quick is at least two lifts");
  assert.equal(day.programDays.C.variants.beast.rows.length, 1, "a short day has no finisher of its own");
  assert.equal(day.program?.meta.block, "reintroduction");
  assert.equal(day.goals?.primary?.statement, "Add a little muscle and stay lean.");
});

test("page data: the coach's alternate for a full day wins over the rule-built one", async () => {
  const brief = JSON.parse(file(`logs/briefs/${today}.json`));
  brief.alternates = {
    B: {
      day_name: "Pull",
      day_type: "real",
      headline: "Pull, written by the coach",
      variants: {
        full: { label: "", meta: "", duration: "45 min", rows: [{ name: "DB Row", reps: "4 × 8-12", load_lb: 55 }] },
        beast: { label: "", meta: "", duration: "60 min", rows: [{ name: "DB Row", reps: "5 × 8-12", load_lb: 55 }] },
      },
    },
    Q: { day_name: "Junk", variants: {} },
  };
  writeFileSync(join(dir, `logs/briefs/${today}.json`), JSON.stringify(brief));
  const day = await loadDay();
  const b = day.programDays.B;
  assert.equal(b.source, "coach");
  assert.equal(b.headline, "Pull, written by the coach");
  assert.deepEqual(Object.keys(b.variants), ["full", "beast", "shorter", "harder"]);
  assert.equal(b.variants.beast.hevy_routine, "Day B — Pull");
  assert.equal(b.variants.full.rows[0].load_lb, 55, "the coach's load stands");
  assert.equal(day.programDays.C.source, "program");

  const r = await call(workout, { action: "start", variant: "beast", day: "B", briefDate: today });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(file("logs/workouts.json"))[0].day, "Day B — Pull");
  assert.equal((await call(workout, { action: "start", variant: "minimum", day: "B" })).status, 400);
});

test("page data: bodyweight, measurements and history come through", async () => {
  const day = await loadDay();
  assert.equal(day.sessions.length, 3);
  assert.equal(day.voltraSessions.length, 2);
  assert.equal(day.dayNames.A, "Push");
  assert.equal(day.measurements.lastDate, "2030-01-01");
  assert.equal(day.bodyweight.logged, null, "nothing logged today yet");
});

test("page data: no brief within a week falls back to prose-less, not a crash", async () => {
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "lift-empty-"));
  const day = await loadDay();
  assert.equal(day.briefDate, null);
  assert.equal(day.briefData, null);
  assert.deepEqual(day.sessions, []);
});

test("the folder store refuses paths that climb out of DATA_DIR", async () => {
  await assert.rejects(storeRead("../../etc/passwd"), /escapes DATA_DIR/);
});
