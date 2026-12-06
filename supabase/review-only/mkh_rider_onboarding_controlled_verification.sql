-- MKH Rider Onboarding — Youverify Sandbox / Paystack TEST controlled QA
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
  consent_at timestamptz not null,
  consent_version text not null,
  verified_at timestamptz,
  is_test_verification boolean not null default false,
  created_at timestamptz not null default now(),
  constraint rider_identity_verified_timestamp check (verification_status <> 'verified' or verified_at is not null),
  constraint rider_identity_test_provider_consistency check (
    (provider_environment = 'sandbox' and is_test_verification)
    or (provider_environment = 'live' and not is_test_verification)
  )
);

-- Idempotent additive column for installations where this review migration was partially applied.
alter table public.rider_onboarding_identity_verifications
  add column if not exists comparison_date_of_birth date;

create index if not exists idx_rider_onboarding_identity_applicant_created
  on public.rider_onboarding_identity_verifications(applicant_user_id, created_at desc);

create table if not exists public.rider_onboarding_bank_accounts (
  id uuid primary key default gen_random_uuid(),
  applicant_user_id uuid not null references public.profiles(id) on delete restrict,
  bank_name text not null,
  bank_code text,
  account_name text not null,
  account_number text,
  account_number_last4 char(4) not null,
  account_number_encrypted text not null,
  paystack_recipient_code text,
  verification_status text not null check (verification_status in ('pending','verified','test_verified','rejected')),
  is_test_account boolean not null default false,
  verified_at timestamptz,
  rider_id uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rider_onboarding_bank_no_plaintext check (account_number is null),
  constraint rider_onboarding_test_bank_no_recipient check (not is_test_account or paystack_recipient_code is null),
  constraint rider_onboarding_bank_verified_timestamp check (verification_status not in ('verified','test_verified') or verified_at is not null)
);

create index if not exists idx_rider_onboarding_bank_applicant_created
  on public.rider_onboarding_bank_accounts(applicant_user_id, created_at desc);

