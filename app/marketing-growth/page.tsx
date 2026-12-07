"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity, ArrowDownRight, ArrowUpRight, BadgePercent, BarChart3,
  CalendarDays, CheckCircle2, ChevronDown, CircleDollarSign, ClipboardList,
  ExternalLink, Eye, Filter, Gift, Globe2, LoaderCircle, LogOut,
  Megaphone, MousePointerClick, Plus, RefreshCw, Search, ShoppingBag,
  Target, TrendingUp, Users, WalletCards, X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Overview = {
  metrics: {
    totalCustomers: number;
    newCustomers30Days: number;
    totalOrders: number;
    orders90Days: number;
    orders90DayLimitReached: boolean;
    deliveredOrders90Days: number;
    deliveredOrders30Days: number;
    deliveredOrderValue90Days: number;
    deliveredOrderValue30Days: number;
    activeVendors: number;
    activeCampaigns: number;
    campaignReporting: {
      impressions: number; clicks: number; installs: number;
      redemptions: number; attributedOrders: number;
      attributedOrderValue: number; actualSpend: number;
      leads: number; newCustomers: number; vendorLeads: number; vendorSignups: number;
      riderLeads: number; riderSignups: number; referralSignups: number;
      loyaltyRedemptions: number; deliveryCreditsRedeemed: number;
      attributedContributionMargin: number;
    };
  };
  weekly: Array<{week:string;orders:number;delivered:number;orderValue:number}>;
};
type CampaignMetrics = {
  impressions:number;clicks:number;installs:number;redemptions:number;
  attributed_orders:number;attributed_order_value:number;actual_spend:number;
  leads:number;new_customers:number;vendor_leads:number;vendor_signups:number;
  rider_leads:number;rider_signups:number;referral_signups:number;
  loyalty_redemptions:number;delivery_credits_redeemed:number;
  attributed_contribution_margin:number;
};
type SocialAccount = {
  id:string;platform:string;display_name:string;handle:string;profile_url:string;
  connection_status:string;last_synced_at:string|null;last_error:string|null;
};
type Campaign = {
  id:string;name:string;objective:string;campaign_type:string;channel:string;
  status:string;target_audience:string|null;offer_description:string|null;
  promo_code:string|null;landing_url:string|null;start_date:string|null;
  end_date:string|null;planned_budget:number;created_at:string;updated_at:string;
  metrics:CampaignMetrics;reporting_days:number;
};

const supabase=createClient();
const money=(value:number)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(value);
const count=(value:number)=>Number(value??0).toLocaleString("en-NG");
const typeLabels:Record<string,string>={
 launch:"Launch campaign",acquisition:"Customer acquisition",customer_acquisition:"Customer acquisition",
 retention:"Customer retention",referral:"Referral programme",loyalty:"Loyalty programme",
 vendor_acquisition:"Vendor acquisition",rider_acquisition:"Rider acquisition",
 operational:"Rider / customer operations",social_media:"Social media campaign",
 paid_advertising:"Paid advertising",corporate_partnership:"Corporate partnership",
 gift_card:"Gift cards & rewards",promotion:"Promotion",vendor_spotlight:"Vendor spotlight",
 brand_awareness:"Brand awareness",other:"Other",
};
const channelLabels:Record<string,string>={
 in_app:"In-app",social_media:"Social media",email:"Email",whatsapp:"WhatsApp",
 influencer:"Influencer",paid_ads:"Paid ads",offline:"Offline",partner:"Partner",other:"Other",
};
const statusLabels:Record<string,string>={
 draft:"Draft",scheduled:"Scheduled",active:"Active",paused:"Paused",completed:"Completed",cancelled:"Cancelled",
};
function statusStyle(value:string){
 if(value==="active")return "bg-emerald-50 text-emerald-700 border-emerald-200";
 if(value==="scheduled")return "bg-blue-50 text-blue-700 border-blue-200";
 if(value==="paused")return "bg-amber-50 text-amber-800 border-amber-200";
 if(value==="completed")return "bg-slate-100 text-slate-600 border-slate-200";
 if(value==="cancelled")return "bg-red-50 text-red-700 border-red-200";
 return "bg-white text-slate-600 border-slate-200";
}
const blankCampaign={
 name:"",objective:"",campaign_type:"acquisition",channel:"in_app",status:"draft",
 target_audience:"",offer_description:"",promo_code:"",landing_url:"",
 start_date:"",end_date:"",planned_budget:"0",
};
const blankMetrics={
 metric_date:new Date().toISOString().slice(0,10),
 impressions:"0",clicks:"0",installs:"0",redemptions:"0",attributed_orders:"0",
 leads:"0",new_customers:"0",vendor_leads:"0",vendor_signups:"0",
 rider_leads:"0",rider_signups:"0",referral_signups:"0",loyalty_redemptions:"0",
 delivery_credits_redeemed:"0",attributed_order_value:"0",actual_spend:"0",
 attributed_contribution_margin:"0",source:"manual",source_reference:"",notes:"",
};
const socialPlatforms=[
 {id:"facebook",label:"Facebook",description:"MKH Page and community"},
 {id:"instagram",label:"Instagram",description:"Visual campaigns and Reels"},
 {id:"tiktok",label:"TikTok",description:"Short-form discovery"},
 {id:"youtube",label:"YouTube",description:"Video and launch storytelling"},
 {id:"x",label:"X",description:"Announcements and conversations"},
 {id:"linkedin",label:"LinkedIn",description:"Corporate partnerships"},
 {id:"whatsapp",label:"WhatsApp Business",description:"Customer enquiries and updates"},
 {id:"threads",label:"Threads",description:"Community conversation"},
 {id:"snapchat",label:"Snapchat",description:"Short-form awareness"},
 {id:"other",label:"Other",description:"Additional official channel"},
];
const growthPillars=[
 {title:"Customer acquisition",description:"App downloads, first orders, local awareness and conversion by launch territory."},
 {title:"Referral & loyalty",description:"Customer referrals, repeat orders, loyalty milestones and redemption tracking."},
 {title:"Vendor acquisition",description:"Vendor leads, applications, approved kitchens and cost per activated vendor."},
 {title:"Rider & customer operations",description:"Rider recruitment, customer education, service updates and operational adoption."},
 {title:"Social media strategy",description:"Content calendar, channel ownership, community response and organic reach."},
 {title:"Paid advertising",description:"Controlled Meta, TikTok, Google and other paid campaigns with CAC guardrails."},
 {title:"Corporate partnerships",description:"Workplace, estate, school, event and institutional partnership pipeline."},
 {title:"Gift cards & rewards",description:"Delivery credits, referral rewards and gift-card campaigns with redemption reporting."},
 {title:"Marketing budget & ROI",description:"Planned versus actual spend, CAC, ROAS and contribution-based return."},
];
const launchPhases=[
 {period:"Days 1–30",title:"Launch & awareness",items:["Finalise the first-100 customer delivery-credit rules and redemption QA","Publish launch announcement and local content calendar","Activate customer acquisition in the approved launch territories","Prepare vendor and rider recruitment creatives","Start daily acquisition, order and service-quality reporting"]},
 {period:"Days 31–60",title:"Acquire & activate",items:["Run referral and repeat-order campaigns after reward rules are approved","Expand vendor acquisition and track approved vendors by territory","Run rider supply and customer education campaigns","Test paid advertising in controlled budgets with CAC thresholds","Approach corporate and community partnership prospects"]},
 {period:"Days 61–90",title:"Retain & optimise",items:["Compare CAC, ROAS and contribution margin by channel","Scale the strongest customer and vendor acquisition sources","Optimise referral and loyalty journeys using redemption data","Build partner campaigns and vendor spotlight programmes","Publish a 90-day performance review and next-quarter budget"]},
];

