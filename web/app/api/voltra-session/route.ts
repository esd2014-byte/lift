import { NextRequest, NextResponse } from "next/server";
import { logged } from "@/lib/log";
import { requireAuth } from "@/lib/guard";
import { todayISO } from "@/lib/date";
import { pushVoltraSession } from "@/lib/voltraSession";
import { readDayBrief } from "@/lib/dayBrief";
import { parseDayNames } from "@/lib/program";
import { readFile } from "@/lib/store";
import { withGuessedLoads } from "@/lib/loadGuess";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Push (or re-push) today's Beyond+ session for a variant. Starting a workout does
 * this automatically; this route is the manual path. The logic is in
 * lib/voltraSession.ts.
 */
async function handlePOST(req: NextRequest) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { variant = "full", date } = (await req.json().catch(() => ({}))) as { variant?: string; date?: string };
  const day = date ?? todayISO();
  const [{ found, brief: checked }, programRaw] = await Promise.all([
    readDayBrief(day, todayISO()),
    readFile("program/current.yaml"),
  ]);
  if (!found) return NextResponse.json({ error: `no brief for ${day}` }, { status: 404 });
  const brief = checked ? await withGuessedLoads(checked, { anyRow: checked.source === "program" }) : null;
  if (!brief) return NextResponse.json({ error: `the brief for ${day} couldn't be read` }, { status: 422 });
  const result = await pushVoltraSession(brief, variant, parseDayNames(programRaw));
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export const POST = logged("voltra-session", handlePOST);
