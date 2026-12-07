import { adminClient } from "@/lib/supabase/admin";
import { getMarketingAccess, marketingJson } from "@/lib/marketing/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const result = await getMarketingAccess();
  if (!result.access) return result.response;

  const now = new Date();
  const day30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const day90 = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString();

  const [
    customersTotal,
    customersNew,
    orders90,
    ordersAll,
    vendorsTotal,
    campaignsActive,
    campaignMetrics,
  ] = await Promise.all([
    adminClient.from("profiles").select("id", { count: "exact", head: true }).eq("role", "customer"),
    adminClient.from("profiles").select("id", { count: "exact", head: true }).eq("role", "customer").gte("created_at", day30),
    adminClient.from("orders").select("id,total,status,created_at,payment_status").gte("created_at", day90).order("created_at", { ascending: true }).limit(5000),
    adminClient.from("orders").select("id", { count: "exact", head: true }),
    adminClient.from("vendors").select("id", { count: "exact", head: true }).eq("status", "active"),
    adminClient.from("marketing_campaigns").select("id", { count: "exact", head: true }).eq("status", "active"),
    adminClient.from("marketing_campaign_metrics").select("impressions,clicks,installs,redemptions,attributed_orders,attributed_order_value,actual_spend,leads,new_customers,vendor_leads,vendor_signups,rider_leads,rider_signups,referral_signups,loyalty_redemptions,delivery_credits_redeemed,attributed_contribution_margin"),
  ]);

  const queryErrors = [
    customersTotal.error, customersNew.error, orders90.error,
    ordersAll.error, vendorsTotal.error, campaignsActive.error, campaignMetrics.error,
  ].filter(Boolean);
  if (queryErrors.length) {
    console.error("Marketing dashboard analytics failed:", queryErrors.map(error => error?.message));
    return marketingJson({ success: false, message: "Some Growth analytics could not be loaded. Refresh and try again." }, 500);
  }

  const orders = orders90.data ?? [];
  const delivered = orders.filter(order => String(order.status ?? "").toLowerCase() === "delivered");
  const last30Delivered = delivered.filter(order => new Date(order.created_at ?? 0) >= new Date(day30));
  const deliveredOrderValue90 = delivered.reduce((sum, order) => sum + Number(order.total ?? 0), 0);
  const deliveredOrderValue30 = last30Delivered.reduce((sum, order) => sum + Number(order.total ?? 0), 0);

  const byWeek = new Map<string, { orders: number; delivered: number; orderValue: number }>();
  for (const order of orders) {
    if (!order.created_at) continue;
    const date = new Date(order.created_at);
    const monday = new Date(date);
    monday.setUTCHours(0,0,0,0);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const key = monday.toISOString().slice(0,10);
    const bucket = byWeek.get(key) ?? { orders: 0, delivered: 0, orderValue: 0 };
    bucket.orders += 1;
    if (String(order.status ?? "").toLowerCase() === "delivered") {
      bucket.delivered += 1;
      bucket.orderValue += Number(order.total ?? 0);
    }
    byWeek.set(key, bucket);
  }

  const metrics = campaignMetrics.data ?? [];
  const totals = metrics.reduce((acc, row) => ({
    impressions: acc.impressions + Number(row.impressions ?? 0),
    clicks: acc.clicks + Number(row.clicks ?? 0),
    installs: acc.installs + Number(row.installs ?? 0),
    redemptions: acc.redemptions + Number(row.redemptions ?? 0),
    attributedOrders: acc.attributedOrders + Number(row.attributed_orders ?? 0),
    attributedOrderValue: acc.attributedOrderValue + Number(row.attributed_order_value ?? 0),
    actualSpend: acc.actualSpend + Number(row.actual_spend ?? 0),
    leads: acc.leads + Number(row.leads ?? 0),
    newCustomers: acc.newCustomers + Number(row.new_customers ?? 0),
    vendorLeads: acc.vendorLeads + Number(row.vendor_leads ?? 0),
    vendorSignups: acc.vendorSignups + Number(row.vendor_signups ?? 0),
    riderLeads: acc.riderLeads + Number(row.rider_leads ?? 0),
    riderSignups: acc.riderSignups + Number(row.rider_signups ?? 0),
    referralSignups: acc.referralSignups + Number(row.referral_signups ?? 0),
    loyaltyRedemptions: acc.loyaltyRedemptions + Number(row.loyalty_redemptions ?? 0),
    deliveryCreditsRedeemed: acc.deliveryCreditsRedeemed + Number(row.delivery_credits_redeemed ?? 0),
    attributedContributionMargin: acc.attributedContributionMargin + Number(row.attributed_contribution_margin ?? 0),
  }), {
    impressions: 0, clicks: 0, installs: 0, redemptions: 0,
    attributedOrders: 0, attributedOrderValue: 0, actualSpend: 0,
    leads: 0, newCustomers: 0, vendorLeads: 0, vendorSignups: 0,
    riderLeads: 0, riderSignups: 0, referralSignups: 0,
    loyaltyRedemptions: 0, deliveryCreditsRedeemed: 0,
    attributedContributionMargin: 0,
  });

  return marketingJson({
    success: true,
    generated_at: now.toISOString(),
    scope: "MKH Production aggregate analytics",
    metrics: {
      totalCustomers: customersTotal.count ?? 0,
      newCustomers30Days: customersNew.count ?? 0,
      totalOrders: ordersAll.count ?? 0,
      orders90Days: orders.length,
      orders90DayLimitReached: orders.length >= 5000,
      deliveredOrders90Days: delivered.length,
      deliveredOrders30Days: last30Delivered.length,
      deliveredOrderValue90Days: deliveredOrderValue90,
      deliveredOrderValue30Days: deliveredOrderValue30,
      activeVendors: vendorsTotal.count ?? 0,
      activeCampaigns: campaignsActive.count ?? 0,
      campaignReporting: totals,
    },
    weekly: [...byWeek.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([week,data]) => ({ week, ...data })),
  });
}
