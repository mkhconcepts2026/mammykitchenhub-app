# MKH P0 Database Correction Matrix

**Status:** Read-only findings and proposed controls; no SQL in this document has been executed.  
**Environment reviewed:** `MKH-PRODUCTION` (`ujjxnexhuuekrbrnnwcg`).  
**Rule:** Do not apply any database correction until the existing BACKUP has a verified recovery point and the exact change set has been reviewed.

## 1. Employee MFA / assurance enforcement

The application-side gate is now in this review branch. It requires an active effective employee role, a verified Supabase TOTP factor, and session assurance `aal2` before the covered employee dashboard pages and employee API prefixes proceed.

This alone does not protect direct PostgREST/Data API access. The database policies must independently require `auth.jwt()->>'aal' = 'aal2'` for staff access, alongside the correct employee role and operational assignment scope. Do not add an AAL2 restriction to customer, vendor, or rider workflows that are not employee-only.

No existing employee MFA factors were present in the inspected Auth inventory: 11 active staff-role profiles were counted and zero had a verified TOTP factor.

## 2. Confirmed direct writers and compatibility requirements

| Area | Active code path observed | Safe correction requirement |
|---|---|---|
| Profile creation | `app/auth/callback/route.ts` inserts customer, vendor-applicant and rider-applicant profiles through the signed-in user client. | Keep self-service INSERT for only those exact safe roles, active status, null vendor assignment and null employee/territory assignment. Employee provisioning and server onboarding must continue through trusted server/service-role paths. |
| Vendor creation | `app/api/admin/vendor-applications/approve/route.ts` uses `adminClient`; the public INSERT policy is not needed by the reviewed approval path. | Remove anon/authenticated direct INSERT while retaining intended public vendor SELECT. Preserve the vendor application and approval routes and wallet provisioning trigger. |
| Customer orders/items | Customer wallet and COD checkout routes use service-role RPCs that validate the quote and create the order atomically. No active browser `orders.insert` or `order_items.insert` writer was found in the reviewed checkout routes. | Remove direct anon/authenticated INSERT and the corresponding customer insert policies only after checking every active route and the current QA test flow. Preserve the service-role checkout RPCs. |
| Rider location | `app/rider-dashboard/page.tsx` upserts the signed-in rider's own row in `rider_locations`. | Preserve rider self insert/update/select. Remove the unrestricted all-rider manager SELECT policy and add AAL2, role- and assignment-scoped operations reads. |
| Order timeline | `app/rider-dashboard/page.tsx` currently inserts `picked_up` and `delivered` events after protected status RPCs. The COD completion function already inserts a COD cash collection event. The dispatch model emits its offer event from a private trigger function. | Do not revoke event INSERT before replacing the two rider browser inserts with a trusted database trigger/function tied to actual order status transitions. Then remove broad authenticated event INSERT. Preserve customer/vendor/rider own-event reads and add scoped AAL2 employee reads. |
| Vendor event reads | Current policy compares `orders.vendor_id` directly to `auth.uid()`, although vendor IDs are not the same as profile/auth user IDs. | Correct vendor event SELECT by joining the caller's profile via `profiles.vendor_id`; preserve the customer ownership policy and add rider ownership. |
| HR departments | `app/hr/departments/page.tsx` directly selects, inserts, updates and deactivates `departments`. The employee provisioning wizard reads departments. | Keep reads for authorised HR provisioning. Limit direct writes to active HR with AAL2 or move them behind an HR-authorised server route. Remove public/anon writes. |
| HR role catalogue | `app/hr/roles/page.tsx` directly inserts/updates/deletes/deactivates `employee_roles` and can change `system_role`. HR provisioning reads the catalogue. | Do not blanket-revoke until the UI writer is moved or precisely restricted. Separate job-title catalogue maintenance from effective dashboard-access mappings. A role-definition change that can alter active `employee_access_assignments` must not be available as an unrestricted HR edit. Preserve the existing Admin/COO request and HR implementation workflow. |
| Employee register | HR employee list and provisioning wizard read `employees`; create/delete routes use `adminClient`. | Remove authenticated direct INSERT/UPDATE/DELETE. Permit AAL2 SELECT only to the roles/screens that need it (HR and authorised Admin/COO), without opening employee PII to customers, vendors, riders or unrelated staff. |
| Employee drafts | `app/admin-dashboard/EmployeeProvisioningWizard.tsx` directly reads, inserts, updates and deletes `employee_drafts`; records carry `created_by`. | Preserve draft workflow but require an active HR employee with AAL2 and bind every row to `created_by = auth.uid()` for SELECT/INSERT/UPDATE/DELETE. Do not leave global authenticated access. |
| Employee approvals | Employee create route writes through `adminClient`; HR review pages use protected SECURITY DEFINER list/decision functions. | Prefer service-role writes and the existing protected functions. Remove broad direct authenticated/anon INSERT/UPDATE/DELETE and direct table SELECT unless a verified screen needs it. |
| Employee audit logs | No current active client writer was found in the reviewed source search. | Treat as audit-only. Restrict write to trusted server/trigger paths and reads to authorised HR/Admin with AAL2. Confirm all writers before revoking. |
| Business rules/history | Admin business-rule workspace and `lib/services/businessRules.ts` consume the tables; full write-path mapping is not complete. | Keep current approval/history semantics. Do not blanket revoke until all business-rule components and service writes are mapped. Enforce Admin/COO AAL2 for sensitive reads/writes and prevent caller-authored audit-history fabrication. |
| Exceptions | TRM dashboard reads exception counts; policy currently allows every authenticated user to read and insert. | Remove public insert; scope reads to Admin/COO and the assigned TRM/ZM operational area. Determine the trusted exception creation source before revoking writes. |

