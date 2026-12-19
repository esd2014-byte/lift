import { NextRequest, NextResponse } from "next/server";
import { logged } from "@/lib/log";
import { publicMessage } from "@/lib/errors";
import { requireAuth } from "@/lib/guard";
import { updateFile } from "@/lib/store";
import { applyTolerances, TOLERANCES } from "@/lib/tolerance";
import { rateTry, TRY_PATH } from "@/lib/tryList";
import { todayISO } from "@/lib/date";

export const dynamic = "force-dynamic";

const LIBRARY_PATH = "library/exercises.yaml";

/**
 * Save tolerance ratings.
 *
 * `updates`: library exercises by id. `try`: Hevy exercises outside the library, by
 * their Hevy title (lib/tryList.ts). Either can hold several ratings: one commit each.
 */
async function handlePOST(req: NextRequest) {
  const denied = requireAuth(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as { updates?: Record<string, string>; try?: Record<string, string> };
    const tries = body.try && typeof body.try === "object" ? Object.entries(body.try) : [];
    if (tries.length) {
      if (tries.length > 20) return NextResponse.json({ error: "too many" }, { status: 400 });
      for (const [title, value] of tries) {
        if (!title.trim() || title.length > 100)
          return NextResponse.json({ error: "invalid exercise title" }, { status: 400 });
        if (!(TOLERANCES as readonly string[]).includes(value))
          return NextResponse.json({ error: `invalid rating for ${title}: ${value}` }, { status: 400 });
      }
      const today = todayISO();
      await updateFile(
        TRY_PATH,
        (raw) => tries.reduce<string | null>((acc, [t, v]) => rateTry(acc, t, v, today), raw),
        `Rate ${tries.map(([t, v]) => `${t}: ${v}`).join(", ")} (Try from Hevy)\n\nRated from the phone.`
      );
      if (!body.updates) return NextResponse.json({ ok: true, changed: tries.length });
    }
    const updates = body.updates;
    if (!updates || typeof updates !== "object" || !Object.keys(updates).length) {
      return NextResponse.json({ error: "no updates" }, { status: 400 });
    }
    for (const [id, value] of Object.entries(updates)) {
      if (!(TOLERANCES as readonly string[]).includes(value)) {
        return NextResponse.json({ error: `invalid tolerance for ${id}: ${value}` }, { status: 400 });
      }
    }

    const n = Object.keys(updates).length;
    const summary = Object.entries(updates)
      .map(([id, v]) => `${id}: ${v}`)
      .join(", ");
    let found = true;
    const { changed } = await updateFile(
      LIBRARY_PATH,
      (raw) => {
        if (!raw) {
          found = false;
          return null;
        }
        return applyTolerances(raw, updates);
      },
      `Rate ${n} exercise${n === 1 ? "" : "s"}\n\n${summary}\n\nRated from the phone.`
    );
    if (!found) return NextResponse.json({ error: "library not found" }, { status: 500 });
    if (!changed) return NextResponse.json({ ok: true, changed: 0 });

    return NextResponse.json({ ok: true, changed: n });
  } catch (err) {
    console.error("tolerance failed", err);
    return NextResponse.json({ error: publicMessage(err) }, { status: 500 });
  }
}

export const POST = logged("tolerance", handlePOST);
