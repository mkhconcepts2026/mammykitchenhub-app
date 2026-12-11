import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { requireEmployeeRole } from "@/lib/server/employee-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, private" },
  });
}

function cleanText(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function GET() {
  const access = await requireEmployeeRole(["HR"]);
  if ("response" in access && access.response) return access.response;

  const { data, error } = await adminClient
    .from("departments")
    .select("id,name,description,status,created_at")
    .order("name");

  if (error) {
    console.error("HR department read failed:", error);
    return json({ success: false, message: "Departments could not be loaded." }, 500);
  }

  return json({ success: true, departments: data ?? [] });
}

export async function POST(request: Request) {
  const access = await requireEmployeeRole(["HR"]);
  if ("response" in access && access.response) return access.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ success: false, message: "A valid JSON request is required." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ success: false, message: "A valid department record is required." }, 400);
  }

  const input = body as Record<string, unknown>;
  const name = cleanText(input.name, 120);
  const description = cleanText(input.description, 1200);
  if (!name) return json({ success: false, message: "Department name is required." }, 400);

  const { data: duplicate, error: duplicateError } = await adminClient
    .from("departments")
    .select("id")
    .ilike("name", name)
    .limit(1)
    .maybeSingle();

  if (duplicateError) {
    console.error("Department duplicate check failed:", duplicateError);
    return json({ success: false, message: "The department name could not be checked." }, 500);
  }
  if (duplicate) return json({ success: false, message: "A department with that name already exists." }, 409);

  const { data, error } = await adminClient
    .from("departments")
    .insert({
      name,
      description: description || null,
      status: "active",
    })
    .select("id,name,description,status,created_at")
    .single();

  if (error) {
    console.error("Department creation failed:", error);
    return json({ success: false, message: "The department could not be created." }, 500);
  }

  return json({ success: true, department: data }, 201);
}
