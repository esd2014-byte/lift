"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { BriefData, Row, Variant } from "@/lib/types";
import type { WorkoutEntry } from "@/lib/workouts";
import { didntSave, postJson } from "@/lib/postJson";
import { dayTitle, hevyTitle, isVoltraRow, variantName, voltraTitle, workoutDay } from "@/lib/session";
import { programDayTitle } from "@/lib/programDay";
import { cableSetting, shortStation, voltraMount } from "@/lib/stations";
import { warmupsFor } from "@/lib/warmups";
import { SESSION_MAX_LB } from "@/lib/voltraLimits";
import { STEPS } from "@/lib/variantSteps";
import { travelBrief, wasTraveling, type Swaps } from "@/lib/travel";

/** One tap for the usual reasons; the text box is for anything else. */
const REST_REASONS = ["Travel", "Sick", "Sore", "No time", "Family"];

const ORDER = ["full", "beast", "minimum", "shorter", "harder"] as const;

type Push = { ok: boolean; title?: string; action?: string; error?: string; skipped?: string[]; note?: string };
type Sync = { source: string; ok: boolean; error?: string };

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

const weekday = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

export default function Today({
  data: brief,
  programDays,
  activeInjuries,
  trip,
  swaps,
  dayNames,
  today,
  stale,
  workouts,
  voltraUnnamedRecent,
  hevyLeftOpen,
  voltraMaxLb,
}: {
  data: BriefData;
  /** Every program day, built from the program: the choices beyond the coach's pick. */
  programDays: Record<string, BriefData>;
  /** Titles of injuries still active, named when the coach's adjustments are skipped. */
  activeInjuries: string[];
  /** The trip today falls in: Traveling starts switched on. */
  trip?: { to: string; place?: string; planned: string | null } | null;
  /** The Hevy lift that stands in for each Voltra one while traveling. */
  swaps: Swaps;
  dayNames: Record<string, string>;
  today: string;
  stale: boolean;
  workouts: WorkoutEntry[];
  /** Unnamed ("Free Exercises") Voltra sessions in the last two weeks. */
  voltraUnnamedRecent: number;
  /** Date of a recent Hevy workout that ran far too long (left open), if any. */
  hevyLeftOpen: string | null;
  /** The Voltra's single-cable ceiling: above it, the doubler. */
  voltraMaxLb: number;
}) {
  const router = useRouter();
  const running = workouts.filter((w) => !w.ended_at && !w.closed_unended).at(-1) ?? null;
  const runningToday = running && running.date === today ? running : null;

  // The coach's pick is the default. Any other program day can be chosen instead;
  // it's built from the program as written, without the coach's adjustments.
  const [pickedDay, setPickedDay] = useState<string | null>(
    runningToday?.off_plan
      ? (Object.keys(programDays).find((id) => runningToday.day === programDays[id].variants.full.hevy_routine) ?? null)
      : null
  );
  const home: BriefData = (pickedDay && programDays[pickedDay]) || brief;
  const offPlan = home !== brief;
  // Traveling is a switch on top of the day and the slider: it changes neither.
  const [travel, setTravel] = useState(runningToday ? wasTraveling(runningToday) : Boolean(trip));
  const data = travel ? travelBrief(home, swaps) : home;
  // A day the coach wrote out (the full days) vs one built by rule from the program.
  // Usually another day he picked; today's own when the coach left its workout out.
  const ruleBuilt = data.source === "program";
  const keys = ORDER.filter((k) => data.variants?.[k]);
  /** The intensity slider: Quick to Beast mode, the coach's pick in the middle. */
  const steps = STEPS.filter((k) => data.variants?.[k]);
  const otherDays = Object.keys(programDays).filter((id) => id !== brief.day);
  /** The brief variant that already trains a program day, e.g. Beast mode promoting to Day A. */
  const coachVersionOf = (id: string) =>
    ORDER.find(
      (k) =>
        brief.variants?.[k] &&
        dayTitle(brief, brief.variants[k], dayNames) === programDayTitle({ id, name: dayNames[id] ?? id })
    );

  const unfinished = running && running.date !== today ? running : null;
  const doneToday = workouts.filter((w) => w.date === today && (w.ended_at || w.closed_unended));

  // Tapping a variant PREVIEWS it. Nothing is recorded until Start: a tap is
  // browsing, and the coach used to read every tap as a decision.
  const [active, setActive] = useState<string>(
    (runningToday?.variant === "travel" ? "full" : runningToday?.variant) ?? keys[0] ?? "full"
  );
  const [restOpen, setRestOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [rest, setRest] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [restError, setRestError] = useState<string | null>(null);

  const [startedAt, setStartedAt] = useState<string | null>(runningToday?.started_at ?? null);
  const [phase, setPhase] = useState<"idle" | "starting" | "running" | "confirm-end" | "ending" | "ended">(
    runningToday ? "running" : "idle"
  );
  const [now, setNow] = useState(() => Date.now());
  const [pushes, setPushes] = useState<{ hevy?: Push; voltra?: Push } | null>(null);
  const [ended, setEnded] = useState<{ minutes: number | null; syncs: Sync[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (phase !== "running" && phase !== "confirm-end") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);

  // Ending takes a second tap: one stray tap with a sweaty thumb shouldn't close
  // the workout.
  useEffect(() => {
    if (phase !== "confirm-end") return;
    const t = setTimeout(() => setPhase("running"), 4000);
    return () => clearTimeout(t);
  }, [phase]);

  const v: Variant | undefined = data.variants?.[active];
  const stepIndex = (steps as readonly string[]).indexOf(active);
  /** The slider's words. The middle step is the coach's, unless another day was picked. */
  const stepName = (k: string) =>
    k === "full" ? (offPlan || ruleBuilt ? "As planned" : "Coach's pick") : variantName(k);
  const day = dayTitle(data, v, dayNames);
  // The card shows the brief's own name for the day ("Push + Day F finisher") unless
  // the variant trains a different day; the apps get the program's routine name.
  const calibrating = (v?.rows ?? []).filter((r) => r.calibration).length;
  const voltraRows = (v?.rows ?? []).filter(isVoltraRow).length;
  const hevyRows = (v?.rows ?? []).length - voltraRows;
  const hevyName = hevyTitle(day, active, v, travel);
  const voltraName = voltraRows ? voltraTitle(data.date, day) : null;
  const isRunning = phase === "running" || phase === "confirm-end" || phase === "ending";

  async function post(body: Record<string, unknown>) {
    const res = await fetch("/api/workout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
    return json;
  }

  const reasonOf = (err: unknown) => String(err).replace(/^Error: /, "");

  async function startWorkout() {
    setError(null);
    setPhase("starting");
    try {
      const json = await post({
        action: "start",
        variant: active,
        briefDate: brief.date,
        ...(offPlan ? { day: pickedDay } : {}),
        ...(travel ? { travel: true } : {}),
      });
      setStartedAt(json.entry.started_at);
      setPushes({ hevy: json.hevy, voltra: json.voltra });
      setNow(Date.now());
      setPhase("running");
    } catch (err) {
      setError(`Couldn't start: ${reasonOf(err)}`);
      setPhase("idle");
    }
  }

  async function endWorkout() {
    if (phase === "running") return setPhase("confirm-end");
    setError(null);
    setPhase("ending");
    try {
      const json = await post({ action: "end" });
      setEnded({ minutes: json.entry?.minutes ?? null, syncs: json.syncs ?? [] });
      setPhase("ended");
      // Re-render the server parts (week strip, streak) with the fresh sync.
      router.refresh();
    } catch (err) {
      setError(`Couldn't end: ${reasonOf(err)}`);
      setPhase("running");
    }
  }

  async function closeUnfinished() {
    setError(null);
    try {
      await post({ action: "close" });
      router.refresh();
    } catch (err) {
      setError(`Couldn't close it: ${reasonOf(err)}`);
    }
  }

  function pick(k: string) {
    setActive(k);
    setRestOpen(false);
  }

  function pickDay(id: string | null, variant = "full") {
    setPickedDay(id);
    setActive(id ? "full" : variant);
    setRestOpen(false);
  }

  async function saveRest() {
    const text = reason.trim();
    if (!text) return setRestError("Pick a reason or write one.");
    setRestError(null);
    setRest("saving");
    try {
      await postJson("/api/rest-day", { reason: text });
      setRest("done");
    } catch (err) {
      setRestError(didntSave(err));
      setRest("error");
    }
  }

  const pushLine = (p: Push | undefined, app: string) => {
    if (!p || p.action === "none") return null;
    if (!p.ok)
      return (
        <span className="bad-text">
          {app} not updated: {p.error}.{" "}
        </span>
      );
    const extra = [p.skipped?.length ? `left out: ${p.skipped.join(", ")}` : "", p.note ?? ""]
      .filter(Boolean)
      .join("; ");
    const verb = p.action === "kept" ? "already there" : p.action;
    return (
      <span>
        {app}: &ldquo;{p.title}&rdquo; {verb}
        {extra ? ` (${extra})` : ""}.{" "}
      </span>
    );
  };

  return (
    <section>
      <div className="head">
        <h2>Today&apos;s pumps</h2>
        <span className="meta">{v?.duration ?? ""}</span>
      </div>

      {trip && (
        <div className="callout info" style={{ marginBottom: 12 }}>
          <b>
            Away{trip.place ? ` in ${trip.place}` : ""} until {weekday(trip.to)}
          </b>{" "}
          · {trip.planned === "rest" ? "Today is a planned rest day." : trip.planned ? `Planned: ${trip.planned}.` : ""}{" "}
          <a className="tap" href="#gym">
            Trip plan
          </a>
        </div>
      )}

      {unfinished && (
        <div className="callout warn" style={{ marginBottom: 12 }}>
          <b>You started a workout {weekday(unfinished.date)} and never ended it.</b>
          <div style={{ marginTop: 6, fontSize: ".84rem" }}>
            It still counts as a training day. Close it to start today&apos;s; no duration is recorded for it.
          </div>
          <button className="btn quiet" style={{ marginTop: 10 }} onClick={closeUnfinished}>
            Close it
          </button>
        </div>
      )}

      <div className="card">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
          {!offPlan && ruleBuilt ? (
            <span className="pill due">From your program</span>
          ) : !offPlan ? (
            <span className="pill ok">Coach&apos;s pick</span>
          ) : ruleBuilt ? (
            <span className="pill due">Your pick</span>
          ) : (
            <span className="pill accent">Your pick</span>
          )}
          {data.day_type === "short" && <span className="pill accent">Short day</span>}
          {stale && !offPlan && <span className="pill due">{weekday(data.date)}&apos;s plan</span>}
        </div>
        <p className="session-title">{day}</p>
        <p className="variant-line">
          <b>
            {restOpen ? variantName("rest") : stepName(active)}
            {!restOpen && travel && " · Traveling"}
          </b>
          {!restOpen && v?.duration && <> · {v.duration}</>}
        </p>
        {offPlan ? (
          <p className="sub">{active === "full" && data.headline && !ruleBuilt ? data.headline : v?.meta}</p>
        ) : stale ? (
          <p className="sub">
            Today&apos;s brief isn&apos;t written yet, so this is {weekday(data.date)}&apos;s plan. Still a good
            session.
          </p>
        ) : active === keys[0] ? (
          data.headline && <p className="sub">{data.headline}</p>
        ) : (
          v?.meta && <p className="sub">{v.meta}</p>
        )}
      </div>

      {!isRunning && phase !== "ended" && otherDays.length > 0 && (
        <details className="adjust">
          <summary>
            <span>Workout day</span>
            <span className="current">{offPlan ? `Day ${pickedDay}` : "Coach's pick"}</span>
            <span className="change">Change</span>
          </summary>
          <div className="variants" style={{ marginTop: 9 }}>
            <button className="variant" data-v="coach" aria-pressed={!offPlan} onClick={() => pickDay(null)}>
              <span className="vname">Coach&apos;s pick</span>
              <span className="vmeta">{workoutDay(brief, dayNames)}</span>
            </button>
            {otherDays.map((id) => {
              const d = programDays[id];
              return (
                <button key={id} className="variant" aria-pressed={pickedDay === id} onClick={() => pickDay(id)}>
                  <span className="vname">
                    Day {id} — {d.day_name}
                  </span>
                  <span className="vmeta">
                    {d.day_type === "short" ? "short" : "full"}
                    {d.variants.full?.duration && <> · {d.variants.full.duration}</>}
                  </span>
                </button>
              );
            })}
          </div>
          {offPlan && pickedDay && coachVersionOf(pickedDay) && (
            <div className="callout accent" style={{ marginTop: 11 }}>
              <b>
                {variantName(coachVersionOf(pickedDay)!)} already trains Day {pickedDay}
              </b>
              , with the coach&apos;s loads and injury adjustments.
              <button
                className="btn quiet block"
                style={{ marginTop: 10 }}
                onClick={() => pickDay(null, coachVersionOf(pickedDay)!)}
              >
                Use {variantName(coachVersionOf(pickedDay)!)} instead
              </button>
            </div>
          )}
        </details>
      )}

      {/* Start sits right under the day: pick the day, start. The slider and the
          other options follow, for when the coach's pick isn't today's. */}
      {!restOpen && v && (
        <div style={{ marginTop: 14 }}>
          {/* ---- start / end ---- */}
          {phase === "ended" ? (
            <div className="callout accent" role="status">
              <b>
                Workout logged
                {ended?.minutes != null ? (
                  <>
                    : <span className="num">{ended.minutes}</span> min
                  </>
                ) : (
                  " (it ran too long to trust the time)"
                )}{" "}
                🔥
              </b>
              <div style={{ marginTop: 6, fontSize: ".84rem" }}>
                {(ended?.syncs ?? []).map((s) => (
                  <div key={s.source}>
                    {s.source === "hevy" ? "Hevy" : "Voltra"}:{" "}
                    {s.ok ? "synced ✓" : `sync failed (${s.error}). The early-morning sync will retry.`}
                  </div>
                ))}
              </div>
            </div>
          ) : isRunning ? (
            <>
              <div className="timer">
                <span className="eyebrow" style={{ margin: 0 }}>
                  Elapsed
                </span>
                <span className="num timer-value">{startedAt ? clock(now - Date.parse(startedAt)) : "0:00"}</span>
              </div>
              <button
                className={`btn block big ${phase === "confirm-end" ? "danger" : "endbtn"}`}
                onClick={endWorkout}
                disabled={phase === "ending"}
              >
                {phase === "ending"
                  ? "Logging and syncing…"
                  : phase === "confirm-end"
                    ? "Tap again to end"
                    : "End workout"}
              </button>
              {phase === "confirm-end" && (
                <p className="hint">Finish the workout in Hevy too. Hevy only syncs finished workouts.</p>
              )}
            </>
          ) : (
            <button
              className="btn block big startbtn"
              onClick={startWorkout}
              disabled={phase === "starting" || Boolean(unfinished)}
            >
              <span>
                {phase === "starting"
                  ? "Setting up Hevy and the Voltra…"
                  : doneToday.length
                    ? "Start another workout"
                    : "Start workout"}
              </span>
              {phase !== "starting" && (
                <span className="btnsub">
                  {stepName(active)}
                  {travel && " · Traveling"}
                  {v.meta ? ` · ${v.meta}` : v.duration ? ` · ${v.duration}` : ""}
                </span>
              )}
            </button>
          )}
          {error && (
            <p className="note" role="alert">
              {error}
            </p>
          )}
        </div>
      )}

      {!isRunning && phase !== "ended" && (
        <div className="intensity-wrap">
          {steps.length > 1 && (
            <div className="intensity">
              <label htmlFor="intensity" className="eyebrow" style={{ margin: 0 }}>
                Intensity
              </label>
              <input
                id="intensity"
                type="range"
                min={0}
                max={steps.length - 1}
                step={1}
                value={stepIndex < 0 ? Math.max(0, steps.indexOf("full")) : stepIndex}
                className={stepIndex < 0 || restOpen ? "off" : ""}
                aria-valuetext={stepIndex < 0 ? variantName(active) : stepName(steps[stepIndex])}
                onChange={(e) => pick(steps[Number(e.target.value)])}
              />
              <div className="ticks">
                {steps.map((k, i) => (
                  <button
                    key={k}
                    type="button"
                    className="tick"
                    style={{ left: `${(i / (steps.length - 1)) * 100}%` }}
                    aria-pressed={!restOpen && stepIndex === i}
                    onClick={() => pick(k)}
                  >
                    {stepName(k)}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="variants" style={{ marginTop: 12 }}>
            <button
              className="variant"
              data-v="travel"
              aria-pressed={!restOpen && travel}
              onClick={() => {
                setTravel(restOpen || !travel);
                setRestOpen(false);
              }}
            >
              <span className="vname">Traveling</span>
              <span className="vmeta">
                {travel ? "on: no Voltra, everything in Hevy" : "swap the Voltra lifts for Hevy ones"}
              </span>
            </button>
            <button className="variant" data-v="rest" aria-pressed={restOpen} onClick={() => setRestOpen(true)}>
              <span className="vname">{variantName("rest")}</span>
              <span className="vmeta">can&apos;t train today: tell me why</span>
            </button>
          </div>
          {restOpen && rest !== "done" && (
            <div style={{ marginTop: 11 }}>
              <div className="callout warn">
                <b>This marks today as a planned rest day, not a miss.</b> Tell me what&apos;s in the way and
                tomorrow&apos;s brief adjusts around it.
              </div>
              <label htmlFor="reason" className="eyebrow" style={{ margin: "12px 0 7px", display: "block" }}>
                What&apos;s in the way?
              </label>
              <div className="chips" role="group" aria-label="Common reasons">
                {REST_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className="chip"
                    aria-pressed={reason.trim() === r}
                    onClick={() => setReason(r)}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <textarea
                className="reason"
                style={{ marginTop: 9 }}
                id="reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Traveling all week, offsite, fully programmed dawn to dark. Back Sunday night."
              />
              <button className="btn block" onClick={saveRest} disabled={rest === "saving"} style={{ marginTop: 11 }}>
                {rest === "saving" ? "Saving…" : "Log it"}
              </button>
              {restError && (
                <p className="note" role="alert">
                  {restError}
                </p>
              )}
            </div>
          )}

          {restOpen && rest === "done" && (
            <div className="callout accent" style={{ marginTop: 11 }}>
              <b>Logged as a rest day.</b>
              <div style={{ marginTop: 6 }}>&ldquo;{reason.trim()}&rdquo;</div>
              <div style={{ marginTop: 10, fontSize: ".84rem" }}>
                Today stops counting as a miss, the streak holds, and tomorrow&apos;s brief opens from what you said
                rather than from a silent gap.
              </div>
              <button className="btn quiet" style={{ marginTop: 10 }} onClick={() => setRest("idle")}>
                Change the reason
              </button>
            </div>
          )}
        </div>
      )}

      {!restOpen && v && (
        <div style={{ marginTop: 16 }}>
          {/* ---- the session ---- */}
          {travel && (
            <div className="callout accent" style={{ marginTop: 14 }}>
              <b>Traveling: everything is in Hevy.</b> Missing the equipment for something? Replace it in Hevy and do
              what you can. It won&apos;t count against you.
            </div>
          )}
          {ruleBuilt && activeInjuries.length > 0 && (
            <div className="callout warn" style={{ marginTop: 14 }}>
              No injury adjustments on this day. Go by feel: {activeInjuries.join("; ")}.
            </div>
          )}
          {v.note && (
            <div className={`callout ${v.note.kind}`} style={{ marginTop: 14 }}>
              {v.note.text}
            </div>
          )}
          {calibrating > 0 && (
            <div className="callout warn" style={{ marginTop: 10 }}>
              <b>Calibration day for {calibrating === 1 ? "one lift" : `${calibrating} lifts`}.</b>{" "}
              {ruleBuilt ? "The program has no weights" : "The brief didn't set them"}, so Lift guessed from your
              history. Each is marked below: treat set 1 as a feeler, adjust, and log what you finish on.
            </div>
          )}
          {/* One card row per exercise: at 360px a four-column table squeezed the names
              and notes into a strip. A superset is its own boxed group, so two supersets in
              a row read as two, not one long rail. */}
          <section className="warmup" aria-label="Warm-up">
            <h3>Warm-up</h3>
            <ol>
              {warmupsFor(v).map((w, i) => (
                <li key={i}>
                  <span className="wname">{w.name}</span>
                  {w.dose && <span className="wdose num">{w.dose}</span>}
                </li>
              ))}
            </ol>
          </section>
          <details className="rpehelp">
            <summary>How rep ranges work</summary>
            Use the weight shown and stop each set at the RPE (RPE 8 = about 2 reps left). Past the top of the range
            before that: heavier next time. RPE 8 before the bottom: too heavy.
          </details>
          <ol className="exlist">
            {withMounts(groups(v.rows)).map(({ g, mount }, gi) => (
              <MountAndGroup key={gi} g={g} mount={mount} maxLb={voltraMaxLb} />
            ))}
          </ol>

          {/* ---- where to log it ---- */}
          <p className="handoff" style={{ marginTop: 16 }}>
            {hevyRows > 0 && voltraRows > 0 ? (
              <>
                <b>{hevyRows}</b> in Hevy, <b>{voltraRows}</b> on the Voltra.
              </>
            ) : voltraRows > 0 ? (
              <>Everything today is on the Voltra.</>
            ) : (
              <>Everything today is logged in Hevy.</>
            )}
          </p>
          <div className="launch" style={{ marginTop: 10 }}>
            {hevyRows > 0 ? (
              <a className="launchbtn" href="hevy://" target="_blank" rel="noreferrer">
                <span className="lname">Hevy</span>
                <span className="lmeta">{hevyName}</span>
              </a>
            ) : (
              <div className="launchbtn off">
                <span className="lname">Hevy</span>
                <span className="lmeta">nothing to log there today</span>
              </div>
            )}
            {voltraName ? (
              <a className="launchbtn" href="beyondpower://" target="_blank" rel="noreferrer">
                <span className="lname">Voltra</span>
                <span className="lmeta">{voltraName}</span>
              </a>
            ) : (
              <div className="launchbtn off">
                <span className="lname">Voltra</span>
                <span className="lmeta">not needed today</span>
              </div>
            )}
          </div>
          <p className="hint">
            {phase === "ended" ? null : isRunning ? (
              pushes ? (
                <>
                  {pushLine(pushes.hevy, "Hevy")}
                  {pushLine(pushes.voltra, "Beyond+")}
                </>
              ) : (
                <>Look for these names in each app.</>
              )
            ) : null}
          </p>
          {hevyLeftOpen && (
            <p className="hint warn-text">
              Your Hevy workout on {weekday(hevyLeftOpen)} ran for hours, so it was probably left open. Finish workouts
              in Hevy when you&apos;re done, or they don&apos;t sync.
            </p>
          )}
          {voltraUnnamedRecent > 0 && (
            <p className="hint warn-text">
              {voltraUnnamedRecent} recent Voltra session{voltraUnnamedRecent === 1 ? " was" : "s were"} logged as
              &ldquo;Free Exercises&rdquo;: {voltraUnnamedRecent === 1 ? "it counts" : "they count"} as a training day,
              but not toward strength. Start from the named session instead of free mode.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** Consecutive rows sharing a superset letter, kept together; standalone rows alone. */
function groups(rows: Row[]): Array<{ superset: string | null; rows: Row[] }> {
  const out: Array<{ superset: string | null; rows: Row[] }> = [];
  for (const r of rows) {
    const last = out.at(-1);
    if (r.superset && last?.superset === r.superset) last.rows.push(r);
    else out.push({ superset: r.superset ?? null, rows: [r] });
  }
  return out;
}

/**
 * Where the Voltra has to be, said once: before its first exercise and wherever it
 * moves. Rows themselves just say "Voltra".
 */
function withMounts(gs: Array<{ superset: string | null; rows: Row[] }>) {
  let at: string | null = null;
  return gs.map((g) => {
    const m = g.rows.map((r) => (isVoltraRow(r) ? voltraMount(r.station) : null)).find(Boolean) ?? null;
    const mount = m && m !== at ? (at ? `Move the Voltra to the ${m}` : `Voltra on the ${m}`) : null;
    if (m) at = m;
    return { g, mount };
  });
}

function MountAndGroup({
  g,
  mount,
  maxLb,
}: {
  g: { superset: string | null; rows: Row[] };
  mount: string | null;
  maxLb: number;
}) {
  return (
    <>
      {mount && <li className="mountline">{mount}</li>}
      {g.superset ? (
        <li className="ssgroup" aria-label={`Superset ${g.superset}`}>
          <ol>
            {g.rows.map((r, i) => (
              <ExRow key={i} r={r} maxLb={maxLb} />
            ))}
          </ol>
        </li>
      ) : (
        <ExRow r={g.rows[0]} maxLb={maxLb} />
      )}
    </>
  );
}

/** "4 × 6-10" is a range: the RPE is where to stop. "3 × 8" or "30-45 sec" just reads as is. */
const isRepRange = (reps: string) => /\d\s*[-–]\s*\d+\s*$/.test(reps.trim());

/** The app works out the doubler itself; a note about it is noise. */
const keepNote = (note: string | undefined) => (note && !/doubler/i.test(note) ? note : null);

function ExRow({ r, maxLb }: { r: Row; maxLb: number }) {
  const voltra = isVoltraRow(r);
  const station = voltra ? null : shortStation(r.station);
  const load = typeof r.load_lb === "number" ? r.load_lb : null;
  const cable = voltra && load != null ? cableSetting(load, maxLb) : null;
  const note = keepNote(r.note);
  return (
    <li className="ex">
      <div className="exhead">
        {r.superset && (
          <span className="ss" aria-hidden="true">
            {r.superset}
          </span>
        )}
        <span className="exname">{r.name}</span>
      </div>
      <div className="station">
        <span className={`where ${voltra ? "where-voltra" : "where-hevy"}`}>{voltra ? "Voltra" : "Hevy"}</span>
        {station && <> · {station}</>}
      </div>
      <p className="exnums num">
        {load != null && (
          <>
            <b>{load} lb</b>
            {cable?.doubled ? (
              <span className="cable"> · Voltra at {cable.deviceLb}, doubled</span>
            ) : cable && cable.deviceLb > SESSION_MAX_LB ? (
              <span className="cable">
                {" "}
                · session loads {SESSION_MAX_LB}, dial up to {cable.deviceLb}
              </span>
            ) : null}
            {r.calibration && <span className="guess">calibrating</span>}
            <span className="sep"> · </span>
          </>
        )}
        <b>{isRepRange(r.reps) && !/sec|min/i.test(r.reps) ? `${r.reps} reps` : r.reps}</b>
        {r.rpe != null && r.rpe !== "" && (
          <>
            <span className="sep"> · </span>
            {isRepRange(r.reps) ? "stop at " : ""}RPE <b>{r.rpe}</b>
          </>
        )}
      </p>
      {note && <p className="exnote">{note}</p>}
      {r.calibration && (
        <div className="calib">
          {r.load_lb} lb is a starting guess ({r.calibration.basis}). After set 1, go up 5–10 lb if it felt easier than
          RPE {r.calibration.rpe}, down if harder.
        </div>
      )}
    </li>
  );
}
