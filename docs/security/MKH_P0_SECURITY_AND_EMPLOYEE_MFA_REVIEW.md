# MKH P0 Security and Employee MFA Review

**Review branch:** `mkh/security-mfa-p0-review-20261211`  
**Base commit:** `a1e33cb56c603b35c78b64359a20f34e3db8b0e8`  
**Target environment:** MKH-PRODUCTION only  
**Status:** Review-only; not merged, deployed, or applied to Supabase.

## Scope

This branch is reserved for implementing and reviewing employee MFA and application-side P0 security corrections. It must not be merged into `main` or deployed until the changes have passed source review, build/type checks, controlled QA, and the database recovery prerequisite.

## Supabase Free-plan decision

The following Security Advisor remediation items are intentionally deferred to the paid-plan stage, as directed by MKH:

- `public.spatial_ref_sys` RLS and PostGIS dependency review.
- The SECURITY DEFINER view findings for `vendor_public_reviews` and `vendor_review_summary`.
- `generate_order_number()` search-path hardening.
- The broader callable SECURITY DEFINER function review, including the PostGIS helper overloads.

These items remain documented and must not be forgotten. They are not part of this branch's P0 implementation scope.

## Employee MFA design

- Use Supabase Auth TOTP MFA. Supabase documentation confirms the TOTP API is free to use and enabled by default; phone/SMS MFA is not needed.
- Require a verified TOTP factor and session assurance level `aal2` for employee dashboard pages and employee API prefixes.
- Allow pre-AAL2 access only to the exact employee MFA setup and challenge pages, after verifying the active effective employee role. The factor-management route remains AAL2-protected.
- Do not require employee MFA for customer, vendor, or rider accounts.
- Use Supabase Auth's supported `enroll`, `listFactors`, `challenge`, `verify`, and `getAuthenticatorAssuranceLevel` APIs.
- The current Supabase JavaScript MFA reference says recovery codes are not supported; it supports up to 10 TOTP factors. The review branch now requires two verified factors and provides a second-device enrollment screen. Self-service factor removal is not provided. If both devices are lost, require documented identity verification and two-person approval before an authorised recovery reset, session revocation, and re-enrolment.

## Current code changes in this branch

- Add TOTP setup and challenge pages under `/employee/mfa`.
- Extend `proxy.ts` to include missing backend dashboards and employee API prefixes.
- Use `current_effective_app_role()` for employee role identification rather than assuming `profiles.role` is always authoritative.
- Fail closed for employee protected routes if the employee role or MFA assurance cannot be verified.
- Return HTTP 428 to API callers that lack employee MFA; return 401/403 for missing authentication or access.

## P0 database fixes still requiring a separately reviewed SQL migration

These changes must not be applied to MKH-PRODUCTION until the existing BACKUP has a verified recovery point and the SQL is reviewed against all application writers:

1. Restrict self-created `profiles` to approved public roles only (customer, vendor applicant, rider applicant), active status, and no vendor assignment. Preserve trusted service-role employee provisioning and onboarding.
2. Remove anonymous/public direct `vendors` insertion. Preserve the application/approval API and public vendor reads where intended.
3. Close direct customer `orders` and `order_items` insertion so only the existing quote-validated, service-role checkout RPCs can create paid/COD QA orders.
4. Remove unrestricted `rider_locations` read access and implement rider self-access plus appropriately scoped operations access.
5. Remove broad `order_events` select/insert policies and replace them with customer, vendor, rider, and authorised employee access.
6. Tighten `employees`, `employee_approvals`, `employee_audit_logs`, `employee_drafts`, `business_rules`, `business_rule_history`, `departments`, and `exceptions` table privileges/policies table-by-table.
7. Refactor the HR role catalogue write path before revoking direct `employee_roles` DML. Preserve the existing role-change request workflow and keep job title distinct from effective dashboard access.
8. Tighten KYC storage upload policies to bind objects to the authenticated applicant's UID and approved upload flow, without breaking current vendor/rider onboarding.

## Existing operational data that must remain unchanged

- Preserve active Maryland Zone relationships:
  - Phil Nkwo — VHA assigned to Floral Kitchen.
  - Jude Elegbede — Zonal Manager assigned to Maryland Zone.
  - Declan Rice — TRM assigned to Mende - Maryland territory.
- Do not recreate, migrate, or remove these records.
- Preserve all active employee profiles, their effective roles, and the existing role-change history. The legacy role fallback must not be removed until every employee's current effective access is reconciled.
- Preserve vendor, rider, customer, and employee onboarding flows, including synthetic NIN sandbox restrictions.
- Preserve quote validation and atomic checkout RPCs.

## Preconditions before enabling universal enforcement

- Reconcile staff-role profiles against the employee register; a live inspection found one HR-role profile without a linked employee row. Do not assume it is invalid or exclude it without HR confirmation.
- Verify the recovery procedure for the existing BACKUP project; the last inspection found it behind Production (78 public tables vs 104, 3 migrations vs 24).
- Complete local build/type/lint checks in the designated review workspace.
- Test one Admin and one non-Admin employee first, then test every employee role and all direct API/PostgREST paths.
- Confirm lost-device recovery and second-factor enrolment.
- Only after all checks pass may the user approve enforcement on MKH-PRODUCTION.

## Verification checklist

- [ ] TypeScript typecheck passes.
- [ ] ESLint passes.
- [ ] Next.js production build passes.
- [ ] Staff without a verified TOTP factor are sent to setup and cannot access dashboards or employee APIs.
- [ ] Staff with one verified factor are required to register a second authenticator on a separate device before dashboard access.
- [ ] Staff with TOTP but AAL1 are sent to challenge and cannot access dashboards or employee APIs.
- [ ] Verified AAL2 sessions can access only the role-authorised dashboards and APIs.
- [ ] Customer, vendor, and rider sessions are not forced into employee MFA.
- [ ] Logout, session refresh, multiple factors, invalid codes, expired challenges, and lost-device procedure are tested.
- [ ] Database policies are tested for anon, authenticated non-staff, staff AAL1, staff AAL2, and service-role flows.
- [ ] No live Production write or deployment has occurred during review.
