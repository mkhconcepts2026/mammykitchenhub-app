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
    return json({ success: false, message: "A valid Territory record is required." }, 400);
  }

  const input = body as Record<string, unknown>;
  const lgaId = text(input.lga_id, 36);
  const name = text(input.name, 120);
  const description = text(input.description, 1200);
  const maxVendors = Number(input.max_vendors);
  const maxRiders = Number(input.max_riders);
  const isActive = typeof input.is_active === "boolean" ? input.is_active : true;

  if (!UUID.test(lgaId)) return json({ success: false, message: "Select a valid Local Government Area." }, 400);
  if (!name) return json({ success: false, message: "Territory name is required." }, 400);
  if (!Number.isSafeInteger(maxVendors) || maxVendors < 1 || maxVendors > 100000) {
    return json({ success: false, message: "Maximum vendors must be a positive whole number." }, 400);
  }
  if (!Number.isSafeInteger(maxRiders) || maxRiders < 1 || maxRiders > 100000) {
    return json({ success: false, message: "Maximum riders must be a positive whole number." }, 400);
  }

  const { data: lga, error: lgaError } = await adminClient
    .from("local_governments").select("id").eq("id", lgaId).maybeSingle();
  if (lgaError || !lga) {
    return json({ success: false, message: "The selected Local Government Area could not be verified." }, 400);
  }

  const { data: duplicate, error: duplicateError } = await adminClient
    .from("territories").select("id")
    .eq("lga_id", lgaId).ilike("name", name).limit(1).maybeSingle();
  if (duplicateError) {
    console.error("Territory duplicate check failed:", duplicateError);
    return json({ success: false, message: "The Territory name could not be validated." }, 500);
  }
  if (duplicate) return json({ success: false, message: "A Territory with this name already exists in the selected LGA." }, 409);

  const { data, error } = await adminClient.from("territories").insert({
    lga_id: lgaId,
    name,
    description: description || null,
    max_vendors: maxVendors,
    max_riders: maxRiders,
    is_active: isActive,
  }).select("id,name,lga_id,description,max_vendors,max_riders,is_active,created_at").single();

  if (error) {
    console.error("Territory creation failed:", error);
    return json({ success: false, message: "The Territory could not be created." }, 500);
  }
  return json({ success: true, territory: data }, 201);
}
