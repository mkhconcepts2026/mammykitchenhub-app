-- MKH Production employee AAL2 / RLS migration verification.
-- Run ONLY after the corresponding migration has been reviewed and applied:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f this-file
-- This test is read-only. It inspects catalog state and grants; it does not
-- create users, enrol factors, change data, or call any payout/business RPC.

DO $test$
DECLARE
  v_missing text;
  v_function regprocedure;
  v_required_functions text[] := ARRAY[
    'public.hr_decide_employee_approval(uuid,text,text)',
    'public.hr_list_pending_employee_approvals()',
    'public.hr_process_employee_role_change(uuid,text,text)',
    'public.list_employee_role_change_requests(text)',
    'public.list_employee_role_change_role_catalogue()',
    'public.admin_list_employees_for_role_change()',
    'public.submit_employee_role_change_request(uuid,uuid,uuid,text)',
    'public.admin_assign_rider(uuid,uuid)',
    'public.finance_get_order_financial_rows()',
    'public.mkh_admin_get_rider_assignment_snapshot()',
    'public.mkh_admin_set_rider_home_zone(uuid,uuid,text)',
    'public.mkh_admin_set_vendor_rider_coverage(uuid,uuid,text,text)',
    'public.mkh_trm_create_cross_zone_dispatch_offer(uuid,uuid,text)',
    'public.mkh_trm_get_dispatch_snapshot()',
    'public.zm_reassign_rider(uuid,uuid,text)',
    'public.resolve_vendor_payout(uuid,text,text,text)'
  ];
  v_name text;
