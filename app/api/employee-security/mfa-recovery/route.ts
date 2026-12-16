import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { runAuditedTransition } from "@/lib/security/auditedTransition";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REQUESTER_ROLES = new Set(["ADMIN", "COO"]);
const APPROVER_ROLES = new Set(["HR"]);
const RECOVERY_ACCESS_ROLES = new Set([...REQUESTER_ROLES, ...APPROVER_ROLES]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROCESSING_RETRY_AFTER_MS = 5 * 60 * 1000;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, private" },
  });
}

function safeErrorCode(value: unknown) {
  const normalized = String(value ?? "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 80);
  return normalized || "recovery_operation_failed";
}

async function resolveEffectiveRoleForActor(actorId: string) {
  // Resolve the role against the exact authenticated user ID. This is an
  // independent server-side check so a stale/mismatched browser role or
  // session cannot turn an HR identity into an Admin/COO requester.
  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("role, status")
    .eq("id", actorId)
    .maybeSingle();

  if (profileError) return { role: "NONE", errorCode: "profile_lookup_failed" };
  if (!profile || String(profile.status ?? "").trim().toLowerCase() !== "active") {
    return { role: "NONE", errorCode: null };
  }

  const { data: assignments, error: assignmentsError } = await adminClient
    .from("employee_access_assignments")
    .select("role_id, is_active, effective_from, effective_until, created_at")
    .eq("profile_id", actorId)
    .order("effective_from", { ascending: false })
    .order("created_at", { ascending: false });

  if (assignmentsError) return { role: "NONE", errorCode: "role_assignment_lookup_failed" };

  if (assignments?.length) {
    const now = Date.now();
    const assignment = assignments.find((item: any) => {
      const startsAt = Date.parse(String(item.effective_from ?? ""));
      const endsAt = item.effective_until ? Date.parse(String(item.effective_until)) : Number.POSITIVE_INFINITY;
      return item.is_active === true && Number.isFinite(startsAt) && startsAt <= now && endsAt > now;
    });

    // An account with assignment history but no current assignment must not
    // fall back to its older profiles.role value.
    if (!assignment) return { role: "NONE", errorCode: null };

    const { data: assignedRole, error: assignedRoleError } = await adminClient
      .from("employee_roles")
      .select("system_role, status")
      .eq("id", assignment.role_id)
      .maybeSingle();

    if (assignedRoleError) return { role: "NONE", errorCode: "role_record_lookup_failed" };
    if (!assignedRole || String(assignedRole.status ?? "").trim().toLowerCase() !== "active") {
      return { role: "NONE", errorCode: null };
    }

    return {
      role: String(assignedRole.system_role ?? "NONE").trim().toUpperCase(),
      errorCode: null,
    };
  }

  // Compatibility fallback for active legacy accounts with no assignment history.
  return {
    role: String(profile.role ?? "NONE").trim().toUpperCase(),
    errorCode: null,
  };
}

async function getReviewer() {
  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();

  if (userError || !user) {
    return { response: json({ success: false, message: "Please sign in again." }, 401) } as const;
  }

  const [
    { data: assurance, error: assuranceError },
    { data: effectiveRole, error: roleError },
    actorRole,
  ] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.rpc("current_effective_app_role"),
    resolveEffectiveRoleForActor(user.id),
  ]);

  if (assuranceError || assurance?.currentLevel !== "aal2" || assurance?.nextLevel !== "aal2") {
    return { response: json({ success: false, message: "Verify your authenticator before using employee recovery." }, 403) } as const;
  }

  if (actorRole.errorCode || roleError) {
    console.error("Employee MFA recovery actor-role verification failed:", actorRole.errorCode ?? "effective_role_rpc_failed");
    return { response: json({ success: false, message: "Your employee access could not be securely verified. Sign out and sign in again." }, 503) } as const;
  }

  const rpcRole = String(effectiveRole ?? "NONE").trim().toUpperCase();
  if (rpcRole !== actorRole.role) {
    console.error("Employee MFA recovery actor-role mismatch:", {
      actorId: user.id,
      rpcRole,
      profileBoundRole: actorRole.role,
    });
    return { response: json({ success: false, message: "Your sign-in role does not match your employee account. Sign out and sign in again." }, 503) } as const;
  }

  const role = actorRole.role;
  if (!RECOVERY_ACCESS_ROLES.has(role)) {
    return { response: json({ success: false, message: "Only Admin/COO requesters and authorised HR approvers may access employee authenticator recovery." }, 403) } as const;
  }

  return { actorId: user.id, role } as const;
}

