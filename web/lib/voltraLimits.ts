import { parse } from "yaml";

/**
 * The Voltra's two weight limits. Kept apart from lib/voltra.ts (the API client) so
 * the Today screen can use them without pulling server code into the browser.
 */

/** The single-cable ceiling (per the athlete, 2026-11-04). Above it the doubler is on. gym/equipment.yaml can override it. */
export const SINGLE_CABLE_MAX_LB = 250;

/**
 * The most a programmed session can hold. The device goes to 250 by hand on a single
 * cable, but the session API rejects anything over 230 (checked with
 * `voltra session validate`, 2026-12-18).
 */
export const SESSION_MAX_LB = 230;

/** The ceiling from gym/equipment.yaml (`voltra.resistance_lb: [min, max]`), or the default. Server only. */
export function voltraMaxLb(equipmentRaw: string | null | undefined): number {
  try {
    const doc = parse(equipmentRaw ?? "") as { voltra?: { resistance_lb?: unknown } } | null;
    const range = doc?.voltra?.resistance_lb;
    const max = Array.isArray(range) ? Number(range[1]) : NaN;
    return Number.isFinite(max) && max > 0 ? max : SINGLE_CABLE_MAX_LB;
  } catch {
    return SINGLE_CABLE_MAX_LB;
  }
}
