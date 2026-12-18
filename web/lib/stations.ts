import { SINGLE_CABLE_MAX_LB } from "./voltraLimits";

/**
 * How a station reads on the Today screen, and what the Voltra is actually set to.
 *
 * The brief copies the long station labels from gym/stations.yaml ("Fixed dumbbells
 * 3 / 5 / 10 / 15 / 20 lb"). The athlete knows the gym: the screen shows the short name
 * and nothing they already know. These rules work on whatever the label says, so an
 * older brief reads the same way.
 */

/** "Voltra @ travel platform" -> "platform". Null when the row isn't on the Voltra. */
export function voltraMount(station: string | null | undefined): string | null {
  const s = (station ?? "").toLowerCase();
  if (!/voltra|cable|platform/.test(s)) return null;
  if (/platform/.test(s)) return "platform";
  if (/pull-?up|bar mount|adaptive/.test(s)) return "pull-up bar";
  if (/pin|voltramount/.test(s)) return "pin mount";
  return null;
}

const SHORT: Array<[RegExp, string]> = [
  [/voltra|cable|platform/i, "Voltra"],
  [/nuobell/i, "Nuobells"],
  [/fixed dumbbell|fixed db/i, "Fixed DB"],
  [/kettlebell/i, "KB"],
  [/band/i, "Bands"],
  [/abx|bench attach/i, "ABX"],
  [/rack|bodyweight|pull-?up bar/i, "Rack"],
  [/floor|open space/i, "Floor"],
];

/** "NUOBELL adjustable dumbbells" -> "Nuobells". Unknown labels pass through unchanged. */
export function shortStation(station: string | null | undefined): string {
  const s = station ?? "";
  for (const [re, name] of SHORT) if (re.test(s)) return name;
  return s;
}

/**
 * A cable load over the single-cable ceiling runs through the doubler, so the device
 * is set to half. "300 lb" -> the Voltra at 150, doubled.
 */
export function cableSetting(
  totalLb: number,
  maxLb: number = SINGLE_CABLE_MAX_LB
): { deviceLb: number; doubled: boolean } {
  if (totalLb > maxLb) return { deviceLb: Math.round(totalLb / 2), doubled: true };
  return { deviceLb: totalLb, doubled: false };
}
