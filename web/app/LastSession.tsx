"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { didntSave, postJson } from "@/lib/postJson";
import type { DayDetail, DayExercise, Question } from "@/lib/recent";
import type { DayNote } from "@/lib/dayNotes";
import type { LoggedSet } from "@/lib/metrics";
import DayNotes from "./DayNotes";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
};
const weekdayShort = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });

/** "135 × 10", "45 s", "8 reps" */
function setText(s: LoggedSet) {
  if (s.seconds && !s.reps) return `${s.seconds} s`;
  if (s.lb) return `${s.lb} × ${s.reps ?? "?"}`;
  return `${s.reps ?? "?"} reps`;
}

/**
 * The last session, every exercise and every set, from Hevy and the Voltra together,
 * with a way to fix what the logs got wrong. Then the athlete's own account of the
 * day, for the coach.
 */
export default function LastSession({
  days,
  notes,
  noteDates,
  questions,
}: {
  /** The last few days anything was logged, newest first. */
  days: DayDetail[];
  notes: DayNote[];
  noteDates: string[];
  questions: Question[];
}) {
  const [pick, setPick] = useState(0);
  const day = days[pick];

  return (
    <section>
      <div className="head">
        <h2>Last session</h2>
      </div>

      {days.length > 1 && (
        <div className="chips" role="group" aria-label="Which day">
          {days.map((d, i) => (
            <button key={d.date} type="button" className="chip" aria-pressed={pick === i} onClick={() => setPick(i)}>
              {weekdayShort(d.date)} {md(d.date)}
            </button>
          ))}
        </div>
      )}

      {day ? <Day key={day.date} day={day} /> : <p className="empty">No sessions logged yet.</p>}

      <DayNotes notes={notes} dates={noteDates} questions={questions} />
    </section>
  );
}

function Day({ day }: { day: DayDetail }) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="card lastsession" style={{ marginTop: 10 }}>
      <p className="session-sub">
        <b>
          {weekdayShort(day.date)} {md(day.date)}
        </b>
        {day.day && <> · {day.day}</>}
        {day.minutes != null && (
          <>
            {" "}
            · <span className="num">{day.minutes}</span> min
          </>
        )}
      </p>
      {day.exercises.length ? (
        <ol className="logged">
          {day.exercises.map((e, i) => (
            <Logged key={`${e.source}${e.name}${i}`} date={day.date} e={e} />
          ))}
        </ol>
      ) : (
        <p className="sub">Started in Lift; no sets synced.</p>
      )}
      {adding ? (
        <Editor
          date={day.date}
          initial={{ source: "hevy", name: "", sets: [{ lb: null, reps: null }] }}
          isNew
          onDone={() => setAdding(false)}
        />
      ) : (
        <button type="button" className="btn block quiet" style={{ marginTop: 10 }} onClick={() => setAdding(true)}>
          Add an exercise the logs missed
        </button>
      )}
    </div>
  );
}

function Logged({ date, e }: { date: string; e: DayExercise }) {
  const [editing, setEditing] = useState(false);
  const work = e.sets.filter((s) => !s.warmup);
  const warm = e.sets.filter((s) => s.warmup);
  return (
    <li className="logex">
      <div className="logexhead">
        <span className="exname">{e.name}</span>
        <span className={`where ${e.source === "voltra" ? "where-voltra" : "where-hevy"}`}>
          {e.source === "voltra" ? "Voltra" : "Hevy"}
        </span>
        {e.corrected && <span className="tag">fixed</span>}
        {!editing && (
          <button type="button" className="linkish fix" onClick={() => setEditing(true)}>
            Fix
          </button>
        )}
      </div>
      {editing ? (
        <Editor
          date={date}
          initial={{ source: e.source, name: e.name, sets: e.sets.length ? e.sets : [{ lb: null, reps: null }] }}
          onDone={() => setEditing(false)}
        />
      ) : (
        <p className="setline num">
          {warm.length > 0 && <span className="warm">{warm.map(setText).join(" · ")} · </span>}
          {work.map(setText).join(" · ") || "no sets"}
          {e.summary && <span className="muted"> (summary only)</span>}
        </p>
      )}
    </li>
  );
}

