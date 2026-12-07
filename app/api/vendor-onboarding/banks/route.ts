import {
  paystackVendorRequest,
  requireVendorOnboardingUser,
  vendorPayoutJson,
} from "@/lib/vendor-payouts/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PaystackBank = {
  name?: string;
  code?: string | number;
  active?: boolean;
  country?: string;
  currency?: string;
};

export async function GET() {
  const access = await requireVendorOnboardingUser();
  if ("response" in access) return access.response;

  try {
    const payload = await paystackVendorRequest<{ data?: PaystackBank[] }>(
      "/bank?currency=NGN&perPage=300",
    );

    const banks = (Array.isArray(payload.data) ? payload.data : [])
      .filter((bank) => {
        const code = String(bank?.code ?? "").trim();
        const name = String(bank?.name ?? "").trim();
        return Boolean(code && name && bank.active !== false);
      })
      .map((bank) => ({
        code: String(bank.code).trim(),
        name: String(bank.name).trim(),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return vendorPayoutJson({ success: true, banks });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to retrieve Paystack banks.";
    console.error("Vendor onboarding bank list failed:", message);
    return vendorPayoutJson(
      {
        success: false,
        message: "MKH could not load the bank list. Please retry.",
      },
      502,
    );
  }
}