async function writeAudit(
  employeeId: string,
  actorId: string,
  action: string,
  description: string,
) {
  const { error } = await adminClient.from("employee_audit_logs").insert({
    employee_id: employeeId,
    action,
    description,
    performed_by: actorId,
  });
  if (error) {
    console.error("Employee MFA recovery audit insert failed:", error.message);
    return false;
  }
  return true;
}

export async function GET() {
  const reviewer = await getReviewer();
  if ("response" in reviewer) return reviewer.response;

  const requestQuery = adminClient
    .from("employee_mfa_recovery_requests")
    .select("id, employee_id, employee_profile_id, requested_by, reason, status, reviewed_by, approved_by, approved_at, completed_at, deleted_factor_count, last_error_code, created_at, updated_at")
    .order("created_at", { ascending: false })
    .limit(100);

  // Admin/COO requesters see only requests they raised. HR approvers see the
  // full Office of HR review queue and do not receive the employee picker.
  const requestsResult = await (
    REQUESTER_ROLES.has(reviewer.role)
      ? requestQuery.eq("requested_by", reviewer.actorId)
      : requestQuery
  );

  let employeeRows: any[] = [];
  if (REQUESTER_ROLES.has(reviewer.role)) {
    const employeesResult = await adminClient
      .from("employees")
      .select("id, profile_id, employee_number, first_name, last_name, email, status, employment_status")
      .eq("status", "active")
      .eq("employment_status", "Active")
      .order("first_name")
      .limit(500);

    if (employeesResult.error) {
      console.error("Employee MFA recovery target lookup failed:", employeesResult.error.message);
      return json({ success: false, message: "The employee list could not be loaded." }, 500);
    }
    employeeRows = employeesResult.data ?? [];
  }

  if (requestsResult.error) {
    console.error("Employee MFA recovery queue lookup failed:", requestsResult.error.message);
    return json({ success: false, message: "The employee recovery queue could not be loaded. Confirm the approved recovery migration is installed." }, 500);
  }

  const profileIds = [...new Set((requestsResult.data ?? []).map((row: any) => row.employee_profile_id).filter(Boolean))] as string[];

  // HR must see the target employee's number/email in its review queue, but
  // must not receive the Admin/COO employee-picker list. Fetch only employees
  // referenced by requests already visible to this actor.
  const { data: requestEmployeeRows, error: requestEmployeesError } = profileIds.length
    ? await adminClient
        .from("employees")
        .select("id, profile_id, employee_number, first_name, last_name, email, status, employment_status")
        .in("profile_id", profileIds)
    : { data: [], error: null };

  if (requestEmployeesError) {
    console.error("Employee MFA recovery target display lookup failed:", requestEmployeesError.message);
    return json({ success: false, message: "Employee recovery details could not be loaded." }, 500);
  }

  const { data: profiles, error: profilesError } = profileIds.length
    ? await adminClient.from("profiles").select("id, full_name").in("id", profileIds)
    : { data: [], error: null };

  if (profilesError) {
    console.error("Employee MFA recovery profile display lookup failed:", profilesError.message);
    return json({ success: false, message: "Employee recovery names could not be loaded." }, 500);
  }

  const employeeByProfileId = new Map(
    [...employeeRows, ...(requestEmployeeRows ?? [])].map((row: any) => [row.profile_id, row]),
  );
  const profileById = new Map((profiles ?? []).map((profile: any) => [profile.id, profile]));

  const requests = (requestsResult.data ?? []).map((row: any) => {
    const employee: any = employeeByProfileId.get(row.employee_profile_id);
    const profile: any = profileById.get(row.employee_profile_id);
    return {
      ...row,
      employee_name: employee
        ? [employee.first_name, employee.last_name].filter(Boolean).join(" ").trim() || profile?.full_name || "MKH employee"
        : profile?.full_name || "MKH employee",
      employee_number: employee?.employee_number ?? null,
      employee_email: employee?.email ?? null,
    };
  });

  return json({
    success: true,
    requests,
    employees: employeeRows
      .filter((employee: any) => employee.profile_id !== reviewer.actorId)
      .map((employee: any) => ({
        id: employee.id,
        employee_number: employee.employee_number,
        name: [employee.first_name, employee.last_name].filter(Boolean).join(" ").trim() || "MKH employee",
        email: employee.email,
      })),
    actor: { role: reviewer.role },
  });
}

