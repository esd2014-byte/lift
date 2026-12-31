"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { didntSave, postJson } from "@/lib/postJson";
import type { DayDetail, DayExercise, Question, SessionDate } from "@/lib/recent";
import { shortDate, weekdayShort } from "@/lib/shortDate";
import type { DayNote } from "@/lib/dayNotes";
import type { LoggedSet } from "@/lib/metrics";
import DayNotes from "./DayNotes";
import SetRows from "./SetRows";

/** The list groups by month: "December 2030". */
const month = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const keyOf = (d: { date: string; old?: boolean }) => (d.old ? `old:${d.date}` : d.date);

async function get<T>(query: string): Promise<T> {
  const res = await fetch(`/api/session-log${query}`).catch(() => null);
  if (!res) throw new Error("no connection");
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error ?? `the server said ${res.status}`);
  return json;
}
const readDay = async (key: string) =>
  (await get<{ day: DayDetail }>(`?date=${key.replace("old:", "")}${key.startsWith("old:") ? "&old=1" : ""}`)).day;
const why = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Any session, every exercise and every set, from Hevy and the Voltra together, with a way
 * to fix what the logs got wrong. Then the athlete's own account of the day, for the coach.
 *
 * The last few days come with the page. The rest are read when they're picked.
 */
export default function SessionLog({
  days,
  dates,
  notes,
  noteDates,
  questions,
}: {
  /** The last few days anything was logged, newest first. */
  days: DayDetail[];
  /** Every logged day this year and last, newest first. */
  dates: SessionDate[];
  notes: DayNote[];
  noteDates: string[];
  questions: Question[];
}) {
  /** Null: the newest one, whatever that is by now. */
  const [pick, setPick] = useState<string | null>(null);
  const [read, setRead] = useState<Record<string, DayDetail>>({});
  const [failed, setFailed] = useState<{ key: string; why: string } | null>(null);
  const [every, setEvery] = useState<SessionDate[] | null>(null);
  const [older, setOlder] = useState<"idle" | "loading" | "failed">("idle");

  // The page's own list is the fresher one: a workout just finished is only in there.
  const known = every ? [...dates, ...every.filter((d) => d.old || !dates.some((x) => x.date === d.date))] : dates;
  const key = pick ?? days[0]?.date ?? null;
  const old = !!key?.startsWith("old:");
  // Removing a day's only exercise takes it off the list; it stays while it's the one open.
  const listed =
    key && !old && !known.some((d) => keyOf(d) === key)
      ? [{ date: key, day: null }, ...known].sort((a, b) =>
          !!a.old === !!b.old ? (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) : a.old ? 1 : -1
        )
      : known;
  const day = key ? (days.find((d) => d.date === key) ?? read[key]) : undefined;
  const date = key?.replace("old:", "") ?? null;
  const today = noteDates[0];

  const got = useCallback((k: string, d: DayDetail) => {
    setRead((r) => ({ ...r, [k]: d }));
    setFailed((f) => (f?.key === k ? null : f));
  }, []);
  const lost = useCallback((k: string, err: unknown) => setFailed({ key: k, why: why(err) }), []);

  const missing = key && !day && failed?.key !== key ? key : null;
  useEffect(() => {
    if (!missing) return;
    readDay(missing).then(
      (d) => got(missing, d),
      (err) => lost(missing, err)
    );
  }, [missing, got, lost]);

  const again = (k: string) => {
    setFailed(null);
    readDay(k).then(
      (d) => got(k, d),
      (err) => lost(k, err)
    );
  };

  /** A fix can change how other days compare, so they're read again when next opened. */
  function fixed() {
    if (!key) return;
    setRead((r) => (r[key] ? { [key]: r[key] } : {}));
    if (!days.some((d) => d.date === key)) again(key);
  }

  async function showOlder() {
    setOlder("loading");
    try {
      setEvery((await get<{ dates: SessionDate[] }>("")).dates);
      setOlder("idle");
    } catch {
      setOlder("failed");
    }
  }

  const months = listed.reduce<Array<{ name: string; items: SessionDate[] }>>((out, d) => {
    const name = month(d.date);
    if (out.at(-1)?.name !== name) out.push({ name, items: [] });
    out.at(-1)!.items.push(d);
    return out;
  }, []);

  return (
    <section>
      <div className="head">
        <h2>Session log</h2>
      </div>

      {days.length > 1 && (
        <div className="chips" role="group" aria-label="Recent sessions">
          {days.map((d) => (
            <button
              key={d.date}
              type="button"
              className="chip"
              aria-pressed={key === d.date}
              onClick={() => setPick(d.date)}
            >
              {weekdayShort(d.date)} {shortDate(d.date, today)}
            </button>
          ))}
        </div>
      )}

      {key && (
        <>
          <select
            className="wideinput"
            style={{ marginTop: 9 }}
            aria-label="Any session"
            value={key}
            onChange={(e) => {
              setFailed(null);
              setPick(e.target.value);
            }}
          >
            {months.map((m, i) => (
              <optgroup key={`${m.name}${i}`} label={m.name}>
                {m.items.map((d) => (
                  <option key={keyOf(d)} value={keyOf(d)}>
                    {weekdayShort(d.date)} {shortDate(d.date, today)}
                    {d.day ? ` · ${d.day}` : ""}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {!every && (
            <button type="button" className="linkish" onClick={showOlder} disabled={older === "loading"}>
              {older === "loading"
                ? "Finding older sessions…"
                : older === "failed"
                  ? "Couldn't load older sessions. Try again"
                  : "Add older sessions to the list"}
            </button>
          )}
        </>
      )}

      {key && failed?.key === key && (
        <p className="note" role="alert">
          Couldn&apos;t read that session: {failed.why}.{" "}
          <button type="button" className="linkish" onClick={() => again(key)}>
            Try again
          </button>
        </p>
      )}
      {day ? (
        <Day key={key} day={day} today={today} readOnly={old} onFixed={fixed} />
      ) : !key ? (
        <p className="empty">No sessions logged yet.</p>
      ) : failed?.key !== key ? (
        <p className="empty" role="status" style={{ marginTop: 12 }}>
          Loading that session…
        </p>
      ) : null}

      <DayNotes notes={notes} dates={noteDates} questions={questions} focus={pick && !old ? date : null} />
    </section>
  );
}

function Day({
  day,
  today,
  readOnly,
  onFixed,
}: {
  day: DayDetail;
  today: string;
  readOnly: boolean;
  onFixed: () => void;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="card lastsession" style={{ marginTop: 10 }}>
      <p className="session-sub">
        <b>
          {weekdayShort(day.date)} {shortDate(day.date, today)}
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
            <Logged key={`${e.source}${e.name}${i}`} date={day.date} e={e} readOnly={readOnly} onFixed={onFixed} />
          ))}
        </ol>
      ) : (
        <p className="sub">{day.day ? "Started in Lift; no sets synced." : "No sets logged."}</p>
      )}
      {readOnly ? (
        <p className="hint">From the app you used before Hevy: to look at, not to edit.</p>
      ) : adding ? (
        <Editor
          date={day.date}
          initial={{ source: "hevy", name: "", sets: [{ lb: null, reps: null }] }}
          isNew
          onFixed={onFixed}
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

function Logged({
  date,
  e,
  readOnly,
  onFixed,
}: {
  date: string;
  e: DayExercise;
  readOnly: boolean;
  onFixed: () => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <li className="logex">
      <div className="logexhead">
        <span className="exname">{e.name}</span>
        {e.source !== "old" && (
          <span className={`where ${e.source === "voltra" ? "where-voltra" : "where-hevy"}`}>
            {e.source === "voltra" ? "Voltra" : "Hevy"}
          </span>
        )}
        {e.corrected && <span className="tag">fixed</span>}
        {!editing && !readOnly && (
          <button type="button" className="linkish fix" onClick={() => setEditing(true)}>
            Fix
          </button>
        )}
      </div>
      {e.verdict && !editing && <p className={`verdict v-${e.verdict.kind}`}>{e.verdict.text}</p>}
      {editing && e.source !== "old" ? (
        <Editor
          date={date}
          initial={{ source: e.source, name: e.name, sets: e.sets.length ? e.sets : [{ lb: null, reps: null }] }}
          onFixed={onFixed}
          onDone={() => setEditing(false)}
        />
      ) : (
        <>
          <SetRows sets={e.sets} label={`${e.name} sets`} />
          {e.summary && <p className="hint">Summary only: the log kept no set-by-set detail for this day.</p>}
        </>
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
  onFixed,
  onDone,
}: {
  date: string;
  initial: Draft;
  isNew?: boolean;
  /** Saved: a day the page didn't come with has to be read again. */
  onFixed: () => void;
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
      onFixed();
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
