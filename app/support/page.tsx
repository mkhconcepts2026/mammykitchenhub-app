"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle, ArrowDown, ArrowUp, ArrowUpRight, Check, CheckCircle2,
  ChevronDown, Clock3, Filter, Inbox, LoaderCircle, LogOut, MessageSquare,
  MoreHorizontal, Plus, RefreshCw, Search, Send, ShieldAlert, UserRound,
  UserRoundCheck, Users, WalletCards, X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Ticket = {
  id: string;
  ticket_number: number;
  customer_user_id: string | null;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string | null;
  order_id: string | null;
  subject: string;
  description: string;
  category: string;
  priority: string;
  status: string;
  source_channel: string;
  assigned_to: string | null;
  assigned_to_name?: string | null;
  created_at: string;
  updated_at: string;
  last_interaction_at: string;
  resolved_at: string | null;
};
type Message = {
  id: string;
  author_name: string | null;
  direction: string;
  channel: string;
  visibility: string;
  delivery_status: string;
  body: string;
  created_at: string;
};
type Event = {
  id: string;
  event_type: string;
  field_name: string | null;
  old_value: string | null;
  new_value: string | null;
  details: string | null;
  created_at: string;
};
type TicketDetail = { ticket: Ticket; messages: Message[]; events: Event[] };
type Summary = { open: number; urgent: number; waiting: number; resolvedToday: number };

const supabase = createClient();

const statusLabels: Record<string, string> = {
  open: "Open",
  in_progress: "In progress",
  waiting_customer: "Waiting for customer",
  escalated: "Escalated",
  resolved: "Resolved",
  closed: "Closed",
};
const categoryLabels: Record<string, string> = {
  order_delivery: "Order / delivery",
  order_quality: "Food quality",
  payment_wallet: "Payment / wallet",
  vendor_conduct: "Vendor conduct",
  rider_conduct: "Rider conduct",
  account_access: "Account access",
  technical_issue: "Technical issue",
  refund_request: "Refund request",
  other: "Other",
};
const channelLabels: Record<string, string> = {
  in_app: "In-app",
  email: "Email",
  phone: "Phone",
  whatsapp: "WhatsApp",
  social_media: "Social media",
  internal: "Internal",
};
const formatDate = (value?: string | null) => value
  ? new Date(value).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })
  : "—";
const ticketNo = (value: number) => `MKH-${String(value).padStart(6, "0")}`;

function statusStyle(status: string) {
  if (status === "escalated") return "border-red-200 bg-red-50 text-red-700";
  if (status === "resolved" || status === "closed") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "waiting_customer") return "border-amber-200 bg-amber-50 text-amber-800";
  if (status === "in_progress") return "border-blue-200 bg-blue-50 text-blue-700";
  return "border-slate-200 bg-slate-100 text-slate-700";
}
function priorityStyle(priority: string) {
  if (priority === "urgent") return "text-red-700 bg-red-50 border-red-200";
  if (priority === "high") return "text-orange-700 bg-orange-50 border-orange-200";
  if (priority === "low") return "text-slate-500 bg-slate-50 border-slate-200";
  return "text-slate-600 bg-white border-slate-200";
}

