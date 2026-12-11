import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const json = (body: unknown, status: number) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, private" },
  });

export async function requireEmployeeRole(allowedRoles: readonly string[]) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return { response: json({ success: false, message: "Please sign in again." }, 401) } as const;
  }

  const { data: resolvedRole, error: roleError } =
    await supabase.rpc("current_effective_app_role");
  const role = String(resolvedRole ?? "").trim().toUpperCase();

  if (roleError || !allowedRoles.includes(role)) {
    return { response: json({ success: false, message: "You do not have permission to use this employee service." }, 403) } as const;
  }

  const [{ data: assurance, error: assuranceError }, { data: factors, error: factorsError }] =
    await Promise.all([
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      supabase.auth.mfa.listFactors(),
    ]);

  if (assuranceError || factorsError || !assurance || !factors) {
    return { response: json({ success: false, message: "Employee MFA could not be verified. Please sign in again." }, 503) } as const;
  }

  const verifiedFactorCount = (factors.totp ?? []).filter(
    (factor) => factor.status === "verified",
  ).length;

  if (assurance.currentLevel !== "aal2" || assurance.nextLevel !== "aal2" || verifiedFactorCount < 2) {
    return { response: json({ success: false, code: "MFA_REQUIRED", message: "Complete both employee authenticator registrations and verify your login before continuing." }, 428) } as const;
  }

  return { user, role, supabase } as const;
}
