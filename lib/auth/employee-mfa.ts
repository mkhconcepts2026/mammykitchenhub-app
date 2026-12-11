import type { SupabaseClient } from "@supabase/supabase-js";

const EMPLOYEE_ROLES = new Set([
  "ADMIN",
  "COO",
  "EXECUTIVE",
  "OPERATIONS",
  "DIVISION",
  "HR",
  "FINANCE",
  "TERRITORY",
  "ZONAL_MANAGER",
  "VENDOR_HUB_AGENT",
  "SUPPORT",
  "GROWTH",
  "RELATIONSHIP_MANAGER",
]);

const EMPLOYEE_DASHBOARD_ROUTES: Record<string, string> = {
  ADMIN: "/admin-dashboard",
  COO: "/admin-dashboard",
  EXECUTIVE: "/admin-dashboard",
  OPERATIONS: "/admin-dashboard",
  DIVISION: "/admin-dashboard",
  HR: "/hr",
  FINANCE: "/finance",
  TERRITORY: "/territory-relationship-manager",
  ZONAL_MANAGER: "/zonal-manager-dashboard",
  SUPPORT: "/support",
  GROWTH: "/marketing-growth",
  RELATIONSHIP_MANAGER: "/manager",
};

// Some staff roles currently have no dashboard route in the repository.
// They still pass through MFA before reaching the access-denied page; this
// prevents the role-route gap from becoming an MFA bypass.
export function isMkhEmployeeRole(role: string) {
  return EMPLOYEE_ROLES.has(String(role ?? "").trim().toUpperCase());
}

export function getEmployeeDashboardRoute(role: string) {
  return EMPLOYEE_DASHBOARD_ROUTES[String(role ?? "").trim().toUpperCase()]
    ?? "/portal/access-denied";
}

export async function getEmployeeMfaRedirect(
  supabase: SupabaseClient,
  destination: string,
): Promise<string | null> {
  const safeDestination = destination.startsWith("/") && !destination.startsWith("//")
    ? destination
    : "/portal/access-denied";
  const next = encodeURIComponent(safeDestination);

  const { data: listedFactors, error: factorsError } =
    await supabase.auth.mfa.listFactors();
  if (factorsError || !listedFactors) {
    throw new Error("Authenticator factors could not be loaded.");
  }

  const verifiedTotpCount = (listedFactors.totp ?? []).filter(
    (factor) => factor.status === "verified",
  ).length;

  if (verifiedTotpCount === 0) {
    return `/employee/mfa/setup?next=${next}`;
  }

  const { data: assurance, error: assuranceError } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assuranceError || !assurance) {
    throw new Error("Authenticator assurance could not be checked.");
  }

  if (assurance.currentLevel !== "aal2" || assurance.nextLevel !== "aal2") {
    return `/employee/mfa/challenge?next=${next}`;
  }

  if (verifiedTotpCount < 2) {
    return `/employee/mfa/manage?next=${next}`;
  }

  return null;
}