export default function CustomerSupportDashboard() {
  const router = useRouter();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [summary, setSummary] = useState<Summary>({ open: 0, urgent: 0, waiting: 0, resolvedToday: 0 });
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [agentId, setAgentId] = useState("");
  const [agentName, setAgentName] = useState("Customer Support");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const selectedIdRef = useRef("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [mineOnly, setMineOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [entryType, setEntryType] = useState<"internal_note" | "interaction">("internal_note");
  const [interactionDirection, setInteractionDirection] = useState("inbound");
  const [interactionChannel, setInteractionChannel] = useState("phone");
  const [messageText, setMessageText] = useState("");
  const [form, setForm] = useState({
    customer_name: "", customer_email: "", customer_phone: "", customer_user_id: "",
    order_id: "", subject: "", description: "", category: "order_delivery",
    priority: "normal", source_channel: "phone",
  });

  const visibleTickets = tickets;
  const selected = detail?.ticket ?? visibleTickets.find(item => item.id === selectedId) ?? null;
  const canResolve = selected && !["resolved", "closed"].includes(selected.status);

  const loadTickets = useCallback(async (keepSelection = true, preferredId?: string) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (priorityFilter !== "all") params.set("priority", priorityFilter);
      if (appliedSearch.trim()) params.set("q", appliedSearch.trim());
      if (mineOnly) params.set("mine", "true");
      const response = await fetch(`/api/support/tickets?${params.toString()}`, { cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (response.status === 401 || response.status === 403) {
        setError(result.message || "This account does not have Customer Support access.");
        if (response.status === 401) router.replace("/login");
        return;
      }
      if (!response.ok || !result.success) throw new Error(result.message || "Unable to load Customer Support cases.");
      const list = Array.isArray(result.tickets) ? result.tickets as Ticket[] : [];
      setTickets(list);
      setSummary(result.summary ?? { open: 0, urgent: 0, waiting: 0, resolvedToday: 0 });
      const nextId = preferredId && list.some(item => item.id === preferredId)
        ? preferredId
        : keepSelection && list.some(item => item.id === selectedIdRef.current)
          ? selectedIdRef.current
          : list[0]?.id ?? "";
      selectedIdRef.current = nextId;
      setSelectedId(nextId);
      if (nextId) await loadDetail(nextId);
      else setDetail(null);
      setAgentId(String(result.agent?.id ?? ""));
      setAgentName(String(result.agent?.name ?? "Customer Support"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load Customer Support cases.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, appliedSearch, mineOnly, router]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const response = await fetch(`/api/support/tickets/${id}`, { cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.message || "Unable to load the selected case.");
      setDetail({ ticket: result.ticket, messages: result.messages ?? [], events: result.events ?? [] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load the selected case.");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) { router.replace("/login"); return; }
      } finally {
        if (active) void loadTickets(false);
      }
    })();
    return () => { active = false; };
  }, [router, loadTickets]);

  async function refreshSelected() {
    if (selectedId) await loadDetail(selectedId);
    await loadTickets(true);
  }

  async function updateTicket(payload: Record<string, unknown>) {
    if (!selected) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/support/tickets/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.message || "The case could not be updated.");
      setNotice(result.message || "Case updated.");
      await loadTickets(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The case could not be updated.");
    } finally { setBusy(false); }
  }

  async function addLogEntry(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || !messageText.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/support/tickets/${selected.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          entry_type: entryType,
          direction: interactionDirection,
          channel: interactionChannel,
          body: messageText,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.message || "The note could not be saved.");
      setMessageText("");
      setNotice(entryType === "internal_note" ? "Internal note added to the case." : "Customer interaction logged. No email or WhatsApp message was sent.");
      await refreshSelected();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The note could not be saved.");
    } finally { setBusy(false); }
  }

  async function createTicket(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(form),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.message || "The new case could not be created.");
      setForm({
        customer_name: "", customer_email: "", customer_phone: "", customer_user_id: "",
        order_id: "", subject: "", description: "", category: "order_delivery",
        priority: "normal", source_channel: "phone",
      });
      setShowCreate(false);
      setNotice(`Case ${ticketNo(Number(result.ticket.ticket_number))} created successfully.`);
      selectedIdRef.current = result.ticket.id;
      setSelectedId(result.ticket.id);
      await loadTickets(false, result.ticket.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The new case could not be created.");
    } finally { setBusy(false); }
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const openLabel = useMemo(() => visibleTickets.filter(ticket => ["open","in_progress","escalated"].includes(ticket.status)).length, [visibleTickets]);

  return (
    <main className="mkh-brand-font min-h-screen bg-[#F4F6FA] text-[#0F172A]">
      <div className="mx-auto min-h-screen max-w-[1600px]">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <div className="w-32 shrink-0 rounded-lg bg-white p-1 sm:w-40">
                <Image src="/logo.png" alt="Mammy Kitchen Hub" width={700} height={280} priority className="h-auto w-full object-contain" />
              </div>
              <div className="hidden border-l border-slate-200 pl-4 sm:block">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#F97316]">MKH Workspaces</p>
                <p className="text-sm font-bold">Customer Support</p>
              </div>
            </div>
            <div className="flex items-center gap-2 sm:gap-4">
              <div className="hidden text-right sm:block"><p className="text-sm font-bold">{agentName}</p><p className="text-xs text-slate-500">Support team access</p></div>
              <button onClick={() => void loadTickets(true)} disabled={loading} className="rounded-xl border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-50" aria-label="Refresh cases"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></button>
              <button onClick={handleLogout} className="inline-flex items-center gap-2 rounded-xl bg-[#0F172A] px-3 py-2.5 text-xs font-bold text-white hover:bg-slate-800"><LogOut className="h-4 w-4" /><span className="hidden sm:inline">Sign out</span></button>
            </div>
          </div>
        </header>

        <div className="px-4 py-5 sm:px-7 sm:py-7">
          <div className="mb-6 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <div><p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#F97316]">Customer experience operations</p><h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">Support case desk</h1><p className="mt-1 text-sm text-slate-500">Receive, track and resolve customer issues across MKH.</p></div>
            <button onClick={() => setShowCreate(true)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F97316] px-5 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-orange-600"><Plus className="h-4 w-4" />Create support case</button>
          </div>

          {error && <div role="alert" className="mb-5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
          {notice && <div role="status" className="mb-5 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{notice}</div>}

          <section className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Metric label="Active cases" value={summary.open} icon={<Inbox className="h-5 w-5" />} tint="orange" />
            <Metric label="Urgent cases" value={summary.urgent} icon={<ShieldAlert className="h-5 w-5" />} tint="red" />
            <Metric label="Waiting for customer" value={summary.waiting} icon={<Clock3 className="h-5 w-5" />} tint="amber" />
            <Metric label="Resolved today" value={summary.resolvedToday} icon={<CheckCircle2 className="h-5 w-5" />} tint="green" />
          </section>

          <section className="grid min-w-0 gap-5 xl:grid-cols-[minmax(360px,0.9fr)_minmax(0,1.35fr)]">
            <div className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 p-4">
                <div className="mb-3 flex items-center justify-between"><div><h2 className="font-extrabold">Case inbox</h2><p className="text-xs text-slate-500">{visibleTickets.length} cases loaded · {openLabel} active in this view</p></div><button onClick={() => setMineOnly(value => !value)} className={`rounded-lg border px-3 py-2 text-xs font-bold ${mineOnly ? "border-[#F97316] bg-[#FFF8E9] text-[#C2410C]" : "border-slate-200 text-slate-600"}`}>{mineOnly ? "My cases" : "All cases"}</button></div>
                <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === "Enter") setAppliedSearch(search.trim()); }} placeholder="Search case, customer or subject" className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#F97316]" /><button onClick={() => setAppliedSearch(search.trim())} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-600">Search</button></div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <select value={statusFilter} onChange={event => setStatusFilter(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none"><option value="all">All statuses</option>{Object.entries(statusLabels).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select>
                  <select value={priorityFilter} onChange={event => setPriorityFilter(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none"><option value="all">All priorities</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select>
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400"><span className="inline-flex items-center gap-1"><Filter className="h-3 w-3" />Filters apply to the case list</span><button onClick={() => { setSearch(""); setAppliedSearch(""); setStatusFilter("all"); setPriorityFilter("all"); setMineOnly(false); }} className="font-bold text-[#F97316]">Clear filters</button></div>
              </div>

              <div className="max-h-[740px] overflow-y-auto">
                {loading ? <div className="flex items-center justify-center gap-2 p-12 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Loading cases…</div> : visibleTickets.length === 0 ? <div className="flex flex-col items-center px-6 py-14 text-center"><MessageSquare className="h-9 w-9 text-slate-300" /><p className="mt-3 font-bold">No support cases found</p><p className="mt-1 text-xs text-slate-500">Clear the filters or create a new case.</p></div> : visibleTickets.map(ticket => (
                  <button key={ticket.id} onClick={() => { selectedIdRef.current = ticket.id; setSelectedId(ticket.id); setDetail(null); void loadDetail(ticket.id); }} className={`block w-full border-b border-slate-100 p-4 text-left transition hover:bg-slate-50 ${selectedId === ticket.id ? "bg-[#FFF8E9]/70 ring-inset ring-2 ring-[#F97316]" : ""}`}>
                    <div className="flex items-start justify-between gap-3"><span className="text-[11px] font-extrabold text-[#F97316]">{ticketNo(ticket.ticket_number)}</span><span className={`rounded-full border px-2 py-1 text-[10px] font-bold ${priorityStyle(ticket.priority)}`}>{ticket.priority.toUpperCase()}</span></div>
                    <p className="mt-1 line-clamp-1 text-sm font-extrabold text-[#0F172A]">{ticket.subject}</p>
                    <p className="mt-1 truncate text-xs text-slate-500">{ticket.customer_name} · {ticket.customer_email || ticket.customer_phone || "No contact recorded"}</p>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><span className={`rounded-full border px-2 py-1 text-[10px] font-bold ${statusStyle(ticket.status)}`}>{statusLabels[ticket.status] ?? ticket.status}</span><span className="text-[10px] text-slate-400">{formatDate(ticket.updated_at)}</span></div>
                    <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400"><span>{categoryLabels[ticket.category] ?? ticket.category}</span><span>{ticket.assigned_to_name || "Unassigned"}</span></div>
                  </button>
                ))}
              </div>
            </div>

            <div className="min-w-0 space-y-5">
              {!selected ? <div className="flex min-h-[560px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"><MessageSquare className="h-12 w-12 text-slate-300" /><h2 className="mt-4 text-lg font-extrabold">Select a case to get started</h2><p className="mt-1 max-w-sm text-sm text-slate-500">Choose a customer case from the inbox to review its details, update ownership and record the next action.</p></div> : <>
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-100 bg-[#0F172A] px-5 py-5 text-white sm:px-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#D4AF37]">{ticketNo(selected.ticket_number)}</p><h2 className="mt-1 text-xl font-extrabold">{selected.subject}</h2><p className="mt-1 text-xs text-slate-300">Created {formatDate(selected.created_at)}</p></div>
                      <span className={`rounded-full border px-3 py-1.5 text-xs font-extrabold ${statusStyle(selected.status)}`}>{statusLabels[selected.status] ?? selected.status}</span>
                    </div>
                  </div>
                  <div className="grid gap-5 p-5 sm:grid-cols-2 sm:p-6">
                    <div><p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Customer</p><p className="mt-1 font-extrabold">{selected.customer_name}</p><p className="mt-1 text-xs text-slate-500">{selected.customer_email || "No email"} · {selected.customer_phone || "No phone"}</p>{selected.customer_user_id && <p className="mt-1 text-[10px] font-semibold text-emerald-700">Linked MKH account</p>}</div>
                    <div><p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Case context</p><p className="mt-1 text-sm font-bold">{categoryLabels[selected.category] ?? selected.category}</p><p className="mt-1 text-xs text-slate-500">Channel: {channelLabels[selected.source_channel] ?? selected.source_channel}</p><p className="mt-1 text-xs text-slate-500">Order ref: {selected.order_id || "Not linked"}</p></div>
                    <div className="sm:col-span-2"><p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Issue reported</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.description}</p></div>
                  </div>
                  <div className="grid gap-3 border-t border-slate-100 bg-slate-50 p-4 sm:grid-cols-3">
                    <label className="text-xs font-bold text-slate-500">Status<select disabled={busy} value={selected.status} onChange={event => void updateTicket({ status: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-xs font-semibold text-[#0F172A] outline-none"><option value="open">Open</option><option value="in_progress">In progress</option><option value="waiting_customer">Waiting for customer</option><option value="escalated">Escalated</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></label>
                    <label className="text-xs font-bold text-slate-500">Priority<select disabled={busy} value={selected.priority} onChange={event => void updateTicket({ priority: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-xs font-semibold text-[#0F172A] outline-none"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
                    <div className="text-xs font-bold text-slate-500">Assigned agent<div className="mt-1 flex min-h-9 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2"><span className="truncate text-xs text-[#0F172A]">{selected.assigned_to_name || (selected.assigned_to === agentId ? agentName : "Unassigned")}</span>{!selected.assigned_to ? <button disabled={busy || !agentId} onClick={() => void updateTicket({ assigned_to: agentId })} className="shrink-0 text-[11px] font-extrabold text-[#F97316]">Take case</button> : selected.assigned_to === agentId ? <button disabled={busy} onClick={() => void updateTicket({ assigned_to: null })} className="shrink-0 text-[11px] font-extrabold text-slate-500">Release</button> : <span className="shrink-0 text-[10px] font-bold text-slate-400">Assigned to teammate</span>}</div></div>
                  </div>
                </div>

                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h3 className="font-extrabold">Interaction history</h3><p className="text-xs text-slate-500">Customer contact log and internal notes</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">{detail?.messages.length ?? 0} entries</span></div>
                  {detailLoading ? <div className="p-8 text-center text-sm text-slate-500"><LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin" />Loading history…</div> : <div className="max-h-[400px] space-y-3 overflow-y-auto p-4 sm:p-5">
                    {(detail?.messages ?? []).length === 0 ? <p className="py-8 text-center text-sm text-slate-400">No additional interactions have been recorded.</p> : detail?.messages.map(message => (
                      <div key={message.id} className={`rounded-xl border p-3 ${message.visibility === "internal" ? "border-amber-200 bg-amber-50/70" : message.direction === "outbound" ? "border-blue-100 bg-blue-50/60" : "border-slate-200 bg-slate-50"}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><span className="text-xs font-extrabold">{message.author_name || "Customer"}</span><span className="rounded-full bg-white/80 px-2 py-0.5 text-[9px] font-extrabold uppercase text-slate-500">{message.visibility === "internal" ? "Internal note" : `${message.direction} · ${channelLabels[message.channel] ?? message.channel}`}</span></div><time className="text-[10px] text-slate-400">{formatDate(message.created_at)}</time></div>
                        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{message.body}</p>
                        {message.direction === "outbound" && <p className="mt-2 text-[10px] font-semibold text-amber-700">Logged only · external delivery not verified</p>}
                      </div>
                    ))}
                  </div>}
                  <form onSubmit={addLogEntry} className="border-t border-slate-100 bg-slate-50 p-4 sm:p-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div className="flex gap-1 rounded-lg bg-slate-200 p-1"><button type="button" onClick={() => setEntryType("internal_note")} className={`rounded-md px-3 py-1.5 text-xs font-bold ${entryType === "internal_note" ? "bg-white text-[#0F172A] shadow-sm" : "text-slate-500"}`}>Internal note</button><button type="button" onClick={() => setEntryType("interaction")} className={`rounded-md px-3 py-1.5 text-xs font-bold ${entryType === "interaction" ? "bg-white text-[#0F172A] shadow-sm" : "text-slate-500"}`}>Log interaction</button></div>{entryType === "interaction" && <div className="flex gap-2"><select value={interactionDirection} onChange={event => setInteractionDirection(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px]"><option value="inbound">Received</option><option value="outbound">Outgoing</option></select><select value={interactionChannel} onChange={event => setInteractionChannel(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px]">{["in_app","email","phone","whatsapp","social_media"].map(channel => <option key={channel} value={channel}>{channelLabels[channel]}</option>)}</select></div>}</div>
                    <textarea rows={3} value={messageText} onChange={event => setMessageText(event.target.value)} placeholder={entryType === "internal_note" ? "Add a private note for the MKH Support team…" : "Record what was discussed or the response given…"} className="w-full resize-y rounded-xl border border-slate-200 bg-white p-3 text-sm outline-none focus:border-[#F97316]" />
                    {entryType === "interaction" && <p className="mt-2 text-[11px] leading-5 text-amber-700">This records the interaction in the case history. It does not send email, WhatsApp or SMS to the customer.</p>}
                    <div className="mt-3 flex justify-end"><button type="submit" disabled={busy || !messageText.trim()} className="inline-flex items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-40">{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{entryType === "internal_note" ? "Save internal note" : "Save interaction log"}</button></div>
                  </form>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="mb-3 flex items-center justify-between"><h3 className="font-extrabold">Case audit trail</h3><span className="text-[10px] font-bold text-slate-400">Most recent first</span></div>
                  <div className="space-y-3">{(detail?.events ?? []).slice(0,8).map(item => <div key={item.id} className="flex gap-3"><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#D4AF37]" /><div className="min-w-0 flex-1"><p className="text-xs font-bold">{eventLabel(item)}</p>{item.details && <p className="mt-0.5 text-xs text-slate-500">{item.details}</p>}<p className="mt-0.5 text-[10px] text-slate-400">{formatDate(item.created_at)}</p></div></div>)}{!detail?.events.length && <p className="text-xs text-slate-400">No audit events recorded yet.</p>}</div>
                </div>
              </>}
            </div>
          </section>

          <footer className="mt-7 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 py-4 text-[10px] font-semibold tracking-wide text-slate-400"><span>MAMMY KITCHEN HUB · CUSTOMER SUPPORT</span><span>GOOD FOOD. <span className="text-[#F97316]">GREAT EXPERIENCE.</span></span></footer>
        </div>
      </div>

      {showCreate && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-3 sm:p-6" onMouseDown={event => { if (event.target === event.currentTarget) setShowCreate(false); }}>
        <div className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
          <div className="sticky top-0 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-4"><div><p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#F97316]">New customer case</p><h2 className="text-lg font-extrabold">Create support ticket</h2></div><button onClick={() => setShowCreate(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button></div>
          <form onSubmit={createTicket} className="space-y-4 p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Customer name *"><input required value={form.customer_name} onChange={event => setForm(value => ({...value,customer_name:event.target.value}))} /></Field>
              <Field label="MKH customer account ID (optional)"><input value={form.customer_user_id} onChange={event => setForm(value => ({...value,customer_user_id:event.target.value}))} placeholder="Customer profile UUID" /></Field>
              <Field label="Email"><input type="email" value={form.customer_email} onChange={event => setForm(value => ({...value,customer_email:event.target.value}))} /></Field>
              <Field label="Phone number"><input value={form.customer_phone} onChange={event => setForm(value => ({...value,customer_phone:event.target.value}))} /></Field>
              <Field label="Order ID (optional)"><input value={form.order_id} onChange={event => setForm(value => ({...value,order_id:event.target.value}))} placeholder="Link the affected MKH order" /></Field>
              <Field label="Contact channel"><select value={form.source_channel} onChange={event => setForm(value => ({...value,source_channel:event.target.value}))}>{Object.entries(channelLabels).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
              <Field label="Issue category"><select value={form.category} onChange={event => setForm(value => ({...value,category:event.target.value}))}>{Object.entries(categoryLabels).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
              <Field label="Priority"><select value={form.priority} onChange={event => setForm(value => ({...value,priority:event.target.value}))}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></Field>
            </div>
            <Field label="Case subject *"><input required minLength={4} maxLength={200} value={form.subject} onChange={event => setForm(value => ({...value,subject:event.target.value}))} placeholder="Briefly describe the issue" /></Field>
            <Field label="Issue details *"><textarea required minLength={5} maxLength={8000} rows={5} value={form.description} onChange={event => setForm(value => ({...value,description:event.target.value}))} placeholder="Record the customer's issue, relevant order details and what has already been checked." /></Field>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">Customer Support records cases and coordinates resolution. Payment reversals, wallet adjustments and refunds must follow the separately approved Finance workflow.</div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={() => setShowCreate(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600">Cancel</button><button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-[#F97316] px-5 py-2.5 text-xs font-extrabold text-white disabled:opacity-50">{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Create case</button></div>
          </form>
        </div>
      </div>}
    </main>
  );
}

function Metric({ label, value, icon, tint }: { label: string; value: number; icon: React.ReactNode; tint: string }) {
  const styles: Record<string,string> = {
    orange: "bg-orange-50 text-orange-600",
    red: "bg-red-50 text-red-600",
    amber: "bg-amber-50 text-amber-700",
    green: "bg-emerald-50 text-emerald-700",
  };
  return <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div className="flex items-center justify-between"><p className="text-xs font-bold text-slate-500">{label}</p><span className={`rounded-xl p-2 ${styles[tint] ?? styles.orange}`}>{icon}</span></div><p className="mt-3 text-3xl font-extrabold tabular-nums">{value.toLocaleString()}</p></div>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-xs font-bold text-slate-600">{label}<div className="mt-1.5 [&_input]:w-full [&_input]:rounded-xl [&_input]:border [&_input]:border-slate-200 [&_input]:px-3 [&_input]:py-2.5 [&_input]:text-sm [&_input]:font-medium [&_input]:text-[#0F172A] [&_input]:outline-none [&_input]:focus:border-[#F97316] [&_select]:w-full [&_select]:rounded-xl [&_select]:border [&_select]:border-slate-200 [&_select]:bg-white [&_select]:px-3 [&_select]:py-2.5 [&_select]:text-sm [&_textarea]:w-full [&_textarea]:resize-y [&_textarea]:rounded-xl [&_textarea]:border [&_textarea]:border-slate-200 [&_textarea]:p-3 [&_textarea]:text-sm [&_textarea]:outline-none">{children}</div></label>;
}

function eventLabel(item: Event) {
  if (item.event_type === "ticket_created") return "Support case created";
  if (item.event_type === "ticket_resolved") return "Case marked resolved";
  if (item.event_type === "ticket_reopened") return "Case reopened";
  if (item.event_type === "status_changed") return `Status changed: ${item.old_value ?? "—"} → ${item.new_value ?? "—"}`;
  if (item.event_type === "priority_changed") return `Priority changed: ${item.old_value ?? "—"} → ${item.new_value ?? "—"}`;
  if (item.event_type === "assignment_changed") return "Case assignment updated";
  if (item.event_type === "internal_note_added") return "Internal note added";
  if (item.event_type === "interaction_logged") return "Customer interaction logged";
  return item.event_type.replaceAll("_"," ");
}
