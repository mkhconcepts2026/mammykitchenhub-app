import { NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { getMarketingAccess, marketingJson } from "@/lib/marketing/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const types = new Set(["launch","acquisition","customer_acquisition","retention","referral","loyalty","vendor_acquisition","rider_acquisition","operational","social_media","paid_advertising","corporate_partnership","gift_card","promotion","vendor_spotlight","brand_awareness","other"]);
const channels = new Set(["in_app","social_media","email","whatsapp","influencer","paid_ads","offline","partner","other"]);
const statuses = new Set(["draft","scheduled","active","paused","completed","cancelled"]);
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0,max) : "";
const validDate = (value: string) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value);

export async function GET(request: NextRequest) {
  const result = await getMarketingAccess();
  if (!result.access) return result.response;
  const status = clean(request.nextUrl.searchParams.get("status"), 30);
  const type = clean(request.nextUrl.searchParams.get("type"), 30);

  const { data, error } = await adminClient.from("marketing_campaigns").select("*")
    .order("updated_at", { ascending: false }).limit(300);
  if (error) {
    console.error("Marketing campaign list failed:", error.message);
    return marketingJson({ success: false, message: "Unable to load campaign plans." }, 500);
  }

  const campaigns = (data ?? []).filter(item =>
    (!status || status === "all" || item.status === status) &&
    (!type || type === "all" || item.campaign_type === type)
  );
  const ids = campaigns.map(item => item.id);
  const { data: metrics, error: metricsError } = ids.length
    ? await adminClient.from("marketing_campaign_metrics").select("*").in("campaign_id", ids).order("metric_date", { ascending: false })
    : { data: [], error: null };
  if (metricsError) return marketingJson({ success: false, message: "Campaigns loaded, but reporting metrics could not be loaded." }, 500);

  const byCampaign = new Map<string, any[]>();
  for (const row of metrics ?? []) {
    const current = byCampaign.get(row.campaign_id) ?? [];
    current.push(row);
    byCampaign.set(row.campaign_id, current);
  }

  const enriched = campaigns.map(campaign => {
    const rows = byCampaign.get(campaign.id) ?? [];
    const totals = rows.reduce((acc,row) => ({
      impressions: acc.impressions + Number(row.impressions ?? 0),
      clicks: acc.clicks + Number(row.clicks ?? 0),
      installs: acc.installs + Number(row.installs ?? 0),
      redemptions: acc.redemptions + Number(row.redemptions ?? 0),
      attributed_orders: acc.attributed_orders + Number(row.attributed_orders ?? 0),
      attributed_order_value: acc.attributed_order_value + Number(row.attributed_order_value ?? 0),
      actual_spend: acc.actual_spend + Number(row.actual_spend ?? 0),
      leads: acc.leads + Number(row.leads ?? 0),
      new_customers: acc.new_customers + Number(row.new_customers ?? 0),
      vendor_leads: acc.vendor_leads + Number(row.vendor_leads ?? 0),
      vendor_signups: acc.vendor_signups + Number(row.vendor_signups ?? 0),
      rider_leads: acc.rider_leads + Number(row.rider_leads ?? 0),
      rider_signups: acc.rider_signups + Number(row.rider_signups ?? 0),
      referral_signups: acc.referral_signups + Number(row.referral_signups ?? 0),
      loyalty_redemptions: acc.loyalty_redemptions + Number(row.loyalty_redemptions ?? 0),
      delivery_credits_redeemed: acc.delivery_credits_redeemed + Number(row.delivery_credits_redeemed ?? 0),
      attributed_contribution_margin: acc.attributed_contribution_margin + Number(row.attributed_contribution_margin ?? 0),
    }), { impressions: 0, clicks: 0, installs: 0, redemptions: 0, attributed_orders: 0, attributed_order_value: 0, actual_spend: 0, leads: 0, new_customers: 0, vendor_leads: 0, vendor_signups: 0, rider_leads: 0, rider_signups: 0, referral_signups: 0, loyalty_redemptions: 0, delivery_credits_redeemed: 0, attributed_contribution_margin: 0 });
    return { ...campaign, metrics: totals, reporting_days: rows.length };
  });

  return marketingJson({ success: true, campaigns: enriched });
}

export async function POST(request: NextRequest) {
  const result = await getMarketingAccess();
  if (!result.access) return result.response;

  let body: any;
  try { body = await request.json(); } catch { return marketingJson({ success: false, message: "A valid JSON request is required." }, 400); }

  const name = clean(body?.name,160);
  const objective = clean(body?.objective,1200);
  const campaignType = clean(body?.campaign_type,40);
  const channel = clean(body?.channel,40);
  const status = clean(body?.status,30) || "draft";
  const targetAudience = clean(body?.target_audience,500);
  const offerDescription = clean(body?.offer_description,1200);
  const promoCode = clean(body?.promo_code,60).toUpperCase();
  const landingUrl = clean(body?.landing_url,500);
  const startDate = clean(body?.start_date,10);
  const endDate = clean(body?.end_date,10);
  const budget = Number(body?.planned_budget ?? 0);

  if (name.length < 3 || objective.length < 3) return marketingJson({ success: false, message: "Enter a campaign name and objective." },400);
  if (!types.has(campaignType) || !channels.has(channel) || !statuses.has(status)) return marketingJson({ success: false, message: "Choose a valid campaign type, channel and status." },400);
  if (!Number.isFinite(budget) || budget < 0 || budget > 100000000000) return marketingJson({ success: false, message: "Enter a valid campaign budget." },400);
  if (!validDate(startDate) || !validDate(endDate) || (startDate && endDate && endDate < startDate)) return marketingJson({ success: false, message: "The campaign dates are invalid." },400);
  if (landingUrl && !/^https?:\/\//i.test(landingUrl)) return marketingJson({ success: false, message: "Landing URL must begin with https:// or http://." },400);

  const { data: campaign, error } = await adminClient.from("marketing_campaigns").insert({
    name, objective, campaign_type: campaignType, channel, status,
    target_audience: targetAudience || null,
    offer_description: offerDescription || null,
    promo_code: promoCode || null,
    landing_url: landingUrl || null,
    start_date: startDate || null,
    end_date: endDate || null,
    planned_budget: budget,
    owner_user_id: result.access.user.id,
    created_by: result.access.user.id,
  }).select("*").single();

  if (error || !campaign) {
    console.error("Marketing campaign create failed:", error?.message);
    return marketingJson({ success: false, message: "The campaign plan could not be saved." },500);
  }

  const eventError = await adminClient.from("marketing_campaign_events").insert({
    campaign_id: campaign.id,
    actor_user_id: result.access.user.id,
    event_type: "campaign_created",
    details: "Campaign plan created.",
  });
  if (eventError.error) console.error("Campaign creation audit insert failed:", eventError.error.message);

  return marketingJson({
    success: true,
    campaign,
    message: "Campaign plan created. This does not activate a discount, send a customer message or issue a reward.",
  },201);
}
