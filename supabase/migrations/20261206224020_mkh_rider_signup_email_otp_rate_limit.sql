create table if not exists public.rider_signup_email_otp_rate_limits (
  ip_hash text primary key,
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.rider_signup_email_otp_rate_limits enable row level security;
revoke all on table public.rider_signup_email_otp_rate_limits from anon, authenticated;
grant all on table public.rider_signup_email_otp_rate_limits to service_role;

create or replace function public.consume_rider_signup_email_otp_rate_limit(
  p_ip_hash text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_count integer;
begin
  if p_ip_hash is null or length(p_ip_hash) <> 64 or p_limit < 1 or p_window_seconds < 1 then
    return false;
  end if;

  insert into public.rider_signup_email_otp_rate_limits (
    ip_hash, window_started_at, request_count, updated_at
  )
  values (p_ip_hash, v_now, 1, v_now)
  on conflict (ip_hash) do update
  set
    window_started_at = case
      when public.rider_signup_email_otp_rate_limits.window_started_at
        <= v_now - make_interval(secs => p_window_seconds)
      then v_now
      else public.rider_signup_email_otp_rate_limits.window_started_at
    end,
    request_count = case
      when public.rider_signup_email_otp_rate_limits.window_started_at
        <= v_now - make_interval(secs => p_window_seconds)
      then 1
      else public.rider_signup_email_otp_rate_limits.request_count + 1
    end,
    updated_at = v_now
  returning request_count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.consume_rider_signup_email_otp_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rider_signup_email_otp_rate_limit(text, integer, integer) to service_role;

comment on table public.rider_signup_email_otp_rate_limits is
  'Hashed IP-based rate-limit windows for public Rider signup email OTP endpoints. Raw IP addresses are not stored.';
