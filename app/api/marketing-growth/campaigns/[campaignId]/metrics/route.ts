import { NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { getMarketingAccess, marketingJson } from "@/lib/marketing/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sources = new Set(["manual","platform_report","partner_report","imported"]);

export async function POST(request:NextRequest,context:{params:Promise<{campaignId:string}>}) {
  const result=await getMarketingAccess();
  if (!result.access) return result.response;
  const {campaignId}=await context.params;
  if (!UUID.test(campaignId)) return marketingJson({success:false,message:"Invalid campaign reference."},400);

  let body:any;
  try {body=await request.json();} catch {return marketingJson({success:false,message:"A valid JSON request is required."},400);}
  const metricDate=typeof body?.metric_date==="string"?body.metric_date:"";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(metricDate)) return marketingJson({success:false,message:"Enter the reporting date in YYYY-MM-DD format."},400);
  const source=String(body?.source??"manual");
  if (!sources.has(source)) return marketingJson({success:false,message:"Select a valid reporting source."},400);
  const fields=["impressions","clicks","installs","redemptions","attributed_orders","leads","new_customers","vendor_leads","vendor_signups","rider_leads","rider_signups","referral_signups","loyalty_redemptions","delivery_credits_redeemed"];
  const values:Record<string,number>={};
  for (const field of fields) {
    const number=Number(body?.[field]??0);
    if (!Number.isSafeInteger(number)||number<0||number>1000000000000) return marketingJson({success:false,message:`Enter a valid non-negative ${field.replaceAll("_"," ")} count.`},400);
    values[field]=number;
  }
  for (const field of ["attributed_order_value","actual_spend","attributed_contribution_margin"]) {
    const number=Number(body?.[field]??0);
    if (!Number.isFinite(number)||number<0||number>1000000000000) return marketingJson({success:false,message:`Enter a valid ${field.replaceAll("_"," ")} amount.`},400);
    values[field]=number;
  }
  const {data:campaign,error:campaignError}=await adminClient.from("marketing_campaigns").select("id,name").eq("id",campaignId).maybeSingle();
  if (campaignError||!campaign) return marketingJson({success:false,message:"Campaign not found."},404);

  const now=new Date().toISOString();
  const {data:saved,error}=await adminClient.from("marketing_campaign_metrics").upsert({
    campaign_id:campaignId,metric_date:metricDate,...values,source,
    source_reference:typeof body?.source_reference==="string"?body.source_reference.trim().slice(0,200):null,
    notes:typeof body?.notes==="string"?body.notes.trim().slice(0,1200):null,
    recorded_by:result.access.user.id,updated_at:now,
  },{onConflict:"campaign_id,metric_date,source"}).select("*").single();

  if(error||!saved) {
    console.error("Marketing campaign metrics save failed:",error?.message);
    return marketingJson({success:false,message:"Campaign reporting figures could not be saved."},500);
  }
  const {error:eventError}=await adminClient.from("marketing_campaign_events").insert({
    campaign_id:campaignId,actor_user_id:result.access.user.id,event_type:"metrics_recorded",
    details:`Reporting figures recorded for ${metricDate} from ${source.replaceAll("_"," ")}.`,
  });
  if(eventError) console.error("Campaign metrics audit insert failed:",eventError.message);

  return marketingJson({success:true,metrics:saved,message:"Reporting figures recorded. Figures are labelled by their stated source."});
}
