# MKH Employee TOTP / AAL2 Security QA Runbook

This runbook is for the existing MKH Production Supabase project used as the controlled QA environment. Do not create another Supabase project. Do not use a live administrator's everyday account for first-time TOTP enrolment or recovery testing.

## Scope

- Staff and employee access only; customers, vendors and riders continue using their existing public login paths.
- Supabase Auth TOTP, compatible with Google Authenticator and Microsoft Authenticator.
- One verified TOTP factor is mandatory. A second authenticator on a separate device is an optional backup.
- Staff-only page/API routes require a verified TOTP factor and AAL2.
- Employee administration data is available directly only to active HR/Admin/COO sessions at AAL2.
- Rider GPS reads are restricted by active TRM territory, ZM zone, VHA vendor, or the explicitly configured global operations roles.
- The rider's own location update policy is preserved.
- No payout logic, payout request, wallet balance, NIN verification or customer payment is part of these tests.

## Gate A — Applied migration and read-only catalogue verification

The employee AAL2/RLS migration was applied to the active **MKH-production** Supabase project on 13 December 2026 under migration-history version `20261213184609` (`mkh_employee_mfa_aal2_rls_v1`). MKH-production is the controlled QA database; do not create another Supabase project.

The repository migration file uses the same version number so Supabase migration tooling can recognise the database change as already applied. **Do not apply or manually rerun this migration again against MKH-production.** A future auditor should verify the migration-history record and compare the repository SQL before considering any new schema work.

1. Verify Supabase migration history contains version `20261213184609` named `mkh_employee_mfa_aal2_rls_v1`.
2. Review `supabase/migrations/20261213184609_mkh_employee_mfa_aal2_rls_v1.sql` and confirm its contents are the reviewed employee/RLS, staff RPC, rider-location and recovery changes.
3. Run the read-only catalogue test after verifying the migration record:
   `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/20261213184609_mkh_employee_mfa_aal2_rls_v1.test.sql`
4. The catalogue test verifies table grants, RLS policies, function guards and trigger-function execution privileges. It does not replace live role/session tests.
5. The PostGIS extension placement and `public.spatial_ref_sys` RLS item are explicitly deferred to the January 2027 paid-plan upgrade. They are not part of this migration and must not be marked as resolved by this Gate.

## Gate B — Authenticator enrolment and sign-in

Use a designated QA employee account that has already been provisioned and assigned an active employee role.

1. Open the employee portal Preview.
2. Sign in using the existing staff email and password.
3. Confirm the account is rejected if it is not active or does not have an employee role.
4. On first access, scan the QR code with Google Authenticator or Microsoft Authenticator.
5. Enter the current six-digit code and confirm the session reaches AAL2.
6. Sign out and sign in again; confirm the challenge page appears and the correct code opens only the employee's assigned workspace.
7. Confirm a customer, vendor and rider account cannot sign in through the employee-only portal.
8. Confirm their ordinary Google sign-in and existing onboarding journeys are unchanged.

## Gate C — Backup device and factor replacement

1. Sign in as the QA employee and complete TOTP verification.
2. Open /employee/mfa/manage.
3. Register a second authenticator on a separate phone or device.
4. Verify the second factor with its six-digit code.
5. Confirm the page reports two verified devices.
6. Remove one device and confirm the UI forces a fresh sign-in; sign in using the remaining device.
7. Confirm the final verified device cannot be removed through the self-service page.

Do not use the same handset as the only primary and backup device.

## Gate D — Two-person recovery

Use three designated QA identities: the target employee, a requester, and a different authorised reviewer.

