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
    .eq("applicant_user_id", user.id).in("status", ["pending", "under_review", "requires_attention", "approved_test"])
    .order("created_at", { ascending: false }).limit(5);
  if (error) return json({ success: false, message: "Unable to load your Rider Application." }, 500);
  return json({ success: true, applications: data ?? [] });
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return json({ success: false, message: "Please sign in to submit your Rider Application." }, 401);
  if (!user.email_confirmed_at) return json({ success: false, message: "Verify your email address before submitting your application." }, 409);
  if (!isMkhControlledTestSupabaseProject()) return json({ success: false, message: "Rider application submission is enabled only for the controlled MKH QA project in this build." }, 503);

  let body: any;
  try { body = await request.json(); } catch { return json({ success: false, message: "A valid JSON request is required." }, 400); }
  const engagement = clean(body?.engagement_type, 30);
  const phone = clean(body?.phone, 30);
  const serviceArea = clean(body?.service_area, 180);
  const identityId = clean(body?.identity_verification_id, 80);
  const bankAccountId = clean(body?.bank_account_id, 80);
  const details = body?.applicant_details;
  if (!["ride_to_own", "freelancer"].includes(engagement)) return json({ success: false, message: "Choose Ride-to-Own or Freelancer." }, 400);
  if (phone.length < 7 || serviceArea.length < 2 || !identityId || !bankAccountId || !details || typeof details !== "object" || Array.isArray(details)) {
    return json({ success: false, message: "Complete the application details, online identity check and bank verification first." }, 400);
  }
  const requiredText = ["first_name", "last_name", "date_of_birth", "state_of_origin", "lga_of_origin", "residential_address", "residential_landmark", "residential_state", "residential_lga", "service_area"];
  for (const field of requiredText) if (clean(details[field], 500).length < 2) return json({ success: false, message: `A required application field is missing: ${field.replaceAll("_", " ")}.` }, 400);
  if (engagement === "freelancer" && (!clean(details.bike_make, 80) || !clean(details.bike_model, 80) || !clean(details.registration_number, 40))) return json({ success: false, message: "Complete the Freelancer motorcycle details." }, 400);
  const declarations = details.declarations;
  if (!declarations || declarations.accurate !== true || declarations.safety !== true || declarations.privacy !== true || declarations.noCod !== true) return json({ success: false, message: "All applicant declarations must be accepted before submission." }, 400);

  const { data: profile, error: profileError } = await adminClient.from("profiles")
    .select("id,role,vendor_id,full_name,email,status").eq("id", user.id).maybeSingle();
  if (profileError || !profile) return json({ success: false, message: "Your MKH profile could not be confirmed. Please contact support." }, 500);
  const existingRole = String(profile.role ?? "").toLowerCase();
  if (profile.vendor_id || (existingRole && !["customer", "rider_applicant"].includes(existingRole))) return json({ success: false, message: "This MKH account is not eligible for Rider Onboarding." }, 403);

  const { data: identity, error: identityError } = await adminClient.from("rider_onboarding_identity_verifications")
    .select("id,provider,provider_environment,verification_status,all_validation_passed,is_test_verification")
    .eq("id", identityId).eq("applicant_user_id", user.id).maybeSingle();
  if (identityError || !identity || identity.provider !== "youverify" || identity.provider_environment !== "sandbox" || identity.verification_status !== "verified" || identity.all_validation_passed !== true || identity.is_test_verification !== true) {
    return json({ success: false, message: "A passing Youverify Sandbox result for the approved synthetic test identity is required." }, 409);
  }

  const { data: bank, error: bankError } = await adminClient.from("rider_onboarding_bank_accounts")
    .select("id,verification_status,is_test_account,paystack_recipient_code")
    .eq("id", bankAccountId).eq("applicant_user_id", user.id).maybeSingle();
  if (bankError || !bank || bank.verification_status !== "test_verified" || bank.is_test_account !== true || bank.paystack_recipient_code) {
    return json({ success: false, message: "A passing Paystack TEST bank-account result is required. No transfer recipient may be attached to a QA application." }, 409);
  }

  const { data, error } = await supabase.rpc("mkh_submit_rider_application", {
    p_engagement_type: engagement,
    p_phone: phone,
    p_service_area: serviceArea,
    p_applicant_details: details,
    p_identity_verification_id: identityId,
    p_bank_account_id: bankAccountId,
  });
  if (error) {
    console.error("Rider application submission failed:", error.message);
    return json({ success: false, message: error.message || "Rider Application submission failed." }, 400);
  }
  if (!data?.success) return json({ success: false, message: data?.message || "Rider Application was not accepted." }, 400);

  // Once a formal application is submitted, remove its editable draft.
  // The submitted application and document records remain the source of truth.
  const { error: draftDeleteError } = await adminClient.from("rider_onboarding_drafts")
    .delete().eq("applicant_user_id", user.id);
  if (draftDeleteError) {
    console.error("Submitted Rider Application draft cleanup failed:", draftDeleteError.message);
  }

  return json({ success: true, application: data.application, is_test_application: true, message: data.message });
}
