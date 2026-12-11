import { requireEmployeeRole } from "@/lib/server/employee-security";
import { NextResponse } from "next/server";

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });

export type SupportAccess = {
  user: { id: string; email?: string };
  role: string;
  fullName: string;
};

export async function getSupportAccess(): Promise<
  { access: SupportAccess; response?: never } | { access?: never; response: NextResponse }
> {
  const result = await requireEmployeeRole(["SUPPORT", "ADMIN", "COO"]);
  if ("response" in result && result.response) return { response: result.response };

  const { data: profile, error: profileError } = await result.supabase
    .from("profiles")
    .select("id,full_name,email,status")
    .eq("id", result.user.id)
    .maybeSingle();

  if (profileError || !profile || String(profile.status ?? "").toLowerCase() !== "active") {
    return { response: json({ success: false, message: "An active MKH employee account is required." }, 403) };
  }

  return {
    access: {
      user: { id: result.user.id, email: result.user.email ?? undefined },
      role: result.role,
      fullName: String(profile.full_name ?? result.user.email ?? "MKH Support"),
    },
  };
}

export function supportJson(body: unknown, status = 200) {
  return json(body, status);
}
