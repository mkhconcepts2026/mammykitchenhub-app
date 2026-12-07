import { NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { getSupportAccess, supportJson } from "@/lib/support/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const statuses = new Set(["open","in_progress","waiting_customer","escalated","resolved","closed"]);
const priorities = new Set(["low","normal","high","urgent"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function validSupportAssignee(profileId: string) {
  const { data: profile, error: profileError } = await adminClient.from("profiles")
    .select("id,role,status").eq("id", profileId).maybeSingle();
  if (profileError || !profile || String(profile.status ?? "").toLowerCase() !== "active") return false;

  const legacyRole = String(profile.role ?? "").trim().toLowerCase();
  if (["support","customer_support"].includes(legacyRole)) return true;

  const { data: role, error: roleError } = await adminClient.from("employee_roles")
    .select("id").eq("system_role", "SUPPORT").eq("status", "active").maybeSingle();
  if (roleError || !role) return false;

  const { data: assignments, error } = await adminClient.from("employee_access_assignments")
    .select("effective_from,effective_until")
    .eq("profile_id", profileId).eq("role_id", role.id).eq("is_active", true);
  if (error) return false;
  const now = Date.now();
  return (assignments ?? []).some(item =>
    new Date(item.effective_from).getTime() <= now &&
    (!item.effective_until || new Date(item.effective_until).getTime() > now)
  );
}

export async function GET(_request: NextRequest, context: { params: Promise<{ ticketId: string }> }) {
  const result = await getSupportAccess();
  if (!result.access) return result.response;
  const { ticketId } = await context.params;
  if (!UUID.test(ticketId)) return supportJson({ success: false, message: "Invalid case reference." }, 400);

  const { data: ticket, error } = await adminClient.from("customer_support_tickets")
    .select("*").eq("id", ticketId).maybeSingle();
  if (error || !ticket) return supportJson({ success: false, message: "Customer Support case not found." }, 404);

  const [messagesResult, eventsResult, assigneeResult] = await Promise.all([
    adminClient.from("customer_support_messages").select("*").eq("ticket_id", ticketId).order("created_at", { ascending: true }).limit(300),
    adminClient.from("customer_support_events").select("*").eq("ticket_id", ticketId).order("created_at", { ascending: false }).limit(100),
    ticket.assigned_to
      ? adminClient.from("profiles").select("id,full_name,email").eq("id", ticket.assigned_to).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (messagesResult.error || eventsResult.error) {
    return supportJson({ success: false, message: "Unable to load the case conversation and audit history." }, 500);
  }
  return supportJson({
    success: true,
    ticket: { ...ticket, assigned_to_name: assigneeResult.data?.full_name ?? assigneeResult.data?.email ?? null },
    messages: messagesResult.data ?? [],
    events: eventsResult.data ?? [],
  });
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ ticketId: string }> }) {
  const result = await getSupportAccess();
  if (!result.access) return result.response;
  const { ticketId } = await context.params;
  if (!UUID.test(ticketId)) return supportJson({ success: false, message: "Invalid case reference." }, 400);

  let body: any;
  try { body = await request.json(); } catch { return supportJson({ success: false, message: "A valid JSON request is required." }, 400); }

  const { data: before, error: loadError } = await adminClient.from("customer_support_tickets")
    .select("id,status,priority,assigned_to").eq("id", ticketId).maybeSingle();
  if (loadError || !before) return supportJson({ success: false, message: "Customer Support case not found." }, 404);

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const events: Array<Record<string, unknown>> = [];

  if (body?.status !== undefined) {
    const next = String(body.status);
    if (!statuses.has(next)) return supportJson({ success: false, message: "Choose a valid case status." }, 400);
    if (next !== before.status) {
      updates.status = next;
      if (next === "resolved") {
        updates.resolved_at = new Date().toISOString();
        events.push({ event_type: "ticket_resolved", field_name: "status", old_value: before.status, new_value: next });
      } else {
        const isReopening = (before.status === "resolved" || before.status === "closed") && !["resolved","closed"].includes(next);
        if (isReopening) {
          updates.resolved_at = null;
          updates.closed_at = null;
          events.push({ event_type: "ticket_reopened", field_name: "status", old_value: before.status, new_value: next });
        } else {
          events.push({ event_type: "status_changed", field_name: "status", old_value: before.status, new_value: next });
        }
      }
      if (next === "closed") updates.closed_at = new Date().toISOString();
      else if (next !== "resolved" && next !== "closed") updates.closed_at = null;
    }
  }

  if (body?.priority !== undefined) {
    const next = String(body.priority);
    if (!priorities.has(next)) return supportJson({ success: false, message: "Choose a valid case priority." }, 400);
    if (next !== before.priority) {
      updates.priority = next;
      events.push({ event_type: "priority_changed", field_name: "priority", old_value: before.priority, new_value: next });
    }
  }

  if (body?.assigned_to !== undefined) {
    const next = body.assigned_to === null || body.assigned_to === "" ? null : String(body.assigned_to);
    if (next && !UUID.test(next)) return supportJson({ success: false, message: "Invalid support agent." }, 400);
    if (next && !(await validSupportAssignee(next))) {
      return supportJson({ success: false, message: "Cases can only be assigned to an active Customer Support employee." }, 400);
    }
    if (result.access.role === "SUPPORT" && next !== before.assigned_to) {
      if (next && next !== result.access.user.id) {
        return supportJson({ success: false, message: "Support agents can assign a case to themselves; team reassignment requires an Admin or COO." }, 403);
      }
      if (before.assigned_to && before.assigned_to !== result.access.user.id) {
        return supportJson({ success: false, message: "This case is assigned to another support agent. Ask an Admin or COO to reassign it." }, 403);
      }
    }
    if (next !== before.assigned_to) {
      updates.assigned_to = next;
      events.push({
        event_type: "assignment_changed",
        field_name: "assigned_to",
        old_value: before.assigned_to,
        new_value: next,
      });
    }
  }

  if (Object.keys(updates).length === 1) {
    return supportJson({ success: true, ticket: before, message: "No case changes were required." });
  }

  const { data: updated, error: updateError } = await adminClient.from("customer_support_tickets")
    .update(updates).eq("id", ticketId).select("*").single();
  if (updateError || !updated) {
    console.error("Support case update failed:", updateError?.message);
    return supportJson({ success: false, message: "The case could not be updated." }, 500);
  }

  if (events.length) {
    const { error: auditError } = await adminClient.from("customer_support_events").insert(
      events.map(event => ({ ...event, ticket_id: ticketId, actor_user_id: result.access.user.id }))
    );
    if (auditError) console.error("Support case audit insert failed:", auditError.message);
  }

  return supportJson({ success: true, ticket: updated, message: "Customer Support case updated." });
}
