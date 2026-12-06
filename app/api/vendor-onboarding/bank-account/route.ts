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

  if (action === "link_application") {
    const applicationId = String(body?.application_id ?? "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId)) {
      return vendorPayoutJson(
        { success: false, message: "A valid vendor application ID is required." },
        400,
      );
    }

    const { data: application, error: applicationError } = await adminClient
      .from("vendor_applications")
      .select("id,email,status")
      .eq("id", applicationId)
      .maybeSingle();

    if (applicationError || !application) {
      return vendorPayoutJson(
        { success: false, message: "The vendor application could not be confirmed." },
        404,
      );
    }

    if (normalizedEmail(application.email) !== normalizedEmail(access.user.email)) {
      return vendorPayoutJson(
        { success: false, message: "This application does not belong to the signed-in account." },
        403,
      );
    }

    const applicationStatus = String(application.status ?? "pending").trim().toLowerCase();
    if (!["pending", "under_review", "in_review"].includes(applicationStatus)) {
      return vendorPayoutJson(
        { success: false, message: "This application is no longer open for onboarding bank-account changes." },
        409,
      );
    }

    const { data: staged, error: stagedError } = await adminClient
      .from("vendor_onboarding_bank_accounts")
      .select("applicant_user_id,vendor_application_id,verification_status")
      .eq("applicant_user_id", access.user.id)
      .maybeSingle();

    if (stagedError || !staged || staged.verification_status !== "verified") {
      return vendorPayoutJson(
        { success: false, message: "Verify your bank account before completing the application." },
        409,
      );
    }

    if (staged.vendor_application_id && staged.vendor_application_id !== applicationId) {
      return vendorPayoutJson(
        { success: false, message: "Your verified bank account is already linked to another application." },
        409,
      );
    }

    const { data: linked, error: linkError } = await adminClient
      .from("vendor_onboarding_bank_accounts")
      .update({
        vendor_application_id: applicationId,
        updated_at: new Date().toISOString(),
      })
      .eq("applicant_user_id", access.user.id)
      .eq("verification_status", "verified")
      .select("applicant_user_id")
      .maybeSingle();

    if (linkError || !linked) {
      console.error("Vendor onboarding beneficiary link failed:", linkError?.message ?? "No beneficiary row returned");
      return vendorPayoutJson(
        { success: false, message: "Your application was received, but the verified bank account could not be linked. Use the retry option; do not submit another application." },
        500,
      );
    }

    return vendorPayoutJson({ success: true, linked: true });
  }

  if (action !== "verify_account") {
    return vendorPayoutJson(
      { success: false, message: "Unsupported vendor bank-account action." },
      400,
    );
  }

  if (normalizedEmail(body?.email) !== normalizedEmail(access.user.email)) {
    return vendorPayoutJson(
      { success: false, message: "The bank details must be submitted by the account owner." },
      403,
    );
  }

  const bankCode = String(body?.bank_code ?? "").trim();
  const accountNumber = String(body?.account_number ?? "").replace(/\s+/g, "");

  if (!/^[A-Za-z0-9_-]{2,20}$/.test(bankCode) || !/^\d{10}$/.test(accountNumber)) {
    return vendorPayoutJson(
      { success: false, message: "Select a bank and enter a valid 10-digit Nigerian account number." },
      400,
    );
  }

  // Do not let an already-approved vendor change a payout destination through
  // the public onboarding endpoint. The Vendor Dashboard needs its own audited flow.
  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("id,role,vendor_id")
    .eq("id", access.user.id)
    .maybeSingle();

  if (profileError) {
    return vendorPayoutJson(
      { success: false, message: "Unable to confirm the applicant account. Please retry." },
      500,
    );
  }

  const existingRole = String(profile?.role ?? "").trim().toLowerCase();
  if (
    profile?.vendor_id ||
    existingRole === "vendor" ||
    (existingRole && existingRole !== "vendor_applicant")
  ) {
    return vendorPayoutJson(
      { success: false, message: "This account is not an active vendor-onboarding applicant. Please use the authorised account-management process." },
      403,
    );
  }

  try {
    const directory = await paystackVendorRequest<{ data?: PaystackBank[] }>(
      "/bank?currency=NGN&perPage=300",
    );
    const matchedBank = (Array.isArray(directory.data) ? directory.data : []).find(
      (bank) =>
        String(bank?.code ?? "").trim() === bankCode && bank.active !== false,
    );

    if (!matchedBank?.name) {
      return vendorPayoutJson(
        { success: false, message: "Select an active bank from the Paystack bank list." },
        400,
      );
    }

    const resolved = await paystackVendorRequest<PaystackResolveResponse>(
      `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
    );
    const accountName = String(resolved?.data?.account_name ?? "").trim();

    if (!accountName) {
      return vendorPayoutJson(
        { success: false, message: "Paystack could not confirm the bank-account holder's name." },
        422,
      );
    }

    const existing = await adminClient
      .from("vendor_onboarding_bank_accounts")
      .select("vendor_application_id,bank_code,account_number_encrypted,paystack_recipient_code")
      .eq("applicant_user_id", access.user.id)
      .maybeSingle();

    if (existing.error) {
      throw new Error("Unable to check the existing onboarding bank record.");
    }

    if (existing.data?.vendor_application_id) {
      const { data: linkedApplication, error: linkedApplicationError } = await adminClient
        .from("vendor_applications")
        .select("status")
        .eq("id", existing.data.vendor_application_id)
        .maybeSingle();

      const linkedStatus = String(linkedApplication?.status ?? "").trim().toLowerCase();
      if (
        linkedApplicationError ||
        !["pending", "under_review", "in_review"].includes(linkedStatus)
      ) {
        return vendorPayoutJson(
          { success: false, message: "This application is no longer open for bank-account changes. Contact MKH Support." },
          409,
        );
      }
    }

    // Reuse the existing Paystack recipient when the applicant verifies the
    // same bank/account again. This avoids creating unnecessary orphaned
    // recipients when the user double-clicks Verify or retries a request.
    let recipientCode = "";
    if (
      existing.data?.bank_code === bankCode &&
      existing.data?.account_number_encrypted &&
      existing.data?.paystack_recipient_code
    ) {
      try {
        const previousAccountNumber = decryptVendorAccountNumber(existing.data.account_number_encrypted);
        if (previousAccountNumber === accountNumber) {
          recipientCode = String(existing.data.paystack_recipient_code).trim();
        }
      } catch (decryptError) {
        console.error("Existing vendor onboarding beneficiary could not be compared; a new recipient will be requested:", decryptError instanceof Error ? decryptError.message : decryptError);
      }
    }

    if (!recipientCode) {
      const recipient = await paystackVendorRequest<PaystackRecipientResponse>(
        "/transferrecipient",
        {
          method: "POST",
          body: JSON.stringify({
            type: "nuban",
            name: accountName,
            account_number: accountNumber,
            bank_code: bankCode,
            currency: "NGN",
            description: `MKH vendor applicant ${access.user.id}`,
          }),
        },
      );

      recipientCode = String(recipient?.data?.recipient_code ?? "").trim();
    }

    if (!recipientCode) {
      return vendorPayoutJson(
        { success: false, message: "Paystack did not return a transfer-recipient code. Please retry." },
        502,
      );
    }

    const encryptedAccountNumber = encryptVendorAccountNumber(accountNumber);
    const now = new Date().toISOString();
    const { error: saveError } = await adminClient
      .from("vendor_onboarding_bank_accounts")
      .upsert(
        {
          applicant_user_id: access.user.id,
          vendor_application_id: existing.data?.vendor_application_id ?? null,
          bank_name: String(matchedBank.name).trim(),
          bank_code: bankCode,
          account_name: accountName,
          account_number_last4: accountNumber.slice(-4),
          account_number_encrypted: encryptedAccountNumber,
          paystack_recipient_code: recipientCode,
          verification_status: "verified",
          verified_at: now,
          updated_at: now,
        },
        { onConflict: "applicant_user_id" },
      );

    if (saveError) {
      console.error("Vendor onboarding beneficiary storage failed:", saveError.message);
      return vendorPayoutJson(
        { success: false, message: "Paystack verified the account, but MKH could not securely save the beneficiary. Please retry; no payout was initiated." },
        500,
      );
    }

    // The full account number and encrypted value never leave this server route.
    return vendorPayoutJson({
      success: true,
      bankAccount: {
        bank_name: String(matchedBank.name).trim(),
        bank_code: bankCode,
        account_name: accountName,
        account_number_last4: accountNumber.slice(-4),
        verification_status: "verified",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bank-account verification failed.";
    console.error("Vendor onboarding bank verification failed:", message);
    return vendorPayoutJson(
      { success: false, message: "Bank verification could not be completed. Please check the details and retry." },
      502,
    );
  }
}
