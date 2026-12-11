import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { requireEmployeeRole } from "@/lib/server/employee-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

function normalizeSystemRole(value: unknown) {
  const role = cleanText(value, 60).toUpperCase();
  return role || null;
}

function validSystemRole(value: string | null) {
  return value === null || SYSTEM_ROLES.has(value);
}

async function readRoleInput(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { error: "A valid JSON request is required." } as const;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "A valid role record is required." } as const;
  }

  const input = body as Record<string, unknown>;
  const name = cleanText(input.name, 120);
  const description = cleanText(input.description, 1200);
  const dashboard = cleanText(input.dashboard, 160);
  const systemRole = normalizeSystemRole(input.system_role);

  if (!name) return { error: "Role name is required." } as const;
  if (!validSystemRole(systemRole)) return { error: "The selected system role is not recognised." } as const;

  return { name, description, dashboard, systemRole } as const;
}

export async function GET() {
  const access = await requireEmployeeRole(["HR"]);
  if ("response" in access && access.response) return access.response;

  const { data, error } = await adminClient
    .from("employee_roles")
    .select("id,name,description,dashboard,system_role,status,created_at")
    .order("name");

  if (error) {
    console.error("HR role catalogue read failed:", error);
    return json({ success: false, message: "The employee role catalogue could not be loaded." }, 500);
  }

  return json({ success: true, roles: data ?? [] });
}

export async function POST(request: Request) {
  const access = await requireEmployeeRole(["HR"]);
  if ("response" in access && access.response) return access.response;

  const input = await readRoleInput(request);
  if ("error" in input) return json({ success: false, message: input.error }, 400);

  const { data, error } = await adminClient
    .from("employee_roles")
    .insert({
      name: input.name,
      description: input.description || null,
      dashboard: input.dashboard || null,
      system_role: input.systemRole,
      status: "active",
    })
    .select("id,name,description,dashboard,system_role,status,created_at")
    .single();

  if (error) {
    console.error("HR role creation failed:", error);
    return json({ success: false, message: "The role could not be created." }, 500);
  }

  return json({ success: true, role: data }, 201);
}
