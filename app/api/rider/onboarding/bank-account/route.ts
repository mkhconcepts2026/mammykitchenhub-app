import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { isMkhControlledTestSupabaseProject } from "@/lib/vendor-payouts/server";
import { encryptRiderAccountNumber, paystackRequest } from "@/lib/rider-payouts/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return json({ success: false, message: "Please sign in to continue Rider Onboarding." }, 401);
  if (!user.email_confirmed_at) return json({ success: false, message: "Verify your email address before submitting bank details." }, 409);
  if (!isMkhControlledTestSupabaseProject()) return json({ success: false, message: "Rider bank verification is restricted to the controlled MKH QA project." }, 503);

  let body: any;
  try { body = await request.json(); } catch { return json({ success: false, message: "A valid JSON request is required." }, 400); }
  const bankCode = clean(body?.bank_code, 20);
  const requestedB¶»§q«^