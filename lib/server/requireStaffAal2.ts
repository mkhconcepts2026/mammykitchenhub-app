import { NextResponse } from "next/server";
import { evaluateStaffAal2 } from "@/lib/security/aal2";

type StaffAal2Client = {
  auth: {
    mfa: {
      getAuthenticatorAssuranceLevel: () => Promise<{
        data: {
          currentLevel?: string | null;
          nextLevel?: string | null;
        } | null;
        error: unknown | null;
      }>;
    };
  };
};

/**
 * Enforces Supabase Auth AAL2 at the server handler boundary before a
 * staff route uses the service-role client. Call only after validating the
 * signed-in user; the caller must still enforce its route-specific effective
 * role and permissions. Never rely on Next.js proxy or RLS alone for
 * service-role operations because the service role bypasses RLS.
 *
 * Returns null only for a confirmed AAL2 session. On any verification error,
 * fail closed and do not perform a privileged operation.
 */
export async function requireStaffAal2(
  supabase: StaffAal2Client,
): Promise<NextResponse | null> {
  let assurance: {
    currentLevel?: string | null;
    nextLevel?: string | null;
  } | null = null;
  let assuranceError: unknown | null = null;

  try {
    const result = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    assurance = result.data;
    assuranceError = result.error;
  } catch {
    return NextResponse.json(
      {
        success: false,
        code: "MFA_CHECK_UNAVAILABLE",
        message: "MKH could not verify your employee security level. Please sign in again.",
      },
      { status: 503, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  const decision = evaluateStaffAal2(assurance, Boolean(assuranceError));

  if (decision === "unavailable") {
    return NextResponse.json(
      {
        success: false,
        code: "MFA_CHECK_UNAVAILABLE",
        message: "MKH could not verify your employee security level. Please sign in again.",
      },
      { status: 503, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  if (decision === "require_mfa") {
    return NextResponse.json(
      {
        success: false,
        code: "AAL2_REQUIRED",
        message: "Verify your MKH authenticator before using this employee service.",
      },
      { status: 428, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  return null;
}
