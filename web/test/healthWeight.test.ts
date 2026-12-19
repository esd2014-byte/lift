/**
 * Weigh-ins from Apple Health (lib/healthWeight.ts) and the route that takes them.
 * Synthetic numbers.
 *
 *   npx tsx --test test/healthWeight.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { mergeHealthWeights, parseHealthWeights } from "@/lib/healthWeight";

test("parse: Shortcut text lines, kg converted, earliest reading of a day kept", () => {
  const text = [
    "2030-01-07T07:02:00-05:00 150.4",
    "2030-01-07T21:30:00-05:00 152.0",
    "2030-01-08T06:55:00-05:00 68.3 kg",
    "2030-01-09 151,2",
    "junk line",
    "2030-01-10T07:00:00-05:00 12", // not a weight
  ].join("\n");
  assert.deepEqual(parseHealthWeights({ text }), [
    { date: "2030-01-07", lb: 150.4 },
    { date: "2030-01-08", lb: 150.6 },
    { date: "2030-01-09", lb: 151.2 },
  ]);
  assert.deepEqual(parseHealthWeights({ samples: [{ date: "2030-01-07T07:00", lb: 150 }] }), [
    { date: "2030-01-07", lb: 150 },
  ]);
  assert.deepEqual(parseHealthWeights(null), []);
});

test("merge: fills empty and skipped days, keeps what was typed in Lift", () => {
  const csv = "date,weight_lb\n2030-01-07,149\n2030-01-08,skip\n";
  const { text, added } = mergeHealthWeights(
    csv,
    [
      { date: "2030-01-07", lb: 150.4 },
      { date: "2030-01-08", lb: 150.6 },
      { date: "2030-01-09", lb: 151.2 },
      { date: "2030-01-20", lb: 151 }, // after today
      { date: "2029-10-01", lb: 151 }, // over 60 days back
    ],
    "2030-01-10"
  );
  assert.deepEqual(added, ["2030-01-08", "2030-01-09"]);
  assert.equal(text, "date,weight_lb\n2030-01-07,149\n2030-01-08,150.6\n2030-01-09,151.2\n");
});

test("route: needs its own secret, then writes the CSV", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lift-health-"));
  mkdirSync(join(dir, "logs"));
  writeFileSync(join(dir, "logs/bodyweight.csv"), "date,weight_lb\n");
  process.env.DATA_DIR = dir;
  process.env.HEALTH_INGEST_SECRET = "test-only-secret";
  const { POST } = await import("@/app/api/ingest/weight/route");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const post = (auth: string | null, body: string) =>
    POST(
      new NextRequest("http://localhost/api/ingest/weight", {
        method: "POST",
        headers: auth ? { authorization: auth } : {},
        body,
      }),
      {}
    );
  const body = JSON.stringify({ text: `${today}T07:00:00-05:00 150.4` });
  assert.equal((await post(null, body)).status, 404);
  assert.equal((await post("Bearer wrong-secret-xx", body)).status, 404);
  const ok = await post("Bearer test-only-secret", body);
  assert.equal(ok.status, 200);
  assert.ok(readFileSync(join(dir, "logs/bodyweight.csv"), "utf8").includes(`${today},150.4`));
  assert.equal((await post("Bearer test-only-secret", "nothing here")).status, 400);
});
