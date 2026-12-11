import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { requireEmployeeRole } from "@/lib/server/employee-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status,
  headers: { "Cache-Control": "no-store, private" },
});

export async function GET() {
  const access = await requireEmployeeRole(["HR"]);
  if ("response" in access && access.response) return access.response;

  const { data, error } = await adminClient
    .from("employee_drafts")
    .select("id,step,form_data,status,created_at,updated_at")
    .eq("created_by", access.user.id)
    .eq("status", "draft")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("Employee draft read failed:", error);
    return json({ success: false, message: "The saved employee draft could not be loaded." }, 500);
  }

  return json({ success: true, draft: data ?? null });
}

export async function POST(request: Request) {
  const access = await requireEmployeeRole(["HR"]);
  if ("response" in access && access.response) return access.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ success: false, message: "A valid draft request is required." }, 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ success: false, message: "A valid draft record is required." }, 400);
  }

  const input = body as Record<string, unknown>;
  const step = Number(input.step);
  const formData = input.form_data;

  if (!Number.isInteger(step) || step < 1 || step > 5) {
    return json({ success: false, message: "The employee onboarding step is invalid." }, 400);
  }
  if (!formData || typeof formData !== "object" || Array.isArray(formData)) {
    return json({ success: false, message: "The employee onboarding details are invalid." }, 400);
  }

  let encoded: string;
  try {
    encoded = JSON.stringify(formData);
  } catch {
    return json({ success: false, message: "The employee onboarding details could not be saved." }, 400);
  }
  if (encoded.length > 180_000) {
    return json({ success: false, message: "The saved onboarding draft is too large. Remove large attachments and try again." }, 413);
  }

  // Use the authenticated caller as the owner. The browser cannot choose
  // another employee's created_by value.
  const { data: existing, error: lookupError } = await adminClient
    .from("employee_drafts")
    .select("id")
    .eq("created_by", access.user.id)
    .eq("status", "draft")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (lookupError) {
    console.error("Employee draft lookup failed:", lookupError);
    return json({ success: false, message: "The existing employee draft could not be checked." }, 500);
  }

  const payload = {
    step,
    form_data: formData,
    status: "draft",
    updated_at: new Date().toISOString(),
  };

  if (existing?.id) {
    const { error } = await adminClient
      .from("employee_drafts")
      .update(payload)
      .eq("id", existing.id)
      .eq("created_by", access.user.id)
      .eq("status", "draft");

    if (error) {
      console.error("Employee draft update failed:", error);
      return json({ success: false, message: "The employee draft could not be updated." }, 500);
    }
  } else {
    const { error } = await adminClient
      .from("employee_drafts")
      .insert({
        ...payload,
        created_by: access.user.id,
      });

    if (error) {
      console.error("Employee draft creation failed:", error);
      return json({ success: false, message: "The employee draft could not be created." }, 500);
    }
  }

  return json({ success: true, message: "Employee draft saved." });
}
