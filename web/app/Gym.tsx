"use client";

import { useState } from "react";
import { didntSave, postJson } from "@/lib/postJson";
import { isActive, LISTS, type Equipment, type ExerciseCard, type ListId } from "@/lib/gymShared";
import { EQUIPMENT_NAMES, type TryItem } from "@/lib/tryList";
import type { Trip } from "@/lib/trips";
import Trips from "./Trips";
import SetRows from "./SetRows";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
};
const lb = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}`;
const SECTION_NAMES: Record<string, string> = {
  anchors: "Anchors",
  push: "Push",
  pull: "Pull",
  lower: "Lower",
  core_prehab: "Core & prehab",
  parked: "Parked",
};

type Save = (body: Record<string, unknown>) => Promise<boolean>;

/**
 * The Gym tab. Exercises: every library exercise with its rating, rotation switch,
 * last set and estimated 1RM over time. Try from Hevy: catalogue exercises to rate.
 * Home: what's in the basement. Changes reach the coach's plan from tomorrow's brief, and
 * days the app builds itself right away. History is never touched.
 */
export default function Gym({
  equipment,
  exercises,
  tryList,
  trips,
  today,
  dayNames,
}: {
  equipment: Equipment | null;
  exercises: ExerciseCard[];
  tryList: TryItem[];
  trips: Trip[];
  today: string;
  dayNames: Record<string, string>;
}) {
  const [eq, setEq] = useState(equipment);
  const [cards, setCards] = useState(exercises);
  const [tries, setTries] = useState(tryList);
  const [error, setError] = useState<string | null>(null);

  const save: Save = async (body) => {
    setError(null);
    try {
      await postJson("/api/gym", body);
      return true;
    } catch (err) {
      setError(didntSave(err));
      return false;
    }
  };

  async function toggle(c: ExerciseCard) {
    const status = isActive(c) ? "inactive" : "active";
    if (await save({ action: "exercise", id: c.id, status })) {
      setCards((cs) => cs.map((x) => (x.id === c.id ? { ...x, status } : x)));
    }
  }

  async function rate(c: ExerciseCard, tolerance: string) {
    setError(null);
    try {
      await postJson("/api/tolerance", { updates: { [c.id]: tolerance } });
      setCards((cs) =>
        cs.map((x) =>
          x.id !== c.id
            ? x
            : {
                ...x,
                tolerance,
                // Never takes it out of rotation; parked ones stay parked whatever the rating.
                locked: x.section === "parked" ? x.locked : tolerance === "forbidden" ? "rated never" : undefined,
              }
        )
      );
    } catch (err) {
      setError(didntSave(err));
    }
  }

  async function rateTry(title: string, rating: string) {
    setError(null);
    try {
      await postJson("/api/tolerance", { try: { [title]: rating } });
      setTries((ts) =>
        ts.map((t) => (t.title === title ? { ...t, rating: rating === "untested" ? undefined : rating } : t))
      );
    } catch (err) {
      setError(didntSave(err));
    }
  }

  const active = cards.filter(isActive);
  const out = cards.filter((c) => !isActive(c));
  const [show, setShow] = useState<"in" | "out">("in");

  return (
    <section>
      <div className="head">
        <h2>Gym</h2>
      </div>
      <p className="sub" style={{ marginTop: 0 }}>
        Changes here reach the coach&apos;s plan from tomorrow morning. Days the app builds itself follow them now.
      </p>
      {error && (
        <p className="note" role="alert">
          {error}
        </p>
      )}

      <details className="adjust gymsec" open>
        <summary>
          <span>Exercises</span>
          <span className="current">{active.length} in rotation</span>
          <span className="change">Show</span>
        </summary>
        <p className="hint">
          Love it and Fine get programmed. Not for me only when nothing else fits. Never takes it out for good. Out of
          rotation keeps its history, which still counts.
        </p>
        <div className="chips" role="group" aria-label="Which exercises">
          <button type="button" className="chip" aria-pressed={show === "in"} onClick={() => setShow("in")}>
            In rotation · {active.length}
          </button>
          <button type="button" className="chip" aria-pressed={show === "out"} onClick={() => setShow("out")}>
            Out · {out.length}
          </button>
        </div>
        <ExerciseList cards={show === "in" ? active : out} onToggle={toggle} onRate={rate} />
      </details>

      <details className="adjust gymsec">
        <summary>
          <span>Try from Hevy</span>
          <span className="current">{tries.length ? `${tries.filter((t) => !t.rating).length} to rate` : ""}</span>
          <span className="change">Show</span>
        </summary>
        <TryList items={tries} onRate={rateTry} />
      </details>

      {/* Exercises are what this tab is opened for; the equipment list waits closed. */}
      <details className="adjust gymsec">
        <summary>
          <span>Home</span>
          <span className="change">Show</span>
        </summary>
        {eq ? <Home eq={eq} setEq={setEq} save={save} /> : <p className="empty">No equipment list in the data repo.</p>}
      </details>

      <details className="adjust gymsec" open={trips.some((t) => t.to >= today)}>
        <summary>
          <span>Hotel</span>
          <span className="current">{trips.some((t) => t.from <= today && today <= t.to) ? "away now" : ""}</span>
          <span className="change">Show</span>
        </summary>
        <Trips initial={trips} today={today} dayNames={dayNames} />
      </details>
    </section>
  );
}

const RATINGS = [
  { value: "loved", label: "Love it" },
  { value: "fine", label: "Fine" },
  { value: "disliked", label: "Not for me" },
  { value: "forbidden", label: "Never" },
] as const;

/** Four buttons; tapping the current one clears it. Saves on tap. */
function Rating({ name, value, onRate }: { name: string; value?: string; onRate: (v: string) => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="choices four" role="group" aria-label={`Rate ${name}`}>
      {RATINGS.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            className={on ? "choice active" : "choice"}
            aria-pressed={on}
            disabled={busy !== null}
            onClick={async () => {
              setBusy(o.value);
              await onRate(on ? "untested" : o.value);
              setBusy(null);
            }}
          >
            {busy === o.value ? "…" : o.label}
          </button>
        );
      })}
    </div>
  );
}

function ExerciseList({
  cards,
  onToggle,
  onRate,
}: {
  cards: ExerciseCard[];
  onToggle: (c: ExerciseCard) => Promise<void>;
  onRate: (c: ExerciseCard, v: string) => Promise<void>;
}) {
  if (!cards.length) return <p className="empty">None.</p>;
  const sections = [...new Set(cards.map((c) => c.section))];
  return (
    <>
      {sections.map((s) => (
        <div key={s}>
          <p className="eyebrow" style={{ marginTop: 14 }}>
            {SECTION_NAMES[s] ?? s}
          </p>
          <ul className="excards">
            {cards
              .filter((c) => c.section === s)
              .map((c) => (
                <ExerciseCardView key={c.id} c={c} onToggle={onToggle} onRate={onRate} />
              ))}
          </ul>
        </div>
      ))}
    </>
  );
}

function ExerciseCardView({
  c,
  onToggle,
  onRate,
}: {
  c: ExerciseCard;
  onToggle: (c: ExerciseCard) => Promise<void>;
  onRate: (c: ExerciseCard, v: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const on = isActive(c);
  return (
    <li className="excard">
      <div className="excard-head">
        <span className="exname">{c.name}</span>
        {c.anchor && <span className="tag">anchor</span>}
      </div>
      {c.stationName && <p className="station">{c.stationName}</p>}
      {c.last ? (
        <p className="exnums num">
          Last <b>{md(c.last.date)}</b>
          {!c.lastSets.length && (
            <>
              <span className="sep"> · </span>
              <b>{c.last.lb != null ? `${lb(c.last.lb)} lb × ${c.last.reps}` : `${c.last.reps} reps`}</b>
            </>
          )}
          {c.e1rm != null && (
            <>
              <span className="sep"> · </span>1RM ~<b>{c.e1rm}</b>
            </>
          )}
        </p>
      ) : (
        <p className="hint" style={{ margin: "4px 0 0" }}>
          No logged sets yet.
        </p>
      )}
      {c.lastSets.length > 0 && <SetRows sets={c.lastSets} label={`${c.name}, last session`} />}
      <Trend points={c.trend} name={c.name} />
      <Rating name={c.name} value={c.tolerance} onRate={(v) => onRate(c, v)} />
      {c.locked ? (
        <p className="hint" style={{ margin: "6px 0 0" }}>
          Out of rotation: {c.locked}.
        </p>
      ) : (
        <button
          className="btn quiet block"
          style={{ marginTop: 8 }}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onToggle(c);
            setBusy(false);
          }}
        >
          {busy ? "Saving…" : on ? "Take out of rotation" : "Put in rotation"}
        </button>
      )}
    </li>
  );
}

/**
 * Estimated 1RM over time: one line, one point per training day. Too small for axes,
 * so the first and latest values are written out beside it, and every point carries
 * its date and value for hover and screen readers.
 */
function Trend({ points, name }: { points: Array<{ date: string; e1rm: number }>; name: string }) {
  if (points.length < 2) return null;
  const W = 132,
    H = 34,
    P = 5;
  const t = points.map((p) => Date.parse(p.date));
  const v = points.map((p) => p.e1rm);
  const [t0, t1] = [Math.min(...t), Math.max(...t)];
  const [lo, hi] = [Math.min(...v), Math.max(...v)];
  const x = (i: number) => P + ((t[i] - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
  const y = (i: number) => (hi === lo ? H / 2 : P + (1 - (v[i] - lo) / (hi - lo)) * (H - 2 * P));
  const first = points[0];
  const last = points[points.length - 1];
  const delta = last.e1rm - first.e1rm;
  return (
    <div className="trend">
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${name}: estimated 1RM ${first.e1rm} on ${md(first.date)}, ${last.e1rm} on ${md(last.date)}, ${points.length} sessions`}
      >
        <polyline
          points={points.map((_, i) => `${x(i)},${y(i)}`).join(" ")}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle
          cx={x(points.length - 1)}
          cy={y(points.length - 1)}
          r={4}
          fill="var(--accent)"
          stroke="var(--surface)"
          strokeWidth={2}
        />
        {points.map((p, i) => (
          <circle key={p.date} cx={x(i)} cy={y(i)} r={9} fill="transparent">
            <title>{`${md(p.date)}: ~${p.e1rm} lb`}</title>
          </circle>
        ))}
      </svg>
      <span className="trendtext num">
        1RM ~{first.e1rm} → <b>~{last.e1rm}</b>
        <span className={delta > 0 ? "up" : delta < 0 ? "down" : ""}>
          {" "}
          ({delta > 0 ? "+" : ""}
          {delta})
        </span>
        <span className="sep"> · </span>since {md(first.date)}
      </span>
    </div>
  );
}

