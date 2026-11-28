import crypto from "node:crypto";
import type { NextRequest } from "next/server";

export interface AuthCheckResult {
  ok: boolean;
  status?: number;
  error?: string;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyCronAuth(request: NextRequest): AuthCheckResult {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) {
    return {
      ok: false,
      status: 500,
      error: "CRON_SECRET não configurado no servidor",
    };
  }

  const authHeader = request.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;
  const headerToken = request.headers.get("x-cron-secret")?.trim() ?? null;
  const queryToken = request.nextUrl.searchParams.get("token")?.trim() ?? null;

  const candidate = bearerToken || headerToken || queryToken;
  if (!candidate || !safeEqual(candidate, expected)) {
    return {
      ok: false,
      status: 401,
      error: "Não autorizado",
    };
  }

  return { ok: true };
}
