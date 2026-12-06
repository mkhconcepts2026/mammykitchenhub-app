import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { isMkhControlledTestSupabaseProject } from "@/lib/vendor-payouts/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return json({ success: false, message: "Please sign in." }, 401);
  const { data: profile, error: profileError } = await adminClient.from("profiles").select("id,role,vendor_id").eq("id", user.id).maybeSingle();
  const role = String(profile?.role ?? "").trim().toLowerCase();
  if (profileError || !profile || profile.vendor_id || !["customer", "rider_applicant"].includes(role)) return json({ success: false, message: "This account is not eligible for Rider Onboarding." }, 403);
  const { data, error } = await adminClient.from("rider_applications")
    .select("id,engagement_type,service_area,status,is_test_application,admin_review_notes,created_at,updated_at")
    .eq("applicant_user_id", user.id).in("status", ["pending"¶»§q«^