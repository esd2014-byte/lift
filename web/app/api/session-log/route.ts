import { NextRequest, NextResponse } from "next/server";
import { logged } from "@/lib/log";
import { publicMessage } from "@/lib/errors";
import { requireAuth } from "@/lib/guard";
import { isPastDate, todayISO } from "@/lib/date";
import { allDates, oldDay, sessionDay } from "@/lib/sessionLog";

export const dynamic = "force-dynamic";

/**
 * Look back at any session.
 *
 *   ?date=2030-01-04         that day, set by set
 *   ?date=2030-01-04&old=1   the same, from the log kept before Hevy
 *   (nothing)                the date of every session there is
 */
async function handleGET(req: NextRequest) {
  const denied = requireAuth(req);
  if (denied) return denied;
  try {
    const today = todayISO();
    const date = req.nextUrl.searchParams.get("date");
    if (date === null) return NextResponse.json({ dates: await allDates(today) });
    if (!isPastDate(date, today)) return NextResponse.json({ error: "that isn't a past date" }, { status: 400 });
    const day = await (req.nextUrl.searchParams.get("old") === "1" ? oldDay(date) : sessionDay(date));
    if (!day) return NextResponse.json({ error: "nothing is logged that day" }, { status: 404 });
    return NextResponse.json({ day });
  } catch (err) {
    console.error("session-log failed", err);
    return NextResponse.json({ error: publicMessage(err) }, { status: 500 });
  }
}

export const GET = logged("session-log", handleGET);
