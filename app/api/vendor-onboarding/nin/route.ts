import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import {
  guardNonProductionProductionDatabaseWrite,
  isMkhControlledTestSupabaseProject,
  requireVendorOnboardingUser,
  vendorPayoutJson,
} from "@/lib/vendor-payouts/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type YouverifyPayload = {
  success?: boolean;
  statusCode?: number;
  data?: {
    status?: string;
    entityId?: string;
    allValidationPassed?: boolean;
  };
};

function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function sandboxConfiguration() {
  // MKH-Production Supabase is the controlled QA database. Allow the Youverify
  // sandbox from the app's Vercel Production runtime only while this exact
  // Supabase project is configured. The synthetic NIN is never accepted on a
  // different Supabase project or sent to a live Youverify endpoint.
  if (!isMkhControlledTestSupabaseProject()) return null;
  const apiKey = process.env.YOUVERIFY_TEST_API_KEY;
  const expectedNin = "11111111111";
  const baseUrl = process.env.YOUVERIFY_TEST_BASE_URL || "https://api.sandbox.youverify.co";
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return null;
  }
  if (
    !apiKey ||
    parsed.protocol !== "https:" ||
    parsed.hostname !== "api.sandbox.youverify.co" ||
    parsed.pathname !== "/"
  ) return null;
  return { apiKey, expectedNin, baseUrl: "https://api.sandbox.youverify.co" };
}

export async function POST(request: NextRequest) {
  const access = await requireVendorOnboardingUser();
  if ("response" in access) return access.response;

  const writeGuard = guardNonProductionProductionDatabaseWrite();
  if (writeGuard) return writeGuard;
  if (!access.user.email_confirmed_at) {
    return vendorPayoutJson({ success: false, code: "EMAIL_NOT_VERIFIED", message: "Verify your email through Supabase Auth before online identity verification." }, 409);
  }

  const config = sandboxConfiguration();
  if (!config) {
    return vendorPayoutJson({
      success: false,
      code: "SANDBOX_ONLY_NOT_CONFIGURED",
      message: "NIN sandbox testing is unavailable. Production/live NIN verification has not been enabled for MKH.",
    }, 503);
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return vendorPayoutJson({ success: false, message: "A valid JSON verification request is required." }, 400);
  }

  const nin = clean(body?.nin, 11);
  const firstName = clean(body?.first_name, 80);
  const lastName = clean(body?.last_name, 80);
  const dateOfBirth = clean(body?.date_of_birth, 10);
  const subjectType = clean(body?.subject_type, 40);
  const subjectFullName = `${firstName} ${lastName}`.trim().slice(0, 160);
  const consentVersion = clean(body?.consent_version, 40);

  if (nin !== config.expectedNin || !/^\d{11}$/.test(nin)) {
    return vendorPayoutJson({ success: false, code: "SANDBOX_TEST_ID_ONLY", message: "This endpoint accepts only the configured synthetic Youverify sandbox test identity. Do not submit a real person's NIN to the sandbox." }, 400);
  }
  if (!firstName || !lastName || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || Number.isNaN(Date.parse(`${dateOfBirth}T00:00:00Z`))) {
    return vendorPayoutJson({ success: false, message: "Enter the first name, surname and date of birth required for NIN comparison." }, 400);
  }
  if (!["owner", "authorized_representative"].includes(subjectType) || !subjectFullName || body?.consent_accepted !== true || !consentVersion) {
    return vendorPayoutJson({ success: false, message: "The identity subject and explicit NIN-verification consent are required." }, 400);
  }

  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("id,role,vendor_id")
    .eq("id", access.user.id)
    .maybeSingle();
  const role = String(profile?.role ?? "").trim().toLowerCase();
  if (profileError || profile?.vendor_id || (role && role !== "vendor_applicant")) {
    return vendorPayoutJson({ success: false, message: "This account is not eligible for vendor onboarding identity verification." }, 403);
  }

  // A modest attempt cap limits accidental repeated premium lookups. It is
  // enforced on the server and does not expose the NIN in query/log output.
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await adminClient
    .from("vendor_onboarding_identity_verifications")
    .select("id", { count: "exact", head: true })
    .eq("applicant_user_id", access.user.id)
    .gte("created_at", since);
  if (countError) {
    console.error("NIN attempt-limit lookup failed:", countError.message);
    return vendorPayoutJson({ success: false, message: "NIN verification is temporarily unavailable." }, 503);
  }
  if ((count ?? 0) >= 5) {
    return vendorPayoutJson({ success: false, message: "The hourly NIN verification limit has been reached. Please try again later." }, 429);
  }

  const requestId = randomUUID();
  const consentAt = new Date().toISOString();
  try {
    const response = await fetch(`${config.baseUrl}/v2/api/identity/ng/nin`, {
      method: "POST",
      cache: "no-store",
      headers: {
        token: config.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        id: nin,
        premiumNin: true,
        metadata: { requestId },
        isSubjectConsent: true,
        validations: {
          data: {
            lastName,
            firstName,
            dateOfBirth,
          },
        },
      }),
    });

    const payload = await response.json().catch(() => null) as YouverifyPayload | null;
    const providerData = payload?.data;
    if (!response.ok || payload?.success !== true || !providerData) {
      // Never log or return the request body, NIN, or provider payload.
      console.error("Youverify sandbox NIN request was not successful. HTTP status:", response.status);
      return vendorPayoutJson({ success: false, message: "Youverify could not complete the sandbox identity check. Please review the details and retry." }, 502);
    }

    const allPassed = providerData.allValidationPassed === true;
    const providerStatus = clean(providerData.status, 40).toLowerCase();
    const verificationStatus = allPassed && ["found", "success", "verified"].includes(providerStatus)
      ? "verified"
      : providerStatus === "not_found" || providerStatus === "not found"
        ? "not_found"
        : "requires_review";

    const { data: saved, error: saveError } = await adminClient
      .from("vendor_onboarding_identity_verifications")
      .insert({
        applicant_user_id: access.user.id,
        provider: "youverify",
        provider_environment: "sandbox",
        provider_reference: clean(providerData.entityId, 120) || null,
        request_id: requestId,
        subject_type: subjectType,
        subject_full_name: subjectFullName,
        verification_status: verificationStatus,
        all_validation_passed: allPassed,
        consent_at: consentAt,
        consent_version: consentVersion,
        verified_at: verificationStatus === "verified" ? new Date().toISOString() : null,
      })
      .select("id,verification_status,provider_environment,all_validation_passed,created_at")
      .single();

    if (saveError || !saved) {
      console.error("Minimal NIN verification result could not be stored:", saveError?.message ?? "No row returned");
      return vendorPayoutJson({ success: false, message: "The identity check completed, but MKH could not safely record its result. Please contact support before retrying." }, 500);
    }

    return vendorPayoutJson({
      success: true,
      identity_verification: {
        id: saved.id,
        status: saved.verification_status,
        environment: saved.provider_environment,
        all_validation_passed: saved.all_validation_passed,
        created_at: saved.created_at,
        approvable_for_live_onboarding: false,
      },
      message: verificationStatus === "verified"
        ? "The synthetic sandbox identity matched. This is a test result only and cannot approve a real MKH applicant."
        : "The sandbox identity did not pass every comparison. Review the entered details; this test result cannot approve a real MKH applicant.",
    });
  } catch (error) {
    console.error("Youverify sandbox NIN request failed:", error instanceof Error ? error.message : "unknown error");
    return vendorPayoutJson({ success: false, message: "Youverify sandbox verification is temporarily unavailable." }, 502);
  }
}
