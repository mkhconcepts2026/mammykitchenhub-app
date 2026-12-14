BEGIN;

-- A shared, server-side guard for SECURITY DEFINER employee operations.
-- The caller's JWT remains the source of auth.uid() and auth.jwt(), even when
-- a protected SECURITY DEFINER RPC invokes this SECURITY INVOKER helper.
CREATE OR REPLACE FUNCTION public.mkh_assert_employee_aal2(p_allowed_roles text[])
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' THEN
    RAISE EXCEPTION 'AAL2 verification is required for this employee operation'
      USING ERRCODE = '42501';
  END IF;

  v_role := public.current_effective_app_role();
  IF v_role IS NULL OR NOT (v_role = ANY(COALESCE(p_allowed_roles, ARRAY[]::text[]))) THEN
    RAISE EXCEPTION 'Your current MKH employee role is not authorised for this operation'
      USING ERRCODE = '42501';
  END IF;

  RETURN v_role;
END;
$function$;

REVOKE ALL ON FUNCTION public.mkh_assert_employee_aal2(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mkh_assert_employee_aal2(text[]) TO postgres, service_role;

-- Employee register: authenticated clients may read only for HR/Admin/COO.
-- Creation and lifecycle mutations already use trusted server-side Admin APIs.
DROP POLICY IF EXISTS employees_insert ON public.employees;
DROP POLICY IF EXISTS employees_select ON public.employees;
DROP POLICY IF EXISTS employees_update ON public.employees;

REVOKE ALL ON TABLE public.employees FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.employees TO authenticated;

CREATE POLICY mkh_employees_aal2_gate
ON public.employees
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT auth.jwt() ->> 'aal') = 'aal2')
WITH CHECK ((SELECT auth.jwt() ->> 'aal') = 'aal2');

CREATE POLICY mkh_employees_hr_admin_read
ON public.employees
FOR SELECT
TO authenticated
USING ((SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO'));

-- Employee role catalogue: only HR/Admin/COO may read or maintain it.
DROP POLICY IF EXISTS employee_roles_delete ON public.employee_roles;
DROP POLICY IF EXISTS employee_roles_insert ON public.employee_roles;
DROP POLICY IF EXISTS employee_roles_select ON public.employee_roles;
DROP POLICY IF EXISTS employee_roles_update ON public.employee_roles;

REVOKE ALL ON TABLE public.employee_roles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.employee_roles TO authenticated;

CREATE POLICY mkh_employee_roles_aal2_gate
ON public.employee_roles
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT auth.jwt() ->> 'aal') = 'aal2')
WITH CHECK ((SELECT auth.jwt() ->> 'aal') = 'aal2');

CREATE POLICY mkh_employee_roles_hr_admin_read
ON public.employee_roles
FOR SELECT
TO authenticated
USING ((SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO'));

CREATE POLICY mkh_employee_roles_hr_admin_insert
ON public.employee_roles
FOR INSERT
TO authenticated
WITH CHECK ((SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO'));

CREATE POLICY mkh_employee_roles_hr_admin_update
ON public.employee_roles
FOR UPDATE
TO authenticated
USING ((SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO'))
WITH CHECK ((SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO'));

-- Drafts remain available to the employee administrator who created them only.
DROP POLICY IF EXISTS employee_drafts_delete ON public.employee_drafts;
DROP POLICY IF EXISTS employee_drafts_insert ON public.employee_drafts;
DROP POLICY IF EXISTS employee_drafts_select ON public.employee_drafts;
DROP POLICY IF EXISTS employee_drafts_update ON public.employee_drafts;

REVOKE ALL ON TABLE public.employee_drafts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.employee_drafts TO authenticated;

CREATE POLICY mkh_employee_drafts_aal2_gate
ON public.employee_drafts
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT auth.jwt() ->> 'aal') = 'aal2')
WITH CHECK ((SELECT auth.jwt() ->> 'aal') = 'aal2');

CREATE POLICY mkh_employee_drafts_owner_select
ON public.employee_drafts
FOR SELECT
TO authenticated
USING (
  created_by = (SELECT auth.uid())
  AND (SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO')
);

CREATE POLICY mkh_employee_drafts_owner_insert
ON public.employee_drafts
FOR INSERT
TO authenticated
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND (SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO')
);

CREATE POLICY mkh_employee_drafts_owner_update
ON public.employee_drafts
FOR UPDATE
TO authenticated
USING (
  created_by = (SELECT auth.uid())
  AND (SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO')
)
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND (SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO')
);

CREATE POLICY mkh_employee_drafts_owner_delete
ON public.employee_drafts
FOR DELETE
TO authenticated
USING (
  created_by = (SELECT auth.uid())
  AND (SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO')
);

-- Approval and audit rows are written by the server/SECURITY DEFINER functions,
-- not by browser clients. Remove the broad authenticated direct-access policies.
DROP POLICY IF EXISTS employee_approvals_insert ON public.employee_approvals;
DROP POLICY IF EXISTS employee_approvals_select ON public.employee_approvals;
DROP POLICY IF EXISTS employee_approvals_update ON public.employee_approvals;
DROP POLICY IF EXISTS employee_audit_insert ON public.employee_audit_logs;
DROP POLICY IF EXISTS employee_audit_select ON public.employee_audit_logs;
DROP POLICY IF EXISTS employee_audit_update ON public.employee_audit_logs;

REVOKE ALL ON TABLE public.employee_approvals FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.employee_audit_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.employee_approvals TO service_role;
GRANT ALL ON TABLE public.employee_audit_logs TO service_role;

CREATE POLICY mkh_employee_approvals_aal2_gate
ON public.employee_approvals
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT auth.jwt() ->> 'aal') = 'aal2')
WITH CHECK ((SELECT auth.jwt() ->> 'aal') = 'aal2');

CREATE POLICY mkh_employee_audit_logs_aal2_gate
ON public.employee_audit_logs
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT auth.jwt() ->> 'aal') = 'aal2')
WITH CHECK ((SELECT auth.jwt() ->> 'aal') = 'aal2');

-- Department catalogue is used by HR/Admin employee management screens.
DROP POLICY IF EXISTS departments_insert ON public.departments;
DROP POLICY IF EXISTS departments_select ON public.departments;
DROP POLICY IF EXISTS departments_update ON public.departments;

REVOKE ALL ON TABLE public.departments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.departments TO authenticated;

CREATE POLICY mkh_departments_aal2_gate
ON public.departments
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT auth.jwt() ->> 'aal') = 'aal2')
WITH CHECK ((SELECT auth.jwt() ->> 'aal') = 'aal2');

CREATE POLICY mkh_departments_hr_admin_read
ON public.departments
FOR SELECT
TO authenticated
USING ((SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO'));

CREATE POLICY mkh_departments_hr_admin_insert
ON public.departments
FOR INSERT
TO authenticated
WITH CHECK ((SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO'));

CREATE POLICY mkh_departments_hr_admin_update
ON public.departments
FOR UPDATE
TO authenticated
USING ((SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO'))
WITH CHECK ((SELECT public.current_effective_app_role()) IN ('HR', 'ADMIN', 'COO'));

-- Assignment history is accessed through role-checked SECURITY DEFINER RPCs
-- and trusted server APIs, never directly from an authenticated browser client.
REVOKE ALL ON TABLE public.employee_access_assignments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.employee_role_change_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.employee_access_assignments TO service_role;
GRANT ALL ON TABLE public.employee_role_change_requests TO service_role;

CREATE POLICY mkh_employee_access_assignments_aal2_gate
ON public.employee_access_assignments
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT auth.jwt() ->> 'aal') = 'aal2')
WITH CHECK ((SELECT auth.jwt() ->> 'aal') = 'aal2');

CREATE POLICY mkh_employee_role_change_requests_aal2_gate
ON public.employee_role_change_requests
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT auth.jwt() ->> 'aal') = 'aal2')
WITH CHECK ((SELECT auth.jwt() ->> 'aal') = 'aal2');

-- Return a GPS row only to an AAL2 staff member whose active operational
-- assignments include that rider. Admin/COO/Executive/Operations/Division
-- retain global operations visibility; TRM, ZM and VHA are scoped by assignment.
CREATE OR REPLACE FUNCTION public.mkh_can_view_rider_location(p_rider_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_role text;
BEGIN
  IF v_actor IS NULL
     OR COALESCE(auth.jwt() ->> 'aal', 'aal1') <> 'aal2'
     OR p_rider_id IS NULL THEN
    RETURN false;
  END IF;

  -- Never expose a stale GPS row for an inactive, disabled or non-rider profile.
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = p_rider_id
      AND lower(COALESCE(p.role, '')) = 'rider'
      AND lower(COALESCE(p.status, '')) = 'active'
  ) THEN
    RETURN false;
  END IF;

  v_role := public.current_effective_app_role();

  IF v_role IN ('ADMIN', 'COO', 'EXECUTIVE', 'OPERATIONS', 'DIVISION') THEN
    RETURN true;
  END IF;

  IF v_role IN ('TERRITORY', 'RELATIONSHIP_MANAGER') THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.employees e
      JOIN public.mkh_trm_territory_assignments ta
        ON ta.employee_id = e.id
       AND ta.status = 'active'
       AND ta.deactivated_at IS NULL
      JOIN public.zones z
        ON z.territory_id = ta.territory_id
       AND z.is_active IS TRUE
      WHERE e.profile_id = v_actor
        AND lower(COALESCE(e.status, '')) = 'active'
        AND lower(COALESCE(e.employment_status, '')) = 'active'
        AND (
          EXISTS (
            SELECT 1
            FROM public.rider_home_zone_assignments h
            WHERE h.rider_id = p_rider_id
              AND h.home_zone_id = z.id
              AND h.status = 'active'
              AND h.unassigned_at IS NULL
          )
          OR EXISTS (
            SELECT 1
            FROM public.zone_vendors zv
            JOIN public.vendor_riders vr
              ON vr.vendor_id = zv.vendor_id
             AND vr.rider_id = p_rider_id
             AND vr.status = 'active'
             AND vr.unassigned_at IS NULL
            WHERE zv.zone_id = z.id
              AND zv.status = 'active'
              AND zv.unassigned_at IS NULL
          )
          OR EXISTS (
            SELECT 1
            FROM public.orders o
            WHERE o.rider_id = p_rider_id
              AND (o.territory_id = ta.territory_id OR o.zone_id = z.id)
              AND lower(COALESCE(o.status, '')) IN ('assigned', 'accepted', 'picked_up')
          )
        )
    );
  END IF;

  IF v_role IN ('ZONAL_MANAGER', 'ZONE_MANAGER', 'ZONEMANAGER', 'ZONALMANAGER', 'ZM') THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.employees e
      JOIN public.zonal_manager_zones zmz
        ON zmz.employee_id = e.id
       AND zmz.status = 'active'
       AND zmz.unassigned_at IS NULL
      JOIN public.zones z
        ON z.id = zmz.zone_id
       AND z.is_active IS TRUE
      WHERE e.profile_id = v_actor
        AND lower(COALESCE(e.status, '')) = 'active'
        AND lower(COALESCE(e.employment_status, '')) = 'active'
        AND (
          EXISTS (
            SELECT 1
            FROM public.rider_home_zone_assignments h
            WHERE h.rider_id = p_rider_id
              AND h.home_zone_id = z.id
              AND h.status = 'active'
              AND h.unassigned_at IS NULL
          )
          OR EXISTS (
            SELECT 1
            FROM public.zone_vendors zv
            JOIN public.vendor_riders vr
              ON vr.vendor_id = zv.vendor_id
             AND vr.rider_id = p_rider_id
             AND vr.status = 'active'
             AND vr.unassigned_at IS NULL
            WHERE zv.zone_id = z.id
              AND zv.status = 'active'
              AND zv.unassigned_at IS NULL
          )
          OR EXISTS (
            SELECT 1
            FROM public.orders o
            WHERE o.rider_id = p_rider_id
              AND o.zone_id = z.id
              AND lower(COALESCE(o.status, '')) IN ('assigned', 'accepted', 'picked_up')
          )
        )
    );
  END IF;

  IF v_role IN ('VENDOR_HUB_AGENT', 'VENDORHUBAGENT', 'VHA') THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.employees e
      JOIN public.vendor_hub_agent_assignments vha
        ON vha.employee_id = e.id
       AND vha.status = 'active'
       AND vha.deactivated_at IS NULL
      JOIN public.vendor_riders vr
        ON vr.vendor_id = vha.vendor_id
       AND vr.rider_id = p_rider_id
       AND vr.status = 'active'
       AND vr.unassigned_at IS NULL
      WHERE e.profile_id = v_actor
        AND lower(COALESCE(e.status, '')) = 'active'
        AND lower(COALESCE(e.employment_status, '')) = 'active'
    ) OR EXISTS (
      SELECT 1
      FROM public.employees e
      JOIN public.vendor_hub_agent_assignments vha
        ON vha.employee_id = e.id
       AND vha.status = 'active'
       AND vha.deactivated_at IS NULL
      JOIN public.orders o
        ON o.vendor_id = vha.vendor_id
       AND o.rider_id = p_rider_id
       AND lower(COALESCE(o.status, '')) IN ('assigned', 'accepted', 'picked_up')
      WHERE e.profile_id = v_actor
        AND lower(COALESCE(e.status, '')) = 'active'
        AND lower(COALESCE(e.employment_status, '')) = 'active'
    );
  END IF;

  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.mkh_can_view_rider_location(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mkh_can_view_rider_location(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Managers can view rider locations" ON public.rider_locations;

CREATE POLICY mkh_rider_locations_staff_scoped_select
ON public.rider_locations
FOR SELECT
TO authenticated
USING (public.mkh_can_view_rider_location(rider_id));

CREATE POLICY mkh_rider_locations_staff_aal2_gate
ON public.rider_locations
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
  (SELECT public.current_effective_app_role()) NOT IN (
    'ADMIN','COO','EXECUTIVE','OPERATIONS','DIVISION','HR','FINANCE',
    'TERRITORY','RELATIONSHIP_MANAGER','ZONAL_MANAGER','ZONE_MANAGER',
    'ZONEMANAGER','ZONALMANAGER','ZM','VENDOR_HUB_AGENT','VENDORHUBAGENT',
    'VHA','SUPPORT','GROWTH'
  )
  OR (SELECT auth.jwt() ->> 'aal') = 'aal2'
)
WITH CHECK (
  (SELECT public.current_effective_app_role()) NOT IN (
    'ADMIN','COO','EXECUTIVE','OPERATIONS','DIVISION','HR','FINANCE',
    'TERRITORY','RELATIONSHIP_MANAGER','ZONAL_MANAGER','ZONE_MANAGER',
    'ZONEMANAGER','ZONALMANAGER','ZM','VENDOR_HUB_AGENT','VENDORHUBAGENT',
    'VHA','SUPPORT','GROWTH'
  )
  OR (SELECT auth.jwt() ->> 'aal') = 'aal2'
);

CREATE INDEX IF NOT EXISTS idx_mkh_trm_active_employee_territory
  ON public.mkh_trm_territory_assignments(employee_id, territory_id)
  WHERE status = 'active' AND deactivated_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_mkh_zm_active_employee_zone
  ON public.zonal_manager_zones(employee_id, zone_id)
  WHERE status = 'active' AND unassigned_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_mkh_vha_active_employee_vendor
  ON public.vendor_hub_agent_assignments(employee_id, vendor_id)
  WHERE status = 'active' AND deactivated_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_mkh_rider_home_active_rider_zone
  ON public.rider_home_zone_assignments(rider_id, home_zone_id)
  WHERE status = 'active' AND unassigned_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_mkh_zone_vendors_active_zone_vendor
  ON public.zone_vendors(zone_id, vendor_id)
  WHERE status = 'active' AND unassigned_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_mkh_vendor_riders_active_vendor_rider
  ON public.vendor_riders(vendor_id, rider_id)
  WHERE status = 'active' AND unassigned_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_mkh_active_rider_orders_zone_territory
  ON public.orders(rider_id, zone_id, territory_id, status)
  WHERE rider_id IS NOT NULL;

-- MFA recovery requests are server-managed and require two distinct authorised
-- staff members. Authenticated browser clients cannot read or write this table.
CREATE TABLE IF NOT EXISTS public.employee_mfa_recovery_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  employee_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 10 AND 1000),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','completed','rejected','failed')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz,
  completed_at timestamptz,
  deleted_factor_count integer NOT NULL DEFAULT 0 CHECK (deleted_factor_count >= 0),
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_mfa_recovery_not_self CHECK (requested_by <> employee_profile_id),
  CONSTRAINT employee_mfa_recovery_two_person CHECK (
    reviewed_by IS NULL
    OR (reviewed_by <> requested_by AND reviewed_by <> employee_profile_id)
  ),
  CONSTRAINT employee_mfa_recovery_approval_consistency CHECK (
    approved_by IS NULL
    OR (approved_by = reviewed_by AND approved_by <> requested_by AND approved_by <> employee_profile_id)
  ),
  CONSTRAINT employee_mfa_recovery_completion CHECK (
    status <> 'completed'
    OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND completed_at IS NOT NULL)
  ),
  CONSTRAINT employee_mfa_recovery_rejection CHECK (
    status <> 'rejected'
    OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_mfa_recovery_one_open_per_staff
  ON public.employee_mfa_recovery_requests(employee_profile_id)
  WHERE status IN ('pending','processing','failed');

CREATE INDEX IF NOT EXISTS idx_employee_mfa_recovery_status_created
  ON public.employee_mfa_recovery_requests(status, created_at DESC);

ALTER TABLE public.employee_mfa_recovery_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.employee_mfa_recovery_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.employee_mfa_recovery_requests TO service_role;

COMMENT ON TABLE public.employee_mfa_recovery_requests IS
  'Audited, two-person HR/Admin process for resetting all employee TOTP factors after the employee loses every registered authenticator. Managed only by trusted server-side code.';

-- This helper is called by the rider_earnings INSERT RLS policy.
-- Keep it available to authenticated vendors but remove anonymous execution
-- and pin its SECURITY DEFINER search_path.
ALTER FUNCTION public.can_vendor_insert_rider_earning(uuid, uuid)
  SET search_path TO 'pg_catalog', 'public', 'auth';
REVOKE EXECUTE ON FUNCTION public.can_vendor_insert_rider_earning(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_vendor_insert_rider_earning(uuid, uuid)
  TO authenticated;

-- Trigger functions are not RPC endpoints. Revoke direct PostgREST execution,
-- retain their trigger use, and pin search_path on employee/geography triggers.
ALTER FUNCTION public.enforce_employee_geographic_integrity()
  SET search_path TO 'pg_catalog', 'public', 'auth';
ALTER FUNCTION public.enforce_employee_profile_territory_integrity()
  SET search_path TO 'pg_catalog', 'public', 'auth';
ALTER FUNCTION public.enforce_territory_locality_same_lga()
  SET search_path TO 'pg_catalog', 'public', 'auth';
ALTER FUNCTION public.prevent_invalid_locality_lga_change()
  SET search_path TO 'pg_catalog', 'public', 'auth';
ALTER FUNCTION public.prevent_invalid_territory_lga_change()
  SET search_path TO 'pg_catalog', 'public', 'auth';

REVOKE EXECUTE ON FUNCTION public.enforce_employee_geographic_integrity() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_employee_profile_territory_integrity() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_territory_locality_same_lga() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prevent_invalid_locality_lga_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prevent_invalid_territory_lga_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.capture_vendor_kyc_review_history() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mkh_provision_vendor_wallet_after_insert() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mkh_provision_zm_vha_beneficiary() FROM PUBLIC, anon, authenticated;

-- Role-checked SECURITY DEFINER RPCs now enforce AAL2 inside the database.
CREATE OR REPLACE FUNCTION public.hr_decide_employee_approval(p_employee_id uuid, p_decision text, p_rejection_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
    v_user_id uuid;
    v_profile_id uuid;
    v_profile_status text;
    v_employee_status text;
    v_employment_status text;
    v_decision text;
    v_rows_updated integer;
BEGIN
    
    PERFORM public.mkh_assert_employee_aal2(ARRAY['HR']::text[]);
v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF public.current_effective_app_role() IS DISTINCT FROM 'HR' THEN
        RAISE EXCEPTION
            'Only active HR users can decide employee approvals';
    END IF;

    v_decision := lower(btrim(coalesce(p_decision, '')));

    IF v_decision NOT IN ('approve', 'reject') THEN
        RAISE EXCEPTION 'Decision must be approve or reject';
    END IF;

    IF p_employee_id IS NULL THEN
        RAISE EXCEPTION 'Employee ID is required';
    END IF;

    IF v_decision = 'reject'
       AND nullif(btrim(coalesce(p_rejection_reason, '')), '') IS NULL
    THEN
        RAISE EXCEPTION 'A rejection reason is required';
    END IF;

    -- Lock the employee row to prevent simultaneous decisions.
    SELECT
        e.profile_id,
        e.status,
        e.employment_status
    INTO
        v_profile_id,
        v_employee_status,
        v_employment_status
    FROM public.employees e
    WHERE e.id = p_employee_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Employee not found';
    END IF;

    IF v_profile_id IS NULL THEN
        RAISE EXCEPTION 'Employee has no linked login profile';
    END IF;

    -- Crucial protection: only pending profiles may be decided.
    SELECT lower(coalesce(p.status, ''))
    INTO v_profile_status
    FROM public.profiles p
    WHERE p.id = v_profile_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Linked employee profile was not found';
    END IF;

    IF v_profile_status <> 'pending' THEN
        RAISE EXCEPTION
            'This profile is not awaiting HR approval';
    END IF;

    IF lower(coalesce(v_employee_status, '')) NOT IN (
           'pending',
           'pending_activation',
           'pending approval'
       )
       AND lower(coalesce(v_employment_status, '')) NOT IN (
           'pending activation',
           'pending',
           'pending approval'
       )
    THEN
        RAISE EXCEPTION
            'This employee is not awaiting onboarding approval';
    END IF;

    -- Update employee lifecycle status.
    UPDATE public.employees
    SET status = CASE
            WHEN v_decision = 'approve' THEN 'active'
            ELSE 'rejected'
        END,
        employment_status = CASE
            WHEN v_decision = 'approve' THEN 'Active'
            ELSE 'Rejected'
        END
    WHERE id = p_employee_id;

    -- Activate or reject the linked login profile.
    UPDATE public.profiles
    SET status = CASE
            WHEN v_decision = 'approve' THEN 'active'
            ELSE 'rejected'
        END,
        must_change_password = CASE
            WHEN v_decision = 'approve' THEN true
            ELSE must_change_password
        END
    WHERE id = v_profile_id;

    -- Record the HR decision.
    UPDATE public.employee_approvals
    SET approval_status = CASE
            WHEN v_decision = 'approve' THEN 'Approved'
            ELSE 'Rejected'
        END,
        approved_by = v_user_id,
        approved_at = pg_catalog.now(),
        rejection_reason = CASE
            WHEN v_decision = 'reject'
                THEN btrim(p_rejection_reason)
            ELSE NULL
        END
    WHERE employee_id = p_employee_id
      AND lower(coalesce(approval_status, '')) = 'pending';

    GET DIAGNOSTICS v_rows_updated = ROW_COUNT;

    -- Create a decision record if a pending record did not exist.
    IF v_rows_updated = 0 THEN
        INSERT INTO public.employee_approvals (
            employee_id,
            approval_status,
            approved_by,
            approved_at,
            rejection_reason
        )
        VALUES (
            p_employee_id,
            CASE
                WHEN v_decision = 'approve' THEN 'Approved'
                ELSE 'Rejected'
            END,
            v_user_id,
            pg_catalog.now(),
            CASE
                WHEN v_decision = 'reject'
                    THEN btrim(p_rejection_reason)
                ELSE NULL
            END
        );
    END IF;

    RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'employee_id', p_employee_id,
        'decision', v_decision,
        'employee_status', CASE
            WHEN v_decision = 'approve' THEN 'active'
            ELSE 'rejected'
        END
    );
END;
$function$;


CREATE OR REPLACE FUNCTION public.hr_list_pending_employee_approvals()
 RETURNS TABLE(employee_id uuid, employee_number text, first_name text, last_name text, email text, role_name text, system_role text, employee_status text, employment_status text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
BEGIN
    
    PERFORM public.mkh_assert_employee_aal2(ARRAY['HR']::text[]);
IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF public.current_effective_app_role() IS DISTINCT FROM 'HR' THEN
        RAISE EXCEPTION
            'Only active HR users can review employee approvals';
    END IF;

    RETURN QUERY
    SELECT
        e.id,
        e.employee_number::text,
        e.first_name::text,
        e.last_name::text,
        e.email::text,
        er.name::text,
        er.system_role::text,
        e.status::text,
        e.employment_status::text,
        e.created_at::timestamptz
    FROM public.employees e
    JOIN public.profiles p
      ON p.id = e.profile_id
    JOIN public.employee_roles er
      ON er.id = e.role_id
    WHERE lower(coalesce(p.status, '')) = 'pending'
      AND (
          lower(coalesce(e.status, '')) IN (
              'pending',
              'pending_activation',
              'pending approval'
          )
          OR lower(coalesce(e.employment_status, '')) IN (
              'pending activation',
              'pending',
              'pending approval'
          )
      )
    ORDER BY e.created_at ASC;
END;
$function$;


CREATE OR REPLACE FUNCTION public.hr_process_employee_role_change(p_request_id uuid, p_decision text, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
    v_user_id uuid;
    v_decision text;
    v_request public.employee_role_change_requests%ROWTYPE;
    v_profile_id uuid;
    v_profile_status text;
    v_employee_status text;
    v_employment_status text;
    v_access_system_role text;
BEGIN
    
    PERFORM public.mkh_assert_employee_aal2(ARRAY['HR']::text[]);
v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF public.current_effective_app_role() <> 'HR' THEN
        RAISE EXCEPTION
            'Only active HR users may process role-change requests';
    END IF;

    IF p_request_id IS NULL THEN
        RAISE EXCEPTION 'Request ID is required';
    END IF;

    v_decision := lower(btrim(coalesce(p_decision, '')));

    IF v_decision NOT IN ('implement', 'reject') THEN
        RAISE EXCEPTION
            'Decision must be implement or reject';
    END IF;

    IF v_decision = 'reject'
       AND nullif(btrim(coalesce(p_notes, '')), '') IS NULL
    THEN
        RAISE EXCEPTION
            'Please provide a reason for rejecting the request';
    END IF;

    -- Lock the request to prevent simultaneous processing.
    SELECT *
    INTO v_request
    FROM public.employee_role_change_requests r
    WHERE r.id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Role-change request not found';
    END IF;

    IF v_request.status <> 'pending' THEN
        RAISE EXCEPTION
            'This request has already been processed or cancelled';
    END IF;

    IF v_decision = 'reject' THEN
        UPDATE public.employee_role_change_requests
        SET status = 'rejected',
            processed_by = v_user_id,
            processed_at = now(),
            processing_notes = btrim(p_notes)
        WHERE id = p_request_id;

        RETURN jsonb_build_object(
            'success', true,
            'request_id', p_request_id,
            'status', 'rejected',
            'message', 'Role-change request rejected'
        );
    END IF;

    -- Lock the employee before applying the change.
    SELECT e.status, e.employment_status
    INTO v_employee_status, v_employment_status
    FROM public.employees e
    WHERE e.id = v_request.employee_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Employee record no longer exists';
    END IF;

    IF lower(btrim(coalesce(v_employee_status, ''))) <> 'active'
       OR lower(btrim(coalesce(v_employment_status, ''))) <> 'active'
    THEN
        RAISE EXCEPTION
            'Only active employees may receive role changes';
    END IF;

    SELECT e.profile_id
    INTO v_profile_id
    FROM public.employees e
    WHERE e.id = v_request.employee_id;

    IF v_profile_id IS NULL THEN
        RAISE EXCEPTION 'Employee has no linked login profile';
    END IF;

    SELECT lower(coalesce(p.status, ''))
    INTO v_profile_status
    FROM public.profiles p
    WHERE p.id = v_profile_id
    FOR UPDATE;

    IF NOT FOUND OR v_profile_status <> 'active' THEN
        RAISE EXCEPTION
            'Employee login profile must be active to implement this change';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.employee_roles er
        WHERE er.id = v_request.requested_role_id
          AND lower(coalesce(er.status, '')) = 'active'
    ) THEN
        RAISE EXCEPTION 'Requested job role is no longer active';
    END IF;

    IF v_request.requested_access_role_id IS NULL THEN
        RAISE EXCEPTION
            'This request has no separate access-role selection';
    END IF;

    SELECT upper(coalesce(er.system_role, 'NONE'))
    INTO v_access_system_role
    FROM public.employee_roles er
    WHERE er.id = v_request.requested_access_role_id
      AND lower(coalesce(er.status, '')) = 'active';

    IF NOT FOUND OR v_access_system_role IN ('', 'NONE') THEN
        RAISE EXCEPTION
            'Requested access role is missing, inactive, or not configured';
    END IF;

    -- Update the employee's job position, not the personal profile.
    UPDATE public.employees
    SET role_id = v_request.requested_role_id,
        updated_at = now()
    WHERE id = v_request.employee_id;

    -- End any current explicit assignment. Historical assignments
    -- remain in the table for audit purposes.
    UPDATE public.employee_access_assignments
    SET is_active = false,
        effective_until = CASE
            WHEN effective_from < now()
                 AND (
                     effective_until IS NULL
                     OR effective_until > now()
                 )
                THEN now()
            ELSE effective_until
        END
    WHERE profile_id = v_profile_id
      AND is_active = true;

    -- Grant the requested effective dashboard access.
    INSERT INTO public.employee_access_assignments (
        employee_id,
        profile_id,
        role_id,
        source_request_id,
        assigned_by,
        is_active,
        effective_from
    )
    VALUES (
        v_request.employee_id,
        v_profile_id,
        v_request.requested_access_role_id,
        p_request_id,
        v_user_id,
        true,
        now()
    );

    UPDATE public.employee_role_change_requests
    SET status = 'implemented',
        processed_by = v_user_id,
        processed_at = now(),
        processing_notes = nullif(btrim(coalesce(p_notes, '')), '')
    WHERE id = p_request_id;

    RETURN jsonb_build_object(
        'success', true,
        'request_id', p_request_id,
        'status', 'implemented',
        'effective_system_role', v_access_system_role,
        'message', 'Employee role and dashboard access assignment updated'
    );
END;
$function$;


CREATE OR REPLACE FUNCTION public.list_employee_role_change_requests(p_status text DEFAULT NULL::text)
 RETURNS TABLE(request_id uuid, employee_id uuid, employee_number text, employee_name text, employee_email text, previous_employee_role text, requested_job_role text, requested_access_role text, previous_access_role text, reason text, status text, requested_at timestamp with time zone, requested_by uuid, requester_name text, processed_by uuid, processor_name text, processed_at timestamp with time zone, processing_notes text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
    v_user_id uuid;
    v_role text;
    v_status text;
BEGIN
    
    PERFORM public.mkh_assert_employee_aal2(ARRAY['ADMIN', 'COO', 'HR']::text[]);
v_user_id := auth.uid();
    v_role := public.current_effective_app_role();
    v_status := lower(nullif(btrim(coalesce(p_status, '')), ''));

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF v_role NOT IN ('ADMIN', 'COO', 'HR') THEN
        RAISE EXCEPTION
            'Not authorized to view employee role-change requests';
    END IF;

    IF v_status IS NOT NULL
       AND v_status NOT IN (
           'pending', 'implemented', 'rejected', 'cancelled'
       )
    THEN
        RAISE EXCEPTION 'Invalid role-change request status';
    END IF;

    RETURN QUERY
    SELECT
        r.id,
        e.id,
        e.employee_number::text,
        concat_ws(' ', e.first_name, e.last_name)::text,
        coalesce(e.email, ep.email)::text,
        previous_job.name::text,
        requested_job.name::text,
        requested_access.name::text,
        r.previous_access_role::text,
        r.reason::text,
        r.status::text,
        r.requested_at,
        r.requested_by,
        coalesce(requester.full_name, requester.email, 'Unknown')::text,
        r.processed_by,
        coalesce(processor.full_name, processor.email)::text,
        r.processed_at,
        r.processing_notes::text
    FROM public.employee_role_change_requests r
    JOIN public.employees e
      ON e.id = r.employee_id
    LEFT JOIN public.profiles ep
      ON ep.id = e.profile_id
    LEFT JOIN public.employee_roles previous_job
      ON previous_job.id = r.previous_employee_role_id
    JOIN public.employee_roles requested_job
      ON requested_job.id = r.requested_role_id
    LEFT JOIN public.employee_roles requested_access
      ON requested_access.id = r.requested_access_role_id
    LEFT JOIN public.profiles requester
      ON requester.id = r.requested_by
    LEFT JOIN public.profiles processor
      ON processor.id = r.processed_by
    WHERE (
        v_status IS NULL
        OR lower(r.status) = v_status
    )
    AND (
        v_role = 'HR'
        OR r.requested_by = v_user_id
    )
    ORDER BY r.requested_at DESC;
END;
$function$;


CREATE OR REPLACE FUNCTION public.list_employee_role_change_role_catalogue()
 RETURNS TABLE(role_id uuid, role_name text, description text, dashboard text, system_role text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
    v_role text;
BEGIN
    
    PERFORM public.mkh_assert_employee_aal2(ARRAY['ADMIN', 'COO', 'HR']::text[]);
v_role := public.current_effective_app_role();

    IF v_role NOT IN ('ADMIN', 'COO', 'HR') THEN
        RAISE EXCEPTION
            'Not authorized to view the employee role catalogue';
    END IF;

    RETURN QUERY
    SELECT
        er.id,
        er.name::text,
        er.description::text,
        er.dashboard::text,
        upper(coalesce(er.system_role, 'NONE'))::text
    FROM public.employee_roles er
    WHERE lower(coalesce(er.status, '')) = 'active'
    ORDER BY er.name;
END;
$function$;


CREATE OR REPLACE FUNCTION public.admin_list_employees_for_role_change()
 RETURNS TABLE(employee_id uuid, employee_number text, first_name text, last_name text, email text, current_employee_role_id uuid, current_employee_role text, profile_role text, current_access_role text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
    v_role text;
BEGIN
    
    PERFORM public.mkh_assert_employee_aal2(ARRAY['ADMIN', 'COO']::text[]);
v_role := public.current_effective_app_role();

    IF v_role NOT IN ('ADMIN', 'COO') THEN
        RAISE EXCEPTION
            'Only Admin or COO may list employees for role-change requests';
    END IF;

    RETURN QUERY
    SELECT
        e.id,
        e.employee_number::text,
        e.first_name::text,
        e.last_name::text,
        coalesce(e.email, p.email)::text,
        e.role_id,
        coalesce(job_role.name, '')::text,
        upper(coalesce(p.role, 'NONE'))::text,
        CASE
            WHEN EXISTS (
                SELECT 1
                FROM public.employee_access_assignments a
                WHERE a.profile_id = p.id
            )
            THEN coalesce((
                SELECT upper(coalesce(access_role.system_role, 'NONE'))
                FROM public.employee_access_assignments a
                JOIN public.employee_roles access_role
                  ON access_role.id = a.role_id
                WHERE a.profile_id = p.id
                  AND a.is_active = true
                  AND a.effective_from <= now()
                  AND (
                      a.effective_until IS NULL
                      OR a.effective_until > now()
                  )
                  AND lower(coalesce(access_role.status, '')) = 'active'
                ORDER BY a.effective_from DESC, a.created_at DESC
                LIMIT 1
            ), 'NONE')
            ELSE upper(coalesce(p.role, 'NONE'))
        END::text
    FROM public.employees e
    JOIN public.profiles p
      ON p.id = e.profile_id
    LEFT JOIN public.employee_roles job_role
      ON job_role.id = e.role_id
    WHERE lower(coalesce(p.status, '')) = 'active'
      AND lower(btrim(coalesce(e.status, ''))) = 'active'
      AND lower(btrim(coalesce(e.employment_status, ''))) = 'active'
    ORDER BY e.first_name, e.last_name;
END;
$function$;


CREATE OR REPLACE FUNCTION public.submit_employee_role_change_request(p_employee_id uuid, p_requested_role_id uuid, p_requested_access_role_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
    v_user_id uuid;
    v_caller_role text;
    v_profile_id uuid;
    v_current_employee_role_id uuid;
    v_employee_status text;
    v_employment_status text;
    v_profile_status text;
    v_profile_role text;
    v_previous_access_role text;
    v_access_system_role text;
    v_request_id uuid;
BEGIN
    
    PERFORM public.mkh_assert_employee_aal2(ARRAY['ADMIN', 'COO']::text[]);
v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    v_caller_role := public.current_effective_app_role();

    IF v_caller_role NOT IN ('ADMIN', 'COO') THEN
        RAISE EXCEPTION
            'Only Admin or COO may request employee role changes';
    END IF;

    IF p_employee_id IS NULL
       OR p_requested_role_id IS NULL
       OR p_requested_access_role_id IS NULL
    THEN
        RAISE EXCEPTION
            'Employee, requested job role, and access role are required';
    END IF;

    IF nullif(btrim(coalesce(p_reason, '')), '') IS NULL THEN
        RAISE EXCEPTION 'A reason for the role change is required';
    END IF;

    -- Lock the employee so concurrent requests cannot create
    -- duplicate pending requests for the same person.
    SELECT e.profile_id, e.role_id, e.status, e.employment_status
    INTO v_profile_id, v_current_employee_role_id,
         v_employee_status, v_employment_status
    FROM public.employees e
    WHERE e.id = p_employee_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Employee not found';
    END IF;

    IF lower(btrim(coalesce(v_employee_status, ''))) <> 'active'
       OR lower(btrim(coalesce(v_employment_status, ''))) <> 'active'
    THEN
        RAISE EXCEPTION
            'Only active employees may receive role changes';
    END IF;

    IF v_profile_id IS NULL THEN
        RAISE EXCEPTION 'Employee has no linked login profile';
    END IF;

    SELECT lower(coalesce(p.status, '')),
           upper(coalesce(p.role, 'NONE'))
    INTO v_profile_status, v_profile_role
    FROM public.profiles p
    WHERE p.id = v_profile_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Employee login profile not found';
    END IF;

    IF v_profile_status <> 'active' THEN
        RAISE EXCEPTION
            'The employee login profile must be active for a role change';
    END IF;

    -- Both role definitions must be active.
    IF NOT EXISTS (
        SELECT 1
        FROM public.employee_roles er
        WHERE er.id = p_requested_role_id
          AND lower(coalesce(er.status, '')) = 'active'
    ) THEN
        RAISE EXCEPTION 'Requested job role is not active';
    END IF;

    SELECT upper(coalesce(er.system_role, 'NONE'))
    INTO v_access_system_role
    FROM public.employee_roles er
    WHERE er.id = p_requested_access_role_id
      AND lower(coalesce(er.status, '')) = 'active';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Requested access role is not active';
    END IF;

    IF v_access_system_role IN ('', 'NONE') THEN
        RAISE EXCEPTION
            'The requested access role has no configured system_role';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.employee_role_change_requests r
        WHERE r.employee_id = p_employee_id
          AND r.status = 'pending'
    ) THEN
        RAISE EXCEPTION
            'This employee already has a pending role-change request';
    END IF;

    -- Determine the target employee's current effective access.
    SELECT upper(coalesce(er.system_role, 'NONE'))
    INTO v_previous_access_role
    FROM public.employee_access_assignments a
    JOIN public.employee_roles er ON er.id = a.role_id
    WHERE a.profile_id = v_profile_id
      AND a.is_active = true
      AND a.effective_from <= now()
      AND (
          a.effective_until IS NULL
          OR a.effective_until > now()
      )
      AND lower(coalesce(er.status, '')) = 'active'
    ORDER BY a.effective_from DESC, a.created_at DESC
    LIMIT 1;

    IF NOT FOUND THEN
        IF EXISTS (
            SELECT 1
            FROM public.employee_access_assignments a
            WHERE a.profile_id = v_profile_id
        ) THEN
            v_previous_access_role := 'NONE';
        ELSE
            v_previous_access_role := v_profile_role;
        END IF;
    END IF;

    INSERT INTO public.employee_role_change_requests (
        employee_id,
        requested_by,
        previous_employee_role_id,
        previous_access_role,
        requested_role_id,
        requested_access_role_id,
        reason,
        status
    )
    VALUES (
        p_employee_id,
        v_user_id,
        v_current_employee_role_id,
        v_previous_access_role,
        p_requested_role_id,
        p_requested_access_role_id,
        btrim(p_reason),
        'pending'
    )
    RETURNING id INTO v_request_id;

    RETURN jsonb_build_object(
        'success', true,
        'request_id', v_request_id,
        'status', 'pending',
        'message', 'Role-change request submitted for HR processing'
    );
END;
$function$;


CREATE OR REPLACE FUNCTION public.admin_assign_rider(p_order_id uuid, p_rider_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE
    v_user_id uuid;
    v_admin_role text;
    v_rider_role text;
    v_rider_status text;
    v_order public.orders%ROWTYPE;
    v_previous_rider_id uuid;
    v_is_reassignment boolean;
    v_otp text;
BEGIN
    
    PERFORM public.mkh_assert_employee_aal2(ARRAY['ADMIN', 'COO']::text[]);
v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    v_admin_role := public.current_effective_app_role();

    IF v_admin_role IS NULL
       OR v_admin_role NOT IN ('ADMIN', 'COO') THEN
        RAISE EXCEPTION 'Only authorized administrators can assign riders';
    END IF;

    IF p_order_id IS NULL OR p_rider_id IS NULL THEN
        RAISE EXCEPTION 'Order and rider are required';
    END IF;

    SELECT upper(role), upper(status)
    INTO v_rider_role, v_rider_status
    FROM public.profiles
    WHERE id = p_rider_id;

    IF NOT FOUND
       OR v_rider_status IS DISTINCT FROM 'ACTIVE' THEN
        RAISE EXCEPTION 'Selected rider is not an active rider';
    END IF;

    -- If this account has access-assignment history, use its
    -- currently effective assignment rather than the old profile role.
    IF EXISTS (
        SELECT 1
        FROM public.employee_access_assignments a
        WHERE a.profile_id = p_rider_id
    ) THEN
        SELECT upper(coalesce(er.system_role, 'NONE'))
        INTO v_rider_role
        FROM public.employee_access_assignments a
        JOIN public.employee_roles er
          ON er.id = a.role_id
        JOIN public.employees e
          ON e.id = a.employee_id
         AND e.profile_id = a.profile_id
        WHERE a.profile_id = p_rider_id
          AND a.is_active = true
          AND a.effective_from <= now()
          AND (
              a.effective_until IS NULL
              OR a.effective_until > now()
          )
          AND lower(coalesce(er.status, '')) = 'active'
        ORDER BY a.effective_from DESC, a.created_at DESC
        LIMIT 1;

        IF NOT FOUND THEN
            v_rider_role := 'NONE';
        END IF;
    END IF;

    IF v_rider_role IS DISTINCT FROM 'RIDER' THEN
        RAISE EXCEPTION 'Selected rider is not an active rider';
    END IF;

    SELECT *
    INTO v_order
    FROM public.orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order not found';
    END IF;

    -- Keep this action limited to orders waiting for pickup or already assigned.
    -- Do not allow rider changes after pickup has occurred.
    IF v_order.status IS DISTINCT FROM 'ready_for_pickup'
       AND v_order.status IS DISTINCT FROM 'assigned' THEN
        RAISE EXCEPTION
            'Only orders ready for pickup or already assigned can be assigned or reassigned';
    END IF;

    IF v_order.picked_up_at IS NOT NULL
       OR v_order.status = 'picked_up'
       OR v_order.status = 'delivered' THEN
        RAISE EXCEPTION 'A rider cannot be reassigned after pickup';
    END IF;

    v_previous_rider_id := v_order.rider_id;
    v_is_reassignment := v_previous_rider_id IS NOT NULL;

    IF v_previous_rider_id = p_rider_id THEN
        RAISE EXCEPTION 'This rider is already assigned to the order';
    END IF;

    -- Generate a fresh private OTP for the newly assigned rider.
    v_otp := pg_catalog.lpad(
        (
            (
                'x' || pg_catalog.substr(
                    pg_catalog.replace(
                        pg_catalog.gen_random_uuid()::text,
                        '-',
                        ''
                    ),
                    1,
                    15
                )
            )::bit(60)::bigint % 10000
        )::text,
        4,
        '0'
    );

    INSERT INTO private.delivery_otps (
        order_id,
        otp_code,
        failed_attempts,
        locked_until,
        verified_at,
        updated_at
    )
    VALUES (
        p_order_id,
        v_otp,
        0,
        NULL,
        NULL,
        pg_catalog.now()
    )
    ON CONFLICT (order_id) DO UPDATE
    SET otp_code = EXCLUDED.otp_code,
        failed_attempts = 0,
        locked_until = NULL,
        verified_at = NULL,
        updated_at = pg_catalog.now();

    -- CRITICAL FIX: status must become 'assigned' when rider_id becomes non-null.
    -- Rider current-order views explicitly query status IN ('assigned','picked_up').
    UPDATE public.orders
    SET rider_id = p_rider_id,
        status = 'assigned',
        delivery_otp = NULL,
        otp_verified = false,
        updated_at = pg_catalog.now()
    WHERE id = p_order_id
      AND status IN ('ready_for_pickup', 'assigned')
      AND picked_up_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order assignment could not be completed';
    END IF;

    INSERT INTO public.order_events (
        id,
        order_id,
        event_type,
        title,
        description,
        actor_type,
        actor_id,
        created_at
    )
    VALUES (
        pg_catalog.gen_random_uuid(),
        p_order_id,
        CASE WHEN v_is_reassignment THEN 'reassigned' ELSE 'assigned' END,
        CASE
            WHEN v_is_reassignment THEN 'Rider Reassigned by Admin'
            ELSE 'Rider Assigned by Admin'
        END,
        CASE
            WHEN v_is_reassignment THEN
                'Rider changed from '
                || v_previous_rider_id::text
                || ' to '
                || p_rider_id::text
                || ' by an administrator.'
            ELSE
                'An administrator assigned an active rider to this order.'
        END,
        'admin',
        v_user_id,
        pg_catalog.now()
    );

    RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'order_id', p_order_id,
        'previous_rider_id', v_previous_rider_id,
        'rider_id', p_rider_id,
        'status', 'assigned',
        'reassigned', v_is_reassignment
    );
END;
$function$;


CREATE OR REPLACE FUNCTION public.finance_get_order_financial_rows()
 RETURNS TABLE(total numeric, mkh_amount numeric, platform_fee numeric, delivery_fee numeric, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
BEGIN
    
    PERFORM public.mkh_assert_employee_aal2(ARRAY['FINANCE']::text[]);
IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF public.current_effective_app_role()
       IS DISTINCT FROM 'FINANCE' THEN
        RAISE EXCEPTION
            'Only users with effective Finance access may view financial reporting data';
    END IF;

    RETURN QUERY
    SELECT
        o.total::numeric,
        o.mkh_amount::numeric,
        o.platform_fee::numeric,
        o.delivery_fee::numeric,
        o.created_at::timestamptz
    FROM public.orders o
    ORDER BY o.created_at DESC;
END;
$function$;


CREATE OR REPLACE FUNCTION public.mkh_admin_get_rider_assignment_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'auth'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_role text := public.current_effective_app_role();
BEGIN
  
    PERFORM public.mkh_assert_employee_aal2(ARRAY['ADMIN', 'COO']::text[]);
IF v_actor IS NULL OR v_role NOT IN ('ADMIN', 'COO') THEN
    RAISE EXCEPTION 'Only Admin/Operations may view rider assignment controls.'
      USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'territories',
    coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'is_active', t.is_active,
        'active_zone_count', (
          SELECT count(*)::integer FROM public.zones z
          WHERE z.territory_id = t.id AND z.is_active IS TRUE
        )
      ) ORDER BY t.name)
      FROM public.territories t
      WHERE t.is_active IS TRUE
    ), '[]'::jsonb),

    'zones',
    coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', z.id,
        'name', z.name,
        'territory_id', z.territory_id,
        'territory_name', t.name,
        'active_vendor_count', (
          SELECT count(*)::integer FROM public.zone_vendors zv
          WHERE zv.zone_id = z.id
            AND zv.status = 'active'
            AND zv.unassigned_at IS NULL
        ),
        'capacity_exception', (
          SELECT count(*) FROM public.zone_vendors zv
          WHERE zv.zone_id = z.id
            AND zv.status = 'active'
            AND zv.unassigned_at IS NULL
        ) > 5
      ) ORDER BY t.name, z.name)
      FROM public.zones z
      JOIN public.territories t ON t.id = z.territory_id
      WHERE z.is_active IS TRUE AND t.is_active IS TRUE
    ), '[]'::jsonb),

    'riders',
    coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', p.id,
        'full_name', p.full_name,
        'status', p.status,
        'home_zone_id', h.home_zone_id,
        'home_zone_name', z.name,
        'availability_status', h.availability_status,
        'gps_updated_at', rl.updated_at,
        'gps_fresh', coalesce(rl.updated_at >= now() - interval '60 seconds', false),
        'active_order_count', (
          SELECT count(*)::integer FROM public.orders o
          WHERE o.rider_id = p.id
            AND o.status IN ('assigned', 'accepted', 'picked_up')
        ),
        'active_offer_count', (
          SELECT count(*)::integer FROM public.rider_dispatch_offers x
          WHERE x.rider_id = p.id AND x.offer_status IN ('offered', 'accepted')
        ),
        'verified_vendor_ids', coalesce((
          SELECT jsonb_agg(vr.vendor_id)
          FROM public.vendor_riders vr
          WHERE vr.rider_id = p.id
            AND vr.status = 'active'
            AND vr.unassigned_at IS NULL
            AND vr.coverage_verified IS TRUE
        ), '[]'::jsonb)
      ) ORDER BY p.full_name)
      FROM public.profiles p
      LEFT JOIN public.rider_home_zone_assignments h
        ON h.rider_id = p.id AND h.status = 'active' AND h.unassigned_at IS NULL
      LEFT JOIN public.zones z ON z.id = h.home_zone_id
      LEFT JOIN LATERAL (
        SELECT l.updated_at
        FROM public.rider_locations l
        WHERE l.rider_id = p.id
        ORDER BY l.updated_at DESC
        LIMIT 1
      ) rl ON true
      WHERE lower(coalesce(p.role, '')) = 'rider'
        AND lower(coalesce(p.status, '')) = 'active'
    ), '[]'::jsonb),

    'vendors',
    coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', v.id,
        'name', v.name,
        'status', v.status,
        'zone_id', z.id,
        'zone_name', z.name,
        'territory_id', t.id,
        'territory_name', t.name,
        'active_vendor_count', (
          SELECT count(*)::integer FROM public.zone_vendors zv2
          WHERE zv2.zone_id = z.id
            AND zv2.status = 'active'
            AND zv2.unassigned_at IS NULL
        ),
        'coverage_count', (
          SELECT count(*)::integer FROM public.vendor_riders vr
          WHERE vr.vendor_id = v.id
            AND vr.status = 'active'
            AND vr.unassigned_at IS NULL
            AND vr.coverage_verified IS TRUE
        ),
        'legacy_unverified_count', (
          SELECT count(*)::integer FROM public.vendor_riders vr
          WHERE vr.vendor_id = v.id
            AND vr.status = 'active'
            AND vr.unassigned_at IS NULL
            AND vr.coverage_verified IS NOT TRUE
        ),
        'coverage_riders', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'link_id', vr.id,
            'rider_id', rp.id,
            'rider_name', rp.full_name,
            'verified', vr.coverage_verified,
            'assigned_at', vr.assigned_at,
            'verification_reason', vr.coverage_verification_reason
          ) ORDER BY rp.full_name)
          FROM public.vendor_riders vr
          JOIN public.profiles rp ON rp.id = vr.rider_id
          WHERE vr.vendor_id = v.id
            AND vr.status = 'active'
            AND vr.unassigned_at IS NULL
        ), '[]'::jsonb)
      ) ORDER BY t.name, z.name, v.name)
      FROM public.vendors v
      JOIN public.zone_vendors zv
        ON zv.vendor_id = v.id AND zv.status = 'active' AND zv.unassigned_at IS NULL
      JOIN public.zones z ON z.id = zv.zone_id AND z.is_active IS TRUE
      JOIN public.territories t ON t.id = z.territory_id AND t.is_active IS TRUE
      WHERE lower(coalesce(v.status, '')) = 'active'
    ), '[]'::jsonb)
  );
