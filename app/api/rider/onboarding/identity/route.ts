import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { isMkhControlledTestSupabaseProject } from "@/lib/vendor-payouts/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type YouverifyPayload = {
  success?: boolean;
  statusCode?: number;
  data?: { status?: string; entityId?: string; allValidationPassed?: boolean };
};

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function sandboxConfiguration() {
  // MKH-Production is the explicitly approved controlled QA Supabase project.
  // Synthetic test NIN verification may run from Vercel Production only while
  // the server points to this exact project and uses Youverify's sandbox host.
  if (!isMkhControlledTestSupabaseProject()) return null;
  const apiKey = process.env.YOUVERIFY_TEST_API_KEY;
  if (!apiKey) return null;
  return { apiKey, baseUrl: "https://api.sandbox.youverify.co", testNin: "11111111111" };
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return json({ success: false, message: "Please sign in to continue Rider Onboarding." }, 401);
  if (!user.email_confirmed_at) return json({ success: false, message: "Verify your email address before online NIN verification." }, 409);

  const config = sandboxConfiguration();
  if (!config) return json({ success: false, code: "SANDBOX_ONLY_NOT_CONFIGURED", message: "Youverify Sandbox is unavailable. Confirm the configured test API key and controlled MKH QA project." }, 503);

  let body: any;
  try { body = await request.json(); } catch { return json({ success: false, message: "A valid JSON verification request is required." }, 400); }
  const nin = clean(body?.nin, 11);
  const firstName = clean(body?.first_name, 80);
  const lastName = clean(body?.last_name, 80);
  const dateOfBirth = clean(body?.date_of_birth, 10);
  const consentVersion = clean(body?.consent_version, 60);
  if (nin !== config.testNin || !/^\d{11}$/.test(nin)) {
    return json({ success: false, code: "SANDBOX_TEST_ID_ONLY", message: "This QA endpoint accepts only the approved synthetic test NIN. Never enter a real person's NIN into this sandbox." }, 400);
  }
  if (!firstName || !lastName || !validDate(dateOfBirth)) return json({ success: false, message: "Enter the applicant first name, surname and a valid date of birth for comparison." }, 400);
  if (body?.consent_accepted !== true || !consentVersion) return json({ success: false, message: "Affirmative online identity-verification consent is required." }, 400);

  const { data: profile, error: profileError } = await adminClient
    .from("profiles").select("id,role,vendor_id,full_name").eq("id", user.id).maybeSingle();
  const role = String(profile?.role ?? "").trim().toLowerCase();
  if (profileError || !profile || profile.vendor_id || !["customer", "rider_applicant"].includes(role)) {
    return json({ success: false, message: "This account is not eligible for Rider Onboarding identity verification." }, 403);
  }

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await adminClient
    .from("rider_onboarding_identity_verifications").select("id", { count: "exact", head: true })
    .eq("applicant_user_id", user.id).gte("created_at", since);
  if (countError) return json({ success: false, message: "Identity verification is temporarily unavailable." }, 503);
  if ((count ?? 0) >= 5) return json({ success: false, message: "The hourly identity verification limit has been reached. Please try again later." }, 429);

  const requestId = randomUUID();
  const consentAt = new Date().toISOString();
  try {
    const response = await fetch(`${config.baseUrl}/v2/api/identity/ng/nin`, {
      method: "POST", cache: "no-store",
      headers: { token: config.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: nin,
        premiumNin: true,
        metadata: { requestId, product: "mkh-rider-onboarding" },
        isSubjectConsent: true,
        validations: { data: { lastName, firstName, dateOfBirth } },
      }),
    });
    const payload = await response.json().catch(() => null) as YouverifyPayload | null;
    const providerData = payload?.data;
    if (!response.ok || payload?.success !== true || !providerData) {
      console.error("Youverify sandbox Rider NIN request was not successful. HTTP status:", response.status);
      return json({ success: false, message: "Youverify could not complete the sandbox identity check. Review the comparison details and retry." }, 502);
    }

    const allPassed = providerData.allValidationPassed === true;
    const providerStatus = clean(providerData.status, 40).toLowerCase();
    const verificationStatus = allPassed && ["found", "success", "verified"].includes(providerStatus)
      ? "verified"
      : providerStatus === "not_found" || providerStatus === "not found" ? "not_found" : "requires_review";
    const fullName = `${firstName} ${lastName}`.trim().slice(0, 160);

    const { data: saved, error: saveError } = await adminClient
      .from("rider_onboarding_identity_verifications")
      .insert({
        applicant_user_id: user.id,
        provider: "youverify",
        provider_environment: "sandbox",
        provider_reference: clean(providerData.entityId, 120) || null,
        request_id: requestId,
        subject_full_name: fullName,
        comparison_date_of_birth: dateOfBirth,
        verification_status: verificationStatus,
        all_validation_passed: allPassed,
        consent_at: consentAt,
        consent_version: consentVersion,
        verified_at: verificationStatus === "verified" ? new Date().toISOString() : null,
        is_test_verification: true,
      })
      .select("id,verification_status,provider_environment,all_validation_passed,is_test_verification,created_at")
      .single();

    if (saveError || !saved) {
      console.error("Minimal Rider NIN verification record could not be stored:", saveError?.message ?? "No row returned");
      return json({ success: false, message: "The provider check completed, but MKH could not safely record its result." }, 500);
    }

    return json({
      success: true,
      identity_verification: {
        id: saved.id,
        status: saved.verification_status,
        environment: saved.provider_environment,
        all_validation_passed: saved.all_validation_passed,
        is_test_verification: saved.is_test_verification,
        created_at: saved.created_at,
      },
      message: verificationStatus === "verified"
        ? "Youverify Sandbox returned a passing synthetic identity comparison. This QA result cannot approve or activate a real rider."
        : "The sandbox comparison did not pass all checks. The application remains unverified and requires correction or review.",
    });
  } catch (error) {
    console.error("Youverify sandbox Rider NIN request failed:", error instanceof Error ? error.message : "unknown error");
    return json({ success: false, message: "Youverify Sandbox is temporarily unavailable." }, 502);
  }
}
