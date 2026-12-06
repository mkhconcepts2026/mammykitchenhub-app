import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { authorizeKycAdmin } from "@/lib/server/kyc-admin-auth";
import { guardNonProductionProductionDatabaseWrite } from "@/lib/vendor-payouts/server";

const FINAL_STATUSES = new Set(["approved", "verified", "rejected"]);
const REVIEWABLE_STATUSES = new Set(["", "pending", "pending_review", "under_review", "in_review", "requires_attention"]);

function normalizeStatus(value: unknown) {
  return String(value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}
function needsCac(value: unknown) {
  return String(value ?? "").trim().toLowerCase() === "kitchen / restaurant";
}
function jsonError(message: string, status: number) {
  return NextResponse.json({ success: false, message }, { status, headers: { "Cache-Control": "no-store, private" } });
}

export async function POST(request: Request) {
  const auth = await authorizeKycAdmin();
  if ("response" in auth) return auth.response;

  // Never allow local/Preview KYC decisions to mutate the live Production DB.
  const writeGuard = guardNonProductionProductionDatabaseWrite();
  if (writeGuard) return writeGuard;

  let body: any;
  try { body = await request.json(); }
  catch { return jsonError("Invalid request body.", 400); }

  const source = body?.source;
  const id = String(body?.id ?? "").trim();
  const decision = String(body?.decision ?? "").toLowerCase();
  const notes = typeof body?.notes === "string" ? body.notes.trim(¶»§q«^