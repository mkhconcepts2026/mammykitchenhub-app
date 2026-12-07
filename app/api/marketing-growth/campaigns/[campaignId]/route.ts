import { NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { getMarketingAccess, marketingJson } from "@/lib/marketing/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const statuses = new Set(["draft","scheduled","active","paused","completed","cancelled"]);
const types = new Set(["launch","acquisition","customer_acquisition","retention","referral","loyalty","vendor_acquisition","rider_acquisition","operational","social_media","paid_advertising","corporate_partnership","gift_card","promotion","vendor_spotlight","brand_awareness","other"]);
const channels = new Set(["in_app","social_media","email","whatsapp","influencer","paid_ads","offline","partner","other"]);
const clean = (value: unknown,max:number) => typeof value === "string" ? value.trim().slice(0,max) : "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: NextRequest, context: { params: Promise<{ campaignId: string }> }) {
  const result = await getMarketingAccess();
  if (!result.access) return result.response;
  const { campaignId } = await context.params;
  if (!UUID.test(campaignId)) return marketingJson({ success: false, message: "Invalid campaign reference." },400);

  let body:any;
  try { body = await request.json(); } catch { return marketingJson({ success:false,message:"A valid JSON request is required." },400); }

  const { data:before,error:loadError } = await adminClient.from("marketing_campaigns").select("*").eq("id",campaignId).maybeSingle();
  if (loadError || !before) return marketingJson({ success:false,message:"Campaign not found." },404);

  const updates:Record<string,unknown> = { updated_at:new Date().toISOString() };
  const events:Array<Record<string,unknown>> = [];

  const scalarFields:[string,string,number][] = [
    ["name","name",160],["objective","objective",1200],
    ["target_audience","target_audience",500],["offer_description","offer_description",1200],
    ["promo_code","promo_code",60],["landing_url","landing_url",500],
  ];
  for (const [input,field,max] of scalarFields) {
    if (body?.[input] === undefined) continue;
    const raw = clean(body[input],max);
    const next = input === "promo_code" ? raw.toUpperCase() : raw;
    if (input === "name" && next.length < 3) return marketingJson({success:false,message:"Campaign name must contain at least 3 characters."},400);
    if (input === "objective" && next.length < 3) return marketingJson({success:false,message:"Campaign objective must contain at least 3 characters."},400);
    if (input === "landing_url" && next && !/^https?:\/\//i.test(next)) return marketingJson({success:false,message:"Landing URL must begin with https:// or http://."},400);
    if (next !== String(before[field] ?? "")) {
      updates[field] = next || null;
      events.push({event_type:"campaign_updated",field_name:field,old_value:before[field] === null ? null : String(before[field]),new_value:next || null});
    }
  }

  if (body?.campaign_type !== undefined) {
    const next = String(body.campaign_type);
    if (!types.has(next)) return marketingJson({success:false,message:"Invalid campaign type."},400);
    if (next !== before.campaign_type) { updates.campaign_type=next; events.push({event_type:"campaign_updated",field_name:"campaign_type",old_value:before.campaign_type,new_value:next}); }
  }
  if (body?.channel !== undefined) {
    const next=String(body.channel);
    if (!channels.has(next)) return marketingJson({success:false,message:"Invalid campaign channel."},400);
    if (next !== before.channel) { updates.channel=next; events.push({event_type:"campaign_updated",field_name:"channel",old_value:before.channel,new_value:next}); }
  }
  if (body?.status !== undefined) {
    const next=String(body.status);
    if (!statuses.has(next)) return marketingJson({success:false,message:"Invalid campaign status."},400);
    if (next !== before.status) { updates.status=next; events.push({event_type:"status_changed",field_name:"status",old_value:before.status,new_value:next}); }
  }
  if (body?.planned_budget !== undefined) {
    const amount=Number(body.planned_budget);
    if (!Number.isFinite(amount)||amount<0||amount>100000000000) return marketingJson({success:false,message:"Enter a valid planned budget."},400);
    if (amount !== Number(before.planned_budget)) { updates.planned_budget=amount; events.push({event_type:"campaign_updated",field_name:"planned_budget",old_value:String(before.planned_budget),new_value:String(amount)}); }
  }
  for (const field of ["start_date","end_date"] as const) {
    if (body?.[field] === undefined) continue;
    const value = body[field] === null || body[field] === "" ? null : String(body[field]);
    if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return marketingJson({success:false,message:"Campaign dates must use YYYY-MM-DD."},400);
    updates[field]=value;
    if (value !== before[field]) events.push({event_type:"campaign_updated",field_name:field,old_value:before[field],new_value:value});
  }
  const start = String(updates.start_date ?? before.start_date ?? "");
  const end = String(updates.end_date ?? before.end_date ?? "");
  if (start && end && end < start) return marketingJson({success:false,message:"Campaign end date cannot be before its start date."},400);

  if (Object.keys(updates).length===1) return marketingJson({success:true,campaign:before,message:"No campaign changes were required."});

  const { data:updated,error:updateError }=await adminClient.from("marketing_campaigns").update(updates).eq("id",campaignId).select("*").single();
  if (updateError||!updated) {
    console.error("Marketing campaign update failed:",updateError?.message);
    return marketingJson({success:false,message:"Campaign changes could not be saved."},500);
  }
  if (events.length) {
    const {error:eventError}=await adminClient.from("marketing_campaign_events").insert(events.map(event=>({...event,campaign_id:campaignId,actor_user_id:result.access.user.id})));
    if (eventError) console.error("Marketing campaign audit insert failed:",eventError.message);
  }
  return marketingJson({success:true,campaign:updated,message:"Campaign plan updated."});
}
