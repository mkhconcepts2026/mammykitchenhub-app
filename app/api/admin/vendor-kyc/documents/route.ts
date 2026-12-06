import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { authorizeKycAdmin } from "@/lib/server/kyc-admin-auth";
import { makeSignedDocumentUrl } from "@/lib/server/kyc-storage";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authorizeKycAdmin();
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const source = url.searchParams.get("source");
  const id = url.searchParams.get("id");
  if (!id || (source !== "application" && source !== "vendor_kyc")) {
    return NextResponse.json({ success: false, message: "A valid KYC record is required." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const result = source === "application"
      ? await adminClient.from("vendor_applications")
          .select("id,applicant_user_id,identity_verification_id,cac_url,id_url,selfie_url,kitchen_photo_url")
          .eq("id", id).maybeSingle()
      : await adminClient.from("vendor_kyc")
          .select("id,vendor_id,cac_url,national_id_url,selfie_url,kitchen_photo_url")
          .eq("id", id).maybeSingle();

    if (result.error || !result.data) {
      return NextResponse.json({ success: false, message: "KYC record not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }

    const row: any = result.data;
    const sourceKey = source as "application" | "vendor_kyc";
    const candidates: Arr¶»§q«^