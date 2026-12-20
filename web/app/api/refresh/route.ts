import { NextRequest, NextResponse } from "next/server";
import { logged } from "@/lib/log";
import { requireAuth } from "@/lib/guard";
import { syncAll } from "@/lib/sync";
import { morningHevy } from "@/lib/hevyMorning";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Manual refresh: re-pull Hevy and Voltra now instead of waiting for the daily cron.
 *
 * POST, because it commits: a GET that changes state can be triggered by any link.
 * It does NOT regenerate the brief - that's the cloud routine's job and it needs a
 * model - so the app says plainly when the brief is old rather than implying this
 * fixed it. It does re-apply the brief to Hevy's Day routines (lib/hevyMorning.ts),
 * so a brief that landed late reaches Hevy without waiting for tomorrow.
 */
async function handlePOST(req: NextRequest) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const [results, hevyRoutines] = await Promise.all([
    syncAll("manual refresh"),
    morningHevy().catch((err) => {
      // Routines are a nicety here; a failure never fails the sync.
      console.error("hevy routines on refresh failed", err);
      return null;
    }),
  ]);
  const ok = results.every((r) => r.ok);
  return NextResponse.json({ ok, results, hevyRoutines }, { status: ok ? 200 : 502 });
}

export const POST = logged("refresh", handlePOST);
