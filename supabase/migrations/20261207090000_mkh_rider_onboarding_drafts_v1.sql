create table if not exists public.rider_onboarding_drafts (
  applicant_user_id uuid primary key references public.profiles(id) on delete restrict,
  current_step smallint not null default 1 check (current_step between 1 and 8),
  draft_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rider_onboarding_draft_object check (jsonb_typeof(draft_data) = 'object'),
  constraint rider_onboarding_draft_no_sensitive_credentials check (
    not (draft_data ? 'nin')
    and not (draft_data ? 'ninNumber')
    and not (draft_data ? 'account_number')
    and not (draft_data ? 'accountNumber')
  )
);

create index if not exists idx_rider_onboarding_drafts_updated
  on public.rider_onboarding_drafts(updated_at desc);

alter table public.rider_onboarding_drafts enable row level security;
revoke all on table public.rider_onboarding_drafts from public, anon, authenticated;
grant all on table public.rider_onboarding_drafts to service_role;

comment on table public.rider_onboarding_drafts is
  'Private, resumable rider application drafts. Accessed only by authenticated server routes using service_role. Raw NIN and bank account numbers must never be stored here.';