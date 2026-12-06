import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
const BUCKET = "rider-onboarding-documents";

async function adminAccess() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { response: json({ success: false, message: "Please sign in." }, 401) } as const;
  const { data: role, error: roleError } = await supabase.rpc("current_effective_app_role");
  if (roleError || !["ADMIN", "COO"].includes(String(role ?? "").trim().toUpperCase())) return { response: json({ success: false, message: "Admin access is required." }, 403) } as const;
  return { user } as const;
}

export async function GET() {
  const access = await adminAccess();
  if ("response" in access) return access.response;
  const { data, error } = await adminClient.from("rider_applications").select(`
    id, applicant_user_id, full_name, email, phone, engagement_type, service_area,
    applicant_details, status, assessment_status, training_status, is_test_application,
    admin_review_notes, reviewed_by, approved_by, approved_at, created_at, updated_at,
    identity:rider_onboarding_identity_verifications!rider_app¶»§q«^