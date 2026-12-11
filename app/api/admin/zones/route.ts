import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { requireEmployeeRole } from "@/lib/server/employee-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status,
  headers: { "Cache-Control": "no-store, private" },
});
const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

export async function POST(request: Request) {
  const access = await requireEmployeeRole(["ADMIN", "COO"]);
  if ("response" in access && access.response) return access.response;

  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ success: false, message: "A valid JSON request is required." }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ success: false, message: "A valid Zone record is required." }, 400);
  }

  const input = body as Record<string, unknown>;
  const territoryId = text(input.territory_id, 36);
  const name = text(input.name, 120);
  const code = text(input.code, 40);
  const description = text(input.description, 1200);
  const isActive = typeof input.is_active === "boolean" ? input.is_active : true;

  if (!UUID.test(territoryId)) return json({ success: false, message: "Select a valid Territory." }, 400);
  if (!name) return json({ success: false, message: "Zone name is required." }, 400);

  const { data: territory, error: territoryError } = await adminClient
    .from("territories").select("id,is_active").eq("id", territoryId).maybeSingle();
  if (territoryError || !territory || territory.is_active !== true) {
    return json({ success: false, message: "Select an active Territory." }, 400);
  }

  const { data: duplicate, error: duplicateError } = await adminClient
    .from("zones").select("id")
    .eq("territory_id", territoryId).ilike("name", name).limit(1).maybeSingle();
  if (duplicateError) {
    console.error("Zone duplicate check failed:", duplicateError);
    return json({ success: false, message: "The Zone name could not be validated." }, 500);
  }
  if (duplicate) return json({ success: false, message: "A Zone with this name already exists in this Territory." }, 409);

  const { data, error } = await adminClient.from("zones").insert({
    territory_id: territoryId,
    name,
    code: code || null,
    description: description || null,
    is_active: isActive,
  }).select("id,name,code,description,territory_id,is_active,created_at").single();

  if (error) {
    console.error("Zone creation failed:", error);
    return json({ success: false, message: "The Zone could not be created." }, 500);
  }
  return json({ success: true, zone: data }, 201);
}
