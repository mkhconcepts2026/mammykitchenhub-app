import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { requireEmployeeRole } from "@/lib/server/employee-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  context: { params: Promise<{ departmentId: string }> },
) {
  const access = await requireEmployeeRole(["HR"]);
  if ("response" in access && access.response) return access.response;

  const { departmentId } = await context.params;
  if (!UUID.test(departmentId)) {
    return json({ success: false, message: "A valid department reference is required." }, 400);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ success: false, message: "A valid JSON request is required." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ success: false, message: "A valid department update is required." }, 400);
  }

  const input = body as Record<string, unknown>;
  const updates: Record<string, string | null> = {};

  if ("name" in input) {
    const name = cleanText(input.name, 120);
    if (!name) return json({ success: false, message: "Department name cannot be empty." }, 400);
    updates.name = name;
  }
  if ("description" in input) updates.description = cleanText(input.description, 1200) || null;
  if ("status" in input) {
    const status = cleanText(input.status, 20).toLowerCase();
    if (!["active", "inactive"].includes(status)) {
      return json({ success: false, message: "Department status must be active or inactive." }, 400);
    }
    updates.status = status;
  }

  if (Object.keys(updates).length === 0) {
    return json({ success: false, message: "No supported department changes were supplied." }, 400);
  }

  const { data, error } = await adminClient
    .from("departments")
    .update(updates)
    .eq("id", departmentId)
    .select("id,name,description,status,created_at")
    .maybeSingle();

  if (error) {
    console.error("Department update failed:", error);
    return json({ success: false, message: "The department could not be updated." }, 500);
  }
  if (!data) return json({ success: false, message: "Department not found." }, 404);

  return json({ success: true, department: data });
}
