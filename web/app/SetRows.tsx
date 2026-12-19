import type { LoggedSet } from "@/lib/metrics";

/**
 * Logged sets, one per row: set number (W for a warm-up), weight, reps, RPE when it
 * was tracked. Every screen that shows past sets uses this, so they all read alike.
 */
export default function SetRows({ sets, label }: { sets: LoggedSet[]; label?: string }) {
  if (!sets.length) return <p className="hint">No sets.</p>;
  let n = 0;
  const anyRpe = sets.some((s) => typeof s.rpe === "number");
  return (
    <ol className={`setrows${anyRpe ? " withrpe" : ""}`} aria-label={label}>
      {sets.map((s, i) => {
        const no = s.warmup ? "W" : String(++n);
        return (
          <li key={i} className={s.warmup ? "warm" : undefined}>
            <span className="sno" aria-label={s.warmup ? "Warm-up" : `Set ${no}`}>
              {no}
            </span>
            <span className="swt num">{s.lb ? `${s.lb} lb` : s.seconds && !s.reps ? "" : "BW"}</span>
            <span className="sreps num">
              {s.reps ? `× ${s.reps}` : ""}
              {s.seconds ? `${s.reps ? " · " : ""}${s.seconds} s` : ""}
              {!s.reps && !s.seconds ? "?" : ""}
            </span>
            {anyRpe && <span className="srpe num">{typeof s.rpe === "number" ? `RPE ${s.rpe}` : ""}</span>}
          </li>
        );
      })}
    </ol>
  );
}
