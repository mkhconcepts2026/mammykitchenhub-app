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
  const notes = typeof body?.notes === "string" ? body.notes.trim().slice(0, 2000) : "";
  if (!id || (source !== "application" && source !== "vendor_kyc") || !["approved", "rejected"].includes(decision)) {
    return jsonError("Choose a valid KYC record and approve/reject decision.", 400);
  }

  try {
    const reviewedAt = new Date().toISOString();
    if (source === "application") {
      const { data: current, error: readError } = await adminClient
        .from("vendor_applications")
        .select("id,applicant_user_id,identity_verification_id,kyc_status,vendor_type,cac_url,id_url,selfie_url")
        .eq("id", id).maybeSingle();
      if (readError) return jsonError("Unable to load the KYC application.", 500);
      if (!current) return jsonError("KYC record not found.", 404);

      const status = normalizeStatus(current.kyc_status);
      if (FINAL_STATUSES.has(status)) return jsonError("This KYC record already has a final decision. It was not overwritten.", 409);
      if (!REVIEWABLE_STATUSES.has(status)) return jsonError("This KYC record is not in a reviewable status.", 409);

      if (decision === "approved") {
        if (!current.selfie_url || (needsCac(current.vendor_type) && !current.cac_url)) {
          return jsonError(needsCac(current.vendor_type)
            ? "Cannot approve KYC until the CAC certificate and selfie are recorded."
            : "Cannot approve KYC until the selfie is recorded.", 400);
        }

        // Preserve legacy files for historical records. New NIN-first records
        // must have a verified LIVE result; a successful sandbox test is never
        // considered a real identity check.
        if (!current.id_url) {
          if (!current.applicant_user_id || !current.identity_verification_id) {
            return jsonError("A verified online NIN record is required before approval.", 400);
          }
          const { data: identity, error: identityError } = await adminClient
            .from("vendor_onboarding_identity_verifications")
            .select("id,provider_environment,verification_status,all_validation_passed,consent_at")
            .eq("id", current.identity_verification_id)
            .eq("applicant_user_id", current.applicant_user_id)
            .maybeSingle();
          if (identityError || !identity) return jsonError("The online NIN verification record could not be confirmed.", 409);
          if (identity.provider_environment !== "live" || identity.verification_status !== "verified" || identity.all_validation_passed !== true || !identity.consent_at) {
            return jsonError("The recorded NIN result is sandbox-only or did not pass every comparison. A verified LIVE NIN check is required for KYC approval.", 409);
          }
        }
      }

      const update = adminClient.from("vendor_applications").update({
        kyc_status: decision === "approved" ? "verified" : "rejected",
        kyc_reviewed_at: reviewedAt,
        kyc_reviewed_by: auth.user.id,
        kyc_review_notes: notes || null,
      }).eq("id", id);
      const { data: updated, error: updateError } = current.kyc_status == null
        ? await update.is("kyc_status", null).select("id").maybeSingle()
        : await update.eq("kyc_status", current.kyc_status).select("id").maybeSingle();
      if (updateError) return jsonError("The KYC decision could not be saved.", 500);
      if (!updated) return jsonError("This KYC record changed during review. Refresh the queue and try again.", 409);
    } else {
      const { data: current, error: readError } = await adminClient
        .from("vendor_kyc")
        .select("id,vendor_id,status,cac_url,national_id_url,selfie_url")
        .eq("id", id).maybeSingle();
      if (readError) return jsonError("Unable to load the KYC submission.", 500);
      if (!current) return jsonError("KYC record not found.", 404);
      const status = normalizeStatus(current.status);
      if (FINAL_STATUSES.has(status)) return jsonError("This KYC record already has a final decision. It was not overwritten.", 409);
      if (!REVIEWABLE_STATUSES.has(status)) return jsonError("This KYC record is not in a reviewable status.", 409);

      if (decision === "approved") {
        let vendorType = "";
        const { data: profile, error: profileError } = await adminClient.from("profiles").select("id,vendor_id").eq("id", current.vendor_id).maybeSingle();
        if (profileError || !profile) return jsonError("Unable to verify the vendor profile before approval.", 409);
        if (profile.vendor_id) {
          const { data: vendor, error: vendorError } = await adminClient.from("vendors").select("vendor_type,cuisine").eq("id", profile.vendor_id).maybeSingle();
          if (vendorError) return jsonError("Unable to verify the vendor type before approval.", 409);
          vendorType = String(vendor?.vendor_type || vendor?.cuisine || "");
        }
        if (!current.national_id_url || !current.selfie_url || (needsCac(vendorType) && !current.cac_url)) {
          return jsonError("This historical Vendor KYC submission still requires its recorded National ID, selfie and any applicable CAC document.", 400);
        }
      }

      const update = adminClient.from("vendor_kyc").update({ status: decision, reviewed_at: reviewedAt, reviewed_by: auth.user.id, review_notes: notes || null }).eq("id", id);
      const { data: updated, error: updateError } = current.status == null
        ? await update.is("status", null).select("id").maybeSingle()
        : await update.eq("status", current.status).select("id").maybeSingle();
      if (updateError) return jsonError("The KYC decision could not be saved.", 500);
      if (!updated) return jsonError("This KYC record changed during review. Refresh the queue and try again.", 409);
    }

    return NextResponse.json({ success: true, decision, reviewedAt }, { headers: { "Cache-Control": "no-store, private" } });
  } catch (error) {
    console.error("KYC decision route error:", error instanceof Error ? error.message : "unknown error");
    return jsonError("The KYC decision could not be saved.", 500);
  }
}