1. The requester signs in as HR/Admin/COO at AAL2 and submits a recovery request for the target employee, with a reason.
2. Confirm the requester cannot approve their own request.
3. Confirm the target employee cannot approve their own recovery.
4. A second HR/Admin/COO account signs in at AAL2 and approves the request.
5. Confirm Supabase Auth removes the target employee's registered TOTP factors and invalidates their active sessions.
6. Sign in as the target employee with their password. Confirm MKH directs them to register and verify a new authenticator before entering a dashboard.
7. Confirm request, reviewer, approval time, factor count and completion state are recorded in the recovery table and employee audit log.
8. Test an interrupted recovery and retry it from the same request; do not create a second request for an employee while an open request exists.

The Auth Admin factor deletion API is marked experimental by Supabase. Verify its behaviour in Preview with a QA employee account before this recovery method is enabled for live use.

## Gate E — AAL2 and RLS matrix

Run the code-level regression suite from the repository root:

npm run test:employee-security

Then run the smoke script using a designated HR/Admin/COO account:

node scripts/security/employee-mfa-aal2-smoke.mjs

The script requires these environment variables to be set locally for the process only:

- NEXT_PUBLIC_SUPABASE_URL
- NEXT_PUBLIC_SUPABASE_ANON_KEY
- MKH_QA_EMPLOYEE_EMAIL
- MKH_QA_EMPLOYEE_PASSWORD
- MKH_QA_EMPLOYEE_TOTP

Optional, when testing assignment-bound map access:

- MKH_QA_IN_SCOPE_RIDER_ID
- MKH_QA_OUT_OF_SCOPE_RIDER_ID

The code prints pass/fail results and never prints the password or six-digit TOTP code. Do not commit environment variables or credentials.

For each staff role, verify:
- AAL1 cannot read employee register, role catalogue, department catalogue or staff GPS.
- AAL1 cannot execute staff-only SECURITY DEFINER RPCs.
- AAL2 HR/Admin/COO can access only the employee administration functions their role is authorised to use.
- AAL2 TRM sees rider locations only for the assigned territory's active zones and vendor-rider coverage.
- AAL2 ZM sees rider locations only for the assigned zone's active rider/vendor coverage.
- AAL2 VHA sees rider locations only for riders linked to the assigned vendor.
- The configured global operations roles receive only the GPS scope declared in the migration.
- A rider can still update their own GPS row and cannot read another rider's row.
- A customer/vendor account cannot use the employee MFA routes or the staff recovery API.

## Gate F — Existing MKH workflow regression

- HR employee list, employee provisioning wizard, drafts, role catalogue and department catalogue still work at AAL2.
- HR pending employee approvals and role-change review RPCs work at AAL2.
- Admin operational assignments continue to use the existing assignments API and preserve TRM/ZM/VHA role mapping.
- All 27 staff/service-role API routes enforce AAL2 directly or through their guarded shared staff-access helper before using privileged service-role operations.
- TRM, ZM and VHA dashboards continue to load their existing scoped operations.
- Rider GPS updates continue from the rider app.
- The employee gate does not change customer, vendor or rider public login, Google OAuth, onboarding, NIN sandbox or payout processing.

## Automated regression and preview evidence — 14 December 2026

The first automated run (`49310204079`) exposed a Node 24 test-harness issue: the test module imported the Next.js `next/server` response wrapper directly. This was corrected by moving the assurance decision into the framework-independent `evaluateStaffAal2` function in `lib/security/aal2.ts`; the Next.js server helper maps the decisions to HTTP responses.

The corrected run completed successfully:

- GitHub Actions run: https://github.com/mkhconcepts2026/mammykitchenhub-app/actions/runs/49310825390
- Preview commit tested: `4ae8dba740d96787d6b7e1d1ff53d8dbc7108100`
- Command: `npm run test:employee-security`
- Result: **13 tests passed, 0 failed**.
- Coverage includes TOTP helpers, employee provisioning validation, audited recovery transitions, current/next AAL2 evaluation, fail-closed assurance behaviour, HTTP mapping checks, and static coverage of all 27 identified staff/service-role API routes.

The matching Vercel Preview deployment for this commit is READY:
https://mammykitchenhub-ahixzwzii-mkh-team-s-projects.vercel.app

An unauthenticated request to `/api/admin/operational-assignments` returned HTTP 401 (`AUTH_REQUIRED`) with `Cache-Control: no-store, private`. The staff portal and MFA setup page returned HTTP 200 in the preview. These are unauthenticated boundary/page availability checks only; they do **not** prove successful staff sign-in, actual AAL1 denial or AAL2 access with a real employee session.

During `npm ci`, npm reported **19 dependency vulnerabilities** (1 low, 8 moderate, 8 high, 2 critical). Installation and the regression suite still completed, but dependency triage is a separate security work item. Do not run `npm audit fix --force` as part of F-01 without a reviewed dependency remediation plan.

### Designated HR QA account preflight - 14 December 2026

The designated HR QA account supplied for this phase is `jj.nkwo@mkh.com`. A read-only check of the active MKH-production database confirmed:

- Profile role: `HR`.
- Profile status: `active`.
- Matching Supabase Auth user exists and is not deleted.
- One verified TOTP authenticator factor is registered.

This confirms the account and verified-factor preconditions for the live smoke test. It does **not** test a password sign-in, a live TOTP challenge, the session's current AAL1/AAL2, or the HR account's end-to-end dashboard permissions. Those must still be tested by the account holder in the preview environment.

Never record or share the account password, current authenticator code, factor secret, QR provisioning URI or recovery codes in this runbook, PDF or chat.



## Release rule

Keep PR #24 targeting `main` in draft. Do not merge it or deploy to Production until Gates B–F, the code-level regression suite and the preview deployment have been reviewed and passed, and an explicit production rollout is approved. The database migration is already applied to MKH-production under version `20261213184609`; do not reapply it. No payout tests are authorised by this runbook.

## Live HR employee security smoke test - 14 December 2026

The designated HR account holder completed the preview sign-in and the local smoke test on 14 December 2026.

- Preview staff login: successful; the HR account holder completed the TOTP challenge in the browser.
- Local test workspace: `C:\\MKH\\mkh-security-qa-20261214`.
- Git branch: `mkh/staff-totp-aal2-20261211`; clean working tree after clone and dependency installation.
- Command: `node .\\scripts\\security\\employee-mfa-aal2-smoke.mjs`.
- Effective role observed by the script: `HR`.
- Result: **15 tests passed, 0 failed; process exit code 0**.

Detailed successful checks:

1. Password sign-in began at `aal1`.
2. The HR approval RPC was denied at AAL1.
3. The internal AAL2 assertion helper was not callable directly by the authenticated user.
4. Employee register, employee role catalogue, department catalogue and staff GPS returned no protected rows at AAL1.
5. Employee approval, audit and assignment tables denied direct reads.
6. A fresh TOTP challenge upgraded the session; both current and next assurance levels were `aal2`.
7. HR could read employee register, role catalogue and department catalogue at AAL2 (the smoke test returned five rows for each).
8. The HR approval RPC succeeded at AAL2.

No password, TOTP code, authenticator secret, QR provisioning URI or recovery code was recorded in the test output or this runbook.

This completes the live HR AAL1/AAL2 smoke-test checkpoint. It does **not** complete backup-factor/replacement testing, two-person recovery, TRM/ZM/VHA assignment-scoped rider-location tests, non-HR staff-role testing, customer/vendor/rider workflow regression, dependency remediation or independent security review. Keep PR #24 in draft and do not promote to `main` or Production until the remaining release gates are passed and explicitly approved.

## Authenticator-management navigation correction - 14 December 2026

The 14 December Preview retest identified a confusing signed-out navigation path: the generic employee login page linked directly to the protected `/employee/mfa/manage` page; when there was no authenticated session, that page immediately redirected back to the same generic login screen. The authentication guard was correct, but the visible journey did not clearly distinguish dashboard sign-in from authenticator management.

Preview-only correction, commit `7e7ae0a8190620aa72c6f2a729edcead0ac5d79d`:

- Added `/employee/mfa/manage-access`, a dedicated information/entry screen describing the separate device-management journey.
- The ordinary employee login now links to that dedicated entry screen rather than directly to the protected device manager.
- Choosing device management sends the user through a clearly labelled sign-in mode with `next=/employee/mfa/manage`; after password sign-in, the existing TOTP challenge, and AAL2 confirmation, the app returns to the device-management page.
- Ordinary employee dashboard sign-in remains a separate path and retains the existing role-to-dashboard routing.
- An unauthenticated direct visit to the protected manager now goes to the dedicated entry screen.
- No dashboard, employee role mapping, database schema, migration, payment logic, or Production branch was changed.

Build and regression evidence for the UI correction:

- Vercel Preview deployment ID: `dpl_HsSJTCLySQp1nhqNgTuK9KigtpxW`.
- Branch: `mkh/preview`; commit: `7e7ae0a8190620aa72c6f2a729edcead0ac5d79d`.
- Vercel state: **READY**; optimized Next.js build and TypeScript stage completed.
- GitHub Actions run #4: https://github.com/mkhconcepts2026/mammykitchenhub-app/actions/runs/49390178156 — **success**.
- The authorised user must still verify the rendered Preview path in the browser: ordinary dashboard sign-in, the dedicated manage-access entry, the management-specific sign-in copy, TOTP challenge and return to the device list. A deployment-ready build and automated regression do not replace this user-facing navigation check.

The user previously registered a separate backup TOTP device; the device-management screen displayed 2/2 verified devices. After the backup-factor removal attempt, the supplied screenshot showed the primary device still verified as 1/2 and its Remove button disabled. The related sign-in/management navigation was the issue addressed by this commit. Do not treat this screenshot alone as proof that the Auth API itself rejects direct removal of the final factor; verify that server-side behaviour separately before closing the final-factor safeguard.

## Device-management entry routing correction - 14 December 2026

A user retest showed that the prior Preview UI correction was not visible: the normal employee login and the device-management entry URL rendered the same login page. Inspection of the actual `mkh/preview` `proxy.ts` identified the cause. The proxy's unauthenticated branch treated every `/employee/mfa/*` path as a protected staff route and redirected `/employee/mfa/manage-access` to `/portal/login` before the new client page could render.

The Preview-only routing fix is in commit `4ec37c458d6e0782a01b10ea464a66577c9f6a20`:

- The unauthenticated branch now allows only `/employee/mfa/manage-access` to render as a public information/entry page.
- The actual `/employee/mfa/manage` device list remains protected by the existing active employee-role, verified TOTP-factor and AAL2 enforcement.
- A signed-in employee who opens the entry route still passes through the existing proxy checks; a session below AAL2 is routed to the authenticator challenge for the intended management destination.
- The ordinary `/portal/login` flow and role-to-dashboard routing are unchanged.
- No dashboard, data access policy, database migration, payment logic, `main` branch or Production deployment was changed.

Verification for this exact commit:

- Vercel Preview deployment `dpl_KWbHFrQyvjaLxWEiHVvQwF29TzLG` is **READY**.
- The build completed Next.js compilation, TypeScript checking and static generation of all 84 pages.
- GitHub Actions employee-security regression run #5: https://github.com/mkhconcepts2026/mammykitchenhub-app/actions/runs/49393654314 — **success**.
- User-facing browser retest remains necessary to confirm the introductory screen now renders and the separate sign-in path returns to device management. Build readiness and CI pass do not themselves constitute a browser visual confirmation.

## Gate D implementation update - Admin/COO request, HR approval - 14 December 2026

The recovery responsibility model is now explicitly separated per the MKH business instruction:

- **Requester:** an active Admin/COO account, initiating an emergency recovery request from the existing Admin dashboard.
- **Approver:** an active HR system-role account (the Head of HR / Office of HR), reviewing and approving or rejecting from the existing HR dashboard.
- **Target:** the active employee who has lost every registered authenticator.
- The requester cannot approve their own request. The target employee cannot approve their own recovery.

Preview implementation commit: `af9a4cd16a2cddcfa0e4f52b18a2cc97e48d92b3` on `mkh/preview`.

Implementation in this Preview commit:

- Added an Employee MFA Recovery Request entry in the existing Admin/COO dashboard sidebar.
- Added Authenticator Recovery Approvals to the existing HR dashboard Quick Actions.
- The shared recovery route renders a requester view to Admin/COO and an HR approval queue to HR.
- The API enforces `REQUESTER_ROLES = ADMIN, COO` for request creation.
- The API enforces `APPROVER_ROLES = HR` for approval and rejection. Client-side button visibility is not the security boundary.
- Admin/COO requesters can see only their own submitted requests and the employee selector. HR receives the recovery review queue and no target employee selector.
- No dashboard was recreated. The existing Admin and HR dashboards were extended with entry points only.
- No database migration or production deployment was performed.

Verification:

- Vercel Preview deployment `dpl_AYGFFkwUiekMXTE3HiPmURcjAjYt`: **READY**.
- GitHub Actions employee-security regression run #6: https://github.com/mkhconcepts2026/mammykitchenhub-app/actions/runs/49413672545 — **success**.
- The updated automated suite asserts API requester/approver role separation and both dashboard entry points.
- This build/CI result does not constitute a successful live recovery transaction; Gate D remains open pending the three-account interactive test.

### Designated QA identities - preflight only

Read-only checks on MKH-production (the controlled QA database) identified the following suitable test roles:

| Test role | QA identity | Preflight result |
| --- | --- | --- |
| Requester | `lizzy.briggs@mammykitchenhub.com` | Active profile role ADMIN; employee role Chief Operating Officer / COO; one verified TOTP factor |
| Approver | `jj.nkwo@mkh.com` | Active HR profile; one verified TOTP factor; this QA profile is not linked to an `employees` roster row |
| Target | `territory.test@mammykitchenhub.com` | Active Territory Test employee/profile; zero verified TOTP factors |

No password, OTP, factor secret or recovery code was accessed or recorded.

Before the destructive approval test, the target QA identity must privately sign in and enrol a disposable TOTP factor so the test can demonstrate deletion of exactly that QA factor, session invalidation, and forced re-enrolment. Do not use an ordinary working employee with an existing authenticator as the target. Do not submit the recovery request or approve it until the temporary test factor is verified.

### Gate D live test order

1. The Territory Test account holder privately signs into the Preview employee portal and registers a temporary TOTP factor. Confirm exactly one verified TOTP factor exists for the target.
2. The Admin/COO requester signs into the existing Admin dashboard at AAL2 and submits a request with a clear QA reason.
3. Verify the requester sees only their own submission and cannot approve it (the API must reject a direct approval attempt by Admin/COO).
4. The HR QA approver signs into the existing HR dashboard at AAL2 and sees the request in the Office of HR queue, with no request-submission form.
5. First exercise **Reject** and confirm the target's temporary TOTP factor remains. Then submit a fresh request for the same target.
6. HR approves the second request. Confirm one temporary TOTP factor was deleted and the target's active session is invalidated.
7. Sign in as the target and confirm a new authenticator enrolment is required before its Territory dashboard can open.
8. Verify request, requester, HR approver, reason, timestamps, factor count and audit events.

Until the above is completed, label Gate D **implemented in Preview / live QA pending**. No actual recovery request has yet been created and **no employee TOTP factors have been deleted**.

The database currently stores the HR approver authority as the existing `HR` system role; it does not define a separate `HEAD_OF_HR` role or title. The Preview API therefore restricts approval to the HR system role (the Office of HR) rather than inventing a new role. A future named Head-of-HR-only policy would require a separately approved role/assignment rule.

