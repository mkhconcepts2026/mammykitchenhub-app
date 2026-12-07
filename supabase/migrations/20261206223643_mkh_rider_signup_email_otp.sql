create table if not exists public.rider_signup_email_otps (
  email text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null,
  attempts smallint not null default 0 check (attempts >= 0 and attempts <= 5),
  send_count smallint not null default 1 check (send_count >= 1 and send_count <= 5),
  last_sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint rider_signup_email_otps_email_lowercase check (email = lower(email))
);

create index if not exists rider_signup_email_otps_user_id_idx
  on public.rider_signup_email_otps (user_id);

alter table public.rider_signup_email_otps enable row level security;

revoke all on table public.rider_signup_email_otps from anon, authenticated;
grant all on table public.rider_signup_email_otps to service_role;

comment on table public.rider_signup_email_otps is
  'Server-only short-lived OTP records for MKH Rider email registration. OTP values are stored as HMAC hashes and are never exposed through the client Data API.';
