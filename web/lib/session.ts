import type { BriefData, Row, Variant } from "./types";

/**
 * Naming and routing for one workout, shared by the Today screen and the pushes to
 * Hevy and Beyond+ - so the button, the Hevy routine and the device session always
 * say the same thing.
 */

/**
 * The two ideas every screen uses:
 *
 *   workout day  the program day the plan is built on: "Day A — Push".
 *   variant      today's adjustment to it. The app names variants itself, so the
 *                words never change from day to day, whatever the brief called them.
 */
export const VARIANT_NAMES: Record<string, string> = {
  full: "As planned",
  beast: "Beast mode",
  minimum: "Quick",
  shorter: "Shorter",
  harder: "Harder",
  travel: "Traveling", // a variant of its own until 2026-12; now a switch (lib/travel.ts)
  rest: "Rest day",
};

export const variantName = (key: string) => VARIANT_NAMES[key] ?? key;

/** The workout day the brief is built on, before any variant: "Day A — Push", or the rest day's name. */
export function workoutDay(brief: BriefData, dayNames: Record<string, string>): string {
  if (!/^[A-Z]$/.test(brief.day)) return brief.day_name;
  return `Day ${brief.day} — ${dayNames[brief.day] ?? brief.day_name}`;
}

/**
 * The program day a variant actually trains.
 *
 * `hevy_routine` on the variant is the contract. Briefs written before that field
 * existed don't carry it, and Beast mode can promote to a different day - so rather
 * than confidently naming the wrong day, read the promoted day out of the variant's
 * own text ("promote to Day E") and resolve its title from the program.
 */
export function dayTitle(brief: BriefData, variant: Variant | undefined, dayNames: Record<string, string>): string {
  if (variant?.hevy_routine) return variant.hevy_routine;
  const hay = `${variant?.meta ?? ""} ${variant?.note?.text ?? ""}`;
  const m = /\bDay\s+([A-Z])\b/.exec(hay);
  if (m && m[1] !== brief.day) {
    const name = dayNames[m[1]];
    return name ? `Day ${m[1]} — ${name}` : `Day ${m[1]}`;
  }
  if (!/^[A-Z]$/.test(brief.day)) return brief.day_name; // a rest day's optional work
  return `Day ${brief.day} — ${dayNames[brief.day] ?? brief.day_name}`;
}

/** Cable work is logged on the device; everything else in Hevy. The platform is the Voltra's travel platform. */
export function isVoltraRow(row: Row): boolean {
  if (row.hevy_title) return false;
  return /voltra|cable|platform/i.test(`${row.name} ${row.station ?? ""}`);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-09-27" -> "Sep 27" */
export function shortDate(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

/** "Day A — Push" -> "Push"; "Day F — Arms (optional)" -> "Arms". */
function shortDayName(dayTitleText: string): string {
  return dayTitleText
    .replace(/^Day\s+[A-Z](\s+—\s+|$)/, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
}

/** Beyond+ takes titles of 1 to 50 characters. */
const VOLTRA_TITLE_MAX = 50;

/**
 * The Beyond+ session title: the workout's date and what it trains, "2026.12.25-Push".
 * Takes the day's title (dayTitle above); without a name, it's the date alone.
 */
export function voltraTitle(date: string, dayTitleText = ""): string {
  const name = shortDayName(dayTitleText);
  const day = date.replace(/-/g, ".");
  return (name ? `${day}-${name}` : day).slice(0, VOLTRA_TITLE_MAX).trim();
}

/**
 * The session already on the device for this date, if Lift made it: today's title, the
 * date alone (the title until 2026-12), or the date with another program day's name,
 * after a change of mind. A session titled by hand ("2026.12.25-extra curls") is the
 * athlete's own, so it never matches and is never overwritten.
 */
export function findVoltraSession<S extends { title: string }>(
  sessions: S[],
  date: string,
  title: string,
  dayNames: Record<string, string>
): S | undefined {
  const ours = new Set([voltraTitle(date), ...Object.values(dayNames).map((n) => voltraTitle(date, n))]);
  return sessions.find((s) => s.title === title) ?? sessions.find((s) => ours.has(s.title));
}

/** Hevy routine title for today's workout. One routine, rewritten each day. */
export function hevyTitle(
  dayTitleText: string,
  variantKey: string,
  variant: Variant | undefined,
  travel = false
): string {
  const suffix = `${variantKey !== "full" && variant ? ` · ${variantName(variantKey)}` : ""}${travel ? " · Traveling" : ""}`;
  return `Today: ${dayTitleText}${suffix}`;
}
