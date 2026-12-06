-- MKH Vendor Onboarding v2 â€” REVIEW ONLY
-- Baseline: MKH-PRODUCTION main commit 0e0678ae38a0bb19ec2626afaf817f35708dc7a8
-- This file has NOT been applied to any Supabase project.
-- Review and generate a timestamped migration with `supabase migration new`
-- only after explicit approval. Do not run this file directly in Production.
--
-- Design rules:
--   * No NIN value, ID image, selfie image, or full provider response is stored here.
--   * This review-only migration is for the controlled MKH-Production QA
--     environment. Youverify sandbox results for synthetic NIN 11111111111 may
--     pass this test workflow; switch the verifier and SQL gate to LIVE before
--     the eventual live launch. Do not reuse this QA approval gate for live data.
--   * Plaintext bank account numbers are always NULL in application and bank tables.
--   * Existing vendor KYC history triggers and vendor wallet triggers are retained.

BEGIN;

-- 1. Link newly created applications to their authenticated applicant and
--    minimal NIN result. Historical rows remain NULL and unchanged.
ALTER TABLE public.vendor_applications
  ADD COLUMN IF NOT EXISTS applicant_user_id uuid,
  ADD COLUMN IF NOT EXISTS identity_verification_id uuid,
  ADD COLUMN IF NOT EXISTS identity_subject_type text,
  ADD COLUMN IF NOT EXISTS approved_vendor_id uuid,
  ADD COLUMN IF NOT EXISTS assigned_territory_id uuid,
  ADD COLUMN IF NOT EXISTS assigned_zone_id uuid,
  ADD COLUMN IF NOT EXISTS business_google_place_id t¶»§q«^