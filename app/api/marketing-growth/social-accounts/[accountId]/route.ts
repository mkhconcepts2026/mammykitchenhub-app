import { NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { getMarketingAccess, marketingJson } from "@/lib/marketing/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ accountId: string }> },
) {
  const result = await getMarketingAccess();
  if (!result.access) return result.response;

  const { accountId } = await context.params;
  if (!UUID.test(accountId)) return marketingJson({ success: false, message: "Invalid social profile reference." }, 400);

  const { data: account, error: loadError } = await adminClient
    .from("marketing_social_accounts")
    .select("id,platform,handle")
    .eq("id", accountId)
    .maybeSingle();

  if (loadError || !account) return marketingJson({ success: false, message: "Social profile not found." }, 404);

  const { error: auditError } = await adminClient.from("marketing_social_account_events").insert({
    social_account_id: account.id,
    actor_user_id: result.access.user.id,
    event_type: "profile_removed",
    details: `Removed the registered ${account.platform} profile @${account.handle}.`,
  });
  if (auditError) console.error("MKH social profile removal audit insert failed:", auditError.message);

  const { error } = await adminClient.from("marketing_social_accounts").delete().eq("id", accountId);
  if (error) {
    console.error("MKH social profile removal failed:", error.message);
    return marketingJson({ success: false, message: "The social profile could not be removed." }, 500);
  }

  return marketingJson({ success: true, message: "Social profile removed from the MKH dashboard." });
}