END;
$function$;


CREATE OR REPLACE FUNCTION public.mkh_admin_set_rider_home_zone(p_rider_id uuid, p_home_zone_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'auth'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_role text := public.current_effective_app_role();
  v_previous_zone_id uuid;
  v_assignment_id uuid;
  v_territory_active boolean;
BEGIN
  
    PERFORM public.mkh_assert_employee_aal2(ARRAY['ADMIN', 'COO']::text[]);
IF v_actor IS NULL OR v_role NOT IN ('ADMIN', 'COO') THEN
    RAISE EXCEPTION 'Only Admin/Operations may change a rider''s permanent home zone.'
      USING ERRCODE = '42501';
  END IF;

  IF p_rider_id IS NULL OR p_home_zone_id IS NULL
     OR length(btrim(coalesce(p_reason, ''))) < 10
     OR length(p_reason) > 500 THEN
    RAISE EXCEPTION 'A rider, active home zone and reason of 10 to 500 characters are required.';
  END IF;

  PERFORM 1 FROM public.profiles
  WHERE id = p_rider_id
    AND lower(coalesce(role, '')) = 'rider'
    AND lower(coalesce(status, '')) = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The selected rider account is not active.';
  END IF;

  SELECT t.is_active
    INTO v_territory_active
  FROM public.zones z
  JOIN public.territories t ON t.id = z.territory_id
  WHERE z.id = p_home_zone_id AND z.is_active IS TRUE;

  IF NOT FOUND OR v_territory_active IS NOT TRUE THEN
    RAISE EXCEPTION 'The selected home zone and its territory must both be active.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.rider_id = p_rider_id
      AND o.status IN ('assigned', 'accepted', 'picked_up')
  ) OR EXISTS (
    SELECT 1 FROM public.rider_dispatch_offers x
    WHERE x.rider_id = p_rider_id
      AND x.offer_status IN ('offered', 'accepted')
  ) THEN
    RAISE EXCEPTION 'The rider has an active order or dispatch reservation. Release it before changing the permanent home zone.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.vendor_riders vr
    WHERE vr.rider_id = p_rider_id
      AND vr.status = 'active'
      AND vr.unassigned_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Review or remove the rider''s active vendor coverage link before changing the permanent home zone.';
  END IF;

  SELECT h.home_zone_id, h.id
    INTO v_previous_zone_id, v_assignment_id
  FROM public.rider_home_zone_assignments h
  WHERE h.rider_id = p_rider_id
    AND h.status = 'active'
    AND h.unassigned_at IS NULL
  FOR UPDATE;

  IF v_assignment_id IS NOT NULL AND v_previous_zone_id = p_home_zone_id THEN
    RETURN jsonb_build_object(
      'success', true,
      'action', 'unchanged',
      'rider_id', p_rider_id,
      'home_zone_id', p_home_zone_id
    );
  END IF;

  IF v_assignment_id IS NOT NULL THEN
    UPDATE public.rider_home_zone_assignments
    SET status = 'inactive',
        unassigned_at = now(),
        updated_at = now()
    WHERE id = v_assignment_id;
  END IF;

  INSERT INTO public.rider_home_zone_assignments (
    rider_id, home_zone_id, status, availability_status,
    assigned_by, assignment_reason, assigned_at, unassigned_at,
    availability_updated_at, created_at, updated_at
  )
  VALUES (
    p_rider_id, p_home_zone_id, 'active', 'unavailable',
    v_actor, btrim(p_reason), now(), NULL, now(), now(), now()
  )
  RETURNING id INTO v_assignment_id;

  INSERT INTO public.rider_home_zone_assignment_audit (
    rider_id, previous_zone_id, new_zone_id, action, actor_id, reason, created_at
  )
  VALUES (
    p_rider_id, v_previous_zone_id, p_home_zone_id,
    CASE WHEN v_previous_zone_id IS NULL THEN 'assigned' ELSE 'reassigned' END,
    v_actor, btrim(p_reason), now()
  );

  RETURN jsonb_build_object(
    'success', true,
    'action', CASE WHEN v_previous_zone_id IS NULL THEN 'assigned' ELSE 'reassigned' END,
    'rider_id', p_rider_id,
    'previous_zone_id', v_previous_zone_id,
    'home_zone_id', p_home_zone_id,
    'availability_status', 'unavailable'
  );
