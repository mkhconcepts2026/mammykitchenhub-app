-- MKH Vendor Onboarding v2 — REVIEW ONLY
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
  ADD COLUMN IF NOT EXISTS business_google_place_id text,
  ADD COLUMN IF NOT EXISTS business_latitude double precision,
  ADD COLUMN IF NOT EXISTS business_longitude double precision,
  ADD COLUMN IF NOT EXISTS business_locality_id uuid,
  ADD COLUMN IF NOT EXISTS application_rejected_at timestamptz,
  ADD COLUMN IF NOT EXISTS application_rejected_by uuid,
  ADD COLUMN IF NOT EXISTS application_rejection_reason text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.vendor_applications'::regclass
      AND conname = 'vendor_applications_applicant_user_id_fkey'
  ) THEN
    ALTER TABLE public.vendor_applications
      ADD CONSTRAINT vendor_applications_applicant_user_id_fkey
      FOREIGN KEY (applicant_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.vendor_applications'::regclass
      AND conname = 'vendor_applications_approved_vendor_id_fkey'
  ) THEN
    ALTER TABLE public.vendor_applications
      ADD CONSTRAINT vendor_applications_approved_vendor_id_fkey
      FOREIGN KEY (approved_vendor_id) REFERENCES public.vendors(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.vendor_applications'::regclass
      AND conname = 'vendor_applications_identity_subject_type_check'
  ) THEN
    ALTER TABLE public.vendor_applications
      ADD CONSTRAINT vendor_applications_identity_subject_type_check
      CHECK (identity_subject_type IS NULL OR identity_subject_type IN ('owner', 'authorized_representative'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.vendor_applications'::regclass AND conname='vendor_applications_assigned_territory_id_fkey') THEN
    ALTER TABLE public.vendor_applications ADD CONSTRAINT vendor_applications_assigned_territory_id_fkey
      FOREIGN KEY (assigned_territory_id) REFERENCES public.territories(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.vendor_applications'::regclass AND conname='vendor_applications_assigned_zone_id_fkey') THEN
    ALTER TABLE public.vendor_applications ADD CONSTRAINT vendor_applications_assigned_zone_id_fkey
      FOREIGN KEY (assigned_zone_id) REFERENCES public.zones(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.vendor_applications'::regclass AND conname='vendor_applications_business_locality_id_fkey') THEN
    ALTER TABLE public.vendor_applications ADD CONSTRAINT vendor_applications_business_locality_id_fkey
      FOREIGN KEY (business_locality_id) REFERENCES public.localities(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.vendor_applications'::regclass AND conname='vendor_applications_zone_pair_check') THEN
    ALTER TABLE public.vendor_applications ADD CONSTRAINT vendor_applications_zone_pair_check
      CHECK ((assigned_territory_id IS NULL AND assigned_zone_id IS NULL) OR (assigned_territory_id IS NOT NULL AND assigned_zone_id IS NOT NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.vendor_applications'::regclass AND conname='vendor_applications_business_location_check') THEN
    ALTER TABLE public.vendor_applications ADD CONSTRAINT vendor_applications_business_location_check
      CHECK (
        (business_google_place_id IS NULL AND business_latitude IS NULL AND business_longitude IS NULL AND business_locality_id IS NULL)
        OR (nullif(btrim(business_google_place_id), '') IS NOT NULL
            AND business_latitude IS NOT NULL AND business_latitude BETWEEN -90 AND 90
            AND business_longitude IS NOT NULL AND business_longitude BETWEEN -180 AND 180
            AND business_locality_id IS NOT NULL)
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.vendor_applications'::regclass AND conname='vendor_applications_application_rejected_by_fkey') THEN
    ALTER TABLE public.vendor_applications ADD CONSTRAINT vendor_applications_application_rejected_by_fkey
      FOREIGN KEY (application_rejected_by) REFERENCES public.profiles(id) ON DELETE RESTRICT;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_vendor_applications_applicant_user_created
  ON public.vendor_applications (applicant_user_id, created_at DESC)
  WHERE applicant_user_id IS NOT NULL;

-- 2. Server-only staged bank record. The Paystack recipient is created after
--    account resolution; the full bank number is AES-256-GCM encrypted.
CREATE TABLE IF NOT EXISTS public.vendor_onboarding_bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  vendor_application_id uuid UNIQUE REFERENCES public.vendor_applications(id) ON DELETE SET NULL,
  linked_vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL,
  bank_name text NOT NULL,
  bank_code text NOT NULL,
  account_name text NOT NULL,
  account_number_last4 char(4) NOT NULL,
  account_number_encrypted text NOT NULL,
  paystack_recipient_code text NOT NULL,
  verification_status text NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'processing', 'verified', 'failed', 'linked')),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Minimal online NIN verification evidence. There is deliberately no NIN
--    column and no raw provider JSON/photo/biodata column.
CREATE TABLE IF NOT EXISTS public.vendor_onboarding_identity_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  vendor_application_id uuid REFERENCES public.vendor_applications(id) ON DELETE SET NULL,
  provider text NOT NULL CHECK (provider = 'youverify'),
  provider_environment text NOT NULL CHECK (provider_environment IN ('sandbox', 'live')),
  provider_reference text,
  request_id uuid NOT NULL UNIQUE,
  subject_type text NOT NULL CHECK (subject_type IN ('owner', 'authorized_representative')),
  subject_full_name text NOT NULL,
  verification_status text NOT NULL
    CHECK (verification_status IN ('verified', 'requires_review', 'not_found', 'failed')),
  all_validation_passed boolean NOT NULL DEFAULT false,
  consent_at timestamptz NOT NULL,
  consent_version text NOT NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vendor_onboarding_identity_verified_has_timestamp
    CHECK (verification_status <> 'verified' OR verified_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_vendor_onboarding_identity_user_created
  ON public.vendor_onboarding_identity_verifications (applicant_user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_vendor_onboarding_identity_application_unique
  ON public.vendor_onboarding_identity_verifications (vendor_application_id)
  WHERE vendor_application_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_vendor_applications_identity_verification_unique
  ON public.vendor_applications (identity_verification_id)
  WHERE identity_verification_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.vendor_applications'::regclass
      AND conname = 'vendor_applications_identity_verification_id_fkey'
  ) THEN
    ALTER TABLE public.vendor_applications
      ADD CONSTRAINT vendor_applications_identity_verification_id_fkey
      FOREIGN KEY (identity_verification_id)
      REFERENCES public.vendor_onboarding_identity_verifications(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- 4. The existing vendor_bank_accounts table remains the Finance source of
--    truth; add routing metadata without changing historical rows.
ALTER TABLE public.vendor_bank_accounts
  ADD COLUMN IF NOT EXISTS bank_code text,
  ADD COLUMN IF NOT EXISTS paystack_recipient_code text;

-- Immutable history for application reservations and live vendor Zone changes.
-- Existing zone_vendors rows remain the operational assignment/history source;
-- these audit tables add the actor and the before/after context.
CREATE TABLE IF NOT EXISTS public.vendor_application_zone_assignment_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.vendor_applications(id) ON DELETE RESTRICT,
  previous_territory_id uuid REFERENCES public.territories(id) ON DELETE RESTRICT,
  previous_zone_id uuid REFERENCES public.zones(id) ON DELETE RESTRICT,
  new_territory_id uuid NOT NULL REFERENCES public.territories(id) ON DELETE RESTRICT,
  new_zone_id uuid NOT NULL REFERENCES public.zones(id) ON DELETE RESTRICT,
  changed_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('assigned', 'reassigned')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.vendor_zone_assignment_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
  previous_zone_id uuid REFERENCES public.zones(id) ON DELETE RESTRICT,
  new_zone_id uuid NOT NULL REFERENCES public.zones(id) ON DELETE RESTRICT,
  changed_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('assigned', 'reassigned', 'vendor_approval')),
  source_application_id uuid REFERENCES public.vendor_applications(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.vendor_application_zone_assignment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_zone_assignment_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vendor_application_zone_assignment_history FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.vendor_zone_assignment_history FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.vendor_application_zone_assignment_history TO service_role;
GRANT ALL ON TABLE public.vendor_zone_assignment_history TO service_role;

-- 5. No client-side role may read/write the sensitive staging tables. API
--    routes authenticate the user, then use the server-only service role.
ALTER TABLE public.vendor_onboarding_bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_onboarding_identity_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vendor_onboarding_bank_accounts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.vendor_onboarding_identity_verifications FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.vendor_onboarding_bank_accounts TO service_role;
GRANT ALL ON TABLE public.vendor_onboarding_identity_verifications TO service_role;

-- 6. Atomic application submission: require an authenticated applicant ID from
--    the server route, verified bank staging row, and consented NIN result.
CREATE OR REPLACE FUNCTION public.mkh_submit_vendor_application(
  p_applicant_user_id uuid,
  p_email text,
  p_vendor_type text,
  p_kitchen_name text,
  p_phone text,
  p_business_address text,
  p_business_google_place_id text,
  p_business_latitude double precision,
  p_business_longitude double precision,
  p_business_locality_id uuid,
  p_owner_name text,
  p_owner_phone text,
  p_store_slug text,
  p_identity_subject_type text,
  p_identity_verification_id uuid,
  p_cac_path text,
  p_selfie_path text,
  p_kitchen_photo_url text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_bank public.vendor_onboarding_bank_accounts%ROWTYPE;
  v_identity public.vendor_onboarding_identity_verifications%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_application_id uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_vendor_type text := btrim(coalesce(p_vendor_type, ''));
  v_kitchen_name text := btrim(coalesce(p_kitchen_name, ''));
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'This onboarding operation is server-only.' USING ERRCODE = '42501';
  END IF;

  IF p_applicant_user_id IS NULL OR v_email = '' OR v_vendor_type = '' OR v_kitchen_name = ''
     OR btrim(coalesce(p_phone, '')) = '' OR btrim(coalesce(p_owner_name, '')) = ''
     OR btrim(coalesce(p_owner_phone, '')) = '' THEN
    RAISE EXCEPTION 'Required vendor application fields are missing.' USING ERRCODE = '22023';
  END IF;
  IF p_identity_subject_type IS NULL OR p_identity_subject_type NOT IN ('owner', 'authorized_representative') THEN
    RAISE EXCEPTION 'Identity subject type is invalid.' USING ERRCODE = '22023';
  END IF;
  IF length(btrim(coalesce(p_business_address, ''))) < 8
     OR nullif(btrim(coalesce(p_business_google_place_id, '')), '') IS NULL
     OR p_business_latitude IS NULL OR p_business_latitude < -90 OR p_business_latitude > 90
     OR p_business_longitude IS NULL OR p_business_longitude < -180 OR p_business_longitude > 180
     OR p_business_locality_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.localities l WHERE l.id = p_business_locality_id AND l.is_active IS TRUE) THEN
    RAISE EXCEPTION 'A verified Google Maps address, coordinates and active MKH locality are required.' USING ERRCODE = '23514';
  END IF;

  -- Email confirmation is checked by the authenticated API route via
  -- Supabase Auth before this service-role-only function is called.

  SELECT * INTO v_profile
  FROM public.profiles p
  WHERE p.id = p_applicant_user_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_profile.vendor_id IS NOT NULL
       OR upper(coalesce(v_profile.role, '')) NOT IN ('VENDOR_APPLICANT')
       OR lower(coalesce(v_profile.status, '')) <> 'active'
       OR (nullif(btrim(coalesce(v_profile.email, '')), '') IS NOT NULL
           AND lower(btrim(v_profile.email)) <> v_email) THEN
      RAISE EXCEPTION 'This account is not eligible for a new vendor application.' USING ERRCODE = '42501';
    END IF;
  ELSE
    INSERT INTO public.profiles (id, full_name, email, role, phone, status, must_change_password)
    VALUES (p_applicant_user_id, btrim(p_owner_name), v_email, 'VENDOR_APPLICANT', nullif(btrim(p_owner_phone), ''), 'active', false);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.vendor_applications a
    WHERE a.applicant_user_id = p_applicant_user_id
      AND coalesce(a.status, 'pending') <> 'rejected'
  ) THEN
    RAISE EXCEPTION 'This account already has an open or approved vendor application.' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_bank
  FROM public.vendor_onboarding_bank_accounts b
  WHERE b.applicant_user_id = p_applicant_user_id
  FOR UPDATE;
  IF NOT FOUND OR v_bank.verification_status <> 'verified'
     OR v_bank.vendor_application_id IS NOT NULL
     OR coalesce(v_bank.paystack_recipient_code, '') = ''
     OR coalesce(v_bank.account_number_encrypted, '') = ''
     OR v_bank.account_number_last4 IS NULL THEN
    RAISE EXCEPTION 'A verified, encrypted Paystack beneficiary is required before submission.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_identity
  FROM public.vendor_onboarding_identity_verifications i
  WHERE i.id = p_identity_verification_id
    AND i.applicant_user_id = p_applicant_user_id
  FOR UPDATE;
  IF NOT FOUND OR v_identity.provider_environment <> 'sandbox'
     OR v_identity.verification_status <> 'verified'
     OR v_identity.all_validation_passed IS NOT TRUE
     OR v_identity.consent_at IS NULL
     OR v_identity.vendor_application_id IS NOT NULL
     OR v_identity.subject_type <> p_identity_subject_type THEN
    RAISE EXCEPTION 'A consented NIN verification with all comparisons passed is required.' USING ERRCODE = '23514';
  END IF;

  IF (lower(v_vendor_type) LIKE '%kitchen%' OR lower(v_vendor_type) LIKE '%restaurant%') AND nullif(btrim(coalesce(p_cac_path, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A CAC certificate is required for Kitchen / Restaurant applications.' USING ERRCODE = '23514';
  END IF;
  IF nullif(btrim(coalesce(p_selfie_path, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A selfie reference is required.' USING ERRCODE = '23514';
  END IF;
  IF p_store_slug IS NOT NULL AND (length(p_store_slug) > 80 OR p_store_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$') THEN
    RAISE EXCEPTION 'Store URL format is invalid.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.vendor_applications (
    applicant_user_id, identity_verification_id, identity_subject_type,
    vendor_type, kitchen_name, email, phone, business_address,
    business_google_place_id, business_latitude, business_longitude, business_locality_id,
    owner_name, owner_phone, bank_code, account_number, account_name,
    account_number_encrypted, account_number_last4,
    cac_url, id_url, selfie_url, kitchen_photo_url, store_slug,
    onboarding_status, kyc_status, status
  ) VALUES (
    p_applicant_user_id, p_identity_verification_id, p_identity_subject_type,
    v_vendor_type, v_kitchen_name, v_email, btrim(p_phone), btrim(p_business_address),
    btrim(p_business_google_place_id), p_business_latitude, p_business_longitude, p_business_locality_id,
    btrim(p_owner_name), btrim(p_owner_phone), v_bank.bank_code, NULL, v_bank.account_name,
    v_bank.account_number_encrypted, v_bank.account_number_last4,
    nullif(btrim(coalesce(p_cac_path, '')), ''), NULL, btrim(p_selfie_path),
    nullif(btrim(coalesce(p_kitchen_photo_url, '')), ''), nullif(btrim(coalesce(p_store_slug, '')), ''),
    'pending', 'pending_review', 'pending'
  ) RETURNING id INTO v_application_id;

  UPDATE public.vendor_onboarding_bank_accounts
  SET vendor_application_id = v_application_id,
      updated_at = now()
  WHERE applicant_user_id = p_applicant_user_id
    AND verification_status = 'verified'
    AND vendor_application_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The verified bank beneficiary could not be linked to the application.' USING ERRCODE = '40001';
  END IF;

  UPDATE public.vendor_onboarding_identity_verifications
  SET vendor_application_id = v_application_id,
      updated_at = now()
  WHERE id = p_identity_verification_id
    AND applicant_user_id = p_applicant_user_id;

  RETURN jsonb_build_object('success', true, 'application_id', v_application_id, 'status', 'pending_review');
END;
$$;

REVOKE ALL ON FUNCTION public.mkh_submit_vendor_application(
  uuid, text, text, text, text, text, text, double precision, double precision, uuid,
  text, text, text, text, uuid, text, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mkh_submit_vendor_application(
  uuid, text, text, text, text, text, text, double precision, double precision, uuid,
  text, text, text, text, uuid, text, text, text
) TO service_role;

-- 7. Admin-only, server-side pending-application Territory/Zone reservation.
-- Pending applications reserve capacity while remaining inactive and unprovisioned.
CREATE OR REPLACE FUNCTION public.mkh_assign_vendor_application_zone(
  p_application_id uuid,
  p_territory_id uuid,
  p_zone_id uuid,
  p_admin_user_id uuid,
  p_admin_effective_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_app public.vendor_applications%ROWTYPE;
  v_admin public.profiles%ROWTYPE;
  v_zone public.zones%ROWTYPE;
  v_occupied bigint;
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'This allocation operation is server-only.' USING ERRCODE = '42501';
  END IF;
  IF p_admin_user_id IS NULL OR upper(btrim(coalesce(p_admin_effective_role, ''))) <> 'ADMIN' THEN
    RAISE EXCEPTION 'An active Admin authorization is required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_admin FROM public.profiles p
  WHERE p.id = p_admin_user_id AND upper(coalesce(p.role, '')) = 'ADMIN'
    AND lower(coalesce(p.status, '')) = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The Admin account is not active.' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_app FROM public.vendor_applications a
  WHERE a.id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vendor application was not found.' USING ERRCODE = 'P0002'; END IF;
  IF coalesce(v_app.status, 'pending') <> 'pending' THEN
    RAISE EXCEPTION 'Only pending applications can receive a Territory and Zone assignment.' USING ERRCODE = '23514';
  END IF;
  IF coalesce(v_app.kyc_status, 'pending_review') = 'rejected' THEN
    RAISE EXCEPTION 'A KYC-rejected application cannot reserve Zone capacity. Resolve the application through the rejection workflow.' USING ERRCODE = '23514';
  END IF;

  -- MKH locality records, not Google Maps locality labels, determine Territory.
  SELECT z.* INTO v_zone
  FROM public.zones z
  JOIN public.territories t ON t.id = z.territory_id AND t.is_active IS TRUE
  JOIN public.localities l ON l.id = v_app.business_locality_id AND l.is_active IS TRUE
      AND l.lga_id = t.lga_id
  WHERE z.id = p_zone_id AND z.territory_id = p_territory_id AND z.is_active IS TRUE
  FOR UPDATE OF z;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The selected active Zone must belong to the Territory matching the applicant''s active MKH locality and LGA.' USING ERRCODE = '23514';
  END IF;
  IF nullif(btrim(coalesce(v_app.business_google_place_id, '')), '') IS NULL
     OR v_app.business_latitude IS NULL OR v_app.business_longitude IS NULL
     OR length(btrim(coalesce(v_app.business_address, ''))) < 8 THEN
    RAISE EXCEPTION 'A Google Maps-verified business address is required before Zone assignment.' USING ERRCODE = '23514';
  END IF;

  IF v_app.assigned_territory_id = p_territory_id AND v_app.assigned_zone_id = p_zone_id THEN
    RETURN jsonb_build_object('success', true, 'application_id', p_application_id,
      'territory_id', p_territory_id, 'zone_id', p_zone_id,
      'message', 'This Territory and Zone assignment is already saved.');
  END IF;

  -- The zone row lock serializes this reservation with the SECURITY DEFINER
  -- zone_vendors capacity trigger, which locks the same zone row FOR UPDATE.
  SELECT count(*) INTO v_occupied
  FROM (
    SELECT zv.id FROM public.zone_vendors zv
    WHERE zv.zone_id = p_zone_id AND zv.status = 'active' AND zv.unassigned_at IS NULL
    UNION ALL
    SELECT a.id FROM public.vendor_applications a
    WHERE a.assigned_zone_id = p_zone_id
      AND coalesce(a.status, 'pending') = 'pending'
      AND coalesce(a.kyc_status, 'pending_review') <> 'rejected'
      AND a.id <> p_application_id
  ) occupants;
  IF v_occupied >= 5 THEN
    RAISE EXCEPTION 'This Zone has reached its maximum capacity of five vendors, including eligible pending assignments.' USING ERRCODE = '23514';
  END IF;

  UPDATE public.vendor_applications
  SET assigned_territory_id = p_territory_id, assigned_zone_id = p_zone_id
  WHERE id = p_application_id;

  INSERT INTO public.vendor_application_zone_assignment_history (
    application_id, previous_territory_id, previous_zone_id,
    new_territory_id, new_zone_id, changed_by, event_type
  ) VALUES (
    p_application_id, v_app.assigned_territory_id, v_app.assigned_zone_id,
    p_territory_id, p_zone_id, p_admin_user_id,
    CASE WHEN v_app.assigned_zone_id IS NULL THEN 'assigned' ELSE 'reassigned' END
  );

  RETURN jsonb_build_object('success', true, 'application_id', p_application_id,
    'territory_id', p_territory_id, 'zone_id', p_zone_id,
    'message', 'Territory and Zone assignment saved for this pending application.');
END;
$$;
REVOKE ALL ON FUNCTION public.mkh_assign_vendor_application_zone(uuid, uuid, uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mkh_assign_vendor_application_zone(uuid, uuid, uuid, uuid, text)
  TO service_role;

-- Keep the existing Production capacity triggers. Replace their existing
-- SECURITY DEFINER functions instead of creating parallel capacity triggers.
-- The shared Zone row lock serializes both pending reservations and active assignments.
CREATE OR REPLACE FUNCTION private.mkh_enforce_max_six_active_zones_per_territory()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $$
DECLARE
  v_active_count integer;
BEGIN
  IF NEW.is_active IS DISTINCT FROM true THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.is_active = true AND OLD.territory_id = NEW.territory_id THEN
    RETURN NEW;
  END IF;

  PERFORM 1 FROM public.territories
   WHERE id = NEW.territory_id AND is_active = true
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active territory is required before activating a zone.';
  END IF;

  SELECT count(*) INTO v_active_count
  FROM public.zones z
  WHERE z.territory_id = NEW.territory_id
    AND z.is_active = true
    AND (TG_OP = 'INSERT' OR z.id <> NEW.id);
  IF v_active_count >= 6 THEN
    RAISE EXCEPTION 'A territory may have a maximum of six active zones.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.mkh_enforce_max_five_active_vendors_per_zone()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $$
DECLARE
  v_occupied bigint;
BEGIN
  IF NEW.status <> 'active' OR NEW.unassigned_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'active' AND OLD.unassigned_at IS NULL AND OLD.zone_id = NEW.zone_id THEN
      RETURN NEW;
    END IF;
  END IF;

  PERFORM 1 FROM public.zones z
   WHERE z.id = NEW.zone_id AND z.is_active = true
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active zone is required for a vendor assignment.';
  END IF;

  SELECT count(*) INTO v_occupied
  FROM (
    SELECT zv.id
    FROM public.zone_vendors zv
    WHERE zv.zone_id = NEW.zone_id
      AND zv.status = 'active'
      AND zv.unassigned_at IS NULL
      AND (TG_OP = 'INSERT' OR zv.id <> NEW.id)
    UNION ALL
    SELECT a.id
    FROM public.vendor_applications a
    WHERE a.assigned_zone_id = NEW.zone_id
      AND coalesce(a.status, 'pending') = 'pending'
      AND coalesce(a.kyc_status, 'pending_review') <> 'rejected'
  ) AS occupants;

  IF v_occupied >= 5 THEN
    RAISE EXCEPTION 'A zone may have a maximum of five active or eligible reserved vendors.';
  END IF;
  RETURN NEW;
END;
$$;

-- 8. Atomic Admin approval: vendor, verified business location, Zone assignment,
-- beneficiary and profile are committed together. The existing wallet trigger
-- remains the only wallet provisioner.

CREATE OR REPLACE FUNCTION public.mkh_approve_vendor_application_with_bank(
  p_application_id uuid,
  p_admin_user_id uuid,
  p_admin_effective_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_app public.vendor_applications%ROWTYPE;
  v_bank public.vendor_onboarding_bank_accounts%ROWTYPE;
  v_identity public.vendor_onboarding_identity_verifications%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_vendor_id uuid;
  v_slug text;
  v_base_slug text;
  v_image text;
  v_needs_cac boolean;
  v_zone public.zones%ROWTYPE;
  v_locality public.localities%ROWTYPE;
  v_occupied bigint;
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'This approval operation is server-only.' USING ERRCODE = '42501';
  END IF;
  IF p_admin_user_id IS NULL OR upper(btrim(coalesce(p_admin_effective_role, ''))) <> 'ADMIN' THEN
    RAISE EXCEPTION 'An active Admin authorization is required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles p
  WHERE p.id = p_admin_user_id
    AND upper(coalesce(p.role, '')) = 'ADMIN'
    AND lower(coalesce(p.status, '')) = 'active'
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The Admin account is not active.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_app
  FROM public.vendor_applications a
  WHERE a.id = p_application_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vendor application was not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_app.status = 'approved' AND v_app.approved_vendor_id IS NOT NULL THEN
    RETURN jsonb_build_object('success', true, 'vendor_id', v_app.approved_vendor_id,
      'beneficiary_linked', true, 'message', 'This application was already approved.');
  END IF;
  IF coalesce(v_app.status, 'pending') <> 'pending' OR v_app.kyc_status IS DISTINCT FROM 'verified' THEN
    RAISE EXCEPTION 'The application must be pending and KYC-approved before vendor approval.' USING ERRCODE = '23514';
  END IF;
  IF v_app.assigned_territory_id IS NULL OR v_app.assigned_zone_id IS NULL THEN
    RAISE EXCEPTION 'Admin must assign a Territory and Zone before approving this vendor.' USING ERRCODE = '23514';
  END IF;
  SELECT z.* INTO v_zone FROM public.zones z
  JOIN public.territories t ON t.id = z.territory_id AND t.is_active IS TRUE
  WHERE z.id = v_app.assigned_zone_id AND z.territory_id = v_app.assigned_territory_id
    AND z.is_active IS TRUE FOR UPDATE OF z;
  IF NOT FOUND THEN RAISE EXCEPTION 'The assigned Zone is no longer active or does not belong to the selected Territory.' USING ERRCODE = '23514'; END IF;
  SELECT * INTO v_locality FROM public.localities l
  WHERE l.id = v_app.business_locality_id AND l.is_active IS TRUE FOR SHARE;
  IF NOT FOUND OR nullif(btrim(coalesce(v_app.business_google_place_id, '')), '') IS NULL
     OR v_app.business_latitude IS NULL OR v_app.business_longitude IS NULL
     OR length(btrim(coalesce(v_app.business_address, ''))) < 8 THEN
    RAISE EXCEPTION 'A verified Google Maps business location and active MKH locality are required before approval.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.territories t
    WHERE t.id = v_app.assigned_territory_id
      AND t.is_active IS TRUE
      AND t.lga_id = v_locality.lga_id
  ) THEN
    RAISE EXCEPTION 'The assigned Territory must match the LGA of the applicant''s active MKH locality.' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO v_occupied
  FROM (
    SELECT zv.id FROM public.zone_vendors zv
    WHERE zv.zone_id = v_app.assigned_zone_id AND zv.status = 'active' AND zv.unassigned_at IS NULL
    UNION ALL
    SELECT a.id FROM public.vendor_applications a
    WHERE a.assigned_zone_id = v_app.assigned_zone_id
      AND coalesce(a.status, 'pending') = 'pending'
      AND coalesce(a.kyc_status, 'pending_review') <> 'rejected'
      AND a.id <> v_app.id
  ) occupants;
  IF v_occupied >= 5 THEN
    RAISE EXCEPTION 'The assigned Zone has reached its maximum capacity of five vendors.' USING ERRCODE = '23514';
  END IF;

  v_needs_cac := lower(coalesce(v_app.vendor_type, '')) LIKE '%kitchen%' OR lower(coalesce(v_app.vendor_type, '')) LIKE '%restaurant%';
  IF nullif(btrim(coalesce(v_app.selfie_url, '')), '') IS NULL
     OR (v_needs_cac AND nullif(btrim(coalesce(v_app.cac_url, '')), '') IS NULL) THEN
    RAISE EXCEPTION 'Required selfie or CAC evidence is missing.' USING ERRCODE = '23514';
  END IF;

  -- This function is part of the controlled MKH-Production QA migration.
  -- Every applicant must pass the Youverify sandbox NIN check for this phase.
  -- Uploaded legacy ID-file references are retained for audit only and never
  -- substitute for online verification. Change this gate to LIVE before launch.
  SELECT * INTO v_identity
  FROM public.vendor_onboarding_identity_verifications i
  WHERE i.id = v_app.identity_verification_id
    AND i.applicant_user_id = v_app.applicant_user_id
  FOR SHARE;
  IF NOT FOUND OR v_identity.provider_environment <> 'sandbox'
     OR v_identity.verification_status <> 'verified'
     OR v_identity.all_validation_passed IS NOT TRUE
     OR v_identity.consent_at IS NULL
     OR v_identity.subject_type <> v_app.identity_subject_type THEN
    RAISE EXCEPTION 'A verified Youverify sandbox NIN result is required for MKH-Production controlled testing. Uploaded ID files cannot substitute.' USING ERRCODE = '23514';
  END IF;

  IF v_app.applicant_user_id IS NULL THEN
    RAISE EXCEPTION 'The applicant account is not linked to this application.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_profile
  FROM public.profiles p
  WHERE p.id = v_app.applicant_user_id
  FOR UPDATE;
  IF NOT FOUND OR v_profile.vendor_id IS NOT NULL
     OR upper(coalesce(v_profile.role, '')) <> 'VENDOR_APPLICANT'
     OR lower(coalesce(v_profile.status, '')) <> 'active' THEN
    RAISE EXCEPTION 'The vendor applicant profile is not eligible for approval.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_bank
  FROM public.vendor_onboarding_bank_accounts b
  WHERE b.applicant_user_id = v_app.applicant_user_id
    AND b.vendor_application_id = v_app.id
  FOR UPDATE;
  IF NOT FOUND OR v_bank.verification_status <> 'verified'
     OR coalesce(v_bank.paystack_recipient_code, '') = ''
     OR coalesce(v_bank.account_number_encrypted, '') = ''
     OR v_bank.account_number_last4 IS NULL THEN
    RAISE EXCEPTION 'A complete verified Paystack beneficiary is required.' USING ERRCODE = '23514';
  END IF;

  v_base_slug := nullif(btrim(coalesce(v_app.store_slug, '')), '');
  IF v_base_slug IS NULL THEN
    v_base_slug := trim(both '-' from regexp_replace(lower(v_app.kitchen_name), '[^a-z0-9]+', '-', 'g'));
  END IF;
  IF v_base_slug = '' THEN
    v_base_slug := 'vendor';
  END IF;
  v_slug := left(v_base_slug, 70);
  IF EXISTS (SELECT 1 FROM public.vendors v WHERE v.slug = v_slug) THEN
    v_slug := left(v_base_slug, 70) || '-' || substr(replace(v_app.id::text, '-', ''), 1, 8);
  END IF;
  IF EXISTS (SELECT 1 FROM public.vendors v WHERE v.slug = v_slug) THEN
    RAISE EXCEPTION 'A unique store URL could not be allocated. Please review the application slug.' USING ERRCODE = '23505';
  END IF;

  -- A pending application may match an existing live vendor. Never auto-link,
  -- duplicate-create, or transfer ownership from an email match; Admin review is required.
  IF nullif(btrim(coalesce(v_app.email, '')), '') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.vendors v
       WHERE lower(btrim(coalesce(v.email, ''))) = lower(btrim(v_app.email))
     ) THEN
    RAISE EXCEPTION 'An existing vendor already uses this applicant email. Reconcile the existing vendor record manually before approval.' USING ERRCODE = '23505';
  END IF;

  v_image := nullif(btrim(coalesce(v_app.kitchen_photo_url, '')), '');
  INSERT INTO public.vendors (
    name, slug, cuisine, image, email, phone, vendor_type, owner_name, status
  ) VALUES (
    v_app.kitchen_name, v_slug, v_app.vendor_type, v_image,
    v_app.email, v_app.phone, v_app.vendor_type, v_app.owner_name, 'active'
  ) RETURNING id INTO v_vendor_id;

  INSERT INTO public.vendor_business_locations (
    vendor_id, business_address, google_place_id, latitude, longitude, locality_id,
    locality_name_snapshot, lcda_name_snapshot, lga_name_snapshot,
    verified_by, verified_at, address_verification_status, verification_source,
    locality_match_status, recorded_by
  )
  SELECT v_vendor_id, v_app.business_address, v_app.business_google_place_id,
    v_app.business_latitude, v_app.business_longitude, v_locality.id,
    v_locality.name, lcda.name, lga.name,
    p_admin_user_id, now(), 'verified', 'google_maps', 'matched', p_admin_user_id
  FROM public.localities l
  LEFT JOIN public.local_council_development_areas lcda ON lcda.id = l.lcda_id
  LEFT JOIN public.local_governments lga ON lga.id = l.lga_id
  WHERE l.id = v_locality.id AND l.is_active IS TRUE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The verified business location could not be recorded.' USING ERRCODE = '23514';
  END IF;

  -- Existing database trigger provisions the vendor wallet. Do not insert a
  -- second wallet here.
  INSERT INTO public.vendor_bank_accounts (
    vendor_id, bank_name, account_number, account_name, verified,
    account_number_encrypted, account_number_last4, bank_code, paystack_recipient_code
  ) VALUES (
    v_vendor_id, v_bank.bank_name, NULL, v_bank.account_name, true,
    v_bank.account_number_encrypted, v_bank.account_number_last4,
    v_bank.bank_code, v_bank.paystack_recipient_code
  );

  UPDATE public.profiles
  SET role = 'vendor', vendor_id = v_vendor_id,
      full_name = coalesce(nullif(full_name, ''), v_app.owner_name),
      phone = coalesce(nullif(phone, ''), v_app.owner_phone),
      status = 'active'
  WHERE id = v_app.applicant_user_id;

  UPDATE public.vendor_onboarding_bank_accounts
  SET verification_status = 'linked', linked_vendor_id = v_vendor_id, updated_at = now()
  WHERE id = v_bank.id;

  UPDATE public.vendor_applications
  SET status = 'approved', onboarding_status = 'approved', approved_vendor_id = v_vendor_id
  WHERE id = v_app.id;

  INSERT INTO public.zone_vendors (zone_id, vendor_id, status, assigned_at)
  VALUES (v_app.assigned_zone_id, v_vendor_id, 'active', now());

  INSERT INTO public.vendor_zone_assignment_history (
    vendor_id, previous_zone_id, new_zone_id, changed_by, event_type, source_application_id
  ) VALUES (
    v_vendor_id, NULL, v_app.assigned_zone_id, p_admin_user_id, 'vendor_approval', v_app.id
  );

  RETURN jsonb_build_object('success', true, 'vendor_id', v_vendor_id,
    'beneficiary_linked', true, 'message', 'Vendor application approval completed successfully.');
END;
$$;

REVOKE ALL ON FUNCTION public.mkh_approve_vendor_application_with_bank(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mkh_approve_vendor_application_with_bank(uuid, uuid, text)
  TO service_role;


-- Atomic existing-vendor Zone assignment/reassignment. The previous active row
-- is deactivated and the new row inserted in the same transaction; any capacity
-- or validation failure rolls back both operations.
CREATE OR REPLACE FUNCTION public.mkh_reassign_vendor_zone_atomic(
  p_vendor_id uuid,
  p_territory_id uuid,
  p_zone_id uuid,
  p_admin_user_id uuid,
  p_admin_effective_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_admin public.profiles%ROWTYPE;
  v_vendor public.vendors%ROWTYPE;
  v_zone public.zones%ROWTYPE;
  v_active_count integer;
  v_previous_assignment_id uuid;
  v_previous_zone_id uuid;
  v_new_assignment_id uuid;
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'This Zone assignment operation is server-only.' USING ERRCODE = '42501';
  END IF;
  IF p_admin_user_id IS NULL OR upper(btrim(coalesce(p_admin_effective_role, ''))) <> 'ADMIN' THEN
    RAISE EXCEPTION 'An active Admin authorization is required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_admin FROM public.profiles p
  WHERE p.id = p_admin_user_id AND upper(coalesce(p.role, '')) = 'ADMIN'
    AND lower(coalesce(p.status, '')) = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The Admin account is not active.' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_vendor FROM public.vendors v
  WHERE v.id = p_vendor_id FOR UPDATE;
  IF NOT FOUND OR lower(coalesce(v_vendor.status, '')) <> 'active' THEN
    RAISE EXCEPTION 'An existing active vendor is required for Zone assignment.' USING ERRCODE = '23514';
  END IF;

  SELECT z.* INTO v_zone
  FROM public.zones z
  JOIN public.territories t ON t.id = z.territory_id AND t.is_active IS TRUE
  WHERE z.id = p_zone_id AND z.territory_id = p_territory_id AND z.is_active IS TRUE
  FOR UPDATE OF z;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Select an active Zone belonging to the selected active Territory.' USING ERRCODE = '23514';
  END IF;

  -- Do not guess the operational Territory for legacy vendors with a missing
  -- or unverified MKH locality. Those records require a separate Admin review.
  IF NOT EXISTS (
    SELECT 1
    FROM public.vendor_business_locations vbl
    JOIN public.localities l ON l.id = vbl.locality_id AND l.is_active IS TRUE
    JOIN public.territories t ON t.id = p_territory_id AND t.is_active IS TRUE
    WHERE vbl.vendor_id = p_vendor_id
      AND vbl.address_verification_status = 'verified'
      AND vbl.locality_match_status = 'matched'
      AND vbl.locality_id IS NOT NULL
      AND l.lga_id = t.lga_id
  ) THEN
    RAISE EXCEPTION 'This vendor needs an Admin-verified MKH locality before it can be assigned to a Territory. Do not infer a Territory from the Google Maps address.' USING ERRCODE = '23514';
  END IF;

  SELECT count(*) INTO v_active_count
  FROM public.zone_vendors zv
  WHERE zv.vendor_id = p_vendor_id AND zv.status = 'active' AND zv.unassigned_at IS NULL;
  IF v_active_count > 1 THEN
    RAISE EXCEPTION 'This vendor has multiple active Zone assignments. Resolve the existing data exception before reassignment.' USING ERRCODE = '23514';
  END IF;
  IF v_active_count = 1 THEN
    SELECT zv.id, zv.zone_id INTO v_previous_assignment_id, v_previous_zone_id
    FROM public.zone_vendors zv
    WHERE zv.vendor_id = p_vendor_id AND zv.status = 'active' AND zv.unassigned_at IS NULL
    FOR UPDATE;
  END IF;

  IF v_previous_zone_id = p_zone_id THEN
    RETURN jsonb_build_object('success', true, 'vendor_id', p_vendor_id,
      'zone_id', p_zone_id, 'territory_id', p_territory_id,
      'message', 'This vendor is already assigned to the selected Zone.');
  END IF;

  IF v_previous_assignment_id IS NOT NULL THEN
    UPDATE public.zone_vendors
    SET status = 'inactive', unassigned_at = now()
    WHERE id = v_previous_assignment_id;
  END IF;

  INSERT INTO public.zone_vendors (zone_id, vendor_id, status, assigned_at)
  VALUES (p_zone_id, p_vendor_id, 'active', now())
  RETURNING id INTO v_new_assignment_id;

  INSERT INTO public.vendor_zone_assignment_history (
    vendor_id, previous_zone_id, new_zone_id, changed_by, event_type
  ) VALUES (
    p_vendor_id, v_previous_zone_id, p_zone_id, p_admin_user_id,
    CASE WHEN v_previous_zone_id IS NULL THEN 'assigned' ELSE 'reassigned' END
  );

  RETURN jsonb_build_object('success', true, 'vendor_id', p_vendor_id,
    'assignment_id', v_new_assignment_id, 'zone_id', p_zone_id,
    'territory_id', p_territory_id,
    'message', CASE WHEN v_previous_zone_id IS NULL
      THEN 'Vendor assigned to the selected Zone successfully.'
      ELSE 'Vendor Zone reassignment completed successfully.' END);
END;
$$;
REVOKE ALL ON FUNCTION public.mkh_reassign_vendor_zone_atomic(uuid, uuid, uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mkh_reassign_vendor_zone_atomic(uuid, uuid, uuid, uuid, text)
  TO service_role;

-- Application rejection is distinct from KYC rejection. It frees any pending
-- Zone reservation by changing the business-application status only; KYC status
-- and its immutable review history remain untouched.
CREATE OR REPLACE FUNCTION public.mkh_reject_vendor_application(
  p_application_id uuid,
  p_admin_user_id uuid,
  p_admin_effective_role text,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_admin public.profiles%ROWTYPE;
  v_app public.vendor_applications%ROWTYPE;
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'This application decision is server-only.' USING ERRCODE = '42501';
  END IF;
  IF p_admin_user_id IS NULL OR upper(btrim(coalesce(p_admin_effective_role, ''))) <> 'ADMIN' THEN
    RAISE EXCEPTION 'An active Admin authorization is required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_admin FROM public.profiles p
  WHERE p.id = p_admin_user_id AND upper(coalesce(p.role, '')) = 'ADMIN'
    AND lower(coalesce(p.status, '')) = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The Admin account is not active.' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_app FROM public.vendor_applications a
  WHERE a.id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vendor application was not found.' USING ERRCODE = 'P0002'; END IF;
  IF coalesce(v_app.status, 'pending') = 'rejected' THEN
    RETURN jsonb_build_object('success', true, 'application_id', p_application_id,
      'message', 'This application has already been rejected.');
  END IF;
  IF coalesce(v_app.status, 'pending') <> 'pending' THEN
    RAISE EXCEPTION 'Only pending vendor applications can be rejected.' USING ERRCODE = '23514';
  END IF;

  UPDATE public.vendor_applications
  SET status = 'rejected',
      onboarding_status = 'rejected',
      application_rejected_at = now(),
      application_rejected_by = p_admin_user_id,
      application_rejection_reason = nullif(left(btrim(coalesce(p_reason, '')), 1000), '')
  WHERE id = p_application_id;

  RETURN jsonb_build_object('success', true, 'application_id', p_application_id,
    'message', 'Vendor application rejected. Any pending Zone reservation has been released.');
END;
$$;
REVOKE ALL ON FUNCTION public.mkh_reject_vendor_application(uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mkh_reject_vendor_application(uuid, uuid, text, text)
  TO service_role;

COMMIT;

-- Post-apply validation queries for the future migration operator (READ ONLY):
-- SELECT to_regclass('public.vendor_onboarding_bank_accounts');
-- SELECT to_regclass('public.vendor_onboarding_identity_verifications');
-- SELECT to_regprocedure('public.mkh_submit_vendor_application(uuid,text,text,text,text,text,text,double precision,double precision,uuid,text,text,text,text,uuid,text,text,text)');
-- SELECT to_regprocedure('public.mkh_approve_vendor_application_with_bank(uuid,uuid,text)');
-- SELECT to_regprocedure('public.mkh_assign_vendor_application_zone(uuid,uuid,uuid,uuid,text)');
-- SELECT to_regprocedure('public.mkh_reassign_vendor_zone_atomic(uuid,uuid,uuid,uuid,text)');
-- SELECT to_regprocedure('public.mkh_reject_vendor_application(uuid,uuid,text,text)');
-- SELECT policyname, cmd FROM pg_policies WHERE schemaname='public'
--   AND tablename IN ('vendor_onboarding_bank_accounts','vendor_onboarding_identity_verifications');
