import { createClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import { requireStaffAal2 } from "@/lib/server/requireStaffAal2";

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
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return { response: json({ success: false, message: "Please sign in to access Customer Support." }, 401) };
  }

  const aal2Response = await requireStaffAal2(supabase);
  if (aal2Response) return { response: aal2Response };

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id,full_name,email,status")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile || String(profile.status ?? "").toLowerCase() !== "active") {
    return { response: json({ success: false, message: "An active MKH employee account is required." }, 403) };
  }

  const { data: role, error: roleError } = await supabase.rpc("current_effective_app_role");
  const effectiveRole = String(role ?? "").trim().toUpperCase();
  if (roleError || !["SUPPORT", "ADMIN", "COO"].includes(effectiveRole)) {
    return { response: json({ success: false, message: "Customer Support dashboard access is not assigned to this account." }, 403) };
  }

  return {
    access: {
      user: { id: user.id, email: user.email ?? undefined },
      role: effectiveRole,
      fullName: String(profile.full_name ?? user.email ?? "MKH Support"),
    },
  };
}

export function supportJson(body: unknown, status = 200) {
  return json(body, status);
}
