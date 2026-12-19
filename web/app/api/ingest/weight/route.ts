import { NextRequest, NextResponse } from "next/server";
import { logged } from "@/lib/log";
import { publicMessage } from "@/lib/errors";
import { bearerAuthorized } from "@/lib/cron";
import { updateFile } from "@/lib/store";
import { todayISO } from "@/lib/date";
import { mergeHealthWeights, parseHealthWeights } from "@/lib/healthWeight";

export const dynamic = "force-dynamic";

/**
 * Weigh-ins from Apple Health, posted by an iPhone Shortcut (docs/apple-health.md).
 * A Shortcut can't sign in, so this route sits outside the login gate (proxy.ts) and
 * authenticates itself with its own secret, HEALTH_INGEST_SECRET, which can do nothing
 * but add weigh-ins.
 */
async function handlePOST(req: NextRequest) {
  if (!bearerAuthorized(req, "HEALTH_INGEST_SECRET")) return new NextResponse("Not found", { status: 404 });
  try {
    const text = await req.text();
    if (text.length > 50_000) return NextResponse.json({ error: "too much data" }, { status: 413 });
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = { text };
    }
    const entries = parseHealthWeights(body);
    if (!entries.length) return NextResponse.json({ error: "no weight samples found" }, { status: 400 });

    const today = todayISO();
    let added: string[] = [];
    await updateFile(
      "logs/bodyweight.csv",
      (cur) => {
        const next = mergeHealthWeights(cur, entries, today);
        added = next.added;
        return added.length ? next.text : null;
      },
      `Bodyweight from Apple Health ${today}`
    );
    return NextResponse.json({ ok: true, received: entries.length, added });
  } catch (err) {
    console.error("health weight ingest failed", err);
    return NextResponse.json({ error: publicMessage(err) }, { status: 500 });
  }
}

export const POST = logged("ingest/weight", handlePOST);
