export type AuthenticatorAssurance = {
  currentLevel?: string | null;
  nextLevel?: string | null;
} | null | undefined;

/**
 * True only after Supabase confirms that the active session is at AAL2
 * and that no further assurance upgrade is pending.
 */
export function isAal2Assurance(
  assurance: AuthenticatorAssurance,
): boolean {
  return assurance?.currentLevel === "aal2" && assurance?.nextLevel === "aal2";
}

export type StaffAal2Decision = "allow" | "require_mfa" | "unavailable";

/**
 * Framework-independent AAL2 decision used by server guards and regression tests.
 * Any failed or incomplete assurance lookup fails closed.
 */
export function evaluateStaffAal2(
  assurance: AuthenticatorAssurance,
  lookupFailed = false,
): StaffAal2Decision {
  if (lookupFailed || !assurance) return "unavailable";
  return isAal2Assurance(assurance) ? "allow" : "require_mfa";
}
