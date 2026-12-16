"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const supabase = createClient();
const REQUESTER_ROLES = new Set(["ADMIN", "COO"]);
const APPROVER_ROLES = new Set(["HR"]);
const RECOVERY_ACCESS_ROLES = new Set([...REQUESTER_ROLES, ...APPROVER_ROLES]);

type EmployeeOption = {
  id: string;
  employee_number: string | null;
  name: string;
  email: string | null;
};

type RecoveryRequest = {
  id: string;
  employee_id: string;
  employee_profile_id: string;
  requested_by: string;
  reason: string;
  status: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  completed_at: string | null;
  deleted_factor_count: number;
  last_error_code: string | null;
  created_at: string;
  updated_at: string;
  employee_name: string;
  employee_number: string | null;
  employee_email: string | null;
};

export default function EmployeeMfaRecoveryPage() {
  const router = useRouter();
  const [actorId, setActorId] = useState("");
  const [role, setRole] = useState("");
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [requests, setRequests] = useState<RecoveryRequest[]>([]);
  const [employeeId, setEmployeeId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function refreshQueue() {
    const response = await fetch("/api/employee-security/mfa-recovery", {
      method: "GET",
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.message || "The recovery queue could not be loaded.");
    }
    setEmployees(data.employees ?? []);
    setRequests(data.requests ?? []);
  }

  useEffect(() => {
    let active = true;

    async function prepare() {
      try {
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError || !user) {
          router.replace("/portal/login?next=%2Femployee%2Fmfa%2Frecovery");
          return;
        }

        const [
          { data: effectiveRole, error: roleError },
          { data: assurance, error: assuranceError },
        ] = await Promise.all([
          supabase.rpc("current_effective_app_role"),
          supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
        ]);

        const nextRole = String(effectiveRole ?? "").trim().toUpperCase();
        if (roleError || !RECOVERY_ACCESS_ROLES.has(nextRole)) {
          router.replace("/portal/access-denied");
          return;
        }
        if (assuranceError || assurance?.currentLevel !== "aal2" || assurance?.nextLevel !== "aal2") {
          router.replace("/employee/mfa/challenge?next=/employee/mfa/recovery");
          return;
        }

        if (active) {
          setActorId(user.id);
          setRole(nextRole);
          await refreshQueue();
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Employee recovery setup failed.");
      } finally {
        if (active) setBusy(false);
      }
    }

    void prepare();
    return () => { active = false; };
  }, [router]);

  async function submitRequest() {
    if (!REQUESTER_ROLES.has(role)) {
      setError("Only Admin/COO staff can submit recovery requests. The Office of HR handles approvals.");
      return;
    }
    if (!employeeId || reason.trim().length < 10) {
      setError("Choose an employee and enter a reason of at least 10 characters.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch("/api/employee-security/mfa-recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request", employeeId, reason: reason.trim() }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "The recovery request could not be submitted.");
      }

      setReason("");
      setEmployeeId("");
      setNotice(data.message || "Recovery request submitted.");
      await refreshQueue();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The recovery request could not be submitted.");
    } finally {
      setSaving(false);
    }
  }

  async function reviewRequest(request: RecoveryRequest, action: "approve" | "reject") {
    if (!APPROVER_ROLES.has(role)) {
      setError("Only the authorised Head of HR / Office of HR may approve or reject requests.");
      return;
    }
    if (request.requested_by === actorId || request.employee_profile_id === actorId) {
      setError("A different authorised reviewer must handle this request.");
      return;
    }

    const message = action === "approve"
      ? "Approve this recovery? Supabase will remove all TOTP factors from the employee account. Their active sessions will be invalidated, and they must register a new authenticator at their next sign-in."
      : "Reject this employee authenticator recovery request?";

    if (!window.confirm(message)) return;

    setActionId(request.id);
    setError("");
    setNotice("");

    try {
      const response = await fetch("/api/employee-security/mfa-recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, requestId: request.id }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "The recovery request could not be processed.");
      }

      setNotice(data.message || "Recovery request processed.");
      await refreshQueue();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The recovery request could not be processed.");
    } finally {
      setActionId("");
    }
  }

  const formatDate = (value: string | null) => {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
  };

  return (
    <main className="min-h-screen bg-slate-950 px-5 py-12 text-slate-100">
      <div className="mx-auto max-w-5xl rounded-3xl border border-slate-800 bg-slate-900 p-7 shadow-2xl sm:p-10">
        <div className="mb-7 inline-flex rounded-full border border-orange-400/30 bg-orange-400/10 px-3 py-1 text-xs font-semibold text-orange-200">
          {REQUESTER_ROLES.has(role)
            ? "MKH STAFF SECURITY · ADMIN / COO REQUEST"
            : "MKH STAFF SECURITY · OFFICE OF HR APPROVAL"}
        </div>
        <h1 className="text-3xl font-bold">
          {REQUESTER_ROLES.has(role) ? "Submit employee authenticator recovery" : "Review employee authenticator recovery"}
        </h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">
          {REQUESTER_ROLES.has(role)
            ? "Use this Admin/COO dashboard function only when an employee has lost access to every registered authenticator. Submit the employee details and reason; the request is sent to the Head of HR / Office of HR for independent review."
            : "This is the Office of HR approval queue. Review emergency authenticator recovery requests raised by Admin/COO. HR must independently approve or reject each request; no HR officer may approve a request they submitted or a recovery for their own account."}
        </p>

        <div className="mt-6 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm leading-6 text-amber-100">
          <strong>Two-person control:</strong> Admin/COO submits; the Head of HR / Office of HR approves or rejects.
          The requester and target employee cannot approve the request. Approval removes the
          target employee's registered TOTP factors and invalidates their active sessions.
        </div>

        {busy ? (
          <div className="mt-8 rounded-2xl border border-slate-700 p-6 text-sm text-slate-300">
            Checking your employee access and recovery queue…
          </div>
        ) : (
          <>
{REQUESTER_ROLES.has(role) ? (
            <section className="mt-8 rounded-2xl border border-slate-700 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold">Submit a recovery request</h2>
                  <p className="mt-1 text-xs text-slate-400">Signed in as an authorised {role} reviewer.</p>
                </div>
                <span className="rounded-full border border-slate-600 px-3 py-1 text-xs text-slate-300">Audited workflow</span>
              </div>

              <label htmlFor="mfa-employee" className="mt-5 block text-sm font-semibold">
                Employee account
                <select
                  id="mfa-employee"
                  value={employeeId}
                  onChange={(event) => setEmployeeId(event.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white"
                >
                  <option value="">Select an active employee…</option>
                  {employees.map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.name}
                      {employee.employee_number ? " · " + employee.employee_number : ""}
                      {employee.email ? " · " + employee.email : ""}
                    </option>
                  ))}
                </select>
              </label>

              <label htmlFor="mfa-reason" className="mt-4 block text-sm font-semibold">
                Reason for recovery
                <textarea
                  id="mfa-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value.slice(0, 1000))}
                  rows={3}
                  placeholder="Describe why the employee cannot use any registered authenticator."
                  className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none focus:border-orange-400"
                />
              </label>

              <button
                type="button"
                onClick={() => void submitRequest()}
                disabled={saving || !employeeId || reason.trim().length < 10}
                className="mt-4 rounded-xl bg-orange-500 px-5 py-3 font-bold text-white hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? "Submitting…" : "Submit for independent approval"}
              </button>
            </section>
          ) : null}

            <section className="mt-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-bold">
                  {APPROVER_ROLES.has(role) ? "Requests awaiting Office of HR review" : "Recovery requests submitted by Admin/COO"}
                </h2>
                <button
                  type="button"
                  onClick={() => void refreshQueue().catch((cause) => setError(cause instanceof Error ? cause.message : "Refresh failed."))}
                  className="rounded-lg border border-slate-600 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-orange-400"
                >
                  Refresh queue
                </button>
              </div>

              <div className="mt-4 space-y-3">
                {requests.length === 0 ? (
                  <div className="rounded-xl border border-slate-700 p-5 text-sm text-slate-400">
                    {APPROVER_ROLES.has(role)
                      ? "There are no employee authenticator recovery requests awaiting HR review."
                      : "You have not submitted any authenticator recovery requests."}
                  </div>
                ) : requests.map((item) => {
                  const isOwnRequest = item.requested_by === actorId || item.employee_profile_id === actorId;
                  const isRetryable = item.status === "pending" || item.status === "failed" ||
                    (item.status === "processing" && Date.now() - new Date(item.updated_at).getTime() >= 5 * 60 * 1000);
                  const canReview = APPROVER_ROLES.has(role) && !isOwnRequest && isRetryable;

                  return (
                    <article key={item.id} className="rounded-2xl border border-slate-700 bg-slate-950 p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="font-bold">{item.employee_name}</h3>
                          <p className="mt-1 text-xs text-slate-400">
                            {item.employee_number || "No employee number"} · {item.employee_email || "No email on record"}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">Submitted {formatDate(item.created_at)}</p>
                        </div>
                        <span className="rounded-full border border-slate-600 px-3 py-1 text-xs uppercase tracking-wide text-slate-300">
                          {item.status}
                        </span>
                      </div>

                      <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-300">{item.reason}</p>

                      {item.last_error_code ? (
                        <p className="mt-3 text-xs text-amber-300">Last processing result: {item.last_error_code}</p>
                      ) : null}
                      {item.status === "completed" ? (
                        <p className="mt-3 text-xs text-emerald-300">
                          Completed {formatDate(item.completed_at)} · TOTP factors removed: {item.deleted_factor_count}
                        </p>
                      ) : null}
                      {item.status === "quarantined" ? (
                        <p className="mt-3 text-xs text-amber-300">
                          System-quarantined during security cleanup. This is not an HR rejection or approval. No authenticator factors were removed.
                        </p>
                      ) : APPROVER_ROLES.has(role) && isOwnRequest ? (
                        <p className="mt-3 text-xs text-amber-300">You cannot approve a request you submitted or a recovery for your own account.</p>
                      ) : REQUESTER_ROLES.has(role) && item.requested_by === actorId ? (
                        <p className="mt-3 text-xs text-slate-400">Submitted by you. The request is awaiting independent Office of HR review.</p>
                      ) : item.status === "processing" && !canReview ? (
                        <p className="mt-3 text-xs text-slate-400">Another reviewer has started this operation. A retry becomes available only if it remains unfinished for more than five minutes.</p>
                      ) : null}

                      {canReview ? (
                        <div className="mt-4 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void reviewRequest(item, "approve")}
                            disabled={actionId === item.id}
                            className="rounded-xl bg-orange-500 px-4 py-3 text-sm font-bold text-white hover:bg-orange-400 disabled:opacity-50"
                          >
                            {actionId === item.id ? "Processing…" : item.status === "failed" || item.status === "processing" ? "Retry recovery" : "Approve and reset authenticator"}
                          </button>
                          {item.status === "pending" ? (
                            <button
                              type="button"
                              onClick={() => void reviewRequest(item, "reject")}
                              disabled={actionId === item.id}
                              className="rounded-xl border border-slate-600 px-4 py-3 text-sm font-bold text-slate-200 hover:border-red-400 hover:text-red-300 disabled:opacity-50"
                            >
                              Reject request
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {error ? <p role="alert" className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p> : null}
        {notice ? <p role="status" className="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">{notice}</p> : null}

        <div className="mt-8 flex flex-wrap justify-between gap-3">
          <Link href="/employee/mfa/manage" className="text-sm font-semibold text-orange-300 hover:text-orange-200">
            Manage authenticator devices
          </Link>
          <Link href="/portal/login" className="text-sm font-semibold text-slate-300 hover:text-white">
            Back to employee portal
          </Link>
        </div>
      </div>
    </main>
  );
}
