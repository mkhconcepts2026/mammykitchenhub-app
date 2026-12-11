import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { requireEmployeeRole } from "@/lib/server/employee-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i;
const SYSTEM_ROLES = new Set([
  "NONE", "ADMIN", "COO", "EXECUTIVE", "OPERATIONS", "DIVISION", "HR",
  "FINANCE", "TERRITORY", "ZONAL_MANAGER", "VENDOR_HUB_AGENT",
  "SUPPORT", "GROWTH", "RELATIONSHIP_MANAGER", "RIDER", "VENDOR", "CUSTOMER",
]);

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, private" },
  });
}

function cleanText(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ roleId: string }> },
) {
  const access = await requireEmployeeRole(["HR"]);
  if ("response" in access && access.response) return access.response;

  const { roleId } = await context.params;
  if (!UUID.test(roleId)) return json({ success: false, message: "A valid role reference is required." }, 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ success: false, message: "A valid JSON request is required." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ success: false, message: "A valid role update is required." }, 400);
  }

  const input = body as Record<string, unknown>;
  const updates: Record<string, string | null> = {};

  if ("name" in input) {
    const name = cleanText(input.name, 120);
    if (!name) return json({ success: false, message: "Role name cannot be empty." }, 400);
    updates.name = name;
  }
  if ("description" in input) updates.description = cleanText(input.description, 1200) || null;
  if ("dashboard" in input) updates.dashboard = cleanText(input.dashboard, 160) || null;
  if ("system_role" in input) {
    const systemRole = cleanText(input.system_role, 60).toUpperCase() || null;
    if (systemRole !== null && !SYSTEM_ROLES.has(systemRole)) {
      return json({ success: false, message: "The selected system role is not recognised." }, 400);
    }
    updates.system_role = systemRole;
  }
  if ("status" in input) {
    const status = cleanText(input.status, 20).toLowerCase();
    if (!["active", "inactive"].includes(status)) {
      return json({ success: false, message: "Role status must be active or inactive." }, 400);
    }
    updates.status = status;
  }

  if (Object.keys(updates).length === 0) {
    return json({ success: false, message: "No supported role changes were supplied." }, 400);
  }

  const { data: existing, error: existingError } = await adminClient
    .from("employee_roles")
    .select("id,system_role,status")
    .eq("id", roleId)
    .maybeSingle();

  if (existingError || !existing) {
    return json({ success: false, message: "The selected employee role could not be found." }, 404);
  }

  const accessDefinitionChanged =
    "system_role" in updates && updates.system_role !== existing.system_role;

  const deactivating = updates.status === "inactive" && existing.status === "active";

  if (accessDefinitionChanged || deactivating) {
    const { data: histories, error: historyError } = await adminClient
      .from("employee_access_assignments")
      .select("id,is_active")
      .eq("role_id", roleId);

    if (historyError) {
      console.error("Role assignment history check failed:", historyError);
      return json({ success: false, message: "The role's assignment history could not be verified. No change was made." }, 500);
    }

    if (accessDefinitionChanged && (histories ?? []).length > 0) {
      return json({
        success: false,
        message: "This dashboard access role has assignment history and is retained for audit. Create a new role definition and use the approved Admin/COO role-change workflow instead.",
      }, 409);
    }

    if (deactivating && (histories ?? []).some((history) => history.is_active)) {
      return json({
        success: false,
        message: "This role still has active employee access assignments. Reassign those employees through the approved role-change workflow before deactivating it.",
      }, 409);
    }
  }

  const { data, error } = await adminClient
    .from("employee_roles")
    .update(updates)
    .eq("id", roleId)
    .select("id,name,description,dashboard,system_role,status,created_at")
    .single();

  if (error) {
    console.error("HR role update failed:", error);
    return json({ success: false, message: "The role could not be updated." }, 500);
  }

  return json({ success: true, role: data });
}
