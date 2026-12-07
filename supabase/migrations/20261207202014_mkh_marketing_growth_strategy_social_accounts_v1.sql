begin;

-- Expand the campaign register to cover every MKH growth workstream.
alter table public.marketing_campaigns
  drop constraint if exists marketing_campaigns_campaign_type_check;

alter table public.marketing_campaigns
  add constraint marketing_campaigns_campaign_type_check
  check (campaign_type in (
    'launch','acquisition','customer_acquisition','retention','referral','loyalty',
    'vendor_acquisition','rider_acquisition','operational','social_media',
    'paid_advertising','corporate_partnership','gift_card','promotion',
    'vendor_spotlight','brand_awareness','other'
  ));

-- Additional acquisition and contribution metrics support CAC and contribution ROI.
alter table public.marketing_campaign_metrics
  add column if not exists leads bigint not null default 0 check (leads >= 0),
  add column if not exists new_customers bigint not null default 0 check (new_customers >= 0),
  add column if not exists vendor_leads bigint not null default 0 check (vendor_leads >= 0),
  add column if not exists vendor_signups bigint not null default 0 check (vendor_signups >= 0),
  add column if not exists rider_leads bigint not null default 0 check (rider_leads >= 0),
  add column if not exists rider_signups bigint not null default 0 check (rider_signups >= 0),
  add column if not exists referral_signups bigint not null default 0 check (referral_signups >= 0),
  add column if not exists loyalty_redemptions bigint not null default 0 check (loyalty_redemptions >= 0),
  add column if not exists delivery_credits_redeemed bigint not null default 0 check (delivery_credits_redeemed >= 0),
  add column if not exists attributed_contribution_margin numeric(14,2) not null default 0 check (attributed_contribution_margin >= 0);

create table if not exists public.marketing_social_accounts (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in (
    'facebook','instagram','tiktok','youtube','x','linkedin','whatsapp','threads','snapchat','other'
  )),
  display_name text not null check (char_length(btrim(display_name)) between 2 and 120),
  handle text not null check (char_length(btrim(handle)) between 1 and 80),
  profile_url text not null check (profile_url ~ '^https://'),
  connection_status text not null default 'profile_linked'
    check (connection_status in ('profile_linked','oauth_connected','disconnected','error')),
  provider_account_id text,
  granted_scopes text[] not null default '{}',
  last_synced_at timestamptz,
  last_error text,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (platform, profile_url)
);

create index if not exists idx_marketing_social_accounts_platform
  on public.marketing_social_accounts(platform, created_at desc);

create table if not exists public.marketing_social_account_events (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid references public.marketing_social_accounts(id) on delete set null,
  actor_user_id uuid references public.profiles(id) on delete set null,
  event_type text not null check (event_type in ('profile_added','profile_removed','connection_status_changed')),
  details text,
  created_at timestamptz not null default now()
);

create index if not exists idx_marketing_social_account_events_created
  on public.marketing_social_account_events(created_at desc);

alter table public.marketing_social_accounts enable row level security;
alter table public.marketing_social_account_events enable row level security;

revoke all on table public.marketing_social_accounts from public, anon, authenticated;
revoke all on table public.marketing_social_account_events from public, anon, authenticated;

grant all on table public.marketing_social_accounts to service_role;
grant all on table public.marketing_social_account_events to service_role;

comment on table public.marketing_social_accounts is
  'MKH official social profile directory and provider authorisation status. Profile links are not API connections; access tokens must not be stored in this table.';
comment on table public.marketing_social_account_events is
  'Audit history for MKH social profile registration and provider connection state.';

commit;
