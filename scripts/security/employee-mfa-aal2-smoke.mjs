import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const email = process.env.MKH_QA_EMPLOYEE_EMAIL;
const password = process.env.MKH_QA_EMPLOYEE_PASSWORD;
const totpCode = process.env.MKH_QA_EMPLOYEE_TOTP;

const missing = [
  ["NEXT_PUBLIC_SUPABASE_URL", supabaseUrl],
  ["NEXT_PUBLIC_SUPABASE_ANON_KEY", anonKey],
  ["MKH_QA_EMPLOYEE_EMAIL", email],
  ["MKH_QA_EMPLOYEE_PASSWORD", password],
  ["MKH_QA_EMPLOYEE_TOTP", totpCode],
].filter(([, value]) => !value).map(([name]) => name);

if (missing.length) {
  console.error("Missing required environment variables:", missing.join(", "));
  process.exit(1);
}

if (!/^\d{6}$/.test(totpCode)) {
  console.error("MKH_QA_EMPLOYEE_TOTP must be the current six-digit authenticator code.");
  process.exit(1);
}

const client = createClient(supabaseUrl, anonKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
});

const failures = [];
const results = [];

function record(name, passed, detail) {
  results.push({ name, passed, detail });
  if (!passed) failures.push(name);
}

async function queryNoRowsAtAal1(name, query) {
  const { data, error } = await query;
  const passed = Boolean(error) || !Array.isArray(data) || data.length === 0;
  record(name, passed, passed ? "No protected rows were returned at AAL1." : "Protected rows were returned at AAL1.");
}

async function expectDirectTableDenial(name, query) {
  const { error } = await query;
  record(name, Boolean(error), error ? "Direct table access is denied." : "Direct table access unexpectedly succeeded.");
}

