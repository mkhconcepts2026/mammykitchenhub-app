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
  if (profileError || roleError || !profile || String(profile.status ?? "").toLowerCase() !== "active" || role !== "ADMIN") {
    return vendorPayoutJson({ success: false, message: "An active Admin account is required to assign a pending vendor application." }, 403);
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return vendorPayoutJson({ success: false, message: "A valid JSON request is required." }, 400);
  }

  const applicationId = String(body?.application_id ?? "").trim();
  const territoryId = String(body?.territory_id ?? "").trim();
  const zoneId = String(body?.zone_id ?? "").trim();
  if (!UUID_RE.test(applicationId) || !UUID_RE.test(territoryId) || !UUID_RE.test(zoneId)) {
    return vendorPayoutJson({ success: false, message: "Choose a valid application, Territory and Zone." }, 400);
  }

  const writeGuard = guardNonProductionProductionDatabaseWrite();
  if (writeGuard) return writeGuard;

  const { data, error } = await adminClient.rpc("mkh_assign_vendor_application_zone", {
    p_application_id: applicationId,
    p_territory_id: territoryId,
    p_zone_id: zoneId,
    p_admin_user_id: user.id,
    p_admin_effective_role: role,
  });

  if (error) {
    console.error("Vendor application Zone reservation failed:", error.message);
    const message = /maximum capacity|active Zone|pending applications|pending application/i.test(error.message)
      ? error.message
      : "Territory and Zone assignment could not be saved. Confirm the onboarding migration is installed and retry.";
    return vendorPayoutJson({ success: false, message }, 409);
  }
  if (!data?.success) {
    return vendorPayoutJson({ success: false, message: data?.message || "Territory and Zone assignment could not be saved." }, 409);
  }

  return vendorPayoutJson({
    success: true,
    application_id: applicationId,
    territory_id: territoryId,
    zone_id: zoneId,
    message: data.message || "Territory and Zone assignment saved.",
  });
}
