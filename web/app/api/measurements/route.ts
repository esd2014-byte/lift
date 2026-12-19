import { NextRequest, NextResponse } from "next/server";
import { logged } from "@/lib/log";
import { publicMessage } from "@/lib/errors";
import { requireAuth } from "@/lib/guard";
import { updateFile } from "@/lib/store";
import { todayISO } from "@/lib/date";
import { upsertCsvDay } from "@/lib/dailyLog";

export const dynamic = "force-dynamic";

// `arm` is the old single-arm column, still accepted; left and right are taped apart now.
const FIELDS = ["waist", "arm", "shoulder", "arm_left", "arm_right"] as const;

/** The columns. The first four are the original file's, so old rows still line up. */
const MEASUREMENTS_HEADER = "date,waist_in,arm_in,shoulder_in,arm_left_in,arm_right_in";

/** Weekly tape measurements. Waist vs arm is what the lean-gain guardrail runs on. */
async function handlePOST(req: NextRequest) {
  const denied = requireAuth(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const values: Record<string, number> = {};
    for (const f of FIELDS) {
      const v = Number(body[f]);
      if (body[f] === undefined || body[f] === "" || body[f] === null) continue;
      if (!Number.isFinite(v) || v <= 0 || v > 100) {
        return NextResponse.json({ error: `${f} must be inches, 0-100` }, { status: 400 });
      }
      values[f] = v;
    }
    if (!Object.keys(values).length) {
      return NextResponse.json({ error: "no measurements provided" }, { status: 400 });
    }

    const path = "logs/measurements.csv";
    const today = todayISO();
    const v = (f: (typeof FIELDS)[number]) => values[f] ?? "";
    await updateFile(
      path,
      (cur) => {
        // A file from before left/right gets the longer header; its rows still read.
        const upgraded = cur?.startsWith("date,waist_in,arm_in,shoulder_in\n")
          ? cur.replace(/^[^\n]*/, MEASUREMENTS_HEADER)
          : cur;
        return upsertCsvDay(
          upgraded,
          MEASUREMENTS_HEADER,
          today,
          `${v("waist")},${v("arm")},${v("shoulder")},${v("arm_left")},${v("arm_right")}`
        ).text;
      },
      `Measurements ${today}`
    );
    return NextResponse.json({ ok: true, date: today, values });
  } catch (err) {
    console.error("measurements failed", err);
    return NextResponse.json({ error: publicMessage(err) }, { status: 500 });
  }
}

export const POST = logged("measurements", handlePOST);