type Draft = { source: "hevy" | "voltra"; name: string; sets: LoggedSet[] };

/** Edit one exercise's sets. Saving replaces what the log says for that exercise. */
function Editor({
  date,
  initial,
  isNew = false,
  onDone,
}: {
  date: string;
  initial: Draft;
  isNew?: boolean;
  onDone: () => void;
}) {
  const router = useRouter();
  const [d, setD] = useState<Draft>({ ...initial, sets: initial.sets.map((s) => ({ ...s })) });
  const [state, setState] = useState<"idle" | "saving">("idle");
  const [error, setError] = useState<string | null>(null);

  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  const setAt = (i: number, patch: Partial<LoggedSet>) =>
    setD((x) => ({ ...x, sets: x.sets.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));

  async function save(sets: LoggedSet[]) {
    if (!d.name.trim()) return setError("Name the exercise.");
    if (sets.some((s) => s.reps == null && s.seconds == null)) return setError("Every set needs reps.");
    setError(null);
    setState("saving");
    try {
      await postJson("/api/correction", { date, source: d.source, exercise: d.name.trim(), sets });
      onDone();
      // Everything that reads the logs (streak, strength, this list) is computed on the server.
      router.refresh();
    } catch (err) {
      setError(didntSave(err));
    }
    setState("idle");
  }

  return (
    <div className="editor">
      {isNew && (
        <>
          <label className="sr-only" htmlFor={`newname-${date}`}>
            Exercise
          </label>
          <input
            id={`newname-${date}`}
            type="text"
            className="setin wide"
            placeholder="Exercise, e.g. Push Up"
            value={d.name}
            onChange={(e) => setD({ ...d, name: e.target.value })}
          />
          <div className="chips" role="group" aria-label="Logged in">
            {(["hevy", "voltra"] as const).map((s) => (
              <button
                key={s}
                type="button"
                className="chip"
                aria-pressed={d.source === s}
                onClick={() => setD({ ...d, source: s })}
              >
                {s === "hevy" ? "Hevy" : "Voltra"}
              </button>
            ))}
          </div>
        </>
      )}
      <ol className="setedit">
        {d.sets.map((s, i) => (
          <li key={i}>
            <span className="num setno">{i + 1}</span>
            <input
              type="text"
              className="setin num"
              inputMode="decimal"
              aria-label={`Set ${i + 1} pounds`}
              placeholder="lb"
              value={s.lb ?? ""}
              onChange={(e) => setAt(i, { lb: num(e.target.value) })}
            />
            <span aria-hidden="true">×</span>
            <input
              type="text"
              className="setin num"
              inputMode="numeric"
              aria-label={`Set ${i + 1} reps`}
              placeholder="reps"
              value={s.reps ?? ""}
              onChange={(e) => setAt(i, { reps: num(e.target.value) })}
            />
            <label className="check warmcheck">
              <input type="checkbox" checked={!!s.warmup} onChange={(e) => setAt(i, { warmup: e.target.checked })} />
              <span>warm-up</span>
            </label>
            <button
              type="button"
              className="linkish"
              aria-label={`Remove set ${i + 1}`}
              onClick={() => setD((x) => ({ ...x, sets: x.sets.filter((_, j) => j !== i) }))}
            >
              ✕
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="linkish"
        onClick={() =>
          setD((x) => ({ ...x, sets: [...x.sets, { ...(x.sets.at(-1) ?? { lb: null, reps: null }), warmup: false }] }))
        }
      >
        + Add a set
      </button>
      <div className="editbtns">
        <button className="btn" onClick={() => save(d.sets)} disabled={state === "saving"}>
          {state === "saving" ? "Saving…" : "Save"}
        </button>
        {!isNew && (
          <button className="btn quiet" onClick={() => save([])} disabled={state === "saving"}>
            Didn&apos;t do it
          </button>
        )}
        <button className="btn quiet" onClick={onDone} disabled={state === "saving"}>
          Cancel
        </button>
      </div>
      {error && (
        <p className="note" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
