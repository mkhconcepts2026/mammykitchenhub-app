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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function validOwnedPrivatePath(value: unknown, folder: "cac" | "selfies", userId: string): value is string {
  if (typeof value !== "string" || value.length > 512) return false;
  const parts = value.split("/");
  if (parts.length !== 2 || parts[0] !== folder) return false;
  const filename = parts[1];
  return filename.startsWith(`${userId}-`) && /^[a-zA-Z0-9._-]+$/.test(filename) && !filename.includes("..");
}

function validOwnedKitchenPath(value: unknown, userId: string): value is string {
  if (typeof value !== "string" || value.length > 512) return false;
  const parts = value.split("/");
  if (parts.length !== 3 || parts[0] !== "kitchens" || parts[1] !== userId) return false;
  return parts[2].startsWith(`${userId}-`) && /^[a-zA-Z0-9._-]+$/.test(parts[2]) && !parts[2].includes("..");
}

async function confirmStorageObject(bucket: string, path: string) {
  const { data, error } = await adminClient.storage.from(bucket).createSignedUrl(path, 60);
  return !error && Boolean(data?.signedUrl);
}

export async function POST(request: NextRequest) {
  const access = await requireVendorOnboardingUser();
  if ("response" in access) return access.response;

  const writeGuard = guardNonProductionProductionDatabaseWrite();
  if (writeGuard) return writeGuard;

  // A successful Supabase Auth email confirmation is required. The old
  // browser-generated OTP on the legacy page is not accepted as evidence.
  if (!access.user.email_confirmed_at) {
    return vendorPayoutJson(
      { success: false, code: "EMAIL_NOT_VERIFIED", message: "Verify your email through Supabase Auth before submitting your vendor application." },
      409,
    );
  }

  const applicantEmail = access.user.email?.trim().toLowerCase();
  if (!applicantEmail) {
    return vendorPayoutJson(
      {
        success: false,
        code: "EMAIL_REQUIRED",
        message: "A verified email address is required to submit a vendor application. Please sign in with the email address used for vendor onboarding.",
      },
      409,
    );
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return vendorPayoutJson({ success: false, message: "A valid JSON application is required." }, 400);
  }

  const vendorType = text(body?.vendor_type, 80);
  const kitchenName = text(body?.kitchen_name, 160);
  const phone = text(body?.phone, 40);
  const businessAddress = text(body?.business_address, 500);
  const businessGooglePlaceId = text(body?.business_google_place_id, 512);
  const businessLatitude = body?.business_latitude == null ? null : Number(body.business_latitude);
  const businessLongitude = body?.business_longitude == null ? null : Number(body.business_longitude);
  const businessLocalityId = text(body?.business_locality_id, 36);
  const ownerName = text(body?.owner_name, 160);
  const ownerPhone = text(body?.owner_phone, 40);
  const storeSlug = text(body?.store_slug, 80).toLowerCase();
  const subjectType = text(body?.identity_subject_type, 40);
  const identityVerificationId = text(body?.identity_verification_id, 36);
  const cacPath = body?.cac_path == null ? "" : text(body.cac_path, 512);
  const selfiePath = text(body?.selfie_path, 512);
  const kitchenPhotoPath = body?.kitchen_photo_path == null ? "" : text(body.kitchen_photo_path, 512);

  if (!vendorType || !kitchenName || !phone || !businessAddress || !ownerName || !ownerPhone) {
    return vendorPayoutJson({ success: false, message: "Complete the required vendor, business and owner details." }, 400);
  }
  if (!businessGooglePlaceId || !UUID_RE.test(businessLocalityId) ||
      !Number.isFinite(businessLatitude) || businessLatitude! < -90 || businessLatitude! > 90 ||
      !Number.isFinite(businessLongitude) || businessLongitude! < -180 || businessLongitude! > 180) {
    return vendorPayoutJson({ success: false, message: "Verify the Google Maps address and active MKH locality before submitting this application." }, 400);
  }
  if (!UUID_RE.test(identityVerificationId)) {
    return vendorPayoutJson({ success: false, message: "Complete online NIN verification before submitting the application." }, 400);
  }
  if (!["owner", "authorized_representative"].includes(subjectType)) {
    return vendorPayoutJson({ success: false, message: "Select whether the verified person is the business owner or an authorised representative." }, 400);
  }
  if (storeSlug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(storeSlug)) {
    return vendorPayoutJson({ success: false, message: "The store URL must use lowercase letters, numbers and single hyphens." }, 400);
  }

  const normalizedVendorType = vendorType.trim().toLowerCase();
  const needsCac = normalizedVendorType.includes("kitchen") || normalizedVendorType.includes("restaurant");
  if (needsCac && !validOwnedPrivatePath(cacPath, "cac", access.user.id)) {
    return vendorPayoutJson({ success: false, message: "Upload the required CAC certificate from this signed-in account." }, 400);
  }
  if (!validOwnedPrivatePath(selfiePath, "selfies", access.user.id)) {
    return vendorPayoutJson({ success: false, message: "Upload the required selfie from this signed-in account." }, 400);
  }
  if (kitchenPhotoPath && !validOwnedKitchenPath(kitchenPhotoPath, access.user.id)) {
    return vendorPayoutJson({ success: false, message: "The kitchen photo reference is invalid." }, 400);
  }

  try {
    const { data: identityRecord, error: identityLookupError } = await adminClient
      .from("vendor_onboarding_identity_verifications")
      .select("id,applicant_user_id,provider_environment,verification_status,all_validation_passed,subject_type,consent_at")
      .eq("id", identityVerificationId)
      .eq("applicant_user_id", access.user.id)
      .maybeSingle();
    if (identityLookupError || !identityRecord || identityRecord.verification_status !== "verified" || identityRecord.all_validation_passed !== true || identityRecord.subject_type !== subjectType || !identityRecord.consent_at) {
      return vendorPayoutJson({ success: false, message: "The online NIN result could not be confirmed for this applicant. Please complete identity verification again." }, 409);
    }
    if (!isMkhControlledTestSupabaseProject() || identityRecord.provider_environment !== "sandbox") {
      return vendorPayoutJson({ success: false, message: "MKH-Production controlled testing requires a verified Youverify sandbox NIN result." }, 409);
    }

    const [selfieExists, cacExists, kitchenPhotoExists] = await Promise.all([
      confirmStorageObject("vendor-documents", selfiePath),
      cacPath ? confirmStorageObject("vendor-documents", cacPath) : Promise.resolve(!needsCac),
      kitchenPhotoPath ? confirmStorageObject("vendor-kitchen-images", kitchenPhotoPath) : Promise.resolve(true),
    ]);
    if (!selfieExists || !cacExists || !kitchenPhotoExists) {
      return vendorPayoutJson({ success: false, message: "One or more uploaded documents could not be confirmed in MKH storage. Please upload them again." }, 400);
    }

    const { data, error } = await adminClient.rpc("mkh_submit_vendor_application", {
      p_applicant_user_id: access.user.id,
      p_email: applicantEmail,
      p_vendor_type: vendorType,
      p_kitchen_name: kitchenName,
      p_phone: phone,
      p_business_address: businessAddress,
      p_business_google_place_id: businessGooglePlaceId,
      p_business_latitude: businessLatitude,
      p_business_longitude: businessLongitude,
      p_business_locality_id: businessLocalityId,
      p_owner_name: ownerName,
      p_owner_phone: ownerPhone,
      p_store_slug: storeSlug || null,
      p_identity_subject_type: subjectType,
      p_identity_verification_id: identityVerificationId,
      p_cac_path: cacPath || null,
      p_selfie_path: selfiePath,
      p_kitchen_photo_url: kitchenPhotoPath
        ? adminClient.storage.from("vendor-kitchen-images").getPublicUrl(kitchenPhotoPath).data.publicUrl
        : null,
    });

    if (error) {
      console.error("Vendor application submission RPC failed:", error.message);
      return vendorPayoutJson({ success: false, message: "The application could not be submitted. No new application was confirmed; please retry or contact MKH Support." }, 409);
    }
    if (!data?.success || !data?.application_id) {
      return vendorPayoutJson({ success: false, message: data?.message || "The application could not be submitted." }, 409);
    }

    return vendorPayoutJson({
      success: true,
      application_id: data.application_id,
      status: "pending_review",
      message: "Your vendor application has been submitted for review.",
    }, 201);
  } catch (error) {
    console.error("Vendor application submission failed:", error instanceof Error ? error.message : "unknown error");
    return vendorPayoutJson({ success: false, message: "The application could not be submitted. Please retry later." }, 500);
  }
}
