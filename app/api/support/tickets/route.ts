import { NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { getSupportAccess, supportJson } from "@/lib/support/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const categories = new Set([
  "order_delivery","order_quality","payment_wallet","vendor_conduct",
  "rider_conduct","account_access","technical_issue","refund_request","other",
]);
const priorities = new Set(["low","normal","high","urgent"]);
const channels = new Set(["in_app","email","phone","whatsapp","social_media","internal"]);
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

export async function GET(request: NextRequest) {
  const result = await getSupportAccess();
  if (!result.access) return result.response;
  const params = request.nextUrl.searchParams;
  const status = clean(params.get("status"), 40);
  const priority = clean(params.get("priority"), 20);
  const query = clean(params.get("q"), 100).toLowerCase();
  const mine = params.get("mine") === "true";

  const { data, error } = await adminClient.from("customer_support_tickets").select("*")
    .order("updated_at", { ascending: false }).limit(300);
  if (error) {
    console.error("Customer Support ticket load failed:", error.message);
    return supportJson({ success: false, message: "Unable to load Customer Support cases." }, 500);
  }

  const tickets = data ?? [];
  const ids = [...new Set(tickets.map(ticket => ticket.assigned_to).filter(Boolean))] as string[];
  const { data: agents } = ids.length
    ? await adminClient.from("profiles").select("id,full_name,email").in("id", ids)
    : { data: [] };
  const agentMap = new Map((agents ?? []).map(agent => [agent.id, agent.full_name || agent.email || "Assigned agent"]));

  const filtered = tickets.filter(ticket => {
    if (status && status !== "all" && ticket.status !== status) return false;
    if (priority && priority !== "all" && ticket.priority !== priority) return false;
    if (mine && ticket.assigned_to !== result.access.user.id) return false;
    if (query && ![
      String(ticket.ticket_number), ticket.customer_name, ticket.customer_email,
      ticket.customer_phone, ticket.subject, ticket.description,
    ].some(value => String(value ?? "").toLowerCase().includes(query))) return false;
    return true;
  });

  const today = new Date();
  today.setHours(0,0,0,0);
  const summary = {
    open: tickets.filter(ticket => ["open","in_progress","escalated"].includes(ticket.status)).length,
    urgent: tickets.filter(ticket => ticket.priority === "urgent" && !["resolved","closed"].includes(ticket.status)).length,
    waiting: tickets.filter(ticket => ticket.status === "waiting_customer").length,
    resolvedToday: tickets.filter(ticket => ticket.resolved_at && new Date(ticket.resolved_at) >= today).length,
  };

  return supportJson({
    success: true,
    tickets: filtered.map(ticket => ({
      ...ticket,
      assigned_to_name: ticket.assigned_to ? agentMap.get(ticket.assigned_to) ?? "Assigned agent" : null,
    })),
    summary,
    total_loaded: tickets.length,
    agent: { id: result.access.user.id, name: result.access.fullName, role: result.access.role },
  });
}

export async function POST(request: NextRequest) {
  const result = await getSupportAccess();
  if (!result.access) return result.response;

  let body: any;
  try { body = await request.json(); } catch { return supportJson({ success: false, message: "A valid JSON request is required." }, 400); }

  let customerUserId = clean(body?.customer_user_id, 80) || null;
  const orderId = clean(body?.order_id, 80) || null;
  let customerName = clean(body?.customer_name, 160);
  let customerEmail = clean(body?.customer_email, 200).toLowerCase();
  let customerPhone = clean(body?.customer_phone, 30);
  const subject = clean(body?.subject, 200);
  const description = clean(body?.description, 8000);
  const category = clean(body?.category, 40);
  const priority = clean(body?.priority, 20) || "normal";
  const sourceChannel = clean(body?.source_channel, 30) || "phone";

  if (subject.length < 4 || description.length < 5) return supportJson({ success: false, message: "Enter a clear subject and describe the customer's issue." }, 400);
  if (!categories.has(category)) return supportJson({ success: false, message: "Select a valid support category." }, 400);
  if (!priorities.has(priority)) return supportJson({ success: false, message: "Select a valid priority." }, 400);
  if (!channels.has(sourceChannel)) return supportJson({ success: false, message: "Select a valid contact channel." }, 400);

  let customerProfile: any = null;
  if (orderId) {
    const { data: order, error } = await adminClient.from("orders")
      .select("id,user_id").eq("id", orderId).maybeSingle();
    if (error || !order) return supportJson({ success: false, message: "The order reference could not be found." }, 404);
    if (customerUserId && order.user_id !== customerUserId) {
      return supportJson({ success: false, message: "The order does not belong to the selected customer account." }, 400);
    }
    if (!customerUserId) customerUserId = order.user_id;
    if (!customerUserId) return supportJson({ success: false, message: "The selected order has no linked customer account." }, 400);
  }

  if (customerUserId) {
    const { data: profile, error } = await adminClient.from("profiles")
      .select("id,role,full_name,email,phone").eq("id", customerUserId).maybeSingle();
    if (error || !profile) return supportJson({ success: false, message: "The selected MKH customer account could not be found." }, 404);
    if (String(profile.role ?? "").trim().toLowerCase() !== "customer") {
      return supportJson({ success: false, message: "The linked MKH account is not a customer account." }, 400);
    }
    customerProfile = profile;
    customerName ||= String(profile.full_name ?? "");
    customerEmail ||= String(profile.email ?? "").toLowerCase();
    customerPhone ||= String(profile.phone ?? "");
  }

  if (customerName.length < 2 || (!customerEmail && !customerPhone)) {
    return supportJson({ success: false, message: "Enter the customer's name and at least one contact detail, or link an MKH customer account." }, 400);
  }

  const { data: ticket, error } = await adminClient.from("customer_support_tickets").insert({
    customer_user_id: customerUserId,
    customer_name: customerName,
    customer_email: customerEmail || null,
    customer_phone: customerPhone || null,
    order_id: orderId,
    subject,
    description,
    category,
    priority,
    source_channel: sourceChannel,
    status: "open",
    created_by: result.access.user.id,
    assigned_to: result.access.role === "SUPPORT" ? result.access.user.id : null,
    last_interaction_at: new Date().toISOString(),
  }).select("*").single();

  if (error || !ticket) {
    console.error("Customer Support ticket create failed:", error?.message);
    return supportJson({ success: false, message: "The support case could not be saved." }, 500);
  }

  const internalIntake = sourceChannel === "internal";
  const { error: messageError } = await adminClient.from("customer_support_messages").insert({
    ticket_id: ticket.id,
    author_id: internalIntake ? result.access.user.id : null,
    author_name: internalIntake ? result.access.fullName : customerName,
    direction: internalIntake ? "internal" : "inbound",
    channel: sourceChannel,
    visibility: internalIntake ? "internal" : "customer",
    delivery_status: "logged",
    body: description,
  });
  if (messageError) console.error("Support intake transcript insert failed:", messageError.message);

  const { error: eventError } = await adminClient.from("customer_support_events").insert({
    ticket_id: ticket.id,
    actor_user_id: result.access.user.id,
    event_type: "ticket_created",
    details: `Case created through ${sourceChannel.replaceAll("_"," ")} intake.`,
  });
  if (eventError) console.error("Support ticket audit insert failed:", eventError.message);

  return supportJson({ success: true, ticket, message: "Customer Support case created." }, 201);
}
