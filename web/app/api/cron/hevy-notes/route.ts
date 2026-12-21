import { NextRequest, NextResponse } from "next/server";
import { logged } from "@/lib/log";
import { morningHevy } from "@/lib/hevyMorning";
import { cronAuthorized } from "@/lib/cron";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * After the morning brief: today's Hevy routine and fresh notes on the rest.
 * Scheduled an hour after the brief usually lands. The logic is lib/hevyMorning.ts.
 */
async function handleGET(req: NextRequest) {
  if (!cronAuthorized(req)) return new NextResponse("Not found", { status: 404 });
  const result = await morningHevy();
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export const GET = logged("cron/hevy-notes", handleGET);
