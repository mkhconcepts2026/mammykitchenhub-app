import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
const validStatuses = ["pending", "passed", "failed"];

async function adminAccess() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { response: json({ success: false, message: "Please sign in." }, 401) } as const;
  const { data: role, error: roleError } = await supabase.rpc("current_effective_app_role");
  if (roleError || !["ADMIN", "COO"].includes(String(role ?? "").trim().toUpperCase())) return { response: json({ success: false, message: "Admin access is required." }, 403) } as const;
  return { user } as const;
}

export async function PATCH(request: NextRequest) {
  const access = await adminAccess();
  if ("response" in access) return access.response;
  let body: any;
  try { body = await request.json(); } catch { return json({ success: false, message: "A valid JSON request is required." }, 400); }
  const applicationId = typeof body?.application_id === "string" ? body.application_id.trim() : "";
  const action = typeof body?.action === "string" ? body.action : "";
¶»§q«^