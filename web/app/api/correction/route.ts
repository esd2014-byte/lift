import { NextRequest, NextResponse } from "next/server";
import { logged } from "@/lib/log";
import { publicMessage } from "@/lib/errors";
import { requireAuth } from "@/lib/guard";
import { updateFile } from "@/lib/store";
import { todayISO } from "@/lib/date";
import { addCorrection, checkSet, MAX_SETS, type Correction } from "@/lib/corrections";
import { noteDates } from "@/lib/recent";

export const dynamic = "force-dynamic";

/** How far back a day can be fixed: the stretch the digests keep every set for. */
const CORRECTABLE_DAYS = 14;

/**
 * Fix what a log says happened, one exercise at a time: the sets that were really
 * done, or none (it didn't happen), or an exercise the log missed. Hevy and Beyond+
 * aren't touched; the fix goes to logs/corrections.json, which the app and the
 * morning coach read on top of the logs.
 */
async function handlePOST(req: NextRequest) {
  const denied = requireAuth(req);
  if (denied) return denied;
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const date = typeof body.date === "string" ? body.date : "";
    if (!noteDates(todayISO(), CORRECTABLE_DAYS).includes(date))
      return NextResponse.json({ error: "only the last two weeks can be fixed" }, { status: 400 });
    const source = body.source === "hevy" || body.source === "voltra" ? body.source : null;
    if (!source) return NextResponse.json({ error: "say whether it was Hevy or the Voltra" }, { status: 400 });
    const exercise = typeof body.exercise === "string" ? body.exercise.trim().slice(0, 80) : "";
    if (!exercise) return NextResponse.json({ error: "name the exercise" }, { status: 400 });
    const raw = Array.isArray(body.sets) ? body.sets : null;
    if (!raw) return NextResponse.json({ error: "no sets given" }, { status: 400 });
    if (raw.length > MAX_SETS) return NextResponse.json({ error: `at most ${MAX_SETS} sets` }, { status: 400 });
    const sets = raw.map(checkSet);
    if (sets.some((s) => s === null))
      return NextResponse.json({ error: "every set needs reps or seconds" }, { status: 400 });

    const correction: Correction = {
      date,
      source,
      exercise,
      sets: sets as NonNullable<(typeof sets)[number]>[],
      logged_at: new Date().toISOString(),
    };
    await updateFile(
      "logs/corrections.json",
      (cur) => addCorrection(cur, correction),
      `Correction ${date}: ${exercise} (${correction.sets.length ? `${correction.sets.length} sets` : "didn't happen"})`
    );
    return NextResponse.json({ ok: true, correction });
  } catch (err) {
    console.error("correction failed", err);
    return NextResponse.json({ error: publicMessage(err) }, { status: 500 });
  }
}

export const POST = logged("correction", handlePOST);
