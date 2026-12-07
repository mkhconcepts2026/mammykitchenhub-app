import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { authorizeKycAdmin } from "@/lib/server/kyc-admin-auth";

export const dynamic = "force-dynamic";
const terminalStatuses = new Set(["approved", "verified", "rejected"]);
const hasApplicationEvidence = (row: any) => Boolean(row.cac_url || row.id_url || row.selfie_url || row.kitchen_photo_url || row.identity_verification_id);
const hasKycEvidence = (row: any) => Boolean(row.cac_url || row.national_id_url || row.selfie_url || row.kitchen_photo_url);

export async function GET() {
  const auth = await authorizeKycAdmin();
  if ("response" in auth) return auth.response;

  try {
    const [applicationsResult, kycResult] = await Promise.all([
      adminClient.from("vendor_applications")
        .select("id,applicant_user_id,identity_verification_id,kitchen_name,vendor_type,email,phone,owner_name,status,onboarding_status,kyc_status,cac_url,id_url,selfie_url,kitchen_photo_url,created_at")
        .order("created_at", { ascending: false }),
      adminClient.from("vendor_kyc")
        .select("id,vendor_id,cac_url,national_id_url,selfie_url,kitchen_photo_url,status,created_at")
        .order("created_at", { ascending: false }),
    ]);

    if (applicationsResult.error || kycResult.error) {
      console.error("Admin KYC queue query failed:", applicationsResult.error?.message, kycResult.error?.message);
      return NextResponse.json({ success: false, message: "Unable to load KYC applications." }, { status: 500, headers: { "Cache-Control": "no-store" } });
    }

    const identityIds = [...new Set((applicationsResult.data ?? []).map((row: any) => row.identity_verification_id).filter(Boolean))] as string[];
    let identityRows: any[] = [];
    if (identityIds.length) {
      const { data, error } = await adminClient.from("vendor_onboarding_identity_verifications")
        .select("id,applicant_user_id,provider,provider_environment,verification_status,all_validation_passed,consent_at,verified_at,subject_type,subject_full_name,created_at")
        .in("id", identityIds);
      if (error) {
        console.error("Admin online identity evidence lookup failed:", error.message);
        return NextResponse.json({ success: false, message: "Unable to load online identity verification status." }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
      identityRows = data ?? [];
    }
    const identityById = new Map<string, any>(identityRows.map((row: any) => [row.id, row]));

    const applicationItems = (applicationsResult.data ?? [])
      .filter((row: any) => hasApplicationEvidence(row) && !terminalStatuses.has(String(row.kyc_status ?? "").toLowerCase()))
      .map((row: any) => {
        const identity = row.identity_verification_id ? identityById.get(row.identity_verification_id) : null;
        return {
          source: "application" as const,
          id: row.id,
          displayName: row.kitchen_name || row.owner_name || row.email || "Vendor application",
          email: row.email ?? null,
          vendorType: row.vendor_type ?? null,
          applicationStatus: row.status ?? null,
          kycStatus: row.kyc_status || "pending_review",
          createdAt: row.created_at,
          documentAvailability: {
            cac: Boolean(row.cac_url),
            nationalId: Boolean(row.id_url),
            onlineNin: Boolean(identity),
            selfie: Boolean(row.selfie_url),
            kitchenPhoto: Boolean(row.kitchen_photo_url),
          },
          identityVerification: identity ? {
            provider: identity.provider,
            environment: identity.provider_environment,
            status: identity.verification_status,
            allValidationPassed: identity.all_validation_passed === true,
            consentRecorded: Boolean(identity.consent_at),
            subjectType: identity.subject_type,
            subjectFullName: identity.subject_full_name,
            verifiedAt: identity.verified_at,
          } : null,
        };
      });

    const latestKycByVendor = new Map<string, any>();
    for (const row of kycResult.data ?? []) if (!latestKycByVendor.has(row.vendor_id)) latestKycByVendor.set(row.vendor_id, row);
    const latestRows = [...latestKycByVendor.values()];
    const userIds = latestRows.map((row: any) => row.vendor_id).filter(Boolean);

    let profiles: any[] = [];
    if (userIds.length) {
      const { data, error } = await adminClient.from("profiles").select("id,full_name,email,vendor_id").in("id", userIds);
      if (error) console.error("KYC vendor profile lookup failed:", error.message);
      profiles = data ?? [];
    }
    const profileById = new Map<string, any>(profiles.map((p: any) => [p.id, p]));
    const vendorIds = [...new Set(profiles.map((p: any) => p.vendor_id).filter(Boolean))];
    let vendors: any[] = [];
    if (vendorIds.length) {
      const { data, error } = await adminClient.from("vendors").select("id,name").in("id", vendorIds);
      if (error) console.error("KYC vendor-name lookup failed:", error.message);
      vendors = data ?? [];
    }
    const vendorNames = new Map<string, string>(vendors.map((v: any) => [v.id, v.name]));

    const kycItems = latestRows
      .filter((row: any) => !terminalStatuses.has(String(row.status ?? "").toLowerCase()) && hasKycEvidence(row))
      .map((row: any) => {
        const profile = profileById.get(row.vendor_id);
        return {
          source: "vendor_kyc" as const,
          id: row.id,
          vendorId: row.vendor_id,
          displayName: (profile?.vendor_id && vendorNames.get(profile.vendor_id)) || profile?.full_name || profile?.email || "Vendor KYC submission",
          email: profile?.email ?? null,
          vendorType: null,
          applicationStatus: null,
          kycStatus: row.status || "pending",
          createdAt: row.created_at,
          documentAvailability: { cac: Boolean(row.cac_url), nationalId: Boolean(row.national_id_url), onlineNin: false, selfie: Boolean(row.selfie_url), kitchenPhoto: Boolean(row.kitchen_photo_url) },
          identityVerification: null,
        };
      });

    const applications = [...applicationItems, ...kycItems].sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());
    return NextResponse.json({ success: true, applications }, { headers: { "Cache-Control": "no-store, private" } });
  } catch (error) {
    console.error("Admin KYC queue error:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ success: false, message: "Unable to load KYC review queue." }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