const MUSCLES = (m: string) => (m[0].toUpperCase() + m.slice(1)).replace(/_/g, " ");

/** Hevy exercises outside the library, grouped: the ones already logged, then by muscle. */
function TryList({ items, onRate }: { items: TryItem[]; onRate: (title: string, v: string) => Promise<void> }) {
  if (!items.length) return <p className="empty">Hevy&apos;s catalogue arrives with the next sync.</p>;
  const logged = items.filter((i) => i.logged > 0);
  const rest = items.filter((i) => i.logged === 0);
  const groups = [...new Set(rest.map((i) => i.muscle))].sort();
  return (
    <>
      <p className="hint">
        Hevy exercises this gym can do that aren&apos;t in the program. Love it or Fine and the coach may swap one in
        for an accessory; Never keeps it out.
      </p>
      {logged.length > 0 && <TryGroup label="You've logged these" items={logged} onRate={onRate} open />}
      {groups.map((g) => (
        <TryGroup key={g} label={MUSCLES(g)} items={rest.filter((i) => i.muscle === g)} onRate={onRate} />
      ))}
    </>
  );
}

function TryGroup({
  label,
  items,
  onRate,
  open,
}: {
  label: string;
  items: TryItem[];
  onRate: (title: string, v: string) => Promise<void>;
  open?: boolean;
}) {
  const rated = items.filter((i) => i.rating).length;
  return (
    <details className="trygroup" open={open}>
      <summary>
        <span>{label}</span>
        <span className="current num">
          {rated}/{items.length} rated
        </span>
      </summary>
      <ul className="excards">
        {items.map((i) => (
          <li className="excard" key={i.title}>
            <div className="excard-head">
              <span className="exname">{i.title}</span>
            </div>
            <p className="station">
              {[EQUIPMENT_NAMES[i.equipment] ?? i.equipment, i.logged ? `logged ${i.logged}×` : ""]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <Rating name={i.title} value={i.rating} onRate={(v) => onRate(i.title, v)} />
          </li>
        ))}
      </ul>
    </details>
  );
}

function Home({ eq, setEq, save }: { eq: Equipment; setEq: (e: Equipment) => void; save: Save }) {
  return (
    <div className="gymhome">
      <p className="eyebrow" style={{ marginTop: 10 }}>
        Dumbbells
      </p>
      {eq.nuobell && (
        <RangeEditor
          label="NUOBELL adjustable"
          value={eq.nuobell}
          onSave={async (v) => {
            if (await save({ action: "nuobell", ...v })) setEq({ ...eq, nuobell: v });
          }}
        />
      )}
      <NumberChips
        label="Fixed pairs (the only ones that superset with the NUOBELLs)"
        values={eq.fixedDumbbells}
        onChange={async (sizes) => {
          if (await save({ action: "fixed_dumbbells", sizes })) setEq({ ...eq, fixedDumbbells: sizes });
        }}
      />

      <p className="eyebrow" style={{ marginTop: 16 }}>
        Kettlebells
      </p>
      <NumberChips
        label="Fixed bells"
        values={eq.kettlebells}
        onChange={async (sizes) => {
          if (await save({ action: "kettlebells", sizes })) setEq({ ...eq, kettlebells: sizes });
        }}
      />
      {eq.adjustableKb && (
        <RangeEditor
          label="Adjustable bell"
          value={eq.adjustableKb}
          owned={eq.adjustableKb.owned}
          onSave={async (v, owned) => {
            const next = { ...v, owned: owned ?? true };
            if (await save({ action: "adjustable_kb", ...next })) setEq({ ...eq, adjustableKb: next });
          }}
        />
      )}

      {(Object.keys(LISTS) as ListId[]).map((id) => (
        <TextList
          key={id}
          label={LISTS[id].label}
          items={eq.lists[id]}
          onAdd={async (item) => {
            if (await save({ action: "list_add", list: id, item }))
              setEq({ ...eq, lists: { ...eq.lists, [id]: [...eq.lists[id], item] } });
          }}
          onRemove={async (item) => {
            if (await save({ action: "list_remove", list: id, item }))
              setEq({ ...eq, lists: { ...eq.lists, [id]: eq.lists[id].filter((x) => x !== item) } });
          }}
        />
      ))}

      {eq.other.length > 0 && (
        <>
          <p className="eyebrow" style={{ marginTop: 16 }}>
            Also in the gym
          </p>
          <ul className="facts">
            {eq.other.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function RangeEditor({
  label,
  value,
  owned,
  onSave,
}: {
  label: string;
  value: { min: number; max: number; step: number };
  owned?: boolean;
  onSave: (v: { min: number; max: number; step: number }, owned?: boolean) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState({ min: String(value.min), max: String(value.max), step: String(value.step) });
  const [own, setOwn] = useState(owned ?? true);
  if (!editing)
    return (
      <div className="gymrow">
        <span>
          <b>{label}</b>
          <span className="num">
            {" "}
            {lb(value.min)}–{lb(value.max)} lb by {lb(value.step)}
          </span>
          {owned === false && <span className="tag">not owned</span>}
        </span>
        <button type="button" className="linkish" onClick={() => setEditing(true)}>
          Edit
        </button>
      </div>
    );
  return (
    <div className="gymedit">
      <b>{label}</b>
      <div className="gymfields">
        {(["min", "max", "step"] as const).map((k) => (
          <label key={k}>
            <span className="label">{k === "min" ? "lightest" : k === "max" ? "heaviest" : "step"}</span>
            <input
              inputMode="decimal"
              value={v[k]}
              onChange={(e) => setV({ ...v, [k]: e.target.value })}
              aria-label={`${label} ${k}`}
            />
          </label>
        ))}
      </div>
      {owned !== undefined && (
        <label className="check">
          <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} />
          <span>Owned</span>
        </label>
      )}
      <div className="photorow" style={{ marginTop: 8 }}>
        <button className="btn quiet" onClick={() => setEditing(false)}>
          Cancel
        </button>
        <button
          className="btn"
          onClick={async () => {
            await onSave({ min: Number(v.min), max: Number(v.max), step: Number(v.step) }, own);
            setEditing(false);
          }}
        >
          Save
        </button>
      </div>
    </div>
  );
}

function NumberChips({
  label,
  values,
  onChange,
}: {
  label: string;
  values: number[];
  onChange: (v: number[]) => Promise<void>;
}) {
  const [add, setAdd] = useState("");
  return (
    <div className="gymlist">
      <p className="hint" style={{ margin: "8px 0 6px" }}>
        {label}
      </p>
      <div className="chips">
        {values.map((n, i) => (
          <button
            key={`${n}-${i}`}
            type="button"
            className="chip removable"
            aria-label={`Remove ${n} lb`}
            onClick={() => onChange(values.filter((_, j) => j !== i))}
          >
            {lb(n)} lb ×
          </button>
        ))}
        <span className="chipadd">
          <input
            inputMode="decimal"
            value={add}
            onChange={(e) => setAdd(e.target.value)}
            placeholder="lb"
            aria-label={`Add to ${label}`}
          />
          <button
            type="button"
            className="chip"
            onClick={async () => {
              const n = Number(add);
              if (!(n > 0)) return;
              await onChange([...values, n].sort((a, b) => a - b));
              setAdd("");
            }}
          >
            Add
          </button>
        </span>
      </div>
    </div>
  );
}

function TextList({
  label,
  items,
  onAdd,
  onRemove,
}: {
  label: string;
  items: string[];
  onAdd: (item: string) => Promise<void>;
  onRemove: (item: string) => Promise<void>;
}) {
  const [add, setAdd] = useState("");
  return (
    <div className="gymlist">
      <p className="eyebrow" style={{ marginTop: 16 }}>
        {label}
      </p>
      <ul className="textlist">
        {items.map((it) => (
          <li key={it}>
            <span>{it}</span>
            <button type="button" className="linkish" aria-label={`Remove ${it}`} onClick={() => onRemove(it)}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      <div className="chipadd wide">
        <input
          value={add}
          onChange={(e) => setAdd(e.target.value)}
          placeholder="Add an item"
          aria-label={`Add to ${label}`}
        />
        <button
          type="button"
          className="chip"
          onClick={async () => {
            if (!add.trim()) return;
            await onAdd(add.trim());
            setAdd("");
          }}
        >
          Add
        </button>
      </div>
    </div>
  );
}
