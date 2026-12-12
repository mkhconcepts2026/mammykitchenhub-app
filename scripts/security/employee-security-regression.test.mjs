import assert from "node:assert/strict";
import test from "node:test";

import { toTotpQrImageSrc } from "../../lib/security/totpQr.ts";
import { runAuditedTransition } from "../../lib/security/auditedTransition.ts";
import { validateEmployee } from "../../lib/employees/validation.ts";
import { isAal2Assurance } from "../../lib/security/aal2.ts";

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