END;
$function$;


CREATE OR REPLACE FUNCTION public.mkh_admin_set_vendor_rider_coverage(p_vendor_id uuid, p_rider_id uuid, p_action text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'auth'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_role text := public.current_effective_app_role();
  v_vendor_zone_id uuid;
  v_vendor_zone_count integer;
  v_rider_home_zone_id uuid;
  v_home_zone_found boolean := false;
  v_link_id uuid;
  v_link_verified boolean;
BEGIN
  
    PERFORM public.mkh_assert_employee_aal2(ARRAY['ADMIN', 'COO']::text[]);
IF v_actor IS NULL OR v_role NOT IN ('ADMIN', 'COO') THEN
    RAISE EXCEPTION 'Only Admin/Operations may manage vendor rider coverage.'
      USING ERRCODE = '42501';
  END IF;

  IF p_vendor_id IS NULL OR p_rider_id IS NULL
     OR p_action IS NULL
     OR p_action NOT IN ('add', 'verify', 'remove')
     OR length(btrim(coalesce(p_reason, ''))) < 10
     OR length(p_reason) > 500 THEN
    RAISE EXCEPTION 'Vendor, rider, valid action and reason of 10 to 500 characters are required.';
  END IF;

  SELECT count(*)::integer, (array_agg(zv.zone_id))[1]
    INTO v_vendor_zone_count, v_vendor_zone_id
  FROM public.zone_vendors zv
  JOIN public.zones z ON z.id = zv.zone_id AND z.is_active IS TRUE
  JOIN public.territories t ON t.id = z.territory_id AND t.is_active IS TRUE
  WHERE zv.vendor_id = p_vendor_id
    AND zv.status = 'active'
    AND zv.unassigned_at IS NULL;

  IF v_vendor_zone_count <> 1 THEN
    RAISE EXCEPTION 'The vendor must have exactly one active MKH zone assignment before coverage is managed.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.vendors v
    WHERE v.id = p_vendor_id AND lower(coalesce(v.status, '')) = 'active'
  ) THEN
    RAISE EXCEPTION 'The vendor account is not active.';
  END IF;

  PERFORM 1 FROM public.profiles p
  WHERE p.id = p_rider_id
    AND lower(coalesce(p.role, '')) = 'rider'
    AND lower(coalesce(p.status, '')) = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The selected rider account is not active.';
  END IF;

  SELECT h.home_zone_id
    INTO v_rider_home_zone_id
  FROM public.rider_home_zone_assignments h
  JOIN public.zones z ON z.id = h.home_zone_id AND z.is_active IS TRUE
  WHERE h.rider_id = p_rider_id
    AND h.status = 'active'
    AND h.unassigned_at IS NULL
  FOR SHARE;

  v_home_zone_found := FOUND;

  SELECT vr.id, vr.coverage_verified
    INTO v_link_id, v_link_verified
  FROM public.vendor_riders vr
  WHERE vr.vendor_id = p_vendor_id
    AND vr.rider_id = p_rider_id
    AND vr.status = 'active'
    AND vr.unassigned_at IS NULL
  FOR UPDATE;

  IF p_action = 'remove' THEN
    IF v_link_id IS NULL THEN
      RAISE EXCEPTION 'No active vendor coverage link exists for this rider.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.rider_id = p_rider_id
        AND o.status IN ('assigned', 'accepted', 'picked_up')
    ) OR EXISTS (
      SELECT 1 FROM public.rider_dispatch_offers x
      WHERE x.rider_id = p_rider_id
        AND x.offer_status IN ('offered', 'accepted')
    ) THEN
      RAISE EXCEPTION 'The rider has an active order or dispatch reservation. Release it before removing coverage.';
    END IF;

    UPDATE public.vendor_riders
    SET status = 'inactive',
        unassigned_at = now()
    WHERE id = v_link_id;

    INSERT INTO public.vendor_rider_coverage_audit (
      vendor_id, rider_id, action, actor_id, reason, created_at
    )
    VALUES (p_vendor_id, p_rider_id, 'removed', v_actor, btrim(p_reason), now());

    RETURN jsonb_build_object('success', true, 'action', 'removed', 'vendor_id', p_vendor_id, 'rider_id', p_rider_id);
  END IF;

  IF NOT v_home_zone_found OR v_rider_home_zone_id IS DISTINCT FROM v_vendor_zone_id THEN
    RAISE EXCEPTION 'The rider must have a permanent home-zone assignment matching the vendor''s zone before joining its coverage group.';
  END IF;

  IF p_action = 'verify' AND (v_link_id IS NULL OR v_link_verified IS TRUE) THEN
    RAISE EXCEPTION 'Only an existing active unverified legacy link can be verified.';
  END IF;

  IF p_action = 'add' AND v_link_id IS NOT NULL AND v_link_verified IS TRUE THEN
    RAISE EXCEPTION 'This rider is already a verified member of this vendor coverage group.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.vendor_riders vr
    WHERE vr.rider_id = p_rider_id
      AND vr.vendor_id <> p_vendor_id
      AND vr.status = 'active'
      AND vr.unassigned_at IS NULL
  ) THEN
    RAISE EXCEPTION 'This rider already has an active vendor link. Shared coverage is not enabled without a separately recorded Operations approval.';
  END IF;

  IF v_link_id IS NOT NULL THEN
    UPDATE public.vendor_riders
    SET coverage_verified = true,
        coverage_verified_at = now(),
        coverage_verified_by = v_actor,
        coverage_verification_reason = btrim(p_reason)
    WHERE id = v_link_id;
  ELSE
    INSERT INTO public.vendor_riders (
      vendor_id, rider_id, status, assigned_at, unassigned_at, created_at,
      coverage_verified, coverage_verified_at, coverage_verified_by,
      coverage_verification_reason
    )
    VALUES (
      p_vendor_id, p_rider_id, 'active', now(), NULL, now(),
      true, now(), v_actor, btrim(p_reason)
    )
    RETURNING id INTO v_link_id;
  END IF;

  INSERT INTO public.vendor_rider_coverage_audit (
    vendor_id, rider_id, action, actor_id, reason, created_at
  )
  VALUES (
    p_vendor_id, p_rider_id,
    CASE WHEN v_link_verified IS FALSE THEN 'legacy_link_verified' ELSE 'assigned' END,
    v_actor, btrim(p_reason), now()
  );

  RETURN jsonb_build_object(
    'success', true,
    'action', CASE WHEN v_link_verified IS FALSE THEN 'verified' ELSE 'assigned' END,
    'vendor_id', p_vendor_id,
    'rider_id', p_rider_id,
    'coverage_link_id', v_link_id
  );
