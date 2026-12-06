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
      return NextResponse.json({ success: false, message: "Unable to load KYC ¶»§q«^