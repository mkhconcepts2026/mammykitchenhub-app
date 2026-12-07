"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ClipboardList, ExternalLink, LoaderCircle, RefreshCw, ShieldCheck } from "lucide-react";

type RiderApplicantDetails = {
  date_of_birth?: string | null;
  alternate_phone?: string | null;
  state_of_origin?: string | null;
  lga_of_origin?: string | null;
  residential_address?: string | null;
  residential_landmark?: string | null;
  residential_lga?: string | null;
  residential_state?: string | null;
  address_pin?: { latitude?: number | string | null; longitude?: number | string | null } | null;
  rider_license_type?: string | null;
  rider_license_number?: string | null;
  rider_license_expiry?: string | null;
  bike_make?: string | null;
  bike_model?: string | null;
  registration_number?: string | null;
  engine_number?: string | null;
  chassis_number?: string | null;
  vehicle_license_expiry?: string | null;
  insurance_expiry?: string | null;
  roadworthiness_expiry?: string | null;
  next_of_kin?: {
    name?: string | null;
    relationship?: string | null;
    phone?: string | null;
    address?: string | null;
  } | null;
};

type RiderApplication = {
  id: string; applicant_user_id: string; full_name: string; email: string; phone: string;
  engagement_type: "ride_to_own" | "freelancer"; service_area: string; applicant_details: RiderApplicantDetails;
  status: string; assessment_status: string; training_status: string; is_test_application: boolean;
  admin_review_notes: string | null; created_at: string;
  identity: { provider: string; provider_environment: string; verification_status: string; all_validation_passed: boolean; is_test_verification: boolean; verified_at: string | null; provider_reference: string | null } | null;
  bank: { bank_name: string; bank_code: string; account_name: string; account_number_last4: string; verification_status: string; is_test_account: boolean; paystack_recipient_code: string | null } | null;
  documents: Array<{ id: string; document_type: string; original_file_name: string; mime_type: string; review_status: string; review_notes?: string | null; created_at: string; signed_url: string | null }>;
};

const badge = (value: string) => value === "passed" || value === "verified" ? "bg-[#16A34A]/10 text-[#166534]" : value === "failed" || value === "rejected" ? "bg-red-50 text-red-700" : "bg-[#FFF8E9] text-[#854D0E]";

export default function RiderOnboardingAdminPage() {
  const [applications, setApplications] = useState<RiderApplication[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [assessment, setAssessment] = useState("pending");
  const [training, setTraining] = useState("pending");
  const [notes, setNotes] = useState("");
  const [documentNotes, setDocumentNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const selected = applications.find(item => item.id === selectedId) ?? applications[0] ?? null;

  const requestApplications = useCallback(async () => {
    const response = await fetch("/api/admin/rider-applications", { cache: "no-store" });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      throw new Error(result.message || "Unable to load Rider Applications.");
    }
    return Array.isArray(result.applications) ? result.applications as RiderApplication[] : [];
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = await requestApplications();
      const nextId = selectedId && list.some(item => item.id === selectedId)
        ? selectedId
        : list[0]?.id ?? "";
      const nextSelected = list.find(item => item.id === nextId) ?? null;
      setApplications(list);
      setSelectedId(nextId);
      setAssessment(nextSelected?.assessment_status || "pending");
      setTraining(nextSelected?.training_status || "pending");
      setNotes(nextSelected?.admin_review_notes || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load Rider Applications.");
    } finally {
      setLoading(false);
    }
  }, [requestApplications, selectedId]);

  useEffect(() => {
    let active = true;
    requestApplications()
      .then(list => {
        if (!active) return;
        const first = list[0] ?? null;
        setApplications(list);
        setSelectedId(first?.id ?? "");
        setAssessment(first?.assessment_status || "pending");
        setTraining(first?.training_status || "pending");
        setNotes(first?.admin_review_notes || "");
      })
      .catch(err => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load Rider Applications.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [requestApplications]);

  const selectApplication = (item: RiderApplication) => {
    setSelectedId(item.id);
    setAssessment(item.assessment_status || "pending");
    setTraining(item.training_status || "pending");
    setNotes(item.admin_review_notes || "");
  };

  async function reviewDocument(documentId: string, decision: "approved" | "requires_attention") {
    if (!selected) return;
    const documentNotesValue = (documentNotes[documentId] ?? "").trim();
    if (decision === "requires_attention" && !documentNotesValue) {
      setError("Explain what the applicant must correct before requesting a replacement document.");
      return;
    }
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/rider-applications/decision", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({
          application_id: selected.id,
          action: "review_document",
          document_id: documentId,
          document_decision: decision,
          document_notes: documentNotesValue,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.message || "The document review could not be saved.");
      setMessage(result.message || "Document review saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The document review could not be saved.");
    } finally { setBusy(false); }
  }

  async function update(action: string) {
    if (!selected) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/rider-applications/decision", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ application_id: selected.id, action, assessment_status: assessment, training_status: training, admin_review_notes: notes }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.message || "The review action could not be saved.");
      setMessage(result.message || "Review updated.");
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "The review action could not be saved."); }
    finally { setBusy(false); }
  }

  return (
    <main className="mkh-brand-font min-h-screen bg-[#F4F6FA] px-3 py-5 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-7xl overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-[0_20px_70px_rgba(15,23,42,0.08)]">
        <header className="flex flex-col gap-5 bg-[#0F172A] px-5 py-6 text-white sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="w-full max-w-[220px] rounded-xl bg-white p-2"><Image src="/logo.png" alt="Mammy Kitchen Hub" width={700} height={280} className="h-auto w-full object-contain" /></div>
          <div className="sm:text-right"><p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#D4AF37]">Admin / COO</p><h1 className="mt-1 text-2xl font-extrabold">Rider Onboarding Review</h1><p className="mt-1 text-sm text-slate-300">Private applicant evidence and readiness checks</p></div>
        </header>
        <div className="grid lg:grid-cols-[340px_minmax(0,1fr)]">
          <aside className="border-b border-slate-100 bg-slate-50 p-4 sm:p-5 lg:border-b-0 lg:border-r">
            <div className="mb-4 flex items-center justify-between"><h2 className="font-extrabold text-[#0F172A]">Applications ({applications.length})</h2><button onClick={() => void load()} className="rounded-lg p-2 text-[#F97316] hover:bg-[#FFF8E9]" aria-label="Refresh applications"><RefreshCw className="h-4 w-4" /></button></div>
            {loading ? <p className="flex items-center gap-2 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Loading…</p> : applications.length === 0 ? <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">No Rider Applications are currently in the review queue.</div> : <div className="space-y-2">{applications.map(item => <button key={item.id} onClick={() => selectApplication(item)} className={`w-full rounded-xl border p-3 text-left transition ${selected?.id === item.id ? "border-[#F97316] bg-[#FFF8E9]" : "border-slate-200 bg-white hover:border-[#D4AF37]"}`}><p className="font-extrabold text-[#0F172A]">{item.full_name}</p><p className="mt-1 text-xs text-slate-500">{item.engagement_type === "ride_to_own" ? "Ride-to-Own" : "Freelancer"} · {item.service_area}</p><div className="mt-2 flex items-center justify-between"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${badge(item.status)}`}>{item.status.replaceAll("_", " ")}</span><span className="text-[10px] text-slate-400">{new Date(item.created_at).toLocaleDateString()}</span></div></button>)}</div>}
          </aside>
          <section className="min-w-0 p-5 sm:p-7">
            {error && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            {message && <p role="status" className="mb-4 rounded-xl border border-[#16A34A]/25 bg-[#16A34A]/[0.06] p-3 text-sm text-[#166534]">{message}</p>}
            {!selected ? <div className="flex min-h-80 flex-col items-center justify-center text-center text-slate-500"><ClipboardList className="h-10 w-10 text-[#D4AF37]" /><p className="mt-3 font-semibold">Select an application to review.</p></div> : <>
              <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-5 sm:flex-row sm:items-start"><div><p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#F97316]">Applicant profile</p><h2 className="mt-1 text-2xl font-extrabold text-[#0F172A]">{selected.full_name}</h2><p className="mt-1 text-sm text-slate-500">{selected.email} · {selected.phone}</p></div><span className={`w-fit rounded-full px-3 py-2 text-xs font-extrabold ${badge(selected.status)}`}>{selected.status.replaceAll("_", " ")}</span></div>
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <Info label="Pathway" value={selected.engagement_type === "ride_to_own" ? "Ride-to-Own" : "Freelancer"} />
                <Info label="Preferred service area" value={selected.service_area} />
                <Info label="Date of birth" value={String(selected.applicant_details?.date_of_birth ?? "—")} />
                <Info label="Alternate phone" value={String(selected.applicant_details?.alternate_phone ?? "—")} />
                <Info label="State / LGA of origin" value={`${selected.applicant_details?.state_of_origin ?? "—"} / ${selected.applicant_details?.lga_of_origin ?? "—"}`} />
                <Info label="Residential address" value={`${selected.applicant_details?.residential_address ?? "—"}, ${selected.applicant_details?.residential_landmark ?? ""}`} wide />
                <Info label="Residential location" value={`${selected.applicant_details?.residential_lga ?? "—"}, ${selected.applicant_details?.residential_state ?? "—"}`} />
                <Info label="Address pin" value={selected.applicant_details?.address_pin ? `${selected.applicant_details.address_pin.latitude}, ${selected.applicant_details.address_pin.longitude}` : "Not supplied"} />
                <Info label="Rider licence" value={`${selected.applicant_details?.rider_license_type ?? "—"} · ${selected.applicant_details?.rider_license_number ?? "No number supplied"}`} />
                <Info label="Licence expiry" value={String(selected.applicant_details?.rider_license_expiry ?? "Not supplied")} />
                {selected.engagement_type === "freelancer" && <><Info label="Motorcycle" value={`${selected.applicant_details?.bike_make ?? "—"} ${selected.applicant_details?.bike_model ?? ""}`} /><Info label="Plate / registration" value={String(selected.applicant_details?.registration_number ?? "—")} /><Info label="Engine / chassis" value={`${selected.applicant_details?.engine_number ?? "—"} / ${selected.applicant_details?.chassis_number ?? "—"}`} /><Info label="Vehicle expiry dates" value={`Licence: ${selected.applicant_details?.vehicle_license_expiry ?? "—"}; Insurance: ${selected.applicant_details?.insurance_expiry ?? "—"}; Roadworthiness: ${selected.applicant_details?.roadworthiness_expiry ?? "—"}`} wide /></>}
                <Info label="Next of kin" value={`${selected.applicant_details?.next_of_kin?.name ?? "—"} · ${selected.applicant_details?.next_of_kin?.relationship ?? "—"} · ${selected.applicant_details?.next_of_kin?.phone ?? "—"}`} wide />
                <Info label="Next-of-kin address" value={String(selected.applicant_details?.next_of_kin?.address ?? "Not supplied")} wide />
              </div>

              <div className="mt-7 rounded-2xl border border-[#D4AF37]/40 bg-[#FFF8E9] p-4">
                <div className="flex items-center gap-2 font-extrabold text-[#0F172A]"><ShieldCheck className="h-5 w-5 text-[#F97316]" />Online identity result</div>
                <div className="mt-3 grid gap-2 sm:grid-cols-3"><Info label="Provider" value={selected.identity?.provider ?? "—"} /><Info label="Environment" value={selected.identity?.provider_environment ?? "—"} /><Info label="Result" value={selected.identity?.verification_status ?? "—"} /></div>
                <p className="mt-3 text-xs leading-5 text-slate-600">Synthetic QA identity result only. This does not verify a genuine rider identity or enable operational approval. The NIN itself is not shown to Admin.</p>
              </div>

              <div className="mt-7"><h3 className="font-extrabold text-[#0F172A]">Private KYC documents</h3><p className="mt-1 text-xs text-slate-500">Signed links expire after five minutes. Open only when required for this review.</p>
                <div className="mt-3 grid gap-3">{selected.documents.map(doc => <div key={doc.id} className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0"><p className="truncate text-sm font-bold text-[#0F172A]">{doc.document_type.replaceAll("_", " ")}</p><p className="truncate text-xs text-slate-500">{doc.original_file_name}</p><span className={`mt-2 inline-flex rounded-full px-2 py-1 text-[10px] font-bold ${badge(doc.review_status)}`}>{doc.review_status.replaceAll("_", " ")}</span>{doc.review_notes && <p className="mt-2 text-xs text-slate-600">Previous note: {doc.review_notes}</p>}</div>
                    {doc.signed_url ? <a href={doc.signed_url} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-lg bg-[#0F172A] px-3 py-2 text-xs font-bold text-white hover:bg-slate-700">Open <ExternalLink className="ml-1 inline h-3 w-3" /></a> : <span className="text-xs text-slate-400">Unavailable</span>}
                  </div>
                  {["pending", "under_review"].includes(selected.status) && doc.review_status !== "approved" && <div className="mt-3 border-t border-slate-100 pt-3">
                    <textarea value={documentNotes[doc.id] ?? ""} onChange={e => setDocumentNotes(current => ({ ...current, [doc.id]: e.target.value }))} maxLength={2000} className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-[#0F172A] outline-none focus:border-[#F97316]" placeholder="Optional review note; required when requesting a correction" />
                    <div className="mt-2 flex flex-wrap gap-2"><button onClick={() => void reviewDocument(doc.id, "approved")} disabled={busy || !["pending", "requires_attention"].includes(doc.review_status)} className="rounded-lg bg-[#16A34A] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Approve document</button><button onClick={() => void reviewDocument(doc.id, "requires_attention")} disabled={busy || !["pending", "requires_attention"].includes(doc.review_status) || !(documentNotes[doc.id] ?? "").trim()} className="rounded-lg border border-[#D4AF37]/60 bg-[#FFF8E9] px-3 py-2 text-xs font-bold text-[#854D0E] disabled:opacity-50">Request correction</button></div>
                  </div>}
                </div>)}</div>
              </div>

              <div className="mt-7 border-t border-slate-100 pt-6"><h3 className="font-extrabold text-[#0F172A]">Readiness review</h3><div className="mt-4 grid gap-4 sm:grid-cols-2"><FieldSelect label="Practical assessment" value={assessment} onChange={setAssessment} /><FieldSelect label="Training status" value={training} onChange={setTraining} /></div><label className="mt-4 block text-sm font-bold text-[#0F172A]">Admin review notes<textarea value={notes} onChange={e => setNotes(e.target.value)} maxLength={2000} className="mt-2 min-h-24 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-normal text-[#0F172A] outline-none focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10" placeholder="Record checks, gaps or the exact correction required…" /></label>
                <div className="mt-5 flex flex-wrap gap-3"><button onClick={() => void update("readiness")} disabled={busy || selected.status === "approved_test"} className="rounded-xl bg-[#0F172A] px-4 py-3 text-sm font-extrabold text-white hover:bg-slate-700 disabled:opacity-50">{busy ? "Saving…" : "Save readiness review"}</button><button onClick={() => void update("approve_test")} disabled={busy || selected.status === "approved_test" || assessment !== "passed" || training !== "passed"} className="rounded-xl bg-[#F97316] px-4 py-3 text-sm font-extrabold text-white hover:bg-orange-600 disabled:opacity-50">Complete test review</button><button onClick={() => void update("requires_attention")} disabled={busy || selected.status === "approved_test" || selected.status === "requires_attention" || !notes.trim()} className="rounded-xl border border-[#D4AF37]/60 bg-[#FFF8E9] px-4 py-3 text-sm font-extrabold text-[#854D0E] hover:bg-[#FFF3D6] disabled:opacity-50">Request correction</button><button onClick={() => void update("reject")} disabled={busy || selected.status === "approved_test" || selected.status === "rejected"} className="rounded-xl border border-red-200 bg-white px-4 py-3 text-sm font-extrabold text-red-700 hover:bg-red-50 disabled:opacity-50">Reject application</button></div>
                <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-500"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]" />Completing a test review marks this QA application as <strong>approved_test</strong> only. It does not change the applicant&apos;s profile role, create a Rider wallet or payout recipient, assign a Home Zone, or grant dispatch access.</p>
              </div>
            </>}
          </section>
        </div>
        <footer className="bg-[#0F172A] px-5 py-4 text-center text-[11px] font-semibold text-slate-300">MAMMY KITCHEN HUB · <span className="text-[#D4AF37]">GOOD FOOD.</span> <span className="text-[#F97316]">GREAT EXPERIENCE.</span></footer>
      </div>
    </main>
  );
}

function Info({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return <div className={`rounded-xl border border-slate-200 bg-white p-3 ${wide ? "sm:col-span-2" : ""}`}><p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-1 break-words text-sm font-semibold text-[#0F172A]">{value}</p></div>;
}
function FieldSelect({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="block text-sm font-bold text-[#0F172A]">{label}<select value={value} onChange={e => onChange(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm font-normal text-[#0F172A] outline-none focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10"><option value="pending">Pending</option><option value="passed">Passed</option><option value="failed">Failed</option></select></label>;
}
