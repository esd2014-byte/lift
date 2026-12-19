import { NextRequest } from "next/server";

/**
 * Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. Constant-time compare,
 * and fail closed when the secret isn't configured.
 */
export function cronAuthorized(req: NextRequest): boolean {
  return bearerAuthorized(req, "CRON_SECRET");
}

/** `Authorization: Bearer <the env var's value>`. Fails closed when it isn't set. */
export function bearerAuthorized(req: NextRequest, env: string): boolean {
  const secret = process.env[env]?.trim();
  if (!secret) {
    console.error(`${env} is not set - refusing`);
    return false;
  }
  const got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}