export async function POST(request: Request) {
  const reviewer = await getReviewer();
  if ("response" in reviewer) return reviewer.response;

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ success: false, message: "Request body must be valid JSON." }, 400);
  }

  const action = String(body?.action ?? "").trim().toLowerCase();

  if (action === "request") {
    if (!REQUESTER_ROLES.has(reviewer.role)) {
      return json({ success: false, message: "Only Admin or COO staff may submit authenticator recovery requests from the Admin dashboard." }, 403);
    }

    const employeeId = typeof body?.employeeId === "string" ? body.employeeId : "";
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";

    if (!UUID_PATTERN.test(employeeId) || reason.length < 10 || reason.length > 1000) {
      return json({ success: false, message: "Select an employee and provide a reason of 10 to 1,000 characters." }, 400);
    }

    const { data: employee, error: employeeError } = await adminClient
      .from("employees")
      .select("id, profile_id, first_name, last_name, employee_number, status, employment_status")
      .eq("id", employeeId)
      .maybeSingle();

    if (employeeError || !employee || !employee.profile_id) {
      return json({ success: false, message: "The selected employee record could not be verified." }, 404);
    }

    if (
      String(employee.status ?? "").trim().toLowerCase() !== "active" ||
      String(employee.employment_status ?? "").trim().toLowerCase() !== "active"
    ) {
      return json({ success: false, message: "Only active employees can enter the authenticator recovery process." }, 409);
    }

    if (employee.profile_id === reviewer.actorId) {
      return json({ success: false, message: "You cannot request recovery for your own employee account. Another authorised reviewer must initiate the request." }, 403);
    }

    const { data: profile, error: profileError } = await adminClient
      .from("profiles")
      .select("status")
      .eq("id", employee.profile_id)
      .maybeSingle();

    if (profileError || String(profile?.status ?? "").trim().toLowerCase() !== "active") {
      return json({ success: false, message: "The employee login profile is not active." }, 409);
    }

    const { data: recovery, error: insertError } = await adminClient
      .from("employee_mfa_recovery_requests")
      .insert({
        employee_id: employee.id,
        employee_profile_id: employee.profile_id,
        requested_by: reviewer.actorId,
        reason,
        status: "pending",
      })
      .select("id, employee_id, employee_profile_id, requested_by, reason, status, created_at")
      .single();

    if (insertError || !recovery) {
      const conflict = /duplicate|unique/i.test(insertError?.message ?? "");
      return json({
        success: false,
        message: conflict
          ? "An open authenticator recovery request already exists for this employee."
          : "The authenticator recovery request could not be created.",
      }, conflict ? 409 : 500);
    }

    const requestAuditSaved = await writeAudit(
      employee.id,
      reviewer.actorId,
      "mfa_recovery_requested",
      "A two-person employee authenticator recovery request was submitted. Request ID: " + recovery.id,
    );

    if (!requestAuditSaved) {
      await adminClient.from("employee_mfa_recovery_requests").update({
        status: "failed",
        last_error_code: "audit_write_failed",
        updated_at: new Date().toISOString(),
      }).eq("id", recovery.id);
      return json({ success: false, message: "The request was saved but its security audit event could not be recorded. Contact MKH Support before approving it." }, 503);
    }

    return json({ success: true, requestId: recovery.id, message: "Recovery request submitted. A different authorised HR approver must approve it." });
  }

  if (action === "reject" || action === "approve") {
    if (!APPROVER_ROLES.has(reviewer.role)) {
      return json({ success: false, message: "Only the authorised Head of HR / Office of HR may approve or reject authenticator recovery requests." }, 403);
    }

    const requestId = typeof body?.requestId === "string" ? body.requestId : "";
    if (!UUID_PATTERN.test(requestId)) {
      return json({ success: false, message: "A valid recovery request is required." }, 400);
    }

    const { data: existing, error: existingError } = await adminClient
      .from("employee_mfa_recovery_requests")
      .select("id, employee_id, employee_profile_id, requested_by, reason, status, deleted_factor_count, updated_at")
      .eq("id", requestId)
      .maybeSingle();

    if (existingError || !existing) {
      return json({ success: false, message: "Recovery request not found." }, 404);
    }

    if (existing.requested_by === reviewer.actorId || existing.employee_profile_id === reviewer.actorId) {
      return json({ success: false, message: "A recovery request must be reviewed by someone other than its requester and target employee." }, 403);
    }

    if (action === "reject") {
      if (existing.status !== "pending") {
        return json({ success: false, message: "Only pending recovery requests can be rejected." }, 409);
      }

      const rejection = await runAuditedTransition({
        persist: async () => {
          const { data, error } = await adminClient
            .from("employee_mfa_recovery_requests")
            .update({
              status: "rejected",
              reviewed_by: reviewer.actorId,
              reviewed_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("id", requestId)
            .eq("status", "pending")
            .select("id")
            .maybeSingle();
          return !error && Boolean(data);
        },
        writeAudit: () => writeAudit(
          existing.employee_id,
          reviewer.actorId,
          "mfa_recovery_rejected",
          "A two-person employee authenticator recovery request was rejected. Request ID: " + requestId,
        ),
        rollback: async () => {
          const { data, error } = await adminClient
            .from("employee_mfa_recovery_requests")
            .update({
              status: "pending",
              reviewed_by: null,
              reviewed_at: null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", requestId)
            .eq("status", "rejected")
            .eq("reviewed_by", reviewer.actorId)
            .select("id")
            .maybeSingle();
          return !error && Boolean(data);
        },
      });

      if (!rejection.ok) {
        if (rejection.reason === "persist_failed") {
          return json({ success: false, message: "The request was already handled by another reviewer. Refresh the queue." }, 409);
        }
        return json({
          success: false,
          message: rejection.rollbackSucceeded
            ? "The rejection audit could not be saved. The request was returned to pending and must not be treated as rejected."
            : "The rejection audit failed and the request could not be safely returned to pending. Do not treat it as rejected; contact MKH Support.",
        }, 503);
      }

      return json({ success: true, message: "Recovery request rejected and audited." });
    }

    const priorStatus = String(existing.status ?? "");
    const staleProcessing = priorStatus === "processing" &&
      new Date(existing.updated_at).getTime() <= Date.now() - PROCESSING_RETRY_AFTER_MS;

    if (!["pending", "failed"].includes(priorStatus) && !staleProcessing) {
      return json({ success: false, message: "This recovery request is not ready for approval or retry." }, 409);
    }

    let claimQuery = adminClient
      .from("employee_mfa_recovery_requests")
      .update({
        status: "processing",
        reviewed_by: reviewer.actorId,
        reviewed_at: new Date().toISOString(),
        approved_by: reviewer.actorId,
        approved_at: new Date().toISOString(),
        last_error_code: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", requestId)
      .eq("status", priorStatus);

    if (staleProcessing) {
      const staleBefore = new Date(Date.now() - PROCESSING_RETRY_AFTER_MS).toISOString();
      claimQuery = claimQuery.lte("updated_at", staleBefore);
    }

    const { data: claimed, error: claimError } = await claimQuery.select("id").maybeSingle();
    if (claimError || !claimed) {
      return json({ success: false, message: "Another reviewer is handling this request. Refresh and try again later." }, 409);
    }

    const approvalAuditSaved = await writeAudit(
      existing.employee_id,
      reviewer.actorId,
      "mfa_recovery_approved",
      "A separate authorised reviewer approved employee authenticator recovery. Request ID: " + requestId,
    );
    if (!approvalAuditSaved) {
      await adminClient.from("employee_mfa_recovery_requests").update({
        status: "failed",
        last_error_code: "audit_write_failed",
        updated_at: new Date().toISOString(),
      }).eq("id", requestId);
      return json({ success: false, message: "The approval audit event could not be written. No authenticator factor was removed." }, 503);
    }

    const adminMfa = (adminClient.auth.admin as any).mfa;
    if (!adminMfa || typeof adminMfa.listFactors !== "function" || typeof adminMfa.deleteFactor !== "function") {
      await adminClient.from("employee_mfa_recovery_requests").update({
        status: "failed",
        last_error_code: "admin_mfa_api_unavailable",
        updated_at: new Date().toISOString(),
      }).eq("id", requestId);
      return json({ success: false, message: "The Supabase Auth recovery API is unavailable in this deployment. No authenticator factor was removed." }, 503);
    }

    const { data: factorsData, error: listError } = await adminMfa.listFactors({
      userId: existing.employee_profile_id,
    });

    if (listError) {
      await adminClient.from("employee_mfa_recovery_requests").update({
        status: "failed",
        last_error_code: safeErrorCode(listError.code),
        updated_at: new Date().toISOString(),
      }).eq("id", requestId);
      return json({ success: false, message: "Supabase could not list this employee's authenticator factors. No factor was removed." }, 502);
    }

    const totpFactors = (factorsData?.factors ?? []).filter(
      (factor: any) => String(factor.factor_type ?? factor.type ?? "").toLowerCase() === "totp",
    );

    for (const factor of totpFactors) {
      const { error: deleteError } = await adminMfa.deleteFactor({
        userId: existing.employee_profile_id,
        id: factor.id,
      });

      if (deleteError) {
        await adminClient.from("employee_mfa_recovery_requests").update({
          status: "failed",
          deleted_factor_count: Number(existing.deleted_factor_count ?? 0) + totpFactors.indexOf(factor),
          last_error_code: safeErrorCode(deleteError.code),
          updated_at: new Date().toISOString(),
        }).eq("id", requestId);

        await writeAudit(
          existing.employee_id,
          reviewer.actorId,
          "mfa_recovery_failed",
          "Authenticator factor removal failed during two-person recovery. Request ID: " + requestId,
        );

        return json({ success: false, message: "Supabase could not remove every registered TOTP factor. The request is marked failed so another authorised reviewer can retry it." }, 502);
      }
    }

    const deletedFactorCount = Number(existing.deleted_factor_count ?? 0) + totpFactors.length;
    const completedAt = new Date().toISOString();

    const completion = await runAuditedTransition({
      persist: async () => {
        const { data, error } = await adminClient
          .from("employee_mfa_recovery_requests")
          .update({
            status: "completed",
            deleted_factor_count: deletedFactorCount,
            completed_at: completedAt,
            last_error_code: null,
            updated_at: completedAt,
          })
          .eq("id", requestId)
          .eq("status", "processing")
          .select("id")
          .maybeSingle();
        return !error && Boolean(data);
      },
      writeAudit: () => writeAudit(
        existing.employee_id,
        reviewer.actorId,
        "mfa_recovery_completed",
        "Two-person employee authenticator recovery completed. Total TOTP factors removed: " + deletedFactorCount + ". Request ID: " + requestId,
      ),
      rollback: async () => {
        const { data, error } = await adminClient
          .from("employee_mfa_recovery_requests")
          .update({
            status: "failed",
            completed_at: null,
            deleted_factor_count: deletedFactorCount,
            last_error_code: "completion_audit_failed",
            updated_at: new Date().toISOString(),
          })
          .eq("id", requestId)
          .eq("status", "completed")
          .select("id")
          .maybeSingle();
        return !error && Boolean(data);
      },
    });

    if (!completion.ok) {
      if (completion.reason === "persist_failed") {
        const { error: failureStateError } = await adminClient
          .from("employee_mfa_recovery_requests")
          .update({
            status: "failed",
            deleted_factor_count: deletedFactorCount,
            last_error_code: "completion_status_write_failed",
            updated_at: new Date().toISOString(),
          })
          .eq("id", requestId)
          .eq("status", "processing");
        if (failureStateError) {
          console.error("MFA recovery status could not be set to failed after completion-state write failure:", failureStateError.message);
        }
        return json({ success: false, message: "Authenticator factors were removed, but the recovery completion status could not be confirmed. The request was not reported as successful; contact MKH Support before the employee signs in." }, 500);
      }

      return json({
        success: false,
        message: completion.rollbackSucceeded
          ? "Authenticator factors were removed, but the completion audit could not be saved. The recovery request was returned to failed so an authorised reviewer can retry it."
          : "Authenticator factors were removed, but the completion audit failed and the recovery status could not be safely rolled back. Do not treat this as a successful recovery; contact MKH Support.",
      }, 503);
    }

    return json({
      success: true,
      message: deletedFactorCount
        ? "Authenticator recovery completed and audited. The employee's existing TOTP factors were removed; they must sign in again and register a new authenticator."
        : "Authenticator recovery completed and audited. No TOTP factors remained on the employee account.",
      deletedFactorCount,
    });
  }

  return json({ success: false, message: "Unsupported employee recovery action." }, 400);
}