create table if not exists public.rider_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_user_id uuid not null references public.profiles(id) on delete restrict,
  full_name text not null,
  email text not null,
  phone text not null,
  engagement_type text not null check (engagement_type in ('ride_to_own','freelancer')),
  service_area text not null,
  applicant_details jsonb not null default '{}'::jsonb,
  identity_verification_id uuid not null references public.rider_onboarding_identity_verifications(id) on delete restrict,
  bank_account_id uuid not null references public.rider_onboarding_bank_accounts(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending','under_review','requires_attention','approved_test','rejected')),
  assessment_status text not null default 'pending' check (assessment_status in ('pending','passed','failed')),
  training_status text not null default 'pending' check (training_status in ('pending','passed','failed')),
  is_test_application boolean not null default true check (is_test_application),
  admin_review_notes text,
  reviewed_by uuid references public.profiles(id) on delete restrict,
  approved_by uuid references public.profiles(id) on delete restrict,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_rider_applications_one_open_per_applicant
  on public.rider_applications(applicant_user_id)
  where status in ('pending','under_review');
create index if not exists idx_rider_applications_status_created
  on public.rider_applications(status, created_at desc);

create table if not exists public.rider_onboarding_documents (
  id uuid primary key default gen_random_uuid(),
  applicant_user_id uuid not null references public.profiles(id) on delete restrict,
  application_id uuid references public.rider_applications(id) on delete restrict,
  document_type text not null check (document_type in (
    'profile_photo','rider_license','vehicle_ownership','vehicle_authorization',
    'vehicle_registration','vehicle_insurance','roadworthiness','commercial_permit','address_evidence'
  )),
  storage_path text not null unique,
  original_file_name text not null,
  mime_type text not null check (mime_type in ('application/pdf','image/jpeg','image/png','image/webp')),
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  review_status text not null default 'pending' check (review_status in ('pending','approved','requires_attention','rejected')),
  review_notes text,
  reviewed_by uuid references public.profiles(id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint rider_onboarding_document_path_owner check (split_part(storage_path,'/',1) = applicant_user_id::text)
);

create index if not exists idx_rider_onboarding_documents_applicant_created
  on public.rider_onboarding_documents(applicant_user_id, created_at desc);
create index if not exists idx_rider_onboarding_documents_application
  on public.rider_onboarding_documents(application_id, created_at desc);

create table if not exists public.rider_application_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.rider_applications(id) on delete restrict,
  actor_user_id uuid references public.profiles(id) on delete restrict,
  event_type text not null,
  from_status text,
  to_status text,
  notes text,
  event_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_rider_application_events_application_created
  on public.rider_application_events(application_id, created_at desc);

-- Private Storage bucket for Rider KYC evidence. Existing bucket configuration is not overwritten.
do $$
begin
  if exists (select 1 from storage.buckets where id = 'rider-onboarding-documents' and public = true) then
    raise exception 'The rider-onboarding-documents bucket already exists as public. Stop and review its configuration.';
  end if;
  insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values (
    'rider-onboarding-documents', 'rider-onboarding-documents', false, 10485760,
    array['application/pdf','image/jpeg','image/png','image/webp']::text[]
  )
  on conflict (id) do nothing;
end $$;

-- Authenticated applicants may upload new objects only within their own UID folder.
-- No applicant update/delete policy is created; submitted evidence is immutable in the applicant UI.
drop policy if exists "MKH rider applicant upload own onboarding documents" on storage.objects;
create policy "MKH rider applicant upload own onboarding documents"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'rider-onboarding-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

alter table public.rider_onboarding_identity_verifications enable row level security;
alter table public.rider_onboarding_bank_accounts enable row level security;
alter table public.rider_applications enable row level security;
alter table public.rider_onboarding_documents enable row level security;
alter table public.rider_application_events enable row level security;

revoke all on table public.rider_onboarding_identity_verifications from public, anon, authenticated;
revoke all on table public.rider_onboarding_bank_accounts from public, anon, authenticated;
revoke all on table public.rider_applications from public, anon, authenticated;
revoke all on table public.rider_onboarding_documents from public, anon, authenticated;
revoke all on table public.rider_application_events from public, anon, authenticated;
grant all on table public.rider_onboarding_identity_verifications to service_role;
grant all on table public.rider_onboarding_bank_accounts to service_role;
grant all on table public.rider_applications to service_role;
grant all on table public.rider_onboarding_documents to service_role;
grant all on table public.rider_application_events to service_role;

-- Compare the first and last applicant-name tokens to the bank beneficiary while
-- tolerating middle names and punctuation returned by the bank directory.
create or replace function public.mkh_rider_bank_name_matches(p_applicant_name text, p_account_name text)
returns boolean
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  v_applicant_tokens text[];
  v_account_tokens text[];
begin
  v_applicant_tokens := array_remove(
    regexp_split_to_array(trim(regexp_replace(upper(coalesce(p_applicant_name, '')), '[^[:alnum:]]+', ' ', 'g')), ' +'),
    ''
  );
  v_account_tokens := array_remove(
    regexp_split_to_array(trim(regexp_replace(upper(coalesce(p_account_name, '')), '[^[:alnum:]]+', ' ', 'g')), ' +'),
    ''
  );
  if coalesce(array_length(v_applicant_tokens, 1), 0) < 2
     or coalesce(array_length(v_account_tokens, 1), 0) < 2 then
    return false;
  end if;
  return v_account_tokens @> array[
    v_applicant_tokens[1],
    v_applicant_tokens[array_length(v_applicant_tokens, 1)]
  ];
end;
$$;
revoke all on function public.mkh_rider_bank_name_matches(text,text) from public, anon, authenticated;
grant execute on function public.mkh_rider_bank_name_matches(text,text) to service_role;

-- Submission is authenticated and is limited to genuine Youverify Sandbox + Paystack TEST records.
-- All rider applicant data is stored separately from identity/bank credentials.
create or replace function public.mkh_submit_rider_application(
  p_engagement_type text,
  p_phone text,
  p_service_area text,
  p_applicant_details jsonb,
  p_identity_verification_id uuid,
  p_bank_account_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_identity public.rider_onboarding_identity_verifications%rowtype;
  v_bank public.rider_onboarding_bank_accounts%rowtype;
  v_existing_id uuid;
  v_app_id uuid;
  v_full_name text;
  v_date_of_birth date;
  v_docs text[];
  v_required text[];
  v_missing text;
begin
  if v_user_id is null then raise exception 'Authentication is required.'; end if;
  if not exists (
    select 1 from auth.users as auth_user
    where auth_user.id = v_user_id and auth_user.email_confirmed_at is not null
  ) then
    raise exception 'Verify your email address before submitting a Rider Application.';
  end if;
  if p_engagement_type not in ('ride_to_own','freelancer') then raise exception 'Choose Ride-to-Own or Freelancer.'; end if;
  if length(btrim(coalesce(p_phone,''))) < 7 or length(btrim(coalesce(p_service_area,''))) < 2 then raise exception 'A valid phone number and service area are required.'; end if;
  if p_applicant_details is null or jsonb_typeof(p_applicant_details) <> 'object' then raise exception 'Rider application details are required.'; end if;
  if coalesce(p_applicant_details->'declarations'->>'accurate','false') <> 'true'
     or coalesce(p_applicant_details->'declarations'->>'safety','false') <> 'true'
     or coalesce(p_applicant_details->'declarations'->>'privacy','false') <> 'true'
     or coalesce(p_applicant_details->'declarations'->>'noCod','false') <> 'true' then
    raise exception 'All applicant declarations must be accepted before submission.';
  end if;

  v_full_name := btrim(coalesce(p_applicant_details->>'first_name','') || ' ' || coalesce(p_applicant_details->>'last_name',''));
  if length(v_full_name) < 4 then raise exception 'The applicant legal name is incomplete.'; end if;
  if coalesce(p_applicant_details->>'date_of_birth','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'A valid date of birth is required.'; end if;
  begin
    v_date_of_birth := (p_applicant_details->>'date_of_birth')::date;
  exception when others then
    raise exception 'A valid date of birth is required.';
  end;

  select * into v_profile from public.profiles where id=v_user_id for update;
  if not found then raise exception 'MKH profile is not available.'; end if;
  if v_profile.vendor_id is not null or lower(coalesce(v_profile.role,'')) not in ('customer','rider_applicant') then
    raise exception 'This MKH account is not eligible for Rider Onboarding.';
  end if;

  select * into v_identity from public.rider_onboarding_identity_verifications
    where id=p_identity_verification_id and applicant_user_id=v_user_id for update;
  if not found or v_identity.provider <> 'youverify' or v_identity.provider_environment <> 'sandbox'
     or v_identity.verification_status <> 'verified' or not v_identity.all_validation_passed or not v_identity.is_test_verification then
    raise exception 'A passing Youverify Sandbox result for the approved synthetic test NIN is required.';
  end if;
  if lower(regexp_replace(btrim(v_identity.subject_full_name), '[[:space:]]+', ' ', 'g'))
       <> lower(regexp_replace(btrim(v_full_name), '[[:space:]]+', ' ', 'g'))
     or v_identity.comparison_date_of_birth is distinct from v_date_of_birth then
    raise exception 'The applicant name or date of birth changed after NIN verification. Repeat the online identity check.';
  end if;

  select * into v_bank from public.rider_onboarding_bank_accounts
    where id=p_bank_account_id and applicant_user_id=v_user_id for update;
  if not found or v_bank.verification_status <> 'test_verified' or not v_bank.is_test_account
     or v_bank.paystack_recipient_code is not null or v_bank.account_number is not null then
    raise exception 'A passing Paystack TEST bank resolution is required. Transfer recipients are not permitted for QA applications.';
  end if;
  if not public.mkh_rider_bank_name_matches(v_full_name, v_bank.account_name) then
    raise exception 'The verified bank beneficiary name does not match the applicant first and last names. Please use a matching account or request authorised Finance review.';
  end if;

  select id into v_existing_id from public.rider_applications
    where applicant_user_id=v_user_id and status in ('pending','under_review') limit 1;
  if v_existing_id is not null then raise exception 'You already have a Rider Application awaiting review.'; end if;

  v_required := array['profile_photo','rider_license'];
  if p_engagement_type='freelancer' then
    if coalesce(p_applicant_details->>'bike_ownership_type','') not in ('owned','authorized_use') then raise exception 'Select motorcycle ownership or lawful-use status.'; end if;
    if length(btrim(coalesce(p_applicant_details->>'bike_make',''))) = 0 or length(btrim(coalesce(p_applicant_details->>'bike_model',''))) = 0 or length(btrim(coalesce(p_applicant_details->>'registration_number',''))) = 0 then
      raise exception 'Freelancer motorcycle make, model and registration number are required.';
    end if;
    if p_applicant_details->>'bike_ownership_type'='owned' then v_required := v_required || array['vehicle_ownership'];
    else v_required := v_required || array['vehicle_authorization']; end if;
    v_required := v_required || array['vehicle_registration','vehicle_insurance','roadworthiness'];
    if p_applicant_details->>'commercial_permit_required'='yes' then v_required := v_required || array['commercial_permit']; end if;
  end if;

  select array_agg(distinct document_type) into v_docs
    from public.rider_onboarding_documents
    where applicant_user_id=v_user_id and application_id is null and review_status='pending';
  select string_agg(required.doc_type, ', ') into v_missing
    from unnest(v_required) as required(doc_type)
    where not (coalesce(v_docs, array[]::text[]) @> array[required.doc_type]);
  if v_missing is not null then raise exception 'Missing required Rider KYC documents: %.', v_missing; end if;

  insert into public.rider_applications(
    applicant_user_id,full_name,email,phone,engagement_type,service_area,applicant_details,
    identity_verification_id,bank_account_id,is_test_application
  ) values (
    v_user_id,v_full_name,coalesce(v_profile.email,''),btrim(p_phone),p_engagement_type,btrim(p_service_area),p_applicant_details,
    v_identity.id,v_bank.id,true
  ) returning id into v_app_id;

  update public.rider_onboarding_documents set application_id=v_app_id
    where applicant_user_id=v_user_id and application_id is null and review_status='pending';

  insert into public.rider_application_events(application_id,actor_user_id,event_type,from_status,to_status,notes,event_metadata)
  values(v_app_id,v_user_id,'application_submitted',null,'pending','Rider Application submitted for controlled QA review.',
    jsonb_build_object('engagement_type',p_engagement_type,'identity_environment','sandbox','bank_environment','test'));

  -- Preserve the existing customer profile role/status. The application is not an active Rider account.
  return jsonb_build_object(
    'success',true,'is_test_application',true,
    'application',jsonb_build_object('id',v_app_id,'status','pending','engagement_type',p_engagement_type),
    'message','Controlled MKH Rider QA application submitted. This account remains non-operational and has no dispatch, wallet or withdrawal access.'
  );
end;
$$;
revoke all on function public.mkh_submit_rider_application(text,text,text,jsonb,uuid,uuid) from public, anon;
grant execute on function public.mkh_submit_rider_application(text,text,text,jsonb,uuid,uuid) to authenticated;

-- Admin status changes and their audit events are committed in one transaction.
-- The API separately enforces current_effective_app_role() = ADMIN / COO.
create or replace function public.mkh_update_rider_application_admin_review(
  p_application_id uuid,
  p_admin_user_id uuid,
  p_action text,
  p_assessment_status text default null,
  p_training_status text default null,
  p_notes text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_app public.rider_applications%rowtype;
  v_new_status text;
  v_event_type text;
  v_notes text := nullif(left(btrim(coalesce(p_notes, '')), 2000), '');
begin
  if p_admin_user_id is null or not exists (
    select 1 from public.profiles where id = p_admin_user_id and status = 'active'
  ) then
    raise exception 'An active Admin reviewer is required.';
  end if;

  select * into v_app from public.rider_applications
  where id = p_application_id for update;
  if not found or not v_app.is_test_application or v_app.status not in ('pending', 'under_review') then
    raise exception 'This controlled QA Rider Application is not available for review.';
  end if;

  if p_action = 'readiness' then
    if p_assessment_status not in ('pending', 'passed', 'failed')
       or p_training_status not in ('pending', 'passed', 'failed') then
      raise exception 'Assessment and training status must be pending, passed or failed.';
    end if;
    v_new_status := 'under_review';
    v_event_type := 'readiness_review_updated';
    update public.rider_applications set
      assessment_status = p_assessment_status,
      training_status = p_training_status,
      admin_review_notes = v_notes,
      status = v_new_status,
      reviewed_by = p_admin_user_id,
      updated_at = now()
    where id = v_app.id;
  elsif p_action = 'requires_attention' then
    if v_notes is null then raise exception 'A correction note is required.'; end if;
    v_new_status := 'requires_attention';
    v_event_type := 'correction_requested';
    update public.rider_applications set status = v_new_status, admin_review_notes = v_notes,
      reviewed_by = p_admin_user_id, updated_at = now()
    where id = v_app.id;
  elsif p_action = 'reject' then
    v_notes := coalesce(v_notes, 'Application rejected by Admin.');
    v_new_status := 'rejected';
    v_event_type := 'application_rejected';
    update public.rider_applications set status = v_new_status, admin_review_notes = v_notes,
      reviewed_by = p_admin_user_id, updated_at = now()
    where id = v_app.id;
  else
    raise exception 'Unsupported Rider Admin review action.';
  end if;

  insert into public.rider_application_events(
    application_id, actor_user_id, event_type, from_status, to_status, notes, event_metadata
  ) values (
    v_app.id, p_admin_user_id, v_event_type, v_app.status, v_new_status, v_notes,
    jsonb_build_object(
      'assessment_status', case when p_action = 'readiness' then p_assessment_status else null end,
      'training_status', case when p_action = 'readiness' then p_training_status else null end
    )
  );

  return jsonb_build_object('success', true, 'application_id', v_app.id, 'status', v_new_status);
end;
$$;
revoke all on function public.mkh_update_rider_application_admin_review(uuid,uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.mkh_update_rider_application_admin_review(uuid,uuid,text,text,text,text) to service_role;

-- A document cannot be marked approved without the corresponding audit event.
-- Requesting a correction also moves the application to Requires Attention atomically.
create or replace function public.mkh_review_rider_application_document(
  p_application_id uuid,
  p_document_id uuid,
  p_admin_user_id uuid,
  p_decision text,
  p_notes text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_app public.rider_applications%rowtype;
  v_doc public.rider_onboarding_documents%rowtype;
  v_notes text := nullif(left(btrim(coalesce(p_notes, '')), 2000), '');
  v_event_type text;
  v_app_status text;
begin
  if p_admin_user_id is null or not exists (
    select 1 from public.profiles where id = p_admin_user_id and status = 'active'
  ) then
    raise exception 'An active Admin reviewer is required.';
  end if;
  if p_decision not in ('approved', 'requires_attention') then
    raise exception 'Choose an approved document or request a correction.';
  end if;
  if p_decision = 'requires_attention' and v_notes is null then
    raise exception 'A correction note is required.';
  end if;

  select * into v_app from public.rider_applications
  where id = p_application_id for update;
  if not found or not v_app.is_test_application or v_app.status not in ('pending', 'under_review') then
    raise exception 'This controlled QA Rider Application is not available for document review.';
  end if;

  select * into v_doc from public.rider_onboarding_documents
  where id = p_document_id and application_id = v_app.id
    and applicant_user_id = v_app.applicant_user_id for update;
  if not found or v_doc.review_status not in ('pending', 'requires_attention') then
    raise exception 'This Rider document is not available for review.';
  end if;

  update public.rider_onboarding_documents set
    review_status = p_decision,
    review_notes = v_notes,
    reviewed_by = p_admin_user_id,
    reviewed_at = now()
  where id = v_doc.id;

  v_app_status := v_app.status;
  if p_decision = 'requires_attention' then
    update public.rider_applications set status = 'requires_attention', admin_review_notes = v_notes,
      reviewed_by = p_admin_user_id, updated_at = now()
    where id = v_app.id;
    v_app_status := 'requires_attention';
    v_event_type := 'document_correction_requested';
  else
    v_event_type := 'document_approved';
  end if;

  insert into public.rider_application_events(
    application_id, actor_user_id, event_type, from_status, to_status, notes, event_metadata
  ) values (
    v_app.id, p_admin_user_id, v_event_type, v_app.status, v_app_status, v_notes,
    jsonb_build_object('document_id', v_doc.id, 'document_type', v_doc.document_type, 'document_decision', p_decision)
  );

  return jsonb_build_object(
    'success', true, 'application_id', v_app.id, 'document_id', v_doc.id,
    'document_review_status', p_decision, 'application_status', v_app_status,
    'message', case when p_decision = 'approved'
      then 'The Rider document was approved and its audit event was recorded.'
      else 'The application was returned for correction; the document decision and audit event were recorded.' end
  );
end;
$$;
revoke all on function public.mkh_review_rider_application_document(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.mkh_review_rider_application_document(uuid,uuid,uuid,text,text) to service_role;

-- Admin/COO API calls this after separately checking current_effective_app_role().
-- The function can only complete the test review; it never makes a live rider.
create or replace function public.mkh_mark_rider_application_test_reviewed(
  p_application_id uuid,
  p_admin_user_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_app public.rider_applications%rowtype;
  v_identity public.rider_onboarding_identity_verifications%rowtype;
  v_bank public.rider_onboarding_bank_accounts%rowtype;
  v_full_name text;
  v_applicant_dob date;
  v_required text[];
  v_missing text;
begin
  if p_admin_user_id is null or not exists(select 1 from public.profiles where id=p_admin_user_id and status='active') then
    raise exception 'An active Admin reviewer is required.';
  end if;
  select * into v_app from public.rider_applications where id=p_application_id for update;
  if not found or v_app.status not in ('pending','under_review') or not v_app.is_test_application then
    raise exception 'This controlled QA Rider Application is not available for test review.';
  end if;
  if v_app.assessment_status <> 'passed' or v_app.training_status <> 'passed' then
    raise exception 'Practical assessment and training must both be marked Passed before completing the test review.';
  end if;
  select * into v_identity from public.rider_onboarding_identity_verifications
    where id=v_app.identity_verification_id and applicant_user_id=v_app.applicant_user_id;
  if not found or v_identity.provider <> 'youverify' or v_identity.provider_environment <> 'sandbox'
     or v_identity.verification_status <> 'verified' or not v_identity.all_validation_passed or not v_identity.is_test_verification then
    raise exception 'A passing Youverify Sandbox result is required for this QA review.';
  end if;
  v_full_name := btrim(coalesce(v_app.applicant_details->>'first_name','') || ' ' || coalesce(v_app.applicant_details->>'last_name',''));
  begin
    v_applicant_dob := (v_app.applicant_details->>'date_of_birth')::date;
  exception when others then
    raise exception 'The application date of birth is invalid. Repeat online identity verification.';
  end;
  if lower(regexp_replace(btrim(v_identity.subject_full_name), '[[:space:]]+', ' ', 'g'))
       <> lower(regexp_replace(btrim(v_full_name), '[[:space:]]+', ' ', 'g'))
     or v_identity.comparison_date_of_birth is distinct from v_applicant_dob then
    raise exception 'The application name or date of birth does not match the verified identity comparison.';
  end if;
  select * into v_bank from public.rider_onboarding_bank_accounts
    where id=v_app.bank_account_id and applicant_user_id=v_app.applicant_user_id;
  if not found or not v_bank.is_test_account or v_bank.verification_status <> 'test_verified'
     or v_bank.paystack_recipient_code is not null or v_bank.account_number is not null then
    raise exception 'A passing Paystack TEST bank verification is required for this QA review.';
  end if;
  if not public.mkh_rider_bank_name_matches(v_full_name, v_bank.account_name) then
    raise exception 'The verified bank beneficiary name does not match the applicant first and last names.';
  end if;

  v_required := array['profile_photo','rider_license'];
  if v_app.engagement_type = 'freelancer' then
    if coalesce(v_app.applicant_details->>'bike_ownership_type','') = 'owned' then
      v_required := v_required || array['vehicle_ownership'];
    elsif coalesce(v_app.applicant_details->>'bike_ownership_type','') = 'authorized_use' then
      v_required := v_required || array['vehicle_authorization'];
    else
      raise exception 'Freelancer motorcycle ownership or lawful-use status is missing.';
    end if;
    v_required := v_required || array['vehicle_registration','vehicle_insurance','roadworthiness'];
    if v_app.applicant_details->>'commercial_permit_required' = 'yes' then
      v_required := v_required || array['commercial_permit'];
    end if;
  end if;
  select string_agg(required.doc_type, ', ') into v_missing
  from unnest(v_required) as required(doc_type)
  where not exists (
    select 1 from public.rider_onboarding_documents d
    where d.application_id = v_app.id and d.applicant_user_id = v_app.applicant_user_id
      and d.document_type = required.doc_type and d.review_status = 'approved'
  );
  if v_missing is not null then
    raise exception 'The following required Rider documents are not approved: %.', v_missing;
  end if;
  if exists (
    select 1 from public.rider_onboarding_documents d
    where d.application_id = v_app.id and d.applicant_user_id = v_app.applicant_user_id
      and d.review_status <> 'approved'
  ) then
    raise exception 'Every submitted KYC document must be reviewed and approved before completing the test review.';
  end if;

  update public.rider_applications set status='approved_test',reviewed_by=p_admin_user_id,approved_by=p_admin_user_id,approved_at=now(),updated_at=now()
    where id=v_app.id;
  insert into public.rider_application_events(application_id,actor_user_id,event_type,from_status,to_status,notes,event_metadata)
    values(v_app.id,p_admin_user_id,'test_review_completed',v_app.status,'approved_test','Controlled sandbox application review completed. No operational rider activation.',
      jsonb_build_object('operational_activation',false,'wallet_created',false,'payout_recipient_created',false,'home_zone_assigned',false));

  -- Important: do not update profiles; do not create a rider wallet, bank beneficiary,
  -- home-zone assignment or dispatch record. Historical operational tables remain untouched.
  return jsonb_build_object('success',true,'status','approved_test','is_test_application',true,
    'message','Controlled Rider QA review completed. No Rider role, wallet, payout beneficiary, Home Zone or dispatch access was activated.');
end;
$$;
revoke all on function public.mkh_mark_rider_application_test_reviewed(uuid,uuid) from public, anon, authenticated;
grant execute on function public.mkh_mark_rider_application_test_reviewed(uuid,uuid) to service_role;

commit;

-- READ-ONLY POST-APPROVAL VALIDATION (after separately authorised migration application):
-- select to_regclass('public.rider_applications'), to_regclass('public.rider_onboarding_identity_verifications'),
--        to_regclass('public.rider_onboarding_bank_accounts'), to_regclass('public.rider_onboarding_documents'),
--        to_regclass('public.rider_application_events');
-- select to_regprocedure('public.mkh_submit_rider_application(text,text,text,jsonb,uuid,uuid)'),
--        to_regprocedure('public.mkh_mark_rider_application_test_reviewed(uuid,uuid)');
-- select id, status, is_test_application, created_at from public.rider_applications order by created_at desc limit 20;