export default function MarketingGrowthDashboard(){
 const router=useRouter();
 const [overview,setOverview]=useState<Overview|null>(null);
 const [campaigns,setCampaigns]=useState<Campaign[]>([]);
 const [socialAccounts,setSocialAccounts]=useState<SocialAccount[]>([]);
 const [showAddSocial,setShowAddSocial]=useState(false);
 const [socialBusy,setSocialBusy]=useState(false);
 const [socialForm,setSocialForm]=useState({platform:"instagram",display_name:"",handle:"",profile_url:""});
 const [agentName,setAgentName]=useState("Marketing & Growth");
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [statusFilter,setStatusFilter]=useState("all");
 const [typeFilter,setTypeFilter]=useState("all");
 const [search,setSearch]=useState("");
 const [showCreate,setShowCreate]=useState(false);
 const [selectedCampaign,setSelectedCampaign]=useState<Campaign|null>(null);
 const [showMetrics,setShowMetrics]=useState(false);
 const [campaignForm,setCampaignForm]=useState(blankCampaign);
 const [metricsForm,setMetricsForm]=useState(blankMetrics);

 const loadData=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const [overviewResponse,campaignResponse,socialResponse]=await Promise.all([
    fetch("/api/marketing-growth/overview",{cache:"no-store"}),
    fetch("/api/marketing-growth/campaigns?status=all&type=all",{cache:"no-store"}),
    fetch("/api/marketing-growth/social-accounts",{cache:"no-store"}),
   ]);
   const [overviewData,campaignData,socialData]=await Promise.all([
    overviewResponse.json().catch(()=>({})),
    campaignResponse.json().catch(()=>({})),
    socialResponse.json().catch(()=>({})),
   ]);
   if(overviewResponse.status===401||overviewResponse.status===403){
    setError(overviewData.message||"Marketing & Growth access is not assigned to this account.");
    if(overviewResponse.status===401)router.replace("/login");
    return;
   }
   if(!overviewResponse.ok||!overviewData.success)throw new Error(overviewData.message||"Growth analytics could not be loaded.");
   if(!campaignResponse.ok||!campaignData.success)throw new Error(campaignData.message||"Campaign plans could not be loaded.");
   if(!socialResponse.ok||!socialData.success)throw new Error(socialData.message||"MKH social profiles could not be loaded.");
   setOverview(overviewData);
   setCampaigns(campaignData.campaigns??[]);
   setSocialAccounts(socialData.accounts??[]);
   const {data:{user}}=await supabase.auth.getUser();
   if(user?.id){
    const {data:profile}=await supabase.from("profiles").select("full_name,email").eq("id",user.id).maybeSingle();
    setAgentName(profile?.full_name||profile?.email||"Marketing & Growth");
   }
  }catch(err){
   setError(err instanceof Error?err.message:"Growth information could not be loaded.");
  }finally{setLoading(false);}
 },[router]);

 useEffect(()=>{void loadData();},[loadData]);

 async function createCampaign(event:React.FormEvent){
  event.preventDefault();setBusy(true);setError("");setNotice("");
  try{
   const response=await fetch("/api/marketing-growth/campaigns",{
    method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",
    body:JSON.stringify({...campaignForm,planned_budget:Number(campaignForm.planned_budget)}),
   });
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.success)throw new Error(result.message||"Campaign plan could not be saved.");
   setNotice(result.message||"Campaign plan created.");
   setCampaignForm(blankCampaign);setShowCreate(false);
   await loadData();
  }catch(err){setError(err instanceof Error?err.message:"Campaign plan could not be saved.");}
  finally{setBusy(false);}
 }

 async function updateCampaignStatus(campaign:Campaign,status:string){
  setBusy(true);setError("");setNotice("");
  try{
   const response=await fetch(`/api/marketing-growth/campaigns/${campaign.id}`,{
    method:"PATCH",headers:{"Content-Type":"application/json"},cache:"no-store",
    body:JSON.stringify({status}),
   });
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.success)throw new Error(result.message||"Campaign status could not be updated.");
   setNotice(result.message||"Campaign status updated.");
   await loadData();
  }catch(err){setError(err instanceof Error?err.message:"Campaign status could not be updated.");}
  finally{setBusy(false);}
 }

 async function recordMetrics(event:React.FormEvent){
  event.preventDefault();if(!selectedCampaign)return;
  setBusy(true);setError("");setNotice("");
  try{
   const response=await fetch(`/api/marketing-growth/campaigns/${selectedCampaign.id}/metrics`,{
    method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",
    body:JSON.stringify({
     ...metricsForm,
     impressions:Number(metricsForm.impressions),clicks:Number(metricsForm.clicks),
     installs:Number(metricsForm.installs),redemptions:Number(metricsForm.redemptions),
     attributed_orders:Number(metricsForm.attributed_orders),
     leads:Number(metricsForm.leads),new_customers:Number(metricsForm.new_customers),
     vendor_leads:Number(metricsForm.vendor_leads),vendor_signups:Number(metricsForm.vendor_signups),
     rider_leads:Number(metricsForm.rider_leads),rider_signups:Number(metricsForm.rider_signups),
     referral_signups:Number(metricsForm.referral_signups),loyalty_redemptions:Number(metricsForm.loyalty_redemptions),
     delivery_credits_redeemed:Number(metricsForm.delivery_credits_redeemed),
     attributed_order_value:Number(metricsForm.attributed_order_value),
     actual_spend:Number(metricsForm.actual_spend),
     attributed_contribution_margin:Number(metricsForm.attributed_contribution_margin),
    }),
   });
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.success)throw new Error(result.message||"Campaign report could not be saved.");
   setNotice(result.message||"Campaign report saved.");
   setShowMetrics(false);setMetricsForm(blankMetrics);
   await loadData();
  }catch(err){setError(err instanceof Error?err.message:"Campaign report could not be saved.");}
  finally{setBusy(false);}
 }

 async function addSocialProfile(event:React.FormEvent){
  event.preventDefault();setSocialBusy(true);setError("");setNotice("");
  try{
   const response=await fetch("/api/marketing-growth/social-accounts",{
    method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",
    body:JSON.stringify(socialForm),
   });
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.success)throw new Error(result.message||"Social profile could not be be added.");
   setSocialAccounts(current=>[...current,result.account].sort((a,b)=>a.platform.localeCompare(b.platform)));
   setSocialForm({platform:"instagram",display_name:"",handle:"",profile_url:""});
   setShowAddSocial(false);
   setNotice(result.message||"Social profile added.");
  }catch(err){setError(err instanceof Error?err.message:"Social profile could not be added.");}
  finally{setSocialBusy(false);}
 }

 async function removeSocialProfile(account:SocialAccount){
  if(!window.confirm("Remove @" + account.handle + " from the MKH dashboard?"))return;
  setSocialBusy(true);setError("");setNotice("");
  try{
   const response=await fetch("/api/marketing-growth/social-accounts/" + account.id,{method:"DELETE",cache:"no-store"});
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.success)throw new Error(result.message||"Social profile could not be removed.");
   setSocialAccounts(current=>current.filter(item=>item.id!==account.id));
   setNotice(result.message||"Social profile removed.");
  }catch(err){setError(err instanceof Error?err.message:"Social profile could not be removed.");}
  finally{setSocialBusy(false);}
 }

 async function signOut(){await supabase.auth.signOut();router.replace("/login");}

 const visibleCampaigns=campaigns.filter(campaign=>
  (statusFilter==="all"||campaign.status===statusFilter)&&
  (typeFilter==="all"||campaign.campaign_type===typeFilter)&&
  (!search.trim()||[campaign.name,campaign.objective,campaign.promo_code,campaign.target_audience]
   .some(value=>String(value??"").toLowerCase().includes(search.trim().toLowerCase())))
 );
 const m=overview?.metrics;
 const globalMetrics=m?.campaignReporting;
 const reportedSpend=Number(globalMetrics?.actualSpend??0);
 const blendedCac=Number(globalMetrics?.newCustomers??0)>0?reportedSpend/Number(globalMetrics?.newCustomers):null;
 const vendorCac=Number(globalMetrics?.vendorSignups??0)>0?reportedSpend/Number(globalMetrics?.vendorSignups):null;
 const riderCac=Number(globalMetrics?.riderSignups??0)>0?reportedSpend/Number(globalMetrics?.riderSignups):null;
 const roas=reportedSpend>0?Number(globalMetrics?.attributedOrderValue??0)/reportedSpend:null;
 const contributionRoi=reportedSpend>0?((Number(globalMetrics?.attributedContributionMargin??0)-reportedSpend)/reportedSpend)*100:null;

 return(
  <main className="mkh-brand-font min-h-screen bg-[#F4F6FA] text-[#0F172A]">
   <div className="mx-auto min-h-screen max-w-[1600px]">
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
     <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-7">
      <div className="flex min-w-0 items-center gap-3">
       <div className="w-32 shrink-0 rounded-lg bg-white p-1 sm:w-40"><Image src="/logo.png" alt="Mammy Kitchen Hub" width={700} height={280} priority className="h-auto w-full object-contain"/></div>
       <div className="hidden border-l border-slate-200 pl-4 sm:block"><p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#F97316]">MKH Workspaces</p><p className="text-sm font-bold">Marketing & Growth</p></div>
      </div>
      <div className="flex items-center gap-2 sm:gap-4">
       <div className="hidden text-right sm:block"><p className="text-sm font-bold">{agentName}</p><p className="text-xs text-slate-500">Growth team access</p></div>
       <button onClick={()=>void loadData()} disabled={loading} aria-label="Refresh dashboard" className="rounded-xl border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-50"><RefreshCw className={`h-4 w-4 ${loading?"animate-spin":""}`}/></button>
       <button onClick={signOut} className="inline-flex items-center gap-2 rounded-xl bg-[#0F172A] px-3 py-2.5 text-xs font-bold text-white hover:bg-slate-800"><LogOut className="h-4 w-4"/><span className="hidden sm:inline">Sign out</span></button>
      </div>
     </div>
    </header>

    <div className="px-4 py-5 sm:px-7 sm:py-7">
     <div className="mb-6 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
      <div><p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#F97316]">Customer acquisition · retention · campaign planning</p><h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">Marketing & Growth</h1><p className="mt-1 text-sm text-slate-500">Measure marketplace activity and organise MKH growth campaigns.</p></div>
      <button onClick={()=>setShowCreate(true)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F97316] px-5 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-orange-600"><Plus className="h-4 w-4"/>Create campaign plan</button>
     </div>

     {error&&<div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
     {notice&&<div role="status" className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}

     <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
      <Target className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"/>
      <div><p className="text-sm font-extrabold text-amber-900">Campaign planning and reporting workspace</p><p className="mt-1 text-xs leading-5 text-amber-900">Campaign plans and manually reported figures are stored here. Creating or activating a plan does not apply discounts at checkout, issue wallet or gift-card value, send emails or WhatsApp messages, or connect to advertising platforms. Those integrations need separate implementation and testing.</p></div>
     </div>

     <section className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Metric title="Registered customers" value={count(m?.totalCustomers??0)} subtitle="MKH customer profiles" icon={<Users className="h-5 w-5"/>} tint="orange"/>
      <Metric title="New customers · 30 days" value={count(m?.newCustomers30Days??0)} subtitle="Based on profile creation date" icon={<ArrowUpRight className="h-5 w-5"/>} tint="green"/>
      <Metric title="Orders · last 90 days" value={count(m?.orders90Days??0)} subtitle="All order statuses" icon={<ShoppingBag className="h-5 w-5"/>} tint="blue"/>
      <Metric title="Active vendors" value={count(m?.activeVendors??0)} subtitle="Vendor records marked active" icon={<Globe2 className="h-5 w-5"/>} tint="purple"/>
      <Metric title="Delivered orders · 30 days" value={count(m?.deliveredOrders30Days??0)} subtitle="Order status = delivered" icon={<CheckCircle2 className="h-5 w-5"/>} tint="green"/>
      <Metric title="Delivered order value · 30 days" value={money(m?.deliveredOrderValue30Days??0)} subtitle="Sum of delivered orders.total" icon={<CircleDollarSign className="h-5 w-5"/>} tint="orange"/>
      <Metric title="Campaign plans active" value={count(m?.activeCampaigns??0)} subtitle="Plans marked active" icon={<Megaphone className="h-5 w-5"/>} tint="blue"/>
      <Metric title="Attributed orders reported" value={count(globalMetrics?.attributedOrders??0)} subtitle="Campaign reporting records" icon={<BarChart3 className="h-5 w-5"/>} tint="purple"/>
     </section>

     <section className="mb-6 grid gap-5 xl:grid-cols-[1.05fr_0.95fr]">
      <div className="rounded-2xl border border-[#F97316]/30 bg-white p-5 shadow-sm">
       <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#F97316]">MKH launch offer blueprint</p><h2 className="mt-1 text-xl font-extrabold">First 100 customers · ₦2,000 Delivery Credit</h2></div>
        <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[10px] font-extrabold text-amber-800">Draft proposal</span>
       </div>
       <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-semibold text-slate-500">Eligible customers</p><p className="mt-1 text-2xl font-extrabold">100</p></div>
        <div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-semibold text-slate-500">Credit per customer</p><p className="mt-1 text-2xl font-extrabold">₦2,000</p></div>
       </div>
       <div className="mt-3 rounded-xl border border-slate-200 p-3"><p className="text-[10px] font-semibold text-slate-500">Maximum planned credit exposure</p><p className="mt-1 text-2xl font-extrabold text-[#F97316]">₦200,000</p><p className="mt-1 text-[10px] leading-4 text-slate-500">100 × ₦2,000, assuming all eligible customers redeem the full credit. This is a planning ceiling, not a committed expense or issued reward.</p></div>
       <p className="mt-3 text-xs leading-5 text-slate-600">Proposed purpose: encourage the first 100 customers to download MKH and place their first qualifying order. Eligibility, expiry, one-time use, territory rules and the wallet / checkout redemption mechanism must be approved and tested before activation.</p>
       <div className="mt-4 flex flex-wrap items-center justify-between gap-2"><span className="text-[10px] font-bold text-amber-700">Not activated · No credits issued</span><button onClick={()=>{setCampaignForm({...blankCampaign,name:"First 100 customers — ₦2,000 delivery credit",objective:"Acquire the first 100 MKH customers by offering a ₦2,000 delivery credit for each eligible customer's first qualifying order. Final eligibility, expiry and redemption rules require approval.",campaign_type:"launch",channel:"in_app",planned_budget:"200000",offer_description:"Proposed maximum exposure: ₦200,000 (100 customers × ₦2,000). Planning only; do not issue or redeem credits until the approved rewards and checkout workflow is implemented."});setShowCreate(true);}} className="rounded-xl bg-[#F97316] px-4 py-2.5 text-xs font-extrabold text-white">Create launch campaign plan</button></div>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
       <div className="mb-3"><p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#F97316]">Growth strategy</p><h2 className="mt-1 text-xl font-extrabold">MKH marketing workstreams</h2><p className="mt-1 text-xs text-slate-500">The campaign register should classify and report against each of these pillars.</p></div>
       <div className="grid gap-2 sm:grid-cols-2">
        {growthPillars.map((pillar,index)=><div key={pillar.title} className="rounded-xl bg-slate-50 p-3"><div className="flex items-center gap-2"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F172A] text-[10px] font-extrabold text-white">{index+1}</span><h3 className="text-xs font-extrabold">{pillar.title}</h3></div><p className="mt-2 text-[10px] leading-4 text-slate-500">{pillar.description}</p></div>)}
       </div>
      </div>
     </section>

     <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#F97316]">Launch roadmap</p><h2 className="mt-1 text-xl font-extrabold">30 / 60 / 90-day marketing plan</h2><p className="mt-1 text-xs text-slate-500">A phased launch checklist; day counts begin from the approved campaign start date.</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-bold text-slate-500">Planning framework</span></div>
      <div className="grid gap-3 lg:grid-cols-3">
       {launchPhases.map(phase=><div key={phase.period} className="rounded-xl border border-slate-200 p-4"><p className="text-[10px] font-extrabold uppercase tracking-[0.15em] text-[#F97316]">{phase.period}</p><h3 className="mt-1 font-extrabold">{phase.title}</h3><ul className="mt-3 space-y-2">{phase.items.map(item=><li key={item} className="flex gap-2 text-xs leading-5 text-slate-600"><span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#D4AF37]"/>{item}</li>)}</ul></div>)}
      </div>
     </section>

     <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#F97316]">Official channels</p><h2 className="mt-1 text-xl font-extrabold">MKH Social Media Accounts</h2><p className="mt-1 text-xs text-slate-500">Register the approved MKH profiles here. Profile links are different from authorised provider API connections.</p></div><button onClick={()=>setShowAddSocial(value=>!value)} className="inline-flex items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-xs font-extrabold text-white"><Plus className="h-4 w-4"/>{showAddSocial?"Close form":"Add official handle"}</button></div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
       {socialPlatforms.map(platform=>{
        const accounts=socialAccounts.filter(account=>account.platform===platform.id);
        return <div key={platform.id} className="rounded-xl border border-slate-200 p-3">
         <div className="flex items-center justify-between gap-2"><h3 className="text-xs font-extrabold">{platform.label}</h3><span className={`rounded-full px-2 py-1 text-[9px] font-extrabold ${accounts.some(a=>a.connection_status==="oauth_connected")?"bg-emerald-50 text-emerald-700":accounts.length?"bg-amber-50 text-amber-800":"bg-slate-100 text-slate-500"}`}>{accounts.some(a=>a.connection_status==="oauth_connected")?"API connected":accounts.length?"Profile added":"Not added"}</span></div>
         <p className="mt-1 text-[10px] text-slate-500">{platform.description}</p>
         {accounts.length?accounts.map(account=><div key={account.id} className="mt-3 border-t border-slate-100 pt-2"><p className="truncate text-xs font-bold">@{account.handle}</p><p className="mt-1 text-[9px] text-slate-500">{account.connection_status==="oauth_connected"?"Authorised API account":"Profile link only · API not authorised"}</p><div className="mt-2 flex items-center justify-between gap-2"><a href={account.profile_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[10px] font-bold text-[#F97316]">Open profile <ExternalLink className="h-3 w-3"/></a><button disabled={socialBusy} onClick={()=>void removeSocialProfile(account)} className="text-[10px] font-semibold text-red-600 disabled:opacity-50">Remove</button></div></div>):<p className="mt-3 border-t border-slate-100 pt-2 text-[10px] text-slate-400">Official profile link not yet recorded</p>}
        </div>;
       })}
      </div>
      {showAddSocial&&<form onSubmit={addSocialProfile} className="mt-4 grid gap-3 rounded-xl border border-orange-200 bg-orange-50/40 p-4 sm:grid-cols-2 xl:grid-cols-4">
       <label className="text-xs font-bold text-slate-600">Platform<select value={socialForm.platform} onChange={event=>setSocialForm(old=>({...old,platform:event.target.value}))} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">{socialPlatforms.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
       <label className="text-xs font-bold text-slate-600">Account / page name<input required maxLength={120} value={socialForm.display_name} onChange={event=>setSocialForm(old=>({...old,display_name:event.target.value}))} placeholder="Mammy Kitchen Hub" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"/></label>
       <label className="text-xs font-bold text-slate-600">Handle<input required maxLength={80} value={socialForm.handle} onChange={event=>setSocialForm(old=>({...old,handle:event.target.value.replace(/^@+/,"")}))} placeholder="mkh handle" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"/></label>
       <label className="text-xs font-bold text-slate-600">Official profile URL<input required type="url" value={socialForm.profile_url} onChange={event=>setSocialForm(old=>({...old,profile_url:event.target.value}))} placeholder="https://www.instagram.com/..." className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"/></label>
       <div className="sm:col-span-2 xl:col-span-4 flex flex-wrap items-center justify-between gap-2"><p className="text-[10px] leading-4 text-slate-500">Only register accounts owned or controlled by MKH. Do not enter passwords, API keys or access tokens here.</p><button type="submit" disabled={socialBusy} className="rounded-xl bg-[#F97316] px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-50">{socialBusy?"Saving…":"Save official profile"}</button></div>
      </form>}
     </section>

     <section className="mb-6 grid gap-5 xl:grid-cols-[1.25fr_0.75fr]">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
       <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-extrabold">Marketplace activity trend</h2><p className="text-xs text-slate-500">Weekly order counts · last 90 days</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-bold text-slate-500">MKH Production data</span></div>
       {loading?<p className="py-8 text-center text-sm text-slate-400">Loading analytics…</p>:
        !overview?.weekly.length?<p className="py-8 text-center text-sm text-slate-400">No order activity found in this period.</p>:
        <div className="space-y-3">{overview.weekly.slice(-12).map(row=>{
         const maximum=Math.max(1,...overview.weekly.map(item=>item.orders));
         const width=Math.round(row.orders/maximum*100);
         return <div key={row.week} className="grid grid-cols-[76px_minmax(0,1fr)_54px] items-center gap-3">
          <span className="text-[11px] font-semibold text-slate-500">{new Date(row.week+"T00:00:00Z").toLocaleDateString("en-NG",{day:"numeric",month:"short"})}</span>
          <div className="h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#F97316]" style={{width:`${width}%`}}/></div>
          <span className="text-right text-xs font-extrabold tabular-nums">{row.orders}</span>
         </div>;
        })}</div>}
       {m?.orders90DayLimitReached&&<p className="mt-3 text-[11px] text-amber-700">The 90-day order list reached its 5,000-row reporting limit; counts and value may be incomplete for this period.</p>}
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
       <h2 className="font-extrabold">Reported campaign activity</h2><p className="mt-1 text-xs text-slate-500">Sum of saved campaign reports</p>
       <div className="mt-5 grid grid-cols-2 gap-3">
        <ReportMetric label="Impressions" value={count(globalMetrics?.impressions??0)}/>
        <ReportMetric label="Clicks" value={count(globalMetrics?.clicks??0)}/>
        <ReportMetric label="App installs" value={count(globalMetrics?.installs??0)}/>
        <ReportMetric label="Redemptions" value={count(globalMetrics?.redemptions??0)}/>
        <ReportMetric label="Attributed order value" value={money(globalMetrics?.attributedOrderValue??0)}/>
        <ReportMetric label="Reported spend" value={money(globalMetrics?.actualSpend??0)}/>
       </div>
       <p className="mt-4 text-[11px] leading-5 text-slate-400">Figures are entered manually or imported from reports. They are not live connections to advertising or messaging platforms.</p>
      </div>
     </section>

     <section className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Metric title="Blended customer CAC" value={blendedCac===null?"—":money(blendedCac)} subtitle="Reported campaign spend ÷ new customers acquired" icon={<Users className="h-5 w-5"/>} tint="orange"/>
      <Metric title="Vendor acquisition cost" value={vendorCac===null?"—":money(vendorCac)} subtitle="Reported spend ÷ vendor sign-ups (blended proxy)" icon={<ShoppingBag className="h-5 w-5"/>} tint="blue"/>
      <Metric title="Rider acquisition cost" value={riderCac===null?"—":money(riderCac)} subtitle="Reported spend ÷ rider sign-ups (blended proxy)" icon={<Users className="h-5 w-5"/>} tint="green"/>
      <Metric title="Return on ad spend" value={roas===null?"—":roas.toFixed(2)+"×"} subtitle="Attributed order value ÷ actual spend" icon={<TrendingUp className="h-5 w-5"/>} tint="purple"/>
      <Metric title="Reported lead volume" value={count(globalMetrics?.leads??0)} subtitle="Manual or imported campaign reports" icon={<Target className="h-5 w-5"/>} tint="blue"/>
      <Metric title="Referral sign-ups" value={count(globalMetrics?.referralSignups??0)} subtitle="Campaign-attributed referral sign-ups" icon={<Users className="h-5 w-5"/>} tint="green"/>
      <Metric title="Delivery credits redeemed" value={count(globalMetrics?.deliveryCreditsRedeemed??0)} subtitle="Reported redemptions only" icon={<Gift className="h-5 w-5"/>} tint="orange"/>
      <Metric title="Contribution ROI" value={contributionRoi===null?"—":contributionRoi.toFixed(1)+"%"} subtitle="(Attributed contribution margin − spend) ÷ spend" icon={<CircleDollarSign className="h-5 w-5"/>} tint="purple"/>
     </section>
     <p className="mb-6 text-[10px] leading-4 text-slate-400">These KPIs use reported values. CAC remains provisional until customer acquisition is attributed to each channel. Vendor and rider acquisition costs currently use total reported campaign spend as a blended proxy. Contribution ROI requires contribution-margin reporting; ROAS is not the same as profit.</p>

     <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 p-4 sm:p-5">
       <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
        <div><h2 className="font-extrabold">Campaign register</h2><p className="text-xs text-slate-500">{campaigns.length} campaign plans recorded</p></div>
        <div className="flex flex-col gap-2 sm:flex-row">
         <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"/><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search campaigns" className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-xs outline-none focus:border-[#F97316] sm:w-52"/></div>
         <select value={statusFilter} onChange={event=>setStatusFilter(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"><option value="all">All statuses</option>{Object.entries(statusLabels).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select>
         <select value={typeFilter} onChange={event=>setTypeFilter(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"><option value="all">All campaign types</option>{Object.entries(typeLabels).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select>
        </div>
       </div>
      </div>
      {loading?<div className="p-12 text-center text-sm text-slate-400"><LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin"/>Loading campaigns…</div>:
       !visibleCampaigns.length?<div className="px-6 py-14 text-center"><Megaphone className="mx-auto h-10 w-10 text-slate-300"/><h3 className="mt-3 font-extrabold">No campaign plans yet</h3><p className="mt-1 text-sm text-slate-500">Create the first MKH marketing campaign plan to start organising Growth activity.</p><button onClick={()=>setShowCreate(true)} className="mt-4 rounded-xl bg-[#F97316] px-4 py-2.5 text-xs font-extrabold text-white"><Plus className="mr-1 inline h-4 w-4"/>Create campaign</button></div>:
       <div className="divide-y divide-slate-100">{visibleCampaigns.map(campaign=><div key={campaign.id} className="grid gap-4 p-4 sm:p-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(220px,0.7fr)] xl:items-center">
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="font-extrabold">{campaign.name}</h3><span className={`rounded-full border px-2 py-1 text-[10px] font-bold ${statusStyle(campaign.status)}`}>{statusLabels[campaign.status]??campaign.status}</span></div><p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">{campaign.objective}</p><div className="mt-2 flex flex-wrap gap-2 text-[10px] font-semibold text-slate-400"><span>{typeLabels[campaign.campaign_type]??campaign.campaign_type}</span><span>·</span><span>{channelLabels[campaign.channel]??campaign.channel}</span>{campaign.promo_code&&<><span>·</span><span>Code: {campaign.promo_code}</span></>}</div></div>
        <div className="grid grid-cols-2 gap-2 text-xs"><div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-400">Planned budget</p><p className="mt-1 font-extrabold">{money(Number(campaign.planned_budget))}</p></div><div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-400">Reported orders</p><p className="mt-1 font-extrabold">{count(campaign.metrics.attributed_orders)}</p></div><div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-400">Reported spend</p><p className="mt-1 font-extrabold">{money(campaign.metrics.actual_spend)}</p></div><div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-400">Reporting days</p><p className="mt-1 font-extrabold">{count(campaign.reporting_days)}</p></div></div>
        <div className="flex flex-wrap items-center gap-2 xl:justify-end"><select disabled={busy} value={campaign.status} onChange={event=>void updateCampaignStatus(campaign,event.target.value)} className="min-w-28 rounded-lg border border-slate-200 bg-white px-2 py-2 text-[11px] font-bold"><option value="draft">Draft</option><option value="scheduled">Scheduled</option><option value="active">Active</option><option value="paused">Paused</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select><button onClick={()=>{setSelectedCampaign(campaign);setMetricsForm(blankMetrics);setShowMetrics(true);}} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-3 py-2 text-[11px] font-bold text-white hover:bg-slate-800"><BarChart3 className="h-3.5 w-3.5"/>Record results</button></div>
       </div>)}</div>}
     </section>
     <footer className="mt-7 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 py-4 text-[10px] font-semibold tracking-wide text-slate-400"><span>MAMMY KITCHEN HUB · MARKETING & GROWTH</span><span>GOOD FOOD. <span className="text-[#F97316]">GREAT EXPERIENCE.</span></span></footer>
    </div>
   </div>

   {showCreate&&<Modal title="Create campaign plan" onClose={()=>setShowCreate(false)}>
    <form onSubmit={createCampaign} className="space-y-4">
     <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Campaign name *"><input required minLength={3} maxLength={160} value={campaignForm.name} onChange={event=>setCampaignForm(old=>({...old,name:event.target.value}))} placeholder="e.g. New customer welcome"/></Field>
      <Field label="Campaign type"><select value={campaignForm.campaign_type} onChange={event=>setCampaignForm(old=>({...old,campaign_type:event.target.value}))}>{Object.entries(typeLabels).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select></Field>
      <Field label="Main channel"><select value={campaignForm.channel} onChange={event=>setCampaignForm(old=>({...old,channel:event.target.value}))}>{Object.entries(channelLabels).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select></Field>
      <Field label="Starting status"><select value={campaignForm.status} onChange={event=>setCampaignForm(old=>({...old,status:event.target.value}))}><option value="draft">Draft</option><option value="scheduled">Scheduled</option></select></Field>
      <Field label="Start date"><input type="date" value={campaignForm.start_date} onChange={event=>setCampaignForm(old=>({...old,start_date:event.target.value}))}/></Field>
      <Field label="End date"><input type="date" value={campaignForm.end_date} onChange={event=>setCampaignForm(old=>({...old,end_date:event.target.value}))}/></Field>
      <Field label="Planned budget (NGN)"><input type="number" min="0" step="0.01" value={campaignForm.planned_budget} onChange={event=>setCampaignForm(old=>({...old,planned_budget:event.target.value}))}/></Field>
      <Field label="Promo code (planning reference)"><input maxLength={60} value={campaignForm.promo_code} onChange={event=>setCampaignForm(old=>({...old,promo_code:event.target.value.toUpperCase()}))} placeholder="Optional"/></Field>
     </div>
     <Field label="Campaign objective *"><textarea required minLength={3} maxLength={1200} rows={3} value={campaignForm.objective} onChange={event=>setCampaignForm(old=>({...old,objective:event.target.value}))} placeholder="What customer or business outcome should this campaign support?"/></Field>
     <Field label="Target audience"><textarea rows={2} maxLength={500} value={campaignForm.target_audience} onChange={event=>setCampaignForm(old=>({...old,target_audience:event.target.value}))} placeholder="Describe the intended audience"/></Field>
     <Field label="Offer or creative notes"><textarea rows={2} maxLength={1200} value={campaignForm.offer_description} onChange={event=>setCampaignForm(old=>({...old,offer_description:event.target.value}))} placeholder="Record draft offer and important conditions"/></Field>
     <Field label="Campaign landing page URL"><input type="url" value={campaignForm.landing_url} onChange={event=>setCampaignForm(old=>({...old,landing_url:event.target.value}))} placeholder="https://…"/></Field>
     <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">Saving a campaign plan does not publish an offer, change checkout prices, issue a gift card or credit a wallet. The first-100 customer offer remains a draft until its eligibility, expiry, single-use rules and checkout redemption workflow are approved and implemented.</p>
     <div className="flex justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={()=>setShowCreate(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600">Cancel</button><button type="submit" disabled={busy} className="rounded-xl bg-[#F97316] px-5 py-2.5 text-xs font-extrabold text-white disabled:opacity-50">{busy?"Saving…":"Save campaign plan"}</button></div>
    </form>
   </Modal>}

   {showMetrics&&selectedCampaign&&<Modal title={`Record campaign results · ${selectedCampaign.name}`} onClose={()=>setShowMetrics(false)}>
    <form onSubmit={recordMetrics} className="space-y-4">
     <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Reporting date *"><input type="date" required value={metricsForm.metric_date} onChange={event=>setMetricsForm(old=>({...old,metric_date:event.target.value}))}/></Field>
      <Field label="Source"><select value={metricsForm.source} onChange={event=>setMetricsForm(old=>({...old,source:event.target.value}))}><option value="manual">Manual entry</option><option value="platform_report">Advertising platform report</option><option value="partner_report">Partner report</option><option value="imported">Imported report</option></select></Field>
      {(["impressions","clicks","installs","redemptions","attributed_orders","leads","new_customers","vendor_leads","vendor_signups","rider_leads","rider_signups","referral_signups","loyalty_redemptions","delivery_credits_redeemed"] as const).map(key=><Field key={key} label={key.replaceAll("_"," ")}><input type="number" min="0" step="1" value={metricsForm[key]} onChange={event=>setMetricsForm(old=>({...old,[key]:event.target.value}))}/></Field>)}
      <Field label="Attributed order value (NGN)"><input type="number" min="0" step="0.01" value={metricsForm.attributed_order_value} onChange={event=>setMetricsForm(old=>({...old,attributed_order_value:event.target.value}))}/></Field>
      <Field label="Actual campaign spend (NGN)"><input type="number" min="0" step="0.01" value={metricsForm.actual_spend} onChange={event=>setMetricsForm(old=>({...old,actual_spend:event.target.value}))}/></Field>
      <Field label="Attributed contribution margin (NGN)"><input type="number" min="0" step="0.01" value={metricsForm.attributed_contribution_margin} onChange={event=>setMetricsForm(old=>({...old,attributed_contribution_margin:event.target.value}))}/></Field>
      <Field label="Source reference (optional)"><input maxLength={200} value={metricsForm.source_reference} onChange={event=>setMetricsForm(old=>({...old,source_reference:event.target.value}))} placeholder="Report name, link or reference"/></Field>
     </div>
     <Field label="Reporting notes"><textarea rows={3} maxLength={1200} value={metricsForm.notes} onChange={event=>setMetricsForm(old=>({...old,notes:event.target.value}))} placeholder="Add context for the recorded figures"/></Field>
     <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-600">Figures are stored with their source label. Registered profile links do not yet provide live Meta, TikTok, YouTube, X or LinkedIn analytics. Platform authorisation and API access are a separate connection step.</p>
     <div className="flex justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={()=>setShowMetrics(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600">Cancel</button><button type="submit" disabled={busy} className="rounded-xl bg-[#0F172A] px-5 py-2.5 text-xs font-extrabold text-white disabled:opacity-50">{busy?"Saving…":"Save report"}</button></div>
    </form>
   </Modal>}
  </main>
 );
}

function Metric({title,value,subtitle,icon,tint}:{title:string;value:string;subtitle:string;icon:React.ReactNode;tint:string}){
 const styles:Record<string,string>={orange:"bg-orange-50 text-orange-600",green:"bg-emerald-50 text-emerald-700",blue:"bg-blue-50 text-blue-700",purple:"bg-purple-50 text-purple-700"};
 return <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div className="flex items-start justify-between gap-2"><p className="text-xs font-bold text-slate-500">{title}</p><span className={`rounded-xl p-2 ${styles[tint]??styles.orange}`}>{icon}</span></div><p className="mt-3 text-2xl font-extrabold tabular-nums sm:text-3xl">{value}</p><p className="mt-1 text-[10px] leading-4 text-slate-400">{subtitle}</p></div>;
}
function ReportMetric({label,value}:{label:string;value:string}){
 return <div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-semibold capitalize text-slate-400">{label}</p><p className="mt-1 text-base font-extrabold tabular-nums">{value}</p></div>;
}
function Field({label,children}:{label:string;children:React.ReactNode}){
 return <label className="block text-xs font-bold capitalize text-slate-600">{label}<div className="mt-1.5 [&_input]:w-full [&_input]:rounded-xl [&_input]:border [&_input]:border-slate-200 [&_input]:px-3 [&_input]:py-2.5 [&_input]:text-sm [&_input]:font-medium [&_input]:outline-none [&_input]:focus:border-[#F97316] [&_select]:w-full [&_select]:rounded-xl [&_select]:border [&_select]:border-slate-200 [&_select]:bg-white [&_select]:px-3 [&_select]:py-2.5 [&_select]:text-sm [&_textarea]:w-full [&_textarea]:resize-y [&_textarea]:rounded-xl [&_textarea]:border [&_textarea]:border-slate-200 [&_textarea]:p-3 [&_textarea]:text-sm [&_textarea]:outline-none">{children}</div></label>;
}
function Modal({title,onClose,children}:{title:string;onClose:()=>void;children:React.ReactNode}){
 return <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-3 sm:p-6" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}><div className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl"><div className="sticky top-0 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-4"><h2 className="text-lg font-extrabold">{title}</h2><button onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5"/></button></div><div className="p-5">{children}</div></div></div>;
}