## 3. Additional admin and legacy order writers

- `app/admin-dashboard/page.tsx` creates `territories` and `zones` directly with the signed-in Supabase client. Preserve those writes for effective Admin/COO accounts at AAL2. The existing `territories_admin_*` and `zones_admin_*` policies currently rely on `profiles.role`, so migrate them to the effective-role check and keep the employee's assignment history intact.
- The Admin dashboard's remaining direct uses of `orders`, `profiles`, `vendors`, `vendor_applications` and `zone_vendors` are reads in the inspected path. Preserve the required Admin/COO AAL2 visibility.
- The older `app/manager/page.tsx` has a direct `orders.update({ rider_id, status: 'assigned' })` writer. It is not the retired Manager V3 page, and the employee portal still maps `RELATIONSHIP_MANAGER` to `/manager`. Current `orders` policies inspected showed Admin-only direct UPDATE, so the older Manager writer appears inconsistent with current database policy. Do not add a broad update policy just to make this old path work. Confirm whether this dashboard is still intended before migrating it to the scoped dispatch/RPC workflow or removing it from employee routing.

## 4. Additional rider and order scope findings

The current policies also expose dispatch/order data beyond the intended assignment model:

- `orders` policy `Riders can view delivery queue` currently allows any authenticated rider to select every `ready_for_pickup` order, or an order assigned to them.
- `order_items` policy `Riders can view order items` similarly allows the ready-for-pickup order items for all riders.
- The current rider page explicitly relies on `mkh_rider_get_my_dispatch_state()` and states that the former global unassigned-order queue was removed. Tighten these policies to the rider's own assigned orders and preserve dispatch offers through the protected RPC.
- TRM dashboard pages read `orders`, `profiles`, `vendors`, `exceptions` and `order_events` directly from the browser. Those reads need AAL2 and territory/zone scoped RLS, not merely a page-level gate.
- The live order inventory inspected contained 123 orders, with only 17 currently carrying both `territory_id` and `zone_id`; 109 had a rider assigned. A naive TRM RLS predicate based only on these two snapshot columns would hide many legacy/QA orders. Before tightening TRM visibility, derive and test a safe legacy fallback through the vendor-to-zone assignment history, or explicitly resolve those order snapshots. Do not broaden visibility to compensate.
- Current active assignment inventory returned 4 TRM territory assignments, 1 ZM-zone assignment, 1 VHA-vendor assignment, 2 rider home-zone assignments and 6 active vendor-zone assignments. The Maryland operational records must remain unchanged.

## 5. Assignment-aware RLS design

RLS for employee direct Data API access must enforce AAL2 and the correct employee role/scope. The application currently requires two verified TOTP factors as a recovery safeguard; AAL2 itself proves one factor was used for the current session. Do not assume that AAL2 by itself proves that two separate factors are enrolled. Before claiming the two-factor enrollment rule is protected against direct PostgREST calls, add and test a narrowly scoped database helper or another trusted enrollment-state check. Do not expose `auth.mfa_factors` directly to browser roles.

RLS for operations data must use the operational assignment tables, not profile role alone:

- **TRM:** `mkh_trm_territory_assignments` joined to `employees.profile_id = auth.uid()`, status active and `deactivated_at IS NULL`.
- **Zonal Manager:** `zonal_manager_zones` joined to `employees.profile_id = auth.uid()`, status active and `unassigned_at IS NULL`.
- **VHA:** `vendor_hub_agent_assignments` joined to `employees.profile_id = auth.uid()`, status active and `deactivated_at IS NULL`, scoped to assigned vendor IDs.
- **Rider:** self rows through `rider_id = auth.uid()`; operational location reads through active home-zone assignment and the assigned TRM/ZM scope.
- **Admin/COO:** wider operational access only where the actual dashboard/API requires it, with AAL2.

For order events and exceptions, join through `orders` and use `territory_id`/`zone_id` snapshots when present. Any fallback for legacy orders must be tested for historical vendor reassignments and must not leak another territory's orders.

## 6. Supabase Free-plan deferred Security Advisor items

Per MKH direction, keep the following as a separate paid-plan-stage remediation list:

- `public.spatial_ref_sys` RLS/PostGIS dependencies.
- `vendor_public_reviews` and `vendor_review_summary` SECURITY DEFINER views.
- `generate_order_number()` mutable search path.
- Broader callable SECURITY DEFINER/PostGIS function advisor findings.

Do not mix those changes into the immediate P0 policy set. TOTP Authenticator MFA is separate: Supabase documents TOTP MFA as free and available on the Free plan.

## 7. Not yet verified / not to be claimed complete

- No direct API/PostgREST RLS tests have run.
- No active customer/vendor/rider/employee journeys have been run against the branch.
- No MFA factor has been enrolled on a real employee account.
- No database migration has been prepared as a final, apply-ready migration or executed.
- Existing BACKUP is still not a verified recovery copy.
- The Zonal Manager portal currently routes to `/zonal-manager-dashboard`, but that page route was not found in the current `main` tree. VHA also lacks an obvious dedicated dashboard route. Resolve these route definitions before claiming every backend role has a complete login journey.
- The latest app Preview build can validate compilation/TypeScript only; it does not prove the MFA/RLS runtime behaviour.

## 8. Verification gates before applying a database change

1. Reconcile all active employee profiles and roles, including the HR profile without a linked employee record.
2. Verify and document the recovery copy of the existing BACKUP.
3. Complete the HR role catalogue, department, draft, rider-event and business-rule writer mapping.
4. Prepare small, transactional SQL migrations with pre-change and rollback definitions.
5. Test database policies for anon, authenticated non-staff, staff AAL1, staff AAL2, customer, vendor, rider, TRM, ZM, VHA, Admin/COO and service role.
6. Verify customer Google/signup, vendor application/approval, rider signup/location/dispatch/pickup/delivery, HR provisioning/approval, Admin, Finance, Support, Marketing, and TRM.
7. Only then request approval to apply the SQL corrections to MKH-PRODUCTION.
