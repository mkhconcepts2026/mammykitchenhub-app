-- MKH Rider Onboarding â€” Youverify Sandbox / Paystack TEST controlled QA
-- REVIEW ONLY. DO NOT RUN until MKH explicitly approves this migration.
--
-- Safety boundaries:
--   * Synthetic NIN 11111111111 is sent only to Youverify Sandbox by the server route.
--   * This schema stores provider result metadata, never the NIN or full provider payload.
--   * Bank account numbers are encrypted by the existing MKH rider payout helper; plaintext is NULL.
--   * Paystack TEST account resolution only. No transfer recipient is created.
--   * The Admin test-review function can only set approved_test; it cannot activate a Rider.
--   * No existing rider wallets, bank accounts, earnings, payouts, locations, assignments,
--     orders, dispatch history, vendor records or profiles are rewritten by this migration.

begin;

create table if not exists public.rider_onboarding_identity_verifications (
  id uuid primary key default gen_random_uuid(),
  applicant_user_id uuid not null references public.profiles(id) on delete restrict,
  provider text not null check (provider = 'youverify'),
  provider_environment text not null check (provider_environment in ('sandbox','live')),
  provider_reference text,
  request_id uuid not null unique,
  subject_full_name text not null,
  comparison_date_of_birth date,
  verification_status text not null check (verification_status in ('verified','not_found','requires_review','rejected')),
  all_validation_passed boolean not null default false,
  consent_at¶»§q«^