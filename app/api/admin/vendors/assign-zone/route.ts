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
    return vendorPayoutJson({ success: false, message: "An active Admin account is required to change a vendor Zone assignment." }, 403);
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

  const vendorId = typeof body.vendor_id === "string" ? body.vendor_id.trim() : "";
  const territoryId = typeof body.territory_id === "string" ? body.territory_id.trim() : "";
  const zoneId = typeof body.zone_id === "string" ? body.zone_id.trim() : "";
  if (!UUID_RE.test(vendorId) || !UUID_RE.test(territoryId) || !UUID_RE.test(zoneId)) {
    return vendorPayoutJson({ success: false, message: "Choose a valid vendor, Territory and Zone." }, 400);
  }

  const writeGuard = guardNonProductionProductionDatabaseWrite();
  if (writeGuard) return writeGuard;

  const { data, error } = await adminClient.rpc("mkh_reassign_vendor_zone_atomic", {
    p_vendor_id: vendorId,
    p_territory_id: territoryId,
    p_zone_id: zoneId,
    p_admin_user_id: user.id,
    p_admin_effective_role: role,
  });
  if (error) {
    console.error("Atomic vendor Zone reassignment failed:", error.message);
    const known = /maximum of five|active Zone|multiple active|selected Territory|active vendor/i.test(error.message);
    return vendorPayoutJson({
      success: false,
      message: known ? error.message : "Vendor Zone assignment could not be saved. Confirm the reviewed onboarding migration is installed and retry.",
    }, 409);
  }
  if (!data?.success) {
    return vendorPayoutJson({ success: false, message: data?.message || "Vendor Zone assignment could not be saved." }, 409);
  }

  return vendorPayoutJson({
    success: true,
    vendor_id: vendorId,
    territory_id: territoryId,
    zone_id: zoneId,
    assignment_id: data.assignment_id ?? null,
    message: data.message || "Vendor Zone assignment saved successfully.",
  });
}
