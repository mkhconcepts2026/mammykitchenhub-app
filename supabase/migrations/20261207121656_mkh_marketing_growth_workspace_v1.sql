begin;

create table if not exists public.marketing_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 160),
  objective text not null check (char_length(btrim(objective)) between 3 and 1200),
  campaign_type text not null check (campaign_type in (
    'acquisition','retention','referral','gift_card','promotion',
    'vendor_spotlight','brand_awareness','other'
  )),
  channel text not null check (channel in (
    'in_app','social_media','email','whatsapp','influencer',
    'paid_ads','offline','partner','other'
  )),
  status text not null default 'draft' check (status in (
    'draft','scheduled','active','paused','completed','cancelled'
  )),
  target_audience text,
  offer_description text,
  promo_code text,
  landing_url text,
  start_date date,
  end_date date,
  planned_budget numeric(14,2) not null default 0 check (planned_budget >= 0),
  owner_user_id uuid references public.profiles(id) on delete set null,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint marketing_campaign_dates check (
    start_date is null or end_date is null or end_date >= start_date
  )
);

create index if not exists idx_marketing_campaigns_status_dates
  on public.marketing_campaigns(status, start_date, end_date);
create index if not exists idx_marketing_campaigns_owner
  on public.marketing_campaigns(owner_user_id, updated_at desc);
create index if not exists idx_marketing_campaigns_created
  on public.marketing_campaigns(created_at desc);

create table if not exists public.marketing_campaign_metrics (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.marketing_campaigns(id) on delete cascade,
  metric_date date not null,
  impressions bigint not null default 0 check (impressions >= 0),
  clicks bigint not null default 0 check (clicks >= 0),
  installs bigint not null default 0 check (installs >= 0),
  redemptions bigint not null default 0 check (redemptions >= 0),
  attributed_orders bigint not null default 0 check (attributed_orders >= 0),
  attributed_order_value numeric(14,2) not null default 0 check (attributed_order_value >= 0),
  actual_spend numeric(14,2) not null default 0 check (actual_spend >= 0),
  source text not null default 'manual' check (source in ('manual','platform_report','partner_report','imported')),
  source_reference text,
  notes text,
  recorded_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(campaign_id, metric_date, source)
);

create index if not exists idx_marketing_campaign_metrics_campaign_date
  on public.marketing_campaign_metrics(campaign_id, metric_date desc);

create table if not exists public.marketing_campaign_events (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.marketing_campaigns(id) on delete cascade,
  actor_user_id uuid references public.profiles(id) on delete set null,
  event_type text not null check (event_type in (
    'campaign_created','campaign_updated','status_changed','metrics_recorded'
  )),
  field_name text,
  old_value text,
  new_value text,
  details text,
  created_at timestamptz not null default now()
);

create index if not exists idx_marketing_campaign_events_campaign_created
  on public.marketing_campaign_events(campaign_id, created_at desc);

alter table public.marketing_campaigns enable row level security;
alter table public.marketing_campaign_metrics enable row level security;
alter table public.marketing_campaign_events enable row level security;

revoke all on table public.marketing_campaigns from public, anon, authenticated;
revoke all on table public.marketing_campaign_metrics from public, anon, authenticated;
revoke all on table public.marketing_campaign_events from public, anon, authenticated;

grant all on table public.marketing_campaigns to service_role;
grant all on table public.marketing_campaign_metrics to service_role;
grant all on table public.marketing_campaign_events to service_role;

comment on table public.marketing_campaigns is
  'MKH marketing campaign register and planning metadata. Campaign records do not execute discounts or issue rewards.';
comment on table public.marketing_campaign_metrics is
  'Manually recorded or imported campaign metrics. These are not live advertising platform analytics unless the source is explicitly identified.';
comment on table public.marketing_campaign_events is
  'Audit history for marketing campaign and metric changes.';

commit;