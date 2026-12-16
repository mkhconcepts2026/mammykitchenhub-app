import assert from "node:assert/strict";
import test from "node:test";

import { toTotpQrImageSrc } from "../../lib/security/totpQr.ts";
import { runAuditedTransition } from "../../lib/security/auditedTransition.ts";
import { validateEmployee } from "../../lib/employees/validation.ts";
import { evaluateStaffAal2, isAal2Assurance } from "../../lib/security/aal2.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";

test("TOTP QR helper converts raw SVG to an image data URL", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>';
  const src = toTotpQrImageSrc(svg);
  assert.ok(src.startsWith("data:image/svg+xml;charset=utf-8,"));
  assert.equal(decodeURIComponent(src.split(",", 2)[1]), svg);
});

test("TOTP QR helper does not double-wrap an existing data URL", () => {
  const existing = "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3C%2Fsvg%3E";
  assert.equal(toTotpQrImageSrc(existing), existing);
});

test("TOTP QR helper accepts URI-encoded SVG and rejects invalid input", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
  assert.equal(decodeURIComponent(toTotpQrImageSrc(encodeURIComponent(svg)).split(",", 2)[1]), svg);
  assert.equal(toTotpQrImageSrc("otpauth://totp/MKH:test?secret=abc"), "");
  assert.equal(toTotpQrImageSrc(""), "");
});

const validEmployee = {
  firstName: "QA",
  lastName: "Employee",
  phone: "+2348000000000",
  gender: "Female",
  nationality: "Nigerian",
  address: "Lagos",
  departmentId: "department-id",
  roleId: "role-id",
  stateId: "state-id",
  lgaId: "lga-id",
};

test("employee provisioning rejects a missing LGA before account creation", () => {
  assert.throws(
    () => validateEmployee({ ...validEmployee, lgaId: "" }),
    /Local Government Area \(LGA\) is required for every employee/,
  );
});

test("employee provisioning accepts a record with its required LGA", () => {
  assert.equal(validateEmployee(validEmployee), true);
});

test("an MFA recovery audit failure rolls a rejected transition back", async () => {
  const calls = [];
  const result = await runAuditedTransition({
    persist: async () => { calls.push("persist"); return true; },
    writeAudit: async () => { calls.push("audit"); return false; },
    rollback: async () => { calls.push("rollback"); return true; },
  });

  assert.deepEqual(calls, ["persist", "audit", "rollback"]);
  assert.deepEqual(result, { ok: false, reason: "audit_failed", rollbackSucceeded: true });
});

test("an MFA recovery audit failure never reports success when rollback also fails", async () => {
  const result = await runAuditedTransition({
    persist: async () => true,
    writeAudit: async () => false,
    rollback: async () => false,
  });

  assert.deepEqual(result, { ok: false, reason: "audit_failed", rollbackSucceeded: false });
  assert.notEqual(result.ok, true);
});

test("an unsuccessful state write does not attempt audit or rollback", async () => {
  const calls = [];
  const result = await runAuditedTransition({
    persist: async () => { calls.push("persist"); return false; },
    writeAudit: async () => { calls.push("audit"); return true; },
    rollback: async () => { calls.push("rollback"); return true; },
  });

  assert.deepEqual(calls, ["persist"]);
  assert.deepEqual(result, { ok: false, reason: "persist_failed" });
});

test("AAL2 assurance is accepted only when current and next levels are both aal2", () => {
  assert.equal(isAal2Assurance({ currentLevel: "aal2", nextLevel: "aal2" }), true);
  assert.equal(isAal2Assurance({ currentLevel: "aal1", nextLevel: "aal2" }), false);
  assert.equal(isAal2Assurance({ currentLevel: "aal2", nextLevel: "aal1" }), false);
  assert.equal(isAal2Assurance(null), false);
  assert.equal(isAal2Assurance(undefined), false);
});


test("staff AAL2 decision allows only current and next assurance levels both at aal2", () => {
  assert.equal(evaluateStaffAal2({ currentLevel: "aal2", nextLevel: "aal2" }), "allow");
  assert.equal(evaluateStaffAal2({ currentLevel: "aal1", nextLevel: "aal2" }), "require_mfa");
  assert.equal(evaluateStaffAal2({ currentLevel: "aal2", nextLevel: "aal1" }), "require_mfa");
  assert.equal(evaluateStaffAal2({ currentLevel: "aal1", nextLevel: "aal1" }), "require_mfa");
});

test("staff AAL2 decision fails closed when assurance is absent or the lookup fails", () => {
  assert.equal(evaluateStaffAal2(null), "unavailable");
  assert.equal(evaluateStaffAal2(undefined), "unavailable");
  assert.equal(evaluateStaffAal2({ currentLevel: "aal2", nextLevel: "aal2" }, true), "unavailable");
});

test("server AAL2 guard maps failed assurance to no-store HTTP 503 and incomplete assurance to HTTP 428", () => {
  const guard = readFileSync(join(process.cwd(), "lib/server/requireStaffAal2.ts"), "utf8");
  assert.match(guard, /decision === "unavailable"/);
  assert.match(guard, /status: 503/);
  assert.match(guard, /decision === "require_mfa"/);
  assert.match(guard, /status: 428/);
  assert.match(guard, /Cache-Control/);
  assert.match(guard, /getAuthenticatorAssuranceLevel/);
});

test("all 27 staff service-role API routes are protected directly or by a guarded shared access helper", () => {
  const read = (relativePath) => readFileSync(join(process.cwd(), relativePath), "utf8");
  const directlyGuarded = [
    "app/api/admin/delivery-allocation/route.ts",
    "app/api/admin/employees/create/route.ts",
    "app/api/admin/employees/reset-password/route.ts",
    "app/api/admin/operational-assignments/route.ts",
    "app/api/admin/rider-applications/route.ts",
    "app/api/admin/rider-applications/decision/route.ts",
    "app/api/admin/vendor-applications/approve/route.ts",
    "app/api/admin/vendor-applications/assign-zone/route.ts",
    "app/api/admin/vendor-applications/reject/route.ts",
    "app/api/admin/vendor-commission/route.ts",
    "app/api/admin/vendors/assign-zone/route.ts",
    "app/api/hr/employees/delete/route.ts",
  ];
  for (const path of directlyGuarded) {
    assert.match(read(path), /requireStaffAal2/, path + " must assert AAL2 before privileged access");
  }

  const guardedHelpers = [
    ["lib/support/access.ts", /requireStaffAal2/],
    ["lib/marketing/access.ts", /requireStaffAal2/],
    ["lib/server/kyc-admin-auth.ts", /requireStaffAal2/],
    ["lib/server/operationalEmployeeContext.ts", /requireStaffAal2/],
  ];
  for (const [path, pattern] of guardedHelpers) {
    assert.match(read(path), pattern, path + " must enforce AAL2");
  }

  const sharedRoutes = [
    ["app/api/support/tickets/route.ts", /getSupportAccess/],
    ["app/api/support/tickets/[ticketId]/route.ts", /getSupportAccess/],
    ["app/api/support/tickets/[ticketId]/messages/route.ts", /getSupportAccess/],
    ["app/api/marketing-growth/campaigns/route.ts", /getMarketingAccess/],
    ["app/api/marketing-growth/campaigns/[campaignId]/route.ts", /getMarketingAccess/],
    ["app/api/marketing-growth/campaigns/[campaignId]/metrics/route.ts", /getMarketingAccess/],
    ["app/api/marketing-growth/overview/route.ts", /getMarketingAccess/],
    ["app/api/marketing-growth/social-accounts/route.ts", /getMarketingAccess/],
    ["app/api/marketing-growth/social-accounts/[accountId]/route.ts", /getMarketingAccess/],
    ["app/api/admin/vendor-kyc/decision/route.ts", /authorizeKycAdmin/],
    ["app/api/admin/vendor-kyc/documents/route.ts", /authorizeKycAdmin/],
    ["app/api/admin/vendor-kyc/queue/route.ts", /authorizeKycAdmin/],
    ["app/api/zm/dashboard/route.ts", /requireOperationalEmployee/],
    ["app/api/vha/dashboard/route.ts", /requireOperationalEmployee/],
    ["app/api/employee-security/mfa-recovery/route.ts", /getAuthenticatorAssuranceLevel/],
  ];
  for (const [path, pattern] of sharedRoutes) {
    assert.match(read(path), pattern, path + " must use its AAL2-guarded staff access boundary");
  }
  assert.equal(directlyGuarded.length + sharedRoutes.length, 27);
});

test("employee MFA recovery is separated: Admin/COO request from Admin dashboard; HR alone approves", () => {
  const read = (relativePath) => readFileSync(join(process.cwd(), relativePath), "utf8");
  const api = read("app/api/employee-security/mfa-recovery/route.ts");
  const recoveryPage = read("app/employee/mfa/recovery/page.tsx");
  const adminDashboard = read("app/admin-dashboard/page.tsx");
  const hrDashboard = read("app/hr/page.tsx");

  assert.match(api, /const REQUESTER_ROLES = new Set\(\["ADMIN", "COO"\]\)/);
  assert.match(api, /const APPROVER_ROLES = new Set\(\["HR"\]\)/);
  assert.match(api, /if \(!REQUESTER_ROLES\.has\(reviewer\.role\)\)/);
  assert.match(api, /if \(!APPROVER_ROLES\.has\(reviewer\.role\)\)/);
  assert.match(api, /eq\("requested_by", reviewer\.actorId\)/);

  assert.match(recoveryPage, /REQUESTER_ROLES\.has\(role\)/);
  assert.match(recoveryPage, /APPROVER_ROLES\.has\(role\)/);
  assert.match(adminDashboard, /router\.push\("\/employee\/mfa\/recovery"\)/);
  assert.match(hrDashboard, /Authenticator Recovery Approvals/);

  // Bind the API's authorization decision to the exact auth user ID, and fail
  // closed if the JWT RPC and server-side employee record disagree.
  assert.match(api, /resolveEffectiveRoleForActor\(user\.id\)/);
  assert.match(api, /rpcRole !== actorRole\.role/);
  assert.match(api, /from\("employee_access_assignments"\)/);
  assert.match(api, /if \(!REQUESTER_ROLES\.has\(reviewer\.role\)\)/);
  const postHandler = api.indexOf("export async function POST");
  const requesterGuard = api.indexOf("if (!REQUESTER_ROLES.has(reviewer.role))", postHandler);
  const recoveryInsert = api.indexOf('.from("employee_mfa_recovery_requests")\n      .insert(', requesterGuard);
  assert.ok(requesterGuard > postHandler && recoveryInsert > requesterGuard,
    "the Admin/COO-only requester guard must run before the service-role insert");

  // HR receives display details only for employees referenced by its visible
  // recovery requests, not the Admin/COO employee selector.
  assert.match(api, /requestEmployeeRows/);
  assert.match(api, /\.in\("profile_id", profileIds\)/);
  assert.match(api, /\[\.\.\.employeeRows, \.\.\.\(requestEmployeeRows \?\? \[\]\)\]/);
  assert.match(recoveryPage, /item\.status === "quarantined"/);
  assert.match(recoveryPage, /This is not an HR rejection or approval/);
  assert.match(recoveryPage, /No authenticator factors were removed/);
});
