/** Shared shapes for the brief the cloud routine writes each morning. */

export type Row = {
  superset?: string | null;
  name: string;
  station?: string;
  reps: string;
  rpe?: number | string | null;
  /** Pounds to program on the device. Required on Voltra rows - see docs/brief-schema.md. */
  load_lb?: number | null;
  note?: string;
  /**
   * Set by the app, never by the brief: this row's load_lb was a guess (see
   * lib/loadGuess.ts), so today is a calibration day for it.
   */
  calibration?: import("./loadGuess").Calibration;
  /** Ramp-up sets before this lift: true or false from the brief; unset, lib/warmups.ts decides. */
  ramp?: boolean;
  /** Set by the app when traveling: the exact Hevy exercise standing in for a Voltra lift. */
  hevy_title?: string;
};

export type Variant = {
  label: string;
  meta: string;
  duration: string;
  /**
   * The Hevy routine to open for THIS variant. Usually the day's own routine, but
   * Beast mode promotes to a different day, so the button has to name the right one.
   * Omit to fall back to the day's routine.
   */
  hevy_routine?: string;
  note?: { kind: "accent" | "warn"; text: string } | null;
  /** The coach's warm-up drills, by name (lib/warmups.ts). Omitted: the app picks. */
  warmup?: string[];
  rows: Row[];
};

/** The coach's version of another full program day, for when he picks it instead. */
export type Alternate = {
  day_name: string;
  day_type?: "real" | "short";
  headline?: string;
  variants: Record<string, Variant>;
};

export type BriefData = {
  date: string;
  generated_at?: string;
  day: string;
  day_name: string;
  day_type: "real" | "short" | "rest";
  headline?: string;
  voltra_mounts?: string[];
  injury_flag?: string | null;
  /** The coach made today lighter on purpose: a deload, or a lift after time off. */
  deload?: boolean;
  variants: Record<string, Variant>;
  /** Day letter -> the coach's variants for that day, when he picks it over today's. */
  alternates?: Record<string, Alternate>;
  /** Set by the app: who wrote this day's variants. */
  source?: "coach" | "program";
};

export const VARIANT_ORDER = ["full", "beast", "minimum"] as const;
/** What a workout can start as: the brief's variants plus the slider's built steps (lib/variantSteps.ts). */
export const STARTABLE = [...VARIANT_ORDER, "shorter", "harder"] as const;
