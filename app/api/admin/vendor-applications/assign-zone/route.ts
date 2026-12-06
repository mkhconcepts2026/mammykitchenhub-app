import { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { guardNonProductionProductionDatabaseWrite, vendorPayoutJson } from "@/lib/vendor-payouts/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return vendorPayoutJson({ success: false, message: "Your session has expired. Please sign in again." }, 401);
  }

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
    return vendorPayoutJson({ success: false, message: "A valid JSON request is required." }, 4¶»§q«^