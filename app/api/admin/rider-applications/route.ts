import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { requireStaffAal2 } from "@/lib/server/requireStaffAal2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
const BUCKET = "rider-onboarding-documents";

async function adminAccess() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { response: json({ success: false, message: "Please sign in." }, 401) } as const;
  const aal2Response = await requireStaffAal2(supabase);
  if (aal2Response) return { response: aal2Response } as const;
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
    identity:rider_onboarding_identity_verifications!rider_applications_identity_verification_id_fkey(
      provider, provider_environment, verification_status, all_validation_passed, is_test_verification, verified_at, provider_reference
    ),
    bank:rider_onboarding_bank_accounts!rider_applications_bank_account_id_fkey(
      bank_name, bank_code, account_name, account_number_last4, verification_status, is_test_account, paystack_recipient_code
    )
  `).order("created_at", { ascending: false }).limit(100);
  if (error) return json({ success: false, message: "Unable to load rider applications." }, 500);

  const applicantIds = [...new Set((data ?? []).map(row => row.applicant_user_id).filter(Boolean))];
  const { data: documents, error: documentsError } = applicantIds.length
    ? await adminClient.from("rider_onboarding_documents").select("id,applicant_user_id,application_id,document_type,storage_path,original_file_name,mime_type,size_bytes,review_status,created_at,review_notes").in("applicant_user_id", applicantIds).order("created_at", { ascending: false })
    : { data: [], error: null };
  if (documentsError) return json({ success: false, message: "Applications loaded, but private rider documents could not be loaded." }, 500);

  const documentsWithLinks = await Promise.all((documents ?? []).map(async document => {
    const { data: signed, error: signedError } = await adminClient.storage.from(BUCKET).createSignedUrl(document.storage_path, 5 * 60);
    return {
      id: document.id, applicant_user_id: document.applicant_user_id, application_id: document.application_id,
      document_type: document.document_type, original_file_name: document.original_file_name,
      mime_type: document.mime_type, size_bytes: document.size_bytes, review_status: document.review_status,
      created_at: document.created_at, review_notes: document.review_notes,
      signed_url: !signedError ? signed?.signedUrl ?? null : null,
    };
  }));
  const applications = (data ?? []).map(row => ({ ...row, documents: documentsWithLinks.filter(document => document.applicant_user_id === row.applicant_user_id && document.application_id === row.id) }));
  return json({ success: true, applications });
}
