import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { isMkhControlledTestSupabaseProject } from "@/lib/vendor-payouts/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const textLimits: Record<string, number> = {
  firstName: 80, lastName: 80, phone: 30, alternatePhone: 30,
  stateOfOrigin: 80, lgaOfOrigin: 100, homeAddress: 500, homeLandmark: 200,
  homeState: 80, homeLga: 100, serviceArea: 180,
  riderLicenseType: 40, riderLicenseNumber: 80, riderLicenseExpiry: 10,
  bikeMake: 80, bikeModel: 80, registrationNumber: 40, engineNumber: 80,
  chassisNumber: 80, vehicleLicenseExpiry: 10, insuranceExpiry: 10,
  roadworthinessExpiry: 10, commercialPermitRequired: 20, commercialPermitExpiry: 10,
  nokName: 160, nokRelationship: 80, nokPhone: 25, nokAddress: 300,
  bankCode: 20, bankName: 100,
};

function cleanText(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function sanitizeDraftData(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const output: Record<string, unknown> = {};

  for (const [key, max] of Object.entries(textLimits)) output[key] = cleanText(input[key], max);

  output.engagement =
    input.engagement === "ride_to_own" || input.engagement === "freelancer" ? input.engagement : "";
  output.bikeOwnership =
    input.bikeOwnership === "owned" || input.bikeOwnership === "authorized_use" ? input.bikeOwnership : "owned";

  for (const key of ["latitude", "longitude"] as const) {
    const number = input[key];
    output[key] = typeof number === "number" && Number.isFinite(number) &&
      (key === "latitude" ? number >= -90 && number <= 90 : number >= -180 && number <= 180)
      ? number
      : null;
  }

  output.ninConsent = input.ninConsent === true;
  output.identityId = typeof input.identityId === "string" && UUID.test(input.identityId) ? input.identityId : "";
  output.bankAccountId = typeof input.bankAccountId === "string" && UUID.test(input.bankAccountId) ? input.bankAccountId : "";

  const declarations = input.declarations && typeof input.declarations === "object" && !Array.isArray(input.declarations)
    ? input.declarations as Record<string, unknown>
    : {};
  output.declarations = {
    accurate: declarations.accurate === true,
    safety: declarations.safety === true,
    privacy: declarations.privacy === true,
    noCod: declarations.noCod === true,
  };

  // Deliberately allow-list form fields. Raw NINs, bank account numbers,
  // passwords, provider payloads and document contents are never accepted.
  return output;
}

async function getEligibleApplicant(userId: string) {
  const { data: profile, error } = await adminClient
    .from("profiles")
    .select("id,role,vendor_id")
    .eq("id", userId)
    .maybeSingle();

  const role = String(profile?.role ?? "").trim().toLowerCase();
  if (error || !profile || profile.vendor_id || !["customer", "rider_applicant"].includes(role)) return null;
  return profile;
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return json({ success: false, message: "Please sign in." }, 401);
  if (!user.email_confirmed_at) return json({ success: false, message: "Verify your email before continuing." }, 409);
  if (!isMkhControlledTestSupabaseProject()) return json({ success: false, message: "Rider draft saving is unavailable outside the controlled MKH QA project." }, 503);

  const profile = await getEligibleApplicant(user.id);
  if (!profile) return json({ success: false, message: "This account is not eligible for Rider Onboarding." }, 403);

  const { data: draft, error } = await adminClient
    .from("rider_onboarding_drafts")
    .select("current_step,draft_data,updated_at")
    .eq("applicant_user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Rider onboarding draft could not be loaded:", error.message);
    return json({ success: false, message: "Unable to load your saved Rider Application progress." }, 500);
  }
  if (!draft) return json({ success: true, draft: null });

  const draftData = sanitizeDraftData(draft.draft_data) ?? {};
  let identityVerification = null;
  let bankAccount = null;

  const identityId = String(draftData.identityId ?? "");
  if (identityId) {
    const { data } = await adminClient.from("rider_onboarding_identity_verifications")
      .select("id,provider_environment,verification_status,all_validation_passed,is_test_verification")
      .eq("id", identityId).eq("applicant_user_id", user.id).maybeSingle();
    if (data) {
      identityVerification = {
        id: data.id,
        status: data.verification_status,
        environment: data.provider_environment,
        all_validation_passed: data.all_validation_passed,
        is_test_verification: data.is_test_verification,
      };
    } else {
      draftData.identityId = "";
    }
  }

  const bankAccountId = String(draftData.bankAccountId ?? "");
  if (bankAccountId) {
    const { data } = await adminClient.from("rider_onboarding_bank_accounts")
      .select("id,bank_name,bank_code,account_name,verification_status,is_test_account,paystack_recipient_code,account_number")
      .eq("id", bankAccountId).eq("applicant_user_id", user.id).maybeSingle();
    if (data && data.verification_status === "test_verified" && data.is_test_account &&
        data.paystack_recipient_code === null && data.account_number === null) {
      bankAccount = {
        id: data.id,
        bank_name: data.bank_name,
        bank_code: data.bank_code,
        account_name: data.account_name,
      };
    } else {
      draftData.bankAccountId = "";
    }
  }

  return json({
    success: true,
    draft: {
      current_step: Math.min(8, Math.max(1, Number(draft.current_step) || 1)),
      draft_data: draftData,
      updated_at: draft.updated_at,
    },
    identity_verification: identityVerification,
    bank_account: bankAccount,
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return json({ success: false, message: "Please sign in to save your progress." }, 401);
  if (!user.email_confirmed_at) return json({ success: false, message: "Verify your email before saving your application." }, 409);
  if (!isMkhControlledTestSupabaseProject()) return json({ success: false, message: "Rider draft saving is unavailable outside the controlled MKH QA project." }, 503);

  const profile = await getEligibleApplicant(user.id);
  if (!profile) return json({ success: false, message: "This account is not eligible for Rider Onboarding." }, 403);

  let body: any;
  try { body = await request.json(); } catch { return json({ success: false, message: "A valid JSON request is required." }, 400); }
  const currentStep = Number(body?.current_step);
  if (!Number.isInteger(currentStep) || currentStep < 1 || currentStep > 8) {
    return json({ success: false, message: "The saved application step is invalid." }, 400);
  }
  let serialized = "";
  try { serialized = JSON.stringify(body?.draft_data ?? null); } catch { /* handled below */ }
  if (!serialized || serialized.length > 30000) {
    return json({ success: false, message: "The application draft is too large or invalid." }, 400);
  }
  const draftData = sanitizeDraftData(body?.draft_data);
  if (!draftData) return json({ success: false, message: "A valid application draft is required." }, 400);

  const { data: submitted, error: submittedError } = await adminClient.from("rider_applications")
    .select("id,status")
    .eq("applicant_user_id", user.id)
    .in("status", ["pending", "under_review", "approved_test"])
    .limit(1)
    .maybeSingle();
  if (submittedError) return json({ success: false, message: "Unable to confirm your application status before saving." }, 500);
  if (submitted) return json({ success: false, message: "Your Rider Application has already been submitted and is in the review process." }, 409);

  const identityId = String(draftData.identityId ?? "");
  if (identityId) {
    const { data, error } = await adminClient.from("rider_onboarding_identity_verifications")
      .select("id").eq("id", identityId).eq("applicant_user_id", user.id).maybeSingle();
    if (error || !data) return json({ success: false, message: "The identity verification reference does not belong to this applicant." }, 400);
  }

  const bankAccountId = String(draftData.bankAccountId ?? "");
  if (bankAccountId) {
    const { data, error } = await adminClient.from("rider_onboarding_bank_accounts")
      .select("id,verification_status,is_test_account,paystack_recipient_code,account_number")
      .eq("id", bankAccountId).eq("applicant_user_id", user.id).maybeSingle();
    if (error || !data || data.verification_status !== "test_verified" || !data.is_test_account ||
        data.paystack_recipient_code !== null || data.account_number !== null) {
      return json({ success: false, message: "The bank-verification reference is not a valid Paystack TEST record for this applicant." }, 400);
    }
  }

  const now = new Date().toISOString();
  const { error: saveError } = await adminClient.from("rider_onboarding_drafts").upsert({
    applicant_user_id: user.id,
    current_step: currentStep,
    draft_data: draftData,
    updated_at: now,
  }, { onConflict: "applicant_user_id" });

  if (saveError) {
    console.error("Rider onboarding draft save failed:", saveError.message);
    return json({ success: false, message: "We could not save your progress. Please try again; your form has not advanced." }, 500);
  }

  return json({ success: true, current_step: currentStep, saved_at: now, message: "Your Rider Application progress has been saved securely." });
}
