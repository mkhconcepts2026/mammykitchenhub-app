import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isMkhControlledTestSupabaseProject } from "@/lib/vendor-payouts/server";
import { paystackRequest } from "@/lib/rider-payouts/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });

export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return json({ success: false, message: "Please sign in to load the bank list." }, 401);
  const { data: profile, error: profileError } = await supabase.from("profiles").select("id,role,vendor_id").eq("id", user.id).maybeSingle();
  const role = String(profile?.role ?? "").trim().toLowerCase();
  if (profileError || !profile || profile.vendor_id || !["customer", "rider_applicant"].includes(role)) return json({ success: false, message: "This account is not eligible for Rider Onboarding bank verification." }, 403);
  if (!isMkhControlledTestSupabaseProject()) return json({ success: false, message: "Rider bank testing is restricted to the controlled MKH QA project." }, 503);
  try {
    const payload = await paystackRequest<any>("/bank?currency=NGN&perPage=300");
    const unique = new Map<string, { code: string; name: string }>();
    if (Array.isArray(payload.data)) {
      for (const item of payload.data) {
        const code = String(item?.code ?? "").trim();
        const name = String(item?.name ?? "").trim();
        if (!code || !name || item?.active === false || unique.has(code)) continue;
        unique.set(code, { code, name });
      }
    }
    return json({ success: true, banks: [...unique.values()].sort((a, b) => a.name.localeCompare(b.name)), environment: "test" });
  } catch (error) {
    console.error("Rider onboarding TEST bank directory failed:", error instanceof Error ? error.message : "unknown error");
    return json({ success: false, message: "Paystack TEST bank list is temporarily unavailable." }, 502);
  }
}
