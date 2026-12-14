import { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { guardNonProductionProductionDatabaseWrite, vendorPayoutJson } from "@/lib/vendor-payouts/server";
import { requireStaffAal2 } from "@/lib/server/requireStaffAal2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return vendorPayoutJson({ success: false, message: "Your session has expired. Please sign in again." }, 401);
  }

  const aal2Response = await requireStaffAal2(supabase);
  if (aal2Response) return aal2Response;

  const [{ data: profile, error: profileError }, { data: effectiveRole, error: roleError }] = await Promise.all([
    adminClient.from("profiles").select("id,status").eq("id", user.id).maybeSingle(),
    supabase.rpc("current_effective_app_role"),
  ]);
  const role = String(effectiveRole ?? "").trim().toUpperCase();
  if (profileError || !profile || String(profile.status ?? "").toLowerCase() !== "active" || role !== "ADMIN") {
    return vendorPayoutJson({ success: false, message: "An active Admin account is required to approve vendor applications." }, 403);
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return vendorPayoutJson({ success: false, message: "A valid JSON request is required." }, 400);
  }
  const applicationId = String(body?.application_id ?? "").trim();
  if (!UUID_RE.test(applicationId)) {
    return vendorPayoutJson({ success: false, message: "A valid vendor application ID is required." }, 400);
  }

  const writeGuard = guardNonProductionProductionDatabaseWrite();
  if (writeGuard) return writeGuard;

  const { data, error } = await adminClient.rpc("mkh_approve_vendor_application_with_bank", {
    p_application_id: applicationId,
    p_admin_user_id: user.id,
    p_admin_effective_role: role,
  });
  if (error) {
    console.error("Atomic vendor application approval failed:", error.message);
    return vendorPayoutJson({ success: false, message: "Vendor approval could not be completed. Confirm that the reviewed onboarding migration is installed and the application is eligible." }, 409);
  }
  if (!data?.success || !data?.vendor_id) {
    return vendorPayoutJson({ success: false, message: data?.message || "Vendor approval could not be completed." }, 409);
  }

  return vendorPayoutJson({
    success: true,
    vendor_id: data.vendor_id,
    application_id: applicationId,
    beneficiary_linked: data.beneficiary_linked === true,
    message: data.message || "Vendor application approval completed successfully.",
  });
}