BEGIN
  -- RLS remains enabled on every employee and location table covered here.
  FOREACH v_name IN ARRAY ARRAY[
    'employees','employee_roles','employee_drafts','employee_approvals',
    'employee_audit_logs','departments','employee_access_assignments',
    'employee_role_change_requests','rider_locations',
    'employee_mfa_recovery_requests'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = v_name
        AND c.relrowsecurity IS TRUE
    ) THEN
      RAISE EXCEPTION 'RLS is not enabled on public.%', v_name;
    END IF;
  END LOOP;

  -- Employee list is SELECT-only from authenticated clients.
  IF NOT has_table_privilege('authenticated','public.employees','SELECT')
     OR has_table_privilege('authenticated','public.employees','INSERT')
     OR has_table_privilege('authenticated','public.employees','UPDATE')
     OR has_table_privilege('authenticated','public.employees','DELETE') THEN
    RAISE EXCEPTION 'employees grant set is not least-privilege';
  END IF;

  -- Sensitive lifecycle/audit/assignment/recovery records are server-side only.
  FOREACH v_name IN ARRAY ARRAY[
    'employee_approvals','employee_audit_logs','employee_access_assignments',
    'employee_role_change_requests','employee_mfa_recovery_requests'
  ] LOOP
    IF has_table_privilege('authenticated',format('public.%I',v_name),'SELECT')
       OR has_table_privilege('authenticated',format('public.%I',v_name),'INSERT')
       OR has_table_privilege('authenticated',format('public.%I',v_name),'UPDATE')
       OR has_table_privilege('authenticated',format('public.%I',v_name),'DELETE') THEN
      RAISE EXCEPTION 'Authenticated role still has direct access to public.%', v_name;
    END IF;
  END LOOP;

  IF has_function_privilege('authenticated','public.mkh_assert_employee_aal2(text[])','EXECUTE')
     OR has_function_privilege('anon','public.mkh_assert_employee_aal2(text[])','EXECUTE') THEN
    RAISE EXCEPTION 'Internal AAL2 guard must not be directly callable through PostgREST';
  END IF;

  IF has_function_privilege('anon','public.can_vendor_insert_rider_earning(uuid,uuid)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.can_vendor_insert_rider_earning(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Vendor rider earning RLS helper grants are incorrect';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public'
      AND tablename='employees'
      AND policyname='mkh_employees_aal2_gate'
      AND permissive='RESTRICTIVE'
  ) THEN
    RAISE EXCEPTION 'employees restrictive AAL2 policy is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public'
      AND tablename='rider_locations'
      AND policyname='mkh_rider_locations_staff_scoped_select'
  ) THEN
    RAISE EXCEPTION 'Assignment-scoped rider location SELECT policy is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public'
      AND tablename='rider_locations'
      AND policyname='mkh_rider_locations_staff_aal2_gate'
      AND permissive='RESTRICTIVE'
  ) THEN
    RAISE EXCEPTION 'Rider location staff AAL2 policy is missing';
  END IF;

  IF has_function_privilege('anon','public.mkh_can_view_rider_location(uuid)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.mkh_can_view_rider_location(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Rider location scope helper execute grants are incorrect';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public'
      AND table_name='employee_mfa_recovery_requests'
      AND column_name='reviewed_by'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public'
      AND table_name='employee_mfa_recovery_requests'
      AND column_name='reviewed_at'
  ) THEN
    RAISE EXCEPTION 'Two-person recovery reviewer fields are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public'
      AND tablename='employee_drafts'
      AND policyname='mkh_employee_drafts_owner_select'
  ) THEN
    RAISE EXCEPTION 'Employee draft owner policy is missing';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public'
      AND tablename='rider_locations'
      AND policyname='Managers can view rider locations'
  ) THEN
    RAISE EXCEPTION 'The old blanket rider location read policy still exists';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public'
      AND tablename='rider_locations'
      AND policyname='Riders can update their own location'
      AND cmd='ALL'
  ) THEN
    RAISE EXCEPTION 'Riders own-location policy was not preserved';
  END IF;

  FOREACH v_name IN ARRAY v_required_functions LOOP
    v_function := to_regprocedure(v_name);
    IF v_function IS NULL THEN
      RAISE EXCEPTION 'Required staff RPC is missing: %', v_name;
    END IF;
    IF position('mkh_assert_employee_aal2' IN pg_get_functiondef(v_function)) = 0 THEN
      RAISE EXCEPTION 'AAL2 enforcement is missing from staff RPC: %', v_name;
    END IF;
  END LOOP;

  IF position('aal2' IN lower(pg_get_functiondef('public.mkh_commission_is_admin()'::regprocedure))) = 0 THEN
    RAISE EXCEPTION 'Commission administration helper is not AAL2-gated';
  END IF;

  -- Trigger functions must still exist as triggers but not be callable as RPCs.
  FOREACH v_name IN ARRAY ARRAY[
    'public.enforce_employee_geographic_integrity()',
    'public.enforce_employee_profile_territory_integrity()',
    'public.enforce_territory_locality_same_lga()',
    'public.prevent_invalid_locality_lga_change()',
    'public.prevent_invalid_territory_lga_change()',
    'public.capture_vendor_kyc_review_history()',
    'public.mkh_provision_vendor_wallet_after_insert()',
    'public.mkh_provision_zm_vha_beneficiary()'
  ] LOOP
    IF has_function_privilege('anon',v_name,'EXECUTE')
       OR has_function_privilege('authenticated',v_name,'EXECUTE') THEN
      RAISE EXCEPTION 'Trigger function remains directly executable: %', v_name;
    END IF;
  END LOOP;

  RAISE NOTICE 'MKH employee AAL2 / RLS catalog checks passed.';
END;
$test$;

-- Manual authenticated-session matrix (use designated QA staff accounts;
-- do not substitute a real employee account without the owner's approval):
--
-- AAL1:
--   * HR/Admin employee register, drafts, roles, departments -> denied.
--   * HR approval/role-change RPCs -> error: AAL2 required.
--   * Finance financial reporting / payout resolution -> error: AAL2 required.
--   * TRM, ZM, VHA rider-location reads -> no rows.
--   * Rider's own authenticated GPS upsert -> still allowed.
--   * Customer/vendor/rider Google sign-in and existing journeys -> unchanged.
--
-- AAL2:
--   * HR can read employee register, drafts, roles and departments; can call
--     HR approval/role-change RPCs.
--   * Admin/COO can read employee register and maintain the role/dept catalogue.
--   * TRM can see only riders in its assigned territory through active zone /
--     vendor coverage; ZM only its assigned zone; VHA only its assigned vendor.
--   * Admin/COO/Operations roles retain the operational GPS scope explicitly
--     defined in mkh_can_view_rider_location.
--   * A second TOTP authenticator can be enrolled and verified before any
--     factor is removed. Recovery approval must be by a different active
--     HR/Admin/COO account from both the requester and target employee.
--
-- No payout request, wallet balance, order assignment, NIN, or customer
-- transaction is created or modified by this test file.
