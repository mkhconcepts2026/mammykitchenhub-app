import { NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import {
  decryptVendorAccountNumber,
  encryptVendorAccountNumber,
  paystackVendorRequest,
  requireVendorOnboardingUser,
  guardNonProductionProductionDatabaseWrite,
  vendorPayoutJson,
} from "@/lib/vendor-payouts/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PaystackBank = {
  name?: string;
  code?: string | number;
  active?: boolean;
};

type PaystackResolveResponse = {
  data?: { account_name?: string };
};

type PaystackRecipientResponse = {
  data?: { recipient_code?: string };
};

function normalizedEmail(value: unknown) {
  return String(value ?? "").trim().toLowerCase();
}

export async function POST(request: NextRequest) {
  const access = await requireVendorOnboardingUser();
  if ("response" in access) return access.response;

  const writeGuard = guardNonProductionProductionDatabaseWrite();
  if (writeGuard) return writeGuard;
  if (!access.user.email_confirmed_at) {
    return vendorPayoutJson({ success: false, code: "EMAIL_NOT_VERIFIED", message: "Verify your email through Supabase Auth before verifying a payout bank account." }, 409);
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return vendorPayoutJson(
      { success: false, message: "A valid JSON request is required." },
      400,
    );
  }

  const action = String(body?.action ?? "verify_account").trim().toLowerCase();

  if (acti¶»§q«^