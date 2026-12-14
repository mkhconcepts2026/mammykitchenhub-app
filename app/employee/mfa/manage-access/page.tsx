"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { isAal2Assurance } from "@/lib/security/aal2";

const supabase = createClient();

const STAFF_ROLES = new Set([
  "ADMIN", "COO", "EXECUTIVE", "OPERATIONS", "DIVISION", "HR",
  "FINANCE", "TERRITORY", "ZONAL_MANAGER", "VENDOR_HUB_AGENT",
  "SUPPORT", "GROWTH", "RELATIONSHIP_MANAGER",
  "ZM", "ZONE_MANAGER", "ZONEMANAGER", "ZONALMANAGER",
  "VHA", "VENDORHUBAGENT",
]);

const MANAGE_DESTINATION = "/employee/mfa/manage";

export default function EmployeeMfaManageAccessPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function continueExistingSession() {
      try {
        const { data: { user }, error: userError } = await supabase.auth.getUser();

        if (userError) {
          throw new Error("MKH could not confirm your current sign-in. Please return to the employee login.");
        }

        // A signed-out employee sees this dedicated explainer page. It is
        // intentionally separate from the normal dashboard login screen.
        if (!user) {
          if (active) setReady(true);
          return;
        }

        const { data: effectiveRole, error: roleError } =
          await supabase.rpc("current_effective_app_role");
        const role = String(effectiveRole ?? "").trim().toUpperCase();

        if (roleError || !STAFF_ROLES.has(role)) {
          router.replace("/portal/access-denied");
          return;
        }

        const [
          { data: assurance, error: assuranceError },
          { data: factorData, error: factorError },
        ] = await Promise.all([
          supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
          supabase.auth.mfa.listFactors(),
        ]);

        if (assuranceError || factorError || !assurance || !factorData) {
          throw new Error("MKH could not verify your authenticator status. Please sign in again.");
        }

        const hasVerifiedFactor = (factorData.totp ?? []).some(
          (factor) => factor.status === "verified",
        );
        const next = encodeURIComponent(MANAGE_DESTINATION);

        if (!hasVerifiedFactor) {
          router.replace(`/employee/mfa/setup?next=${next}`);
          return;
        }

        if (!isAal2Assurance(assurance)) {
          router.replace(`/employee/mfa/challenge?next=${next}`);
          return;
        }

        router.replace(MANAGE_DESTINATION);
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Authenticator management could not be opened.");
          setReady(true);
        }
      }
    }

    void continueExistingSession();
    return () => { active = false; };
  }, [router]);

  return (
    <main className="min-h-screen bg-slate-950 px-5 py-12 text-slate-100">
      <div className="mx-auto w-full max-w-2xl rounded-3xl border border-orange-400/30 bg-slate-900 p-7 shadow-2xl sm:p-10">
        <div className="mb-7 inline-flex rounded-full border border-orange-400/30 bg-orange-400/10 px-3 py-1 text-xs font-semibold text-orange-200">
          MKH EMPLOYEE SECURITY
        </div>

        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-orange-400/30 bg-orange-400/10 text-orange-200">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <rect x="4" y="10" width="16" height="11" rx="2" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" strokeLinecap="round" />
            </svg>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-200">Separate from dashboard sign-in</p>
            <h1 className="mt-1 text-3xl font-bold">Manage authenticator devices</h1>
          </div>
        </div>

        <p className="mt-6 text-sm leading-7 text-slate-300">
          This area is for adding a backup authenticator, replacing a device, or reviewing
          the authenticators registered to your MKH employee account. It does not open your
          HR, Admin, TRM, ZM or VHA dashboard.
        </p>

        <section className="mt-7 rounded-2xl border border-slate-700 bg-slate-950 p-5">
          <h2 className="font-bold text-white">Your secure device-management journey</h2>
          <ol className="mt-4 space-y-4 text-sm text-slate-300">
            <li className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-400/15 font-bold text-orange-200">1</span>
              <span>Sign in with your existing MKH employee email and password.</span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-400/15 font-bold text-orange-200">2</span>
              <span>Confirm your identity using a currently registered six-digit authenticator code.</span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-400/15 font-bold text-orange-200">3</span>
              <span>Open the separate device page to add, verify or remove an authenticator.</span>
            </li>
          </ol>
        </section>

        <div className="mt-6 rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm leading-6 text-amber-100">
          <strong>Keep your current authenticator working.</strong> MKH requires at least one
          verified device. Do not remove your last working authenticator.
        </div>

        {error ? (
          <p role="alert" className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>
        ) : null}

        {!ready && !error ? (
          <p className="mt-5 text-sm text-slate-400">Checking your existing employee session…</p>
        ) : null}

        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          <Link
            href="/portal/login?next=%2Femployee%2Fmfa%2Fmanage"
            className="rounded-xl bg-orange-500 px-5 py-4 text-center font-bold text-white transition hover:bg-orange-400"
          >
            Continue to secure sign-in
          </Link>
          <Link
            href="/portal/login"
            className="rounded-xl border border-slate-600 px-5 py-4 text-center font-semibold text-slate-200 transition hover:border-orange-400"
          >
            Sign in to my dashboard instead
          </Link>
        </div>

        <p className="mt-6 text-center text-xs leading-5 text-slate-500">
          MKH will never ask you to send your password, authenticator code, QR setup image or manual setup key to Support.
        </p>
      </div>
    </main>
  );
}
