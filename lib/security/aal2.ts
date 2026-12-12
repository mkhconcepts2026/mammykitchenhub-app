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