END;
$function$;


CREATE OR REPLACE FUNCTION public.mkh_trm_create_cross_zone_dispatch_offer(p_order_id uuid, p_rider_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'auth'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  
    PERFORM public.mkh_assert_employee_aal2(ARRAY['TERRITORY']::text[]);
IF v_actor IS NULL OR public.current_effective_app_role() IS DISTINCT FROM 'TERRITORY' THEN
    RAISE EXCEPTION 'Only an authenticated Territory Relationship Manager may request cross-zone dispatch.'
      USING ERRCODE = '42501';
  END IF;

  RETURN public.mkh_trm_dispatch_cross_zone_rider(v_actor, p_order_id, p_rider_id, p_reason);
END;
$function$;


CREATE OR REPLACE FUNCTION public.mkh_trm_get_dispatch_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'auth'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_role text := public.current_effective_app_role();
  v_assignment_count integer;
  v_territory_id uuid;
  v_territory_name text;
  v_zones jsonb;
  v_riders jsonb;
  v_vendors jsonb;
  v_ready_orders jsonb;
  v_active_offers jsonb;
BEGIN
  
    PERFORM public.mkh_assert_employee_aal2(ARRAY['TERRITORY']::text[]);
IF v_actor IS NULL OR v_role IS DISTINCT FROM 'TERRITORY' THEN
    RAISE EXCEPTION 'An authenticated Territory Relationship Manager account is required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT count(*)::integer, (array_agg(a.territory_id))[1]
    INTO v_assignment_count, v_territory_id
  FROM public.mkh_trm_territory_assignments a
  JOIN public.employees e ON e.id = a.employee_id
  JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.profile_id = v_actor
    AND lower(coalesce(e.status, '')) = 'active'
    AND lower(coalesce(p.status, '')) = 'active'
    AND a.status = 'active';

  IF v_assignment_count <> 1 THEN
    RAISE EXCEPTION 'The TRM must have exactly one active territory assignment to manage dispatch.'
      USING ERRCODE = '42501';
  END IF;

  SELECT name INTO v_territory_name
  FROM public.territories
  WHERE id = v_territory_id AND is_active IS TRUE;

  IF v_territory_name IS NULL THEN
    RAISE EXCEPTION 'The TRM territory is inactive or unavailable.'
      USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', z.id,
    'name', z.name,
    'active_vendor_count', (
      SELECT count(*)::integer FROM public.zone_vendors zv
      WHERE zv.zone_id = z.id AND zv.status = 'active' AND zv.unassigned_at IS NULL
    )
  ) ORDER BY z.name), '[]'::jsonb)
  INTO v_zones
  FROM public.zones z
  WHERE z.territory_id = v_territory_id AND z.is_active IS TRUE;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'full_name', p.full_name,
    'home_zone_id', h.home_zone_id,
    'home_zone_name', z.name,
    'availability_status', h.availability_status,
    'gps_updated_at', rl.updated_at,
    'gps_fresh', coalesce(rl.updated_at >= now() - interval '60 seconds', false),
    'active_order_count', (
      SELECT count(*)::integer FROM public.orders o
      WHERE o.rider_id = p.id AND o.status IN ('assigned', 'accepted', 'picked_up')
    ),
    'active_offer_count', (
      SELECT count(*)::integer FROM public.rider_dispatch_offers x
      WHERE x.rider_id = p.id AND x.offer_status IN ('offered', 'accepted')
    ),
    'dispatch_eligible', (
      h.availability_status = 'available'
      AND rl.updated_at >= now() - interval '60 seconds'
      AND NOT EXISTS (
        SELECT 1 FROM public.orders o
        WHERE o.rider_id = p.id AND o.status IN ('assigned', 'accepted', 'picked_up')
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.rider_dispatch_offers x
        WHERE x.rider_id = p.id AND x.offer_status IN ('offered', 'accepted')
      )
    )
  ) ORDER BY p.full_name), '[]'::jsonb)
  INTO v_riders
  FROM public.profiles p
  JOIN public.rider_home_zone_assignments h
    ON h.rider_id = p.id AND h.status = 'active' AND h.unassigned_at IS NULL
  JOIN public.zones z
    ON z.id = h.home_zone_id AND z.is_active IS TRUE
  JOIN public.territories t
    ON t.id = z.territory_id AND t.is_active IS TRUE
  LEFT JOIN LATERAL (
    SELECT l.updated_at
    FROM public.rider_locations l
    WHERE l.rider_id = p.id
    ORDER BY l.updated_at DESC
    LIMIT 1
  ) rl ON true
  WHERE lower(coalesce(p.role, '')) = 'rider'
    AND lower(coalesce(p.status, '')) = 'active'
    AND t.id = v_territory_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id,
    'name', v.name,
    'zone_id', z.id,
    'zone_name', z.name,
    'coverage_count', (
      SELECT count(*)::integer FROM public.vendor_riders vr
      WHERE vr.vendor_id = v.id
        AND vr.status = 'active'
        AND vr.unassigned_at IS NULL
        AND vr.coverage_verified IS TRUE
    ),
    'legacy_unverified_count', (
      SELECT count(*)::integer FROM public.vendor_riders vr
      WHERE vr.vendor_id = v.id
        AND vr.status = 'active'
        AND vr.unassigned_at IS NULL
        AND vr.coverage_verified IS NOT TRUE
    )
  ) ORDER BY z.name, v.name), '[]'::jsonb)
  INTO v_vendors
  FROM public.vendors v
  JOIN public.zone_vendors zv
    ON zv.vendor_id = v.id AND zv.status = 'active' AND zv.unassigned_at IS NULL
  JOIN public.zones z ON z.id = zv.zone_id AND z.is_active IS TRUE
  WHERE lower(coalesce(v.status, '')) = 'active'
    AND z.territory_id = v_territory_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id,
    'order_number', o.order_number,
    'status', o.status,
    'created_at', o.created_at,
    'payment_status', o.payment_status,
    'payment_eligible', (
      coalesce(o.payment_status, '') = 'paid'
      OR lower(coalesce(o.payment_method, '')) IN ('cash_on_delivery', 'cod')
    ),
    'vendor_id', v.id,
    'vendor_name', v.name,
    'zone_id', z.id,
    'zone_name', z.name,
    'coverage_count', (
      SELECT count(*)::integer FROM public.vendor_riders vr
      WHERE vr.vendor_id = v.id
        AND vr.status = 'active'
        AND vr.unassigned_at IS NULL
        AND vr.coverage_verified IS TRUE
    ),
    'active_offer', (
      SELECT jsonb_build_object(
        'id', x.id,
        'rider_id', x.rider_id,
        'rider_name', rp.full_name,
        'offer_status', x.offer_status,
        'dispatch_mode', x.dispatch_mode,
        'distance_meters', x.distance_meters,
        'expires_at', x.expires_at
      )
      FROM public.rider_dispatch_offers x
      JOIN public.profiles rp ON rp.id = x.rider_id
      WHERE x.order_id = o.id AND x.offer_status IN ('offered', 'accepted')
      ORDER BY x.offered_at DESC
      LIMIT 1
    ),
    'cross_zone_fallback_ready', (
      (
        coalesce(o.payment_status, '') = 'paid'
        OR lower(coalesce(o.payment_method, '')) IN ('cash_on_delivery', 'cod')
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.rider_dispatch_offers x
        WHERE x.order_id = o.id AND x.offer_status IN ('offered', 'accepted')
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.vendor_riders vr
        JOIN public.rider_home_zone_assignments h
          ON h.rider_id = vr.rider_id
         AND h.status = 'active'
         AND h.unassigned_at IS NULL
         AND h.home_zone_id = z.id
         AND h.availability_status = 'available'
        JOIN public.rider_locations rl ON rl.rider_id = vr.rider_id
        WHERE vr.vendor_id = v.id
          AND vr.status = 'active'
          AND vr.unassigned_at IS NULL
          AND vr.coverage_verified IS TRUE
          AND rl.updated_at >= now() - interval '60 seconds'
          AND private.mkh_rider_is_dispatch_eligible(vr.rider_id)
          AND NOT EXISTS (
            SELECT 1 FROM public.rider_dispatch_offers prior
            WHERE prior.order_id = o.id AND prior.rider_id = vr.rider_id
          )
      )
    )
  ) ORDER BY o.created_at), '[]'::jsonb)
  INTO v_ready_orders
  FROM public.orders o
  JOIN public.vendors v ON v.id = o.vendor_id
  JOIN public.zone_vendors zv
    ON zv.vendor_id = v.id AND zv.status = 'active' AND zv.unassigned_at IS NULL
  JOIN public.zones z ON z.id = zv.zone_id AND z.is_active IS TRUE
  WHERE z.territory_id = v_territory_id
    AND o.status = 'ready_for_pickup'
    AND o.rider_id IS NULL;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', x.id,
    'order_id', x.order_id,
    'order_number', o.order_number,
    'vendor_id', v.id,
    'vendor_name', v.name,
    'rider_id', x.rider_id,
    'rider_name', rp.full_name,
    'home_zone_id', x.home_zone_id,
    'vendor_zone_id', x.vendor_zone_id,
    'dispatch_mode', x.dispatch_mode,
    'distance_meters', x.distance_meters,
    'offer_status', x.offer_status,
    'offered_at', x.offered_at,
    'expires_at', x.expires_at
  ) ORDER BY x.offered_at DESC), '[]'::jsonb)
  INTO v_active_offers
  FROM public.rider_dispatch_offers x
  JOIN public.orders o ON o.id = x.order_id
  JOIN public.vendors v ON v.id = x.vendor_id
  JOIN public.profiles rp ON rp.id = x.rider_id
  JOIN public.zones z ON z.id = x.vendor_zone_id
  WHERE z.territory_id = v_territory_id
    AND x.offer_status IN ('offered', 'accepted');

  RETURN jsonb_build_object(
    'territory_id', v_territory_id,
    'territory_name', v_territory_name,
    'zones', v_zones,
    'riders', v_riders,
    'vendors', v_vendors,
    'ready_orders', v_ready_orders,
    'active_offers', v_active_offers
  );
