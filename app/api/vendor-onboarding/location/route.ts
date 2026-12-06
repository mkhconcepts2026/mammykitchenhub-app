import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { getGooglePlacesApiKey, getGooglePlaceDetails, validSessionToken } from "@/lib/server/googlePlaces";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestCounts = new Map<string, { startedAt: number; count: number }>();

function fail(message: string, status = 400) {
  return NextResponse.json({ success: false, message }, { status, headers: { "Cache-Control": "no-store, private" } });
}

function sameSiteRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (!host) return false;
  try { return new URL(origin).host.toLowerCase() === host.toLowerCase(); }
  catch { return false; }
}

function withinRequestLimit(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const key = forwarded || request.headers.get("x-real-ip") || "unknown";
  const now = Date.now();
  const current = requestCounts.get(key);
  if (!current || now - current.startedAt >= 60_000) {
    requestCounts.set(key, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= 45) return false;
  current.count += 1;
  return true;
}

function safeSearch(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, 100).replace(/[%_,]/g, " ") : "";
}

async fu¶»§q«^