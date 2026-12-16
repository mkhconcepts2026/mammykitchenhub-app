-- MKH employee MFA recovery QA cleanup
-- Adds a non-review quarantine state for invalidly attributed test requests.
-- This migration touches exactly one designated QA request. It does not alter
-- authenticator factors, user profiles, employee roles, or active sessions.

ALTER TABLE public.employee_mfa_recovery_requests
  DROP CONSTRAINT IF EXISTS employee_mfa_recovery_requests_status_check;

ALTER TABLE public.employee_mfa_recovery_requests
  ADD CONSTRAINT employee_mfa_recovery_requests_status_check
  CHECK (status = ANY (ARRAY[
    'pending'::text,
    'processing'::text,
    'completed'::text,
    'rejected'::text,
    'failed'::text,
    'quarantined'::text
  ]));

DO $$
DECLARE
  v_employee_id uuid;
  v_employee_profile_id uuid;
  v_requested_by uuid;
  v_status text;
  v_last_error_code text;
BEGIN
  SELECT employee_id, employee_profile_id, requested_by, status, last_error_code
    INTO v_employee_id, v_employee_profile_id, v_requested_by, v_status, v_last_error_code
  FROM public.employee_mfa_recovery_requests
  WHERE id = 'f4fc356f-1b68-47d6-b0e9-f1439142816f'::uuid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expected Gate D QA recovery request was not found; cleanup aborted.';
  END IF;

  IF v_employee_id <> '473ddd6a-15b7-425e-98a7-7e3188e99139'::uuid
     OR v_employee_profile_id <> '7fba9b83-b7cb-4c5b-8bec-6b0d07807c61'::uuid
     OR v_requested_by <> 'ad5b7233-779f-46be-bc12-c2272e1ea7e0'::uuid THEN
    RAISE EXCEPTION 'Gate D QA recovery request identity did not match the expected HR requester and Territory Test target; cleanup aborted.';
  END IF;

  IF v_status = 'quarantined' AND v_last_error_code = 'qa_invalid_requester_identity' THEN
    RETURN;
  END IF;

  IF v_status <> 'pending' THEN
    RAISE EXCEPTION 'Gate D QA recovery request is not pending; cleanup aborted to preserve its current state.';
  END IF;

  UPDATE public.employee_mfa_recovery_requests
  SET status = 'quarantined',
      last_error_code = 'qa_invalid_requester_identity',
      updated_at = now()
  WHERE id = 'f4fc356f-1b68-47d6-b0e9-f1439142816f'::uuid
    AND status = 'pending';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gate D QA recovery request changed during cleanup; cleanup aborted.';
  END IF;

  INSERT INTO public.employee_audit_logs (
    employee_id,
    action,
    description,
    performed_by
  ) VALUES (
    v_employee_id,
    'mfa_recovery_quarantined',
    'Automated security cleanup: Gate D QA recovery request f4fc356f-1b68-47d6-b0e9-f1439142816f was quarantined because it was attributed to an HR account instead of an authorised Admin/COO requester. This is a system quarantine, not an HR approval or rejection. No authenticator factors were removed.',
    NULL
  );
END;
$$;