END;
$function$;


CREATE OR REPLACE FUNCTION public.zm_reassign_rider(p_order_id uuid, p_rider_id uuid, p_reason text DEFAULT 'rider_no_show'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE
    v_user_id uuid;
    v_zm_employee_id uuid;
    v_order public.orders%ROWTYPE;
    v_effective_zone_id uuid;
    v_active_vendor_zone_count bigint;
    v_rider_role text;
    v_rider_status text;
    v_previous_rider_id uuid;
    v_is_reassignment boolean;
    v_otp text;
BEGIN
    
    PERFORM public.mkh_assert_employee_aal2(ARRAY['ZONAL_MANAGER', 'ZONE_MANAGER', 'ZM', 'ZONEMANAGER', 'ZONALMANAGER']::text[]);
v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF p_order_id IS NULL OR p_rider_id IS NULL THEN
        RAISE EXCEPTION 'Order and replacement rider are required';
    END IF;

    IF NULLIF(pg_catalog.btrim(p_reason), '') IS NULL THEN
        RAISE EXCEPTION 'A reassignment reason is required';
    END IF;

    -- Require current Zonal Manager dashboard access.
    IF public.current_effective_app_role() NOT IN ('ZONAL_MANAGER', 'ZONE_MANAGER', 'ZM', 'ZONEMANAGER', 'ZONALMANAGER') THEN
        RAISE EXCEPTION
            'Only users with active Zonal Manager access may use this function';
    END IF;

    -- Verify the caller is an active Zonal Manager.
    SELECT e.id
    INTO v_zm_employee_id
    FROM public.employees e
    JOIN public.employee_roles er ON er.id = e.role_id
    JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.profile_id = v_user_id
      AND upper(COALESCE(er.system_role, '')) IN ('ZONAL_MANAGER', 'ZONE_MANAGER', 'ZM', 'ZONEMANAGER', 'ZONALMANAGER')
      AND lower(COALESCE(er.status, '')) = 'active'
      AND lower(COALESCE(e.status, '')) = 'active'
      AND lower(COALESCE(e.employment_status, '')) = 'active'
      AND lower(COALESCE(p.status, '')) = 'active'
    LIMIT 1;

    IF v_zm_employee_id IS NULL THEN
        RAISE EXCEPTION
            'Only an active Zonal Manager may use this function';
    END IF;

    -- Lock the order and validate its state.
    SELECT *
    INTO v_order
    FROM public.orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found';
    END IF;

    IF v_order.status NOT IN ('ready_for_pickup', 'assigned') THEN
        RAISE EXCEPTION
            'Only orders ready for pickup or already assigned may be reassigned';
    END IF;

    IF v_order.picked_up_at IS NOT NULL THEN
        RAISE EXCEPTION 'A rider cannot be reassigned after pickup';
    END IF;

    IF v_order.rider_id = p_rider_id THEN
        RAISE EXCEPTION 'This rider is already assigned to the order';
    END IF;

    -- Resolve the order zone. If missing, require exactly one
    -- active vendor-to-active-zone mapping.
    IF v_order.zone_id IS NOT NULL THEN
        SELECT z.id
        INTO v_effective_zone_id
        FROM public.zones z
        WHERE z.id = v_order.zone_id
          AND z.is_active IS TRUE;

        IF v_effective_zone_id IS NULL THEN
            RAISE EXCEPTION 'The order zone is missing or inactive';
        END IF;
    ELSE
        SELECT COUNT(DISTINCT zv.zone_id)
        INTO v_active_vendor_zone_count
        FROM public.zone_vendors zv
        JOIN public.zones z ON z.id = zv.zone_id
        WHERE zv.vendor_id = v_order.vendor_id
          AND lower(zv.status) = 'active'
          AND z.is_active IS TRUE;

        IF v_active_vendor_zone_count <> 1 THEN
            RAISE EXCEPTION
                'The vendor must have exactly one active zone mapping before ZM reassignment';
        END IF;

        SELECT zv.zone_id
        INTO v_effective_zone_id
        FROM public.zone_vendors zv
        JOIN public.zones z ON z.id = zv.zone_id
        WHERE zv.vendor_id = v_order.vendor_id
          AND lower(zv.status) = 'active'
          AND z.is_active IS TRUE
        LIMIT 1;
    END IF;

    -- Verify this ZM is actively assigned to the resolved zone.
    IF NOT EXISTS (
        SELECT 1
        FROM public.zonal_manager_zones zmz
        JOIN public.zones z ON z.id = zmz.zone_id
        WHERE zmz.employee_id = v_zm_employee_id
          AND zmz.zone_id = v_effective_zone_id
          AND lower(zmz.status) = 'active'
          AND z.is_active IS TRUE
    ) THEN
        RAISE EXCEPTION
            'You are not assigned to the zone responsible for this order';
    END IF;

    -- Verify the replacement rider's profile is active.
    SELECT upper(COALESCE(p.role, '')),
           upper(COALESCE(p.status, ''))
    INTO v_rider_role, v_rider_status
    FROM public.profiles p
    WHERE p.id = p_rider_id;

    IF NOT FOUND
       OR v_rider_status IS DISTINCT FROM 'ACTIVE' THEN
        RAISE EXCEPTION 'The replacement must be an active rider';
    END IF;

    -- Respect explicit access-assignment history.
    -- Retain the profile-role fallback for accounts with no history.
    IF EXISTS (
        SELECT 1
        FROM public.employee_access_assignments a
        WHERE a.profile_id = p_rider_id
    ) THEN
        SELECT upper(COALESCE(er.system_role, 'NONE'))
        INTO v_rider_role
        FROM public.employee_access_assignments a
        JOIN public.employee_roles er
          ON er.id = a.role_id
        JOIN public.employees e
          ON e.id = a.employee_id
         AND e.profile_id = a.profile_id
        WHERE a.profile_id = p_rider_id
          AND a.is_active = true
          AND a.effective_from <= now()
          AND (
              a.effective_until IS NULL
              OR a.effective_until > now()
          )
          AND lower(COALESCE(er.status, '')) = 'active'
        ORDER BY a.effective_from DESC, a.created_at DESC
        LIMIT 1;

        IF NOT FOUND THEN
            v_rider_role := 'NONE';
        END IF;
    END IF;

    IF v_rider_role IS DISTINCT FROM 'RIDER' THEN
        RAISE EXCEPTION 'The replacement must be an active rider';
    END IF;

    -- Replacement must be active for this vendor.
    IF NOT EXISTS (
        SELECT 1
        FROM public.vendor_riders vr
        WHERE vr.vendor_id = v_order.vendor_id
          AND vr.rider_id = p_rider_id
          AND lower(vr.status) = 'active'
    ) THEN
        RAISE EXCEPTION
            'The replacement rider must be actively associated with this vendor';
    END IF;

    v_previous_rider_id := v_order.rider_id;
    v_is_reassignment := v_previous_rider_id IS NOT NULL;

    -- Generate a fresh delivery OTP.
    v_otp := pg_catalog.lpad(
        (
            (
                'x' || pg_catalog.substr(
                    pg_catalog.replace(
                        pg_catalog.gen_random_uuid()::text,
                        '-', ''
                    ),
                    1, 15
                )
            )::bit(60)::bigint % 10000
        )::text,
        4,
        '0'
    );

    INSERT INTO private.delivery_otps (
        order_id,
        otp_code,
        failed_attempts,
        locked_until,
        verified_at,
        updated_at
    )
    VALUES (
        p_order_id, v_otp, 0, NULL, NULL, pg_catalog.now()
    )
    ON CONFLICT (order_id) DO UPDATE
    SET otp_code = EXCLUDED.otp_code,
        failed_attempts = 0,
        locked_until = NULL,
        verified_at = NULL,
        updated_at = pg_catalog.now();

    -- Change rider only while the order remains before pickup.
    UPDATE public.orders
    SET rider_id = p_rider_id,
        status = 'assigned',
        delivery_otp = NULL,
        otp_verified = false,
        updated_at = pg_catalog.now()
    WHERE id = p_order_id
      AND status IN ('ready_for_pickup', 'assigned')
      AND picked_up_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order assignment could not be completed';
    END IF;

    -- Keep an audit event for operational oversight.
    INSERT INTO public.order_events (
        id,
        order_id,
        event_type,
        title,
        description,
        actor_type,
        actor_id,
        created_at
    )
    VALUES (
        pg_catalog.gen_random_uuid(),
        p_order_id,
        CASE WHEN v_is_reassignment THEN 'reassigned' ELSE 'assigned' END,
        CASE
            WHEN v_is_reassignment
                THEN 'Rider Reassigned by Zonal Manager'
            ELSE 'Rider Assigned by Zonal Manager'
        END,
        CASE
            WHEN v_is_reassignment THEN
                'Rider reassigned from '
                || v_previous_rider_id::text
                || ' to ' || p_rider_id::text
                || '. Reason: ' || pg_catalog.btrim(p_reason)
            ELSE
                'Rider assigned by Zonal Manager. Reason: '
                || pg_catalog.btrim(p_reason)
        END,
        'zonal_manager',
        v_user_id,
        pg_catalog.now()
    );

    RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'order_id', p_order_id,
        'previous_rider_id', v_previous_rider_id,
        'rider_id', p_rider_id,
        'zone_id', v_effective_zone_id,
        'status', 'assigned',
        'reassigned', v_is_reassignment,
        'reason', pg_catalog.btrim(p_reason)
    );
