/**
 * Helpers for the Hevy routines' notes and titles. Every routine Lift writes leads
 * its notes with one short progress read from the morning brief, in place of the
 * months-old notes the program generator left (lib/hevyRoutine.ts, lib/hevyMorning.ts).
 */

/** "Day E — Upper Hypertrophy" is a program routine; "Today: Day E — …" is not. */
export const isDayRoutine = (title: string | undefined) => /^Day\s+[A-Z]\b/.test(title ?? "");

/** The program's routine for a day letter, if the account has one. */
export function findDayRoutine<R extends { title: string }>(routines: R[], letter: string | null): R | undefined {
  if (!letter) return undefined;
  return routines.find((r) => new RegExp(`^Day\\s+${letter}\\b`).test(r.title ?? ""));
}

const shortDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const MAX_BULLETS = 3;
const MAX_CHARS = 400;

const plain = (s: string) =>
  s
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * One short progress read from the morning brief: the first few bullets of its
 * "Today" section (the coach's top line), as plain text. Empty when there's no brief,
 * so stale words never replace stale words.
 */
export function assessmentFor(markdown: string | null | undefined, date: string): string {
  if (!markdown) return "";
  const lines = markdown.split("\n");
  let start = lines.findIndex((l) => /^##\s+Today\b/i.test(l));
  if (start < 0) start = lines.findIndex((l) => /^##\s+/.test(l));
  if (start < 0) return "";
  const bullets: string[] = [];
  for (const l of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(l)) break;
    const m = /^\s*[-*]\s+(.*)$/.exec(l);
    if (m && plain(m[1])) bullets.push(plain(m[1]));
    if (bullets.length >= MAX_BULLETS) break;
  }
  if (!bullets.length) return "";
  let text = `Progress as of ${shortDate(date)}: ${bullets.join(" ")}`;
  if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS - 1).replace(/\s+\S*$/, "") + "…";
  return text;
}
