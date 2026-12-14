import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { requireStaffAal2 } from "@/lib/server/requireStaffAal2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
const validStatuses = ["pending", "passed", "failed"];

async function adminAccess() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { response: json({ success: false, message: "Please sign in." }, 401) } as const;
  const aal2Response = await requireStaffAal2(supabase);
  if (aal2Response) return { response: aal2Response } as const;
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
  if (!/^[0-9a-f-]{36}$/i.test(applicationId)) return json({ success: false, message: "A valid Rider Application reference is required." }, 400);

  if (["readiness", "requires_attention", "reject"].includes(action)) {
    const assessment = String(body?.assessment_status ?? "pending");
    const training = String(body?.training_status ?? "pending");
    const notes = typeof body?.admin_review_notes === "string" ? body.admin_review_notes.trim().slice(0, 2000) : null;
    if (action === "readiness" && (!validStatuses.includes(assessment) || !validStatuses.includes(training))) {
      return json({ success: false, message: "Assessment and training status must be pending, passed or failed." }, 400);
    }
    if (action === "requires_attention" && !notes) return json({ success: false, message: "Record the corrections required before returning the application to the applicant." }, 400);
    const { data, error } = await (adminClient as any).rpc("mkh_update_rider_application_admin_review", {
      p_application_id: applicationId,
      p_admin_user_id: access.user.id,
      p_action: action,
      p_assessment_status: assessment,
      p_training_status: training,
      p_notes: action === "reject" ? (notes || "Application rejected by Admin.") : notes,
    });
    if (error) return json({ success: false, message: error.message || "The Admin review could not be saved." }, 409);
    if (!data?.success) return json({ success: false, message: data?.message || "The review action could not be completed." }, 409);
    const messages: Record<string, string> = {
      readiness: "Rider assessment and training review saved with an audit event.",
      requires_attention: "The application has been returned for correction with an audit event.",
      reject: "Rider application rejected with an audit event.",
    };
    return json({ success: true, result: data, message: messages[action] });
  }

  if (action === "review_document") {
    const documentId = typeof body?.document_id === "string" ? body.document_id.trim() : "";
    const decision = typeof body?.document_decision === "string" ? body.document_decision : "";
    const notes = typeof body?.document_notes === "string" ? body.document_notes.trim().slice(0, 2000) : null;
    if (!/^[0-9a-f-]{36}$/i.test(documentId)) return json({ success: false, message: "A valid Rider document reference is required." }, 400);
    if (!["approved", "requires_attention"].includes(decision)) return json({ success: false, message: "Choose Approve document or Request correction." }, 400);
    if (decision === "requires_attention" && !notes) return json({ success: false, message: "Explain what needs to be corrected before returning the document." }, 400);
    const { data, error } = await (adminClient as any).rpc("mkh_review_rider_application_document", {
      p_application_id: applicationId,
      p_document_id: documentId,
      p_admin_user_id: access.user.id,
      p_decision: decision,
      p_notes: notes,
    });
    if (error) return json({ success: false, message: error.message || "The document review could not be saved." }, 409);
    if (!data?.success) return json({ success: false, message: data?.message || "The document review could not be completed." }, 409);
    return json({ success: true, result: data, message: data.message || "Document review saved with an audit event." });
  }

  if (action === "approve_test") {
    const { data, error } = await adminClient.rpc("mkh_mark_rider_application_test_reviewed", {
      p_application_id: applicationId,
      p_admin_user_id: access.user.id,
    });
    if (error) return json({ success: false, message: error.message || "The test review could not be completed." }, 409);
    if (!data?.success) return json({ success: false, message: data?.message || "The required review checks have not been completed." }, 409);
    return json({ success: true, result: data, message: data.message });
  }

  return json({ success: false, message: "Unsupported Rider Admin action." }, 400);
}