END;
$function$;


CREATE OR REPLACE FUNCTION public.resolve_vendor_payout(p_payout_request_id uuid, p_action text, p_reason text DEFAULT NULL::text, p_transfer_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_actor_status text;
    v_action text := lower(trim(COALESCE(p_action, '')));
    v_request public.payout_requests%ROWTYPE;
    v_wallet public.vendor_wallets%ROWTYPE;
    v_new_status text;
    v_previous_status text;
    v_notification_title text;
    v_notification_message text;
    v_notification_type text;
    v_release boolean := false;
    v_paid boolean := false;
BEGIN
    
    PERFORM public.mkh_assert_employee_aal2(ARRAY['ADMIN', 'FINANCE']::text[]);
v_actor := auth.uid();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required.'
            USING ERRCODE = '42501';
    END IF;

    SELECT upper(COALESCE(public.current_effective_app_role(), 'NONE')), lower(COALESCE(status, ''))
    INTO v_role, v_actor_status
    FROM public.profiles
    WHERE id = v_actor;

    IF COALESCE(v_role, 'NONE') NOT IN ('ADMIN', 'FINANCE') OR v_actor_status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'Only active Finance or Admin staff may resolve payouts.'
            USING ERRCODE = '42501';
    END IF;

    IF v_action NOT IN (
        'approve',
        'start_processing',
        'submit_transfer',
        'mark_paid',
        'hold',
        'resume',
        'reject',
        'confirm_transfer_failure'
    ) THEN
        RAISE EXCEPTION 'Unsupported payout action.';
    END IF;

    -- Lock the request first to serialize status changes.
    SELECT *
    INTO v_request
    FROM public.payout_requests
    WHERE id = p_payout_request_id
      AND lower(requester_type) = 'vendor'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Vendor payout request not found.';
    END IF;

    v_previous_status := lower(COALESCE(v_request.status, ''));

    -- Resolve the vendor wallet and serialize balance changes.
    SELECT *
    INTO v_wallet
    FROM public.vendor_wallets
    WHERE vendor_id = v_request.requester_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Vendor wallet not found.';
    END IF;

    -- All state transitions are validated on the server.
    CASE v_action

        WHEN 'approve' THEN
            IF v_previous_status <> 'pending' THEN
                RAISE EXCEPTION 'Only pending payouts can be approved.';
            END IF;

            v_new_status := 'approved';
            v_notification_type := 'payout_approved';
            v_notification_title := 'Payout approved';
            v_notification_message :=
                'Your payout request has been approved and is awaiting processing.';

        WHEN 'start_processing' THEN
            IF v_previous_status <> 'approved' THEN
                RAISE EXCEPTION 'Only approved payouts can enter processing.';
            END IF;

            v_new_status := 'processing';
            v_notification_type := 'payout_processing';
            v_notification_title := 'Payout processing';
            v_notification_message :=
                'Your approved payout is being prepared for transfer.';

        WHEN 'submit_transfer' THEN
            IF v_previous_status <> 'processing' THEN
                RAISE EXCEPTION 'Only processing payouts can be submitted for transfer.';
            END IF;

            IF NULLIF(trim(COALESCE(p_transfer_reference, '')), '') IS NULL THEN
                RAISE EXCEPTION 'A transfer reference is required.';
            END IF;

            v_new_status := 'transfer_submitted';
            v_notification_type := 'transfer_submitted';
            v_notification_title := 'Payout transfer submitted';
            v_notification_message :=
                'Your payout transfer has been submitted. Bank confirmation is pending.';

        WHEN 'mark_paid' THEN
            IF v_previous_status <> 'transfer_submitted' THEN
                RAISE EXCEPTION 'Only submitted transfers can be marked paid.';
            END IF;

            IF NULLIF(trim(COALESCE(v_request.transfer_reference, '')), '') IS NULL THEN
                RAISE EXCEPTION 'A recorded transfer reference is required.';
            END IF;

            IF COALESCE(v_wallet.pending_balance, 0) < v_request.amount THEN
                RAISE EXCEPTION 'Reserved balance is insufficient; investigate before settlement.';
            END IF;

            v_new_status := 'paid';
            v_paid := true;
            v_notification_type := 'payout_paid';
            v_notification_title := 'Payout marked paid';
            v_notification_message :=
                'Finance has recorded your payout as paid. Contact support if the funds have not arrived.';

        WHEN 'hold' THEN
            IF v_previous_status NOT IN (
                'pending', 'approved', 'processing', 'transfer_submitted'
            ) THEN
                RAISE EXCEPTION 'This payout cannot be placed on hold from its current status.';
            END IF;

            IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
                RAISE EXCEPTION 'A reason is required for a payout hold.';
            END IF;

            UPDATE public.payout_requests
            SET status_before_hold = v_previous_status,
                hold_reason = trim(p_reason),
                status = 'on_hold',
                admin_note = trim(p_reason),
                status_updated_at = now()
            WHERE id = v_request.id;

            INSERT INTO public.vendor_payout_notifications (
                payout_request_id, vendor_id, notification_type,
                title, message
            )
            VALUES (
                v_request.id, v_request.requester_id, 'payout_on_hold',
                'Payout temporarily on hold',
                'Your payout is under review. Your funds remain reserved while Finance investigates. Reason: '
                    || trim(p_reason)
            );

            RETURN jsonb_build_object(
                'success', true, 'status', 'on_hold'
            );

        WHEN 'resume' THEN
            IF v_previous_status <> 'on_hold' THEN
                RAISE EXCEPTION 'Only payouts on hold can be resumed.';
            END IF;

            v_new_status := v_request.status_before_hold;

            IF v_new_status NOT IN (
                'pending', 'approved', 'processing', 'transfer_submitted'
            ) THEN
                RAISE EXCEPTION 'Stored pre-hold status is invalid.';
            END IF;

            v_notification_type := 'payout_resumed';
            v_notification_title := 'Payout review resolved';
            v_notification_message :=
                'The review of your payout has been resolved. Your payout is returning to its previous processing stage.';

        WHEN 'reject' THEN
            IF v_previous_status NOT IN ('pending', 'approved') THEN
                RAISE EXCEPTION 'Only pending or approved payouts may be rejected before transfer submission.';
            END IF;

            IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
                RAISE EXCEPTION 'A rejection reason is required.';
            END IF;

            v_new_status := 'rejected';
            v_release := true;
            v_notification_type := 'payout_rejected';
            v_notification_title := 'Payout request requires attention';
            v_notification_message :=
                'Your payout request was not approved. Reason: '
                || trim(p_reason)
                || '. The reserved amount is being returned to your available balance.';

        WHEN 'confirm_transfer_failure' THEN
            IF v_previous_status NOT IN (
                'processing', 'transfer_submitted'
            ) THEN
                RAISE EXCEPTION 'Only processing or submitted transfers can be resolved as failed.';
            END IF;

            IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
                RAISE EXCEPTION 'A verified transfer failure reason is required.';
            END IF;

            v_new_status := 'failed';
            v_release := true;
            v_notification_type := 'payout_transfer_failed';
            v_notification_title := 'Payout transfer failed';
            v_notification_message :=
                'The transfer was confirmed unsuccessful. The reserved amount is being returned to your available balance. Reason: '
                || trim(p_reason);

        ELSE
            RAISE EXCEPTION 'Unsupported payout action.';
    END CASE;

    -- A payout can be settled or released only once.
    IF v_release OR v_paid THEN
        IF COALESCE(v_wallet.pending_balance, 0) < v_request.amount THEN
            RAISE EXCEPTION 'Reserved balance is insufficient; no balance was changed.';
        END IF;

        IF v_release THEN
            INSERT INTO public.vendor_payout_reversals (
                payout_request_id, vendor_id, amount,
                reason_code, reason, status, processed_by
            )
            VALUES (
                v_request.id,
                v_request.requester_id,
                v_request.amount,
                CASE
                    WHEN v_action = 'reject' THEN 'payout_rejected'
                    ELSE 'confirmed_transfer_failure'
                END,
                trim(p_reason),
                'completed',
                v_actor
            );

            UPDATE public.vendor_wallets
            SET available_balance =
                    COALESCE(available_balance, 0) + v_request.amount,
                pending_balance =
                    COALESCE(pending_balance, 0) - v_request.amount,
                updated_at = now()
            WHERE vendor_id = v_request.requester_id;

        ELSE
            UPDATE public.vendor_wallets
            SET pending_balance =
                    COALESCE(pending_balance, 0) - v_request.amount,
                updated_at = now()
            WHERE vendor_id = v_request.requester_id;
        END IF;
    END IF;

    UPDATE public.payout_requests
    SET status = v_new_status,
        status_updated_at = now(),
        approved_by = CASE
            WHEN v_action = 'approve' THEN v_actor
            ELSE approved_by
        END,
        processed_at = CASE
            WHEN v_action = 'mark_paid' THEN now()
            ELSE processed_at
        END,
        rejection_reason = CASE
            WHEN v_action = 'reject' THEN trim(p_reason)
            ELSE rejection_reason
        END,
        admin_note = CASE
            WHEN v_action IN ('reject', 'confirm_transfer_failure')
                THEN trim(p_reason)
            ELSE admin_note
        END,
        transfer_reference = CASE
            WHEN v_action = 'submit_transfer'
                THEN trim(p_transfer_reference)
            ELSE transfer_reference
        END,
        status_before_hold = CASE
            WHEN v_action = 'resume' THEN NULL
            ELSE status_before_hold
        END,
        hold_reason = CASE
            WHEN v_action = 'resume' THEN NULL
            ELSE hold_reason
        END
    WHERE id = v_request.id;

    INSERT INTO public.vendor_payout_notifications (
        payout_request_id, vendor_id, notification_type,
        title, message
    )
    VALUES (
        v_request.id,
        v_request.requester_id,
        v_notification_type,
        v_notification_title,
        v_notification_message
    );

    RETURN jsonb_build_object(
        'success', true,
        'payout_request_id', v_request.id,
        'previous_status', v_previous_status,
        'status', v_new_status,
        'amount', v_request.amount,
        'funds_released', v_release
    );
END;
$function$;


-- Commission administration is a staff-only capability; deny it at AAL1.
CREATE OR REPLACE FUNCTION public.mkh_commission_is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
  SELECT COALESCE(
    (SELECT auth.jwt() ->> 'aal') = 'aal2'
    AND public.current_effective_app_role() IN ('ADMIN', 'COO'),
    false
  )
$function$;

COMMIT;
