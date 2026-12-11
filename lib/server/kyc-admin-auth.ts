import { requireEmployeeRole } from "@/lib/server/employee-security";

/** Server-side authorisation for Admin KYC endpoints. */
export async function authorizeKycAdmin() {
  const result = await requireEmployeeRole(["ADMIN", "COO"]);
  if ("response" in result && result.response) return { response: result.response } as const;
  return { user: result.user, role: result.role } as const;
}
