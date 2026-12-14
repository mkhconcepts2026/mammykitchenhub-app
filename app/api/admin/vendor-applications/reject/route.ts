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
    adminClient.from("profiles").select("id,status,role").eq("id", user.id).maybeSingle(),
    supabase.rpc("current_effective_app_role"),
  ]);
  const role = String(effectiveRole ?? "").trim().toUpperCase();
  if (profileError || roleError || !profile || String(profile.status ?? "").toLowerCase() !== "active"
      || String(profile.role ?? "").trim().toUpperCase() !== "ADMIN" || role !== "ADMIN") {
    return vendorPayoutJson({ success: false, message: "An active Admin account is required to reject vendor applications." }, 403);
  }

  let body: Record<string, unknown>;
  try {
    const parsedBody: unknown = await request.json();
    if (typeof parsedBody !== "object" || parsedBody === null || Array.isArray(parsedBody)) {
      return vendorPayoutJson({ success: false, message: "A valid JSON request is required." }, 400);
    }
    body = parsedBody as Record<string, unknown>;
  } catch {
    return vendorPayoutJson({ success: false, message: "A valid JSON request is required." }, 400);
  }
  const applicationId = typeof body.application_id === "string" ? body.application_id.trim() : "";
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 1000) : "";
  if (!UUID_RE.test(applicationId)) {
    return vendorPayoutJson({ success: false, message: "A valid vendor application ID is required." }, 400);
  }

  const writeGuard = guardNonProductionProductionDatabaseWrite();
  if (writeGuard) return writeGuard;

  const { data, error } = await adminClient.rpc("mkh_reject_vendor_application", {
    p_application_id: applicationId,
    p_admin_user_id: user.id,
    p_admin_effective_role: role,
    p_reason: reason || null,
  });
  if (error) {
    console.error("Atomic vendor application rejection failed:", error.message);
    return vendorPayoutJson({
      success: false,
      message: /only pending|not found|active Admin/i.test(error.message)
        ? error.message
        : "Vendor application rejection could not be completed. Confirm the reviewed onboarding migration is installed and retry.",
    }, 409);
  }
  if (!data?.success) {
    return vendorPayoutJson({ success: false, message: data?.message || "Vendor application rejection could not be completed." }, 409);
  }

  return vendorPayoutJson({
    success: true,
    application_id: applicationId,
    message: data.message || "Vendor application rejected.",
  });
}
