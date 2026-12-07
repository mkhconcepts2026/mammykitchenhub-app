import { NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { getMarketingAccess, marketingJson } from "@/lib/marketing/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const platforms = new Set([
  "facebook","instagram","tiktok","youtube","x","linkedin","whatsapp","threads","snapchat","other",
]);
const hostRules: Record<string, string[]> = {
  facebook: ["facebook.com","www.facebook.com"],
  instagram: ["instagram.com","www.instagram.com"],
  tiktok: ["tiktok.com","www.tiktok.com"],
  youtube: ["youtube.com","www.youtube.com","youtu.be"],
  x: ["x.com","www.x.com","twitter.com","www.twitter.com"],
  linkedin: ["linkedin.com","www.linkedin.com"],
  whatsapp: ["wa.me","www.whatsapp.com","whatsapp.com"],
  threads: ["threads.net","www.threads.net"],
  snapchat: ["snapchat.com","www.snapchat.com"],
};

function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function validProfileUrl(platform: string, value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    if (!url.pathname || url.pathname === "/") return false;
    if (platform === "other") return true;
    return (hostRules[platform] ?? []).includes(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export async function GET() {
  const result = await getMarketingAccess();
  if (!result.access) return result.response;

  const { data, error } = await adminClient
    .from("marketing_social_accounts")
    .select("id,platform,display_name,handle,profile_url,connection_status,provider_account_id,granted_scopes,last_synced_at,last_error,created_at,updated_at")
    .order("platform", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    console.error("MKH social profile list failed:", error.message);
    return marketingJson({ success: false, message: "Social profiles could not be loaded." }, 500);
  }

  return marketingJson({ success: true, accounts: data ?? [] });
}

export async function POST(request: NextRequest) {
  const result = await getMarketingAccess();
  if (!result.access) return result.response;

  let body: any;
  try { body = await request.json(); }
  catch { return marketingJson({ success: false, message: "A valid JSON request is required." }, 400); }

  const platform = clean(body?.platform, 30).toLowerCase();
  const displayName = clean(body?.display_name, 120);
  const handle = clean(body?.handle, 80).replace(/^@+/, "");
  const profileUrl = clean(body?.profile_url, 500);

  if (!platforms.has(platform)) {
    return marketingJson({ success: false, message: "Choose a supported social platform." }, 400);
  }
  if (displayName.length < 2 || !handle || !/^[a-zA-Z0-9._-]{1,80}$/.test(handle)) {
    return marketingJson({ success: false, message: "Enter the account name and a valid social handle." }, 400);
  }
  if (!validProfileUrl(platform, profileUrl)) {
    return marketingJson({ success: false, message: "Enter the HTTPS profile URL for the selected platform." }, 400);
  }

  const { data: account, error } = await adminClient
    .from("marketing_social_accounts")
    .insert({
      platform,
      display_name: displayName,
      handle,
      profile_url: profileUrl,
      connection_status: "profile_linked",
      created_by: result.access.user.id,
      updated_by: result.access.user.id,
    })
    .select("id,platform,display_name,handle,profile_url,connection_status,provider_account_id,granted_scopes,last_synced_at,last_error,created_at,updated_at")
    .single();

  if (error || !account) {
    if (error?.code === "23505") {
      return marketingJson({ success: false, message: "This social profile is already registered in MKH." }, 409);
    }
    console.error("MKH social profile create failed:", error?.message);
    return marketingJson({ success: false, message: "The social profile could not be saved." }, 500);
  }

  const { error: auditError } = await adminClient.from("marketing_social_account_events").insert({
    social_account_id: account.id,
    actor_user_id: result.access.user.id,
    event_type: "profile_added",
    details: `Registered the ${platform} profile @${handle}. Provider API authorisation has not been completed.`,
  });
  if (auditError) console.error("MKH social profile audit insert failed:", auditError.message);

  return marketingJson({
    success: true,
    account,
    message: "Official profile added. Live publishing and analytics remain disconnected until the account owner completes the platform authorisation.",
  }, 201);
}
