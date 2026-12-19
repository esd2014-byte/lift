/**
 * Build a demo data folder: the synthetic data repo from test/fixtures/data, plus
 * six weeks of made-up training history and a brief for today, all dated relative
 * to today so the app looks lived-in whenever it runs. Nothing here is real data.
 *
 *   node scripts/demo-data.mjs [out-dir]     (default: .demo-data)
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(process.argv[2] ?? join(web, ".demo-data"));
const fixtures = join(web, "test/fixtures");
const zone = process.env.APP_TIMEZONE || "America/New_York";

const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: zone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const daysAgo = (n) => {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

rmSync(out, { recursive: true, force: true });
cpSync(join(fixtures, "data"), out, { recursive: true });
mkdirSync(join(out, "logs/briefs"), { recursive: true });

// ---- history: ~4 sessions a week for six weeks, with slow, believable progress ----
// A fixed pattern (no randomness) so screenshots are reproducible.
const hevy = [];
const voltra = [];
const workouts = [];
let id = 5000;
for (let n = 42; n >= 1; n--) {
  const dow = new Date(`${daysAgo(n)}T12:00:00Z`).getUTCDay();
  if (![1, 2, 4, 6].includes(dow)) continue; // Mon, Tue, Thu, Sat
  if (n === 23 || n === 24) continue; // a travel gap, as real logs have
  const date = daysAgo(n);
  const week = Math.floor((42 - n) / 7);
  const push = dow === 1 || dow === 4;
  const exercises = push
    ? [
        {
          name: "Bench Press (Dumbbell)",
          sets: 4,
          top: { lb: 50 + 5 * Math.floor(week / 2), reps: 8 + (week % 2) * 2, rpe: 8, seconds: null },
        },
        {
          name: "Triceps Rope Pushdown",
          sets: 3,
          top: { lb: 35 + 5 * Math.floor(week / 3), reps: 12, rpe: null, seconds: null },
        },
      ]
    : [
        {
          name: "Pull Up (Weighted)",
          sets: 3,
          top: { lb: 10 + 5 * Math.floor(week / 2), reps: 6, rpe: 8, seconds: null },
        },
        {
          name: "Dumbbell Row",
          sets: 3,
          top: { lb: 50 + 5 * Math.floor(week / 2), reps: 10, rpe: null, seconds: null },
        },
      ];
  hevy.push({
    date,
    start: `${date}T18:00:00+00:00`,
    minutes: 45 + (n % 3) * 5,
    title: push ? "Day A — Push" : "Day B — Pull",
    exercises,
  });
  const lift = push ? ["Voltra Belt Squat", 3334, 90 + 5 * week] : ["Voltra Deadlift Harness", 3335, 120 + 5 * week];
  voltra.push({
    date,
    start: `${date}T18:40:00`,
    id: id++,
    actions: [lift[0]],
    action_ids: [lift[1]],
    unnamed: false,
    sets: 4,
    reps: 32,
    duration_sec: 240,
    avg_force_lb: lift[2] - 0.4,
    max_force_lb: lift[2] + 1.5,
    avg_power_w: 350,
    max_power_w: 800,
    avg_velocity_mm_s: 650,
    volume_lb: lift[2] * 32,
  });
  workouts.push({
    date,
    variant: n % 5 === 0 ? "minimum" : "full",
    day: push ? "Day A — Push" : "Day B — Pull",
    started_at: `${date}T18:00:00.000Z`,
    ended_at: `${date}T18:50:00.000Z`,
    minutes: 50,
  });
}
// The last two weeks keep every set, as the real sync does: a ramp-up, then the work.
const ramp = (lb) => [
  { lb: Math.max(5, Math.round(lb / 15) * 5), reps: 10, warmup: true },
  { lb: Math.round((lb * 2) / 15) * 5, reps: 3, warmup: true },
];
for (const s of hevy.slice(-4))
  for (const e of s.exercises)
    e.set_list = [
      ...(e === s.exercises[0] ? ramp(e.top.lb) : []),
      ...Array.from({ length: e.sets }, (_, i) => ({ lb: e.top.lb, reps: e.top.reps - (i > 1 ? 1 : 0) })),
    ];
for (const v of voltra.slice(-4)) {
  const lb = Math.round(v.max_force_lb / 5) * 5;
  v.set_list = [{ lb: 45, reps: 10, warmup: true }, ...Array.from({ length: v.sets }, () => ({ lb, reps: 8 }))];
}
hevy.reverse();
voltra.reverse();
const synced = `${daysAgo(0)}T10:00:00.000Z`;
const digest = (sessions, extra) =>
  JSON.stringify(
    {
      synced_at: synced,
      local_date: today,
      workout_count: sessions.length,
      last_session: sessions[0]?.date ?? null,
      ...extra,
      sessions,
    },
    null,
    2
  ) + "\n";
writeFileSync(join(out, "logs/hevy/recent.json"), digest(hevy, {}));
writeFileSync(join(out, "logs/voltra/recent.json"), digest(voltra, { unnamed_count: 0 }));
// The permanent archive, one file per source per year, as the sync keeps it.
// Two made-up isometric tests: the plan's first Monday and the start of block 2, where
// the curl was skipped - so the demo shows a test still due.
{
  const dow0 = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const tests = [
    [dow0 + 35, [300, 310, 305], [150, 152, 149], [58, 60, 59]],
    [dow0 + 7, [318, 322, 320], [154, 156, 151], null],
  ];
  for (const [ago, dl, row, curl] of tests)
    for (const [i, [name, peaks]] of [
      ["Deadlift", dl],
      ["Seated Cable Row", row],
      ["Cable Bicep Curl", curl],
    ].entries())
      if (peaks)
        voltra.push({
          date: daysAgo(ago),
          start: `${daysAgo(ago)}T1${i}:00:00.000Z`,
          actions: [name],
          unnamed: false,
          sets: 3,
          reps: 0,
          avg_force_lb: null,
          max_force_lb: Math.max(...peaks),
          isometric: true,
          iso_peaks_lb: peaks,
        });
}
for (const [source, sessions] of [
  ["hevy", hevy],
  ["voltra", voltra],
]) {
  mkdirSync(join(out, `logs/${source}/history`), { recursive: true });
  for (const year of new Set(sessions.map((s) => s.date.slice(0, 4))))
    writeFileSync(
      join(out, `logs/${source}/history/${year}.json`),
      JSON.stringify({ sessions: sessions.filter((s) => s.date.startsWith(year)) }, null, 1) + "\n"
    );
}
// A slice of Hevy's catalogue, and one rating, for the Gym tab's "Try from Hevy".
writeFileSync(
  join(out, "logs/hevy/catalog.json"),
  JSON.stringify(
    {
      updated: today,
      templates: [
        { title: "Dumbbell Row", equipment: "dumbbell", muscle: "upper_back" },
        { title: "Arnold Press (Dumbbell)", equipment: "dumbbell", muscle: "shoulders" },
        { title: "Kettlebell Turkish Get Up", equipment: "kettlebell", muscle: "full_body" },
        { title: "Single Leg Romanian Deadlift (Dumbbell)", equipment: "dumbbell", muscle: "hamstrings" },
        { title: "Face Pull", equipment: "cable", muscle: "shoulders" },
        { title: "Copenhagen Plank", equipment: "none", muscle: "abductors" },
      ],
    },
    null,
    1
  ) + "\n"
);
writeFileSync(
  join(out, "library/hevy-try.json"),
  JSON.stringify({ updated: today, ratings: { "Face Pull": "loved" } }, null, 2) + "\n"
);
writeFileSync(join(out, "logs/workouts.json"), JSON.stringify(workouts, null, 2) + "\n");
writeFileSync(
  join(out, "logs/rest-days.json"),
  JSON.stringify([{ date: daysAgo(23), reason: "travel", logged_at: `${daysAgo(23)}T12:00:00.000Z` }], null, 2) + "\n"
);

// Bodyweight: a gentle lean gain, most days logged.
const bw = ["date,weight_lb"];
for (let n = 30; n >= 1; n--)
  if (n % 4 !== 0) bw.push(`${daysAgo(n)},${(178 + (30 - n) * 0.05 + ((n * 7) % 5) * 0.1).toFixed(1)}`);
writeFileSync(join(out, "logs/bodyweight.csv"), bw.join("\n") + "\n");
{
  // A Sunday tape every week of the demo plan: arms creeping up, waist mostly holding.
  const dow0 = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const rows = [];
  for (let k = 5; k >= 0; k--) {
    const ago = dow0 + 1 + k * 7 - 7; // that week's Sunday
    if (ago < 0) continue;
    rows.push(
      `${daysAgo(ago)},${(33.2 + (5 - k) * 0.08).toFixed(2)},,48.5,${(15.1 + (5 - k) * 0.05).toFixed(2)},${(14.9 + (5 - k) * 0.05).toFixed(2)}`
    );
  }
  writeFileSync(
    join(out, "logs/measurements.csv"),
    `date,waist_in,arm_in,shoulder_in,arm_left_in,arm_right_in\n${rows.join("\n")}\n`
  );
}

// The program started four weeks ago; one injury on the mend, one long gone.
const programPath = join(out, "program/current.yaml");
writeFileSync(
  programPath,
  readFileSync(programPath, "utf8")
    .replace(/starts: \S+/, `starts: ${daysAgo(10)}`)
    .replace(/next: \S+/, `next: ${daysAgo(-18)}`)
);
// A made-up 26-week plan that began five Mondays ago, so the strip has history.
const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
const planStart = daysAgo(dow + 35);
writeFileSync(
  join(out, "program/plan.yaml"),
  `meta:
  starts: ${planStart}
  ends: ${daysAgo(dow + 35 - 26 * 7 + 1)}
  sessions_per_week: 6
goal: Demo goal. Add 8 lb, then cut.
phases:
  - {id: gain, name: Lean gain, weeks: 20, bodyweight_lb_per_week: 0.4, strength_pct_per_week: 0.75}
  - {id: cut, name: Cut, weeks: 6, bodyweight_lb_per_week: -0.75, strength_pct_per_week: 0}
blocks:
  - {name: Build 1, phase: gain, weeks: 4, deload_week: 4, focus: "Base volume"}
  - {name: Build 2, phase: gain, weeks: 4, deload_week: 4, focus: "More arms and shoulders"}
  - {name: Build 3, phase: gain, weeks: 4, deload_week: 4, focus: "Push the anchors"}
  - {name: Build 4, phase: gain, weeks: 4, deload_week: 4, focus: "Peak volume"}
  - {name: Build 5, phase: gain, weeks: 4, deload_week: 4, focus: "Consolidate"}
  - {name: Cut 1, phase: cut, weeks: 4, focus: "Heavy loads, less volume"}
  - {name: Finish, phase: cut, weeks: 2, focus: "Hold strength"}
review:
  sessions: {pass: 6, watch: 5}
  bodyweight: {min_weigh_ins: 4, band_lb_per_week: {gain: [0.25, 0.65], cut: [-1.0, -0.5]}}
  tape: {waist_in_per_lb_gained: 0.1, noise_in: 0.25, arm_gain_in: 0.5}
  isometric: {gain_pct_per_block: 3, cut_max_drop_pct: 3}
  rules:
    - {id: eat_more, when: rate under band 2 weeks, then: Eat about 200 kcal a day more.}
    - {id: eat_less, when: rate over band 2 weeks, then: Eat about 200 kcal a day less.}
    - {id: waist, when: waist over limit, then: "Eat about 200 kcal a day less, even if the weight is on track."}
    - {id: weigh_in, when: under 4 weigh-ins, then: Weigh in every morning this week.}
    - {id: tape, when: no tape, then: Tape tomorrow morning.}
    - {id: iso_program, when: test under target, then: Change that lift's rep range next block.}
    - {id: iso_attendance, when: test under target, then: "That's the missed sessions, not the program."}
`
);
const at = (n) => `${daysAgo(n)}T13:00:00.000Z`;
writeFileSync(
  join(out, "logs/injuries.json"),
  JSON.stringify(
    [
      {
        id: `${daysAgo(40)}-1`,
        title: "Left knee ache on deep squats",
        started: daysAgo(40),
        status: "resolved",
        resolved_at: at(26),
        updates: [
          { at: at(40), text: "Left knee ache on deep squats. Fine walking." },
          { at: at(26), text: "Marked resolved." },
        ],
      },
      {
        id: `${daysAgo(9)}-1`,
        title: "Right elbow sore after curls",
        started: daysAgo(9),
        status: "active",
        updates: [
          { at: at(9), text: "Right elbow sore after curls. Sharp at the bottom of the rep." },
          { at: at(3), text: "Better. Hammer grip doesn't bother it." },
        ],
      },
    ],
    null,
    2
  ) + "\n"
);
writeFileSync(
  join(out, "logs/day-notes.json"),
  JSON.stringify(
    [
      {
        date: daysAgo(1),
        text: "Did 3 sets of pushups at home. Not logged anywhere.",
        trained: true,
        logged_at: `${daysAgo(1)}T23:00:00.000Z`,
      },
    ],
    null,
    2
  ) + "\n"
);

// One exercise taken out of rotation in the Gym tab, so Excluded isn't empty.
const libPath = join(out, "library/exercises.yaml");
writeFileSync(
  libPath,
  readFileSync(libPath, "utf8").replace(/(id: dead_bug,[\s\S]*?tolerance: untested)\}/, "$1, status: inactive}")
);

// A work trip in progress: today through four days out, a hotel with dumbbells.
const tripDays = ["A", "B", "C", "A", "B"];
writeFileSync(
  join(out, "logs/trips.json"),
  JSON.stringify(
    [
      {
        id: `${daysAgo(0)}-1`,
        from: daysAgo(0),
        to: daysAgo(-4),
        place: "Denver",
        gym: { type: "db_only", db_max_lb: 50, kettlebells: false },
        days: tripDays.map((day, i) => ({ date: daysAgo(-i), day: i === 2 ? "rest" : day })),
        created_at: `${daysAgo(1)}T20:00:00.000Z`,
      },
    ],
    null,
    2
  ) + "\n"
);

// Today's brief, from the template.
for (const ext of ["json", "md"]) {
  const text = readFileSync(join(fixtures, `brief-template.${ext}`), "utf8").replaceAll("{{DATE}}", today);
  writeFileSync(join(out, `logs/briefs/${today}.${ext}`), text);
}

console.log(`demo data for ${today} in ${out}`);
