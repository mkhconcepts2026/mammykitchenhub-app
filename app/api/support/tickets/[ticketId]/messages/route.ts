import { NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { getSupportAccess, supportJson } from "@/lib/support/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const channels = new Set(["in_app","email","phone","whatsapp","social_media"]);

export async function POST(request: NextRequest, context: { params: Promise<{ ticketId: string }> }) {
  const result = await getSupportAccess();
  if (!result.access) return result.response;
  const { ticketId } = await context.params;

  let body: any;
  try { body = await request.json(); } catch { return supportJson({ success: false, message: "A valid JSON request is required." }, 400); }
  const text = typeof body?.body === "string" ? body.body.trim().slice(0, 8000) : "";
  const entryType = body?.entry_type === "interaction" ? "interaction" : "internal_note";
  const direction = body?.direction === "outbound" ? "outbound" : "inbound";
  const channel = String(body?.channel ?? "");

  if (!text) return supportJson({ success: false, message: "Enter a note or interaction summary." }, 400);
  if (entryType === "interaction" && !channels.has(channel)) {
    return supportJson({ success: false, message: "Choose the channel used for the customer interaction." }, 400);
  }

  const { data: ticket, error: ticketError } = await adminClient.from("customer_support_tickets")
    .select("id,status").eq("id", ticketId).maybeSingle();
  if (ticketError || !ticket) return supportJson({ success: false, message: "Customer Support case not found." }, 404);

  const internal = entryType === "internal_note";
  const { data: saved, error } = await adminClient.from("customer_support_messages").insert({
    ticket_id: ticketId,
    author_id: result.access.user.id,
    author_name: result.access.fullName,
    direction: internal ? "internal" : direction,
    channel: internal ? "internal" : channel,
    visibility: internal ? "internal" : "customer",
    // These are interaction records only. This route does not send email,
    // WhatsApp or SMS and never marks an outbound item as delivered.
    delivery_status: "logged",
    body: text,
  }).select("*").single();

  if (error || !saved) {
    console.error("Support interaction save failed:", error?.message);
    return supportJson({ success: false, message: "The interaction could not be saved." }, 500);
  }

  const now = new Date().toISOString();
  const ticketUpdates: Record<string, unknown> = { last_interaction_at: now, updated_at: now };
  if (!internal && direction === "outbound") {
    const { data: current } = await adminClient.from("customer_support_tickets")
      .select("first_response_at").eq("id", ticketId).maybeSingle();
    if (!current?.first_response_at) ticketUpdates.first_response_at = now;
  }
  if (ticket.status === "open" && !internal) ticketUpdates.status = "in_progress";
  const { error: ticketUpdateError } = await adminClient.from("customer_support_tickets")
    .update(ticketUpdates).eq("id", ticketId);
  if (ticketUpdateError) console.error("Support interaction timestamp update failed:", ticketUpdateError.message);

  const { error: eventError } = await adminClient.from("customer_support_events").insert({
    ticket_id: ticketId,
    actor_user_id: result.access.user.id,
    event_type: internal ? "internal_note_added" : "interaction_logged",
    field_name: internal ? null : "channel",
    new_value: internal ? null : channel,
    details: internal ? "Internal support note added." : `${direction === "outbound" ? "Outgoing" : "Incoming"} ${channel.replaceAll("_"," ")} interaction logged. No external message was sent by MKH.`,
  });
  if (eventError) console.error("Support interaction audit insert failed:", eventError.message);

  return supportJson({ success: true, message: saved, delivery_status: "logged" }, 201);
}