async function main() {
  const { data: signedIn, error: signInError } = await client.auth.signInWithPassword({
    email,
    password,
  });

  if (signInError || !signedIn.user) {
    throw new Error("Employee password sign-in failed. Check the QA account and credentials.");
  }

  const userId = signedIn.user.id;
  const { data: roleData, error: roleError } = await client.rpc("current_effective_app_role");
  if (roleError) throw new Error("Could not resolve the QA employee's effective role.");
  const role = String(roleData ?? "").trim().toUpperCase();

  const { data: initialAssurance, error: initialAssuranceError } =
    await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (initialAssuranceError || !initialAssurance) throw new Error("Could not read the initial MFA assurance level.");

  record(
    "Password sign-in begins below AAL2",
    initialAssurance.currentLevel !== "aal2",
    "Initial assurance: " + initialAssurance.currentLevel,
  );

  const aal1StaffRpc = role === "HR"
    ? await client.rpc("hr_list_pending_employee_approvals")
    : ["ADMIN", "COO"].includes(role)
      ? await client.rpc("admin_list_employees_for_role_change")
      : null;

  if (!aal1StaffRpc) {
    throw new Error("Run this smoke test with an authorised HR, Admin or COO QA employee account.");
  }

  record(
    "Authorised staff RPC denied at AAL1",
    Boolean(aal1StaffRpc.error),
    aal1StaffRpc.error ? "Database rejected the role-appropriate staff RPC before TOTP verification." : "Staff RPC unexpectedly succeeded at AAL1.",
  );

  const { error: helperDirectError } = await client.rpc("mkh_assert_employee_aal2", {
    p_allowed_roles: ["HR", "ADMIN", "COO"],
  });
  record(
    "Internal AAL2 helper is not directly callable",
    Boolean(helperDirectError),
    helperDirectError ? "Internal helper execution is denied to authenticated users." : "Internal helper was directly callable.",
  );

  await queryNoRowsAtAal1(
    "Employee register hidden at AAL1",
    client.from("employees").select("id").limit(5),
  );
  await queryNoRowsAtAal1(
    "Employee role catalogue hidden at AAL1",
    client.from("employee_roles").select("id").limit(5),
  );
  await queryNoRowsAtAal1(
    "Department catalogue hidden at AAL1",
    client.from("departments").select("id").limit(5),
  );
  await queryNoRowsAtAal1(
    "Staff GPS rows hidden at AAL1",
    client.from("rider_locations").select("id,rider_id").limit(5),
  );

  await expectDirectTableDenial(
    "Employee approval table is not directly readable",
    client.from("employee_approvals").select("id").limit(1),
  );
  await expectDirectTableDenial(
    "Employee audit table is not directly readable",
    client.from("employee_audit_logs").select("id").limit(1),
  );
  await expectDirectTableDenial(
    "Employee assignment table is not directly readable",
    client.from("employee_access_assignments").select("id").limit(1),
  );

  const { data: factorData, error: factorError } = await client.auth.mfa.listFactors();
  if (factorError) throw new Error("Could not list the QA employee's authenticator factors.");
  const factor = (factorData.totp ?? []).find((item) => item.status === "verified");
  if (!factor) throw new Error("The QA employee must have one verified TOTP factor before running this test.");

  const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({
    factorId: factor.id,
  });
  if (challengeError || !challenge?.id) throw new Error("Could not create the employee TOTP challenge.");

  const { error: verifyError } = await client.auth.mfa.verify({
    factorId: factor.id,
    challengeId: challenge.id,
    code: totpCode,
  });
  if (verifyError) throw new Error("The supplied TOTP code was not accepted.");

  const { data: verifiedAssurance, error: verifiedAssuranceError } =
    await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (verifiedAssuranceError || verifiedAssurance?.currentLevel !== "aal2" || verifiedAssurance?.nextLevel !== "aal2") {
    throw new Error("The TOTP challenge did not upgrade the employee session to AAL2.");
  }
  record("TOTP challenge upgrades session to AAL2", true, "Current and next assurance levels are AAL2.");

  const privilegedEmployeeRole = ["HR", "ADMIN", "COO"].includes(role);
  const [{ data: employees, error: employeesError }, { data: roleRows, error: roleRowsError }, { data: departments, error: departmentsError }] = await Promise.all([
    client.from("employees").select("id").limit(5),
    client.from("employee_roles").select("id").limit(5),
    client.from("departments").select("id").limit(5),
  ]);

  if (employeesError || roleRowsError || departmentsError) {
    throw new Error("The AAL2 employee catalog queries failed unexpectedly.");
  }

  if (privilegedEmployeeRole) {
    record("HR/Admin/COO can read employee register at AAL2", (employees ?? []).length > 0, "Rows returned: " + (employees ?? []).length);
    record("HR/Admin/COO can read role catalogue at AAL2", (roleRows ?? []).length > 0, "Rows returned: " + (roleRows ?? []).length);
    record("HR/Admin/COO can read departments at AAL2", (departments ?? []).length > 0, "Rows returned: " + (departments ?? []).length);
  } else {
    record("Non-HR/Admin/COO cannot browse employee register", (employees ?? []).length === 0, "Rows returned: " + (employees ?? []).length);
    record("Non-HR/Admin/COO cannot browse role catalogue", (roleRows ?? []).length === 0, "Rows returned: " + (roleRows ?? []).length);
    record("Non-HR/Admin/COO cannot browse departments", (departments ?? []).length === 0, "Rows returned: " + (departments ?? []).length);
  }

  if (role === "HR") {
    const { error: hrRpcError } = await client.rpc("hr_list_pending_employee_approvals");
    record("HR approval RPC is callable at AAL2", !hrRpcError, hrRpcError?.message ?? "RPC returned successfully.");
  } else {
    const { error: adminRpcError } = await client.rpc("admin_list_employees_for_role_change");
    record("Admin employee role-change RPC is callable at AAL2", !adminRpcError, adminRpcError?.message ?? "RPC returned successfully.");
  }

  const inScopeRiderId = process.env.MKH_QA_IN_SCOPE_RIDER_ID;
  const outOfScopeRiderId = process.env.MKH_QA_OUT_OF_SCOPE_RIDER_ID;
  if (inScopeRiderId) {
    const { data, error } = await client.rpc("mkh_can_view_rider_location", {
      p_rider_id: inScopeRiderId,
    });
    record("Assigned rider location scope", !error && data === true, error?.message ?? "Allowed: " + String(data));
  }
  if (outOfScopeRiderId) {
    const { data, error } = await client.rpc("mkh_can_view_rider_location", {
      p_rider_id: outOfScopeRiderId,
    });
    record("Unassigned rider location scope", !error && data === false, error?.message ?? "Allowed: " + String(data));
  }

  await client.auth.signOut();

  console.log("\nMKH employee MFA QA results");
  console.log("Effective role:", role);
  console.table(results);
  console.log("Tests:", results.length, "Passed:", results.length - failures.length, "Failed:", failures.length);

  if (failures.length) process.exitCode = 1;
}

main().catch(async (error) => {
  console.error("MKH employee MFA QA failed:", error instanceof Error ? error.message : "Unexpected error.");
  await client.auth.signOut();
  process.exitCode = 1;
});
