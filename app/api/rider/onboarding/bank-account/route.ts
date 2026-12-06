import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { isMkhControlledTestSupabaseProject } from "@/lib/vendor-payouts/server";
import { encryptRiderAccountNumber, paystackRequest } from "@/lib/rider-payouts/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return json({ success: false, message: "Please sign in to continue Rider Onboarding." }, 401);
  if (!user.email_confirmed_at) return json({ success: false, message: "Verify your email address before submitting bank details." }, 409);
  if (!isMkhControlledTestSupabaseProject()) return json({ success: false, message: "Rider bank verification is restricted to the controlled MKH QA project." }, 503);

  let body: any;
  try { body = await request.json(); } catch { return json({ success: false, message: "A valid JSON request is required." }, 400); }
  const bankCode = clean(body?.bank_code, 20);
  const requestedBankName = clean(body?.bank_name, 100);
  const accountNumber = typeof body?.account_number === "string" ? body.account_number.replace(/\s+/g, "") : "";
  if (!/^[A-Za-z0-9_-]{2,20}$/.test(bankCode) || requestedBankName.length < 2 || !/^\d{10}$/.test(accountNumber)) {
    return json({ success: false, message: "Select a Nigerian bank and enter a valid 10-digit account number." }, 400);
  }

  const { data: profile, error: profileError } = await adminClient.from("profiles").select("id,role,vendor_id").eq("id", user.id).maybeSingle();
  const role = String(profile?.role ?? "").trim().toLowerCase();
  if (profileError || !profile || profile.vendor_id || !["customer", "rider_applicant"].includes(role)) return json({ success: false, message: "This account is not eligible for Rider Onboarding bank verification." }, 403);

  try {
    const directory = await paystackRequest<any>("/bank?currency=NGN&perPage=300");
    const matched = Array.isArray(directory.data) ? directory.data.find((item: any) => String(item?.code ?? "").trim() === bankCode && item?.active !== false) : null;
    if (!matched || String(matched.name ?? "").trim().toLowerCase() !== requestedBankName.toLowerCase()) return json({ success: false, message: "Please select the matching bank from MKH's bank list." }, 400);

    const resolved = await paystackRequest<any>(`/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`);
    const accountName = clean(resolved?.data?.account_name, 140);
    if (!accountName) return json({ success: false, message: "Paystack could not confirm the account holder name." }, 422);

    const encrypted = encryptRiderAccountNumber(accountNumber);
    const now = new Date().toISOString();
    const { data: saved, error } = await adminClient.from("rider_onboarding_bank_accounts").insert({
      applicant_user_id: user.id,
      bank_name: String(matched.name).trim(),
      bank_code: bankCode,
      account_name: accountName,
      account_number: null,
      account_number_last4: accountNumber.slice(-4),
      account_number_encrypted: encrypted,
      paystack_recipient_code: null,
      verification_status: "test_verified",
      is_test_account: true,
      verified_at: now,
      updated_at: now,
    }).select("id,bank_name,bank_code,account_name,account_number_last4,verification_status,is_test_account,verified_at").single();

    if (error || !saved) {
      console.error("Rider onboarding bank result could not be safely saved:", error?.message ?? "No row returned");
      return json({ success: false, message: "Paystack resolved the bank details, but MKH could not save the encrypted test record." }, 500);
    }
    return json({
      success: true,
      bank_account: saved,
      message: "Paystack TEST resolved the account name. The account number is encrypted; no transfer recipient was created and withdrawals remain disabled.",
    });
  } catch (error) {
    console.error("Rider onboarding Paystack TEST verification failed:", error instanceof Error ? error.message : "unknown error");
    return json({ success: false, message: "Paystack TEST could not verify this account. Check the bank and account number, then retry." }, 502);
  }
}
