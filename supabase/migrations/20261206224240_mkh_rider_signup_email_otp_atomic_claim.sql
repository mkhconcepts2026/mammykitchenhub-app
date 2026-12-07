alter table public.rider_signup_email_otps
  add column if not exists consumed_at timestamptz;

create index if not exists rider_signup_email_otps_pending_idx
  on public.rider_signup_email_otps (email, expires_at)
  where consumed_at is null;
