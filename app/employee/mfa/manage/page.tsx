"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const supabase = createClient();
const REQUIRED_FACTORS = 2;
const MAX_FACTORS = 10;
const STAFF_ROLES = new Set([
  "ADMIN", "COO", "EXECUTIVE", "OPERATIONS", "DIVISION", "HR",
  "FINANCE", "TERRITORY", "ZONAL_MANAGER", "VENDOR_HUB_AGENT",
  "SUPPORT", "GROWTH", "RELATIONSHIP_MANAGER",
]);

const ROLE_HOME: Record<string, string> = {
  ADMIN: "/admin-dashboard", COO: "/admin-dashboard", EXECUTIVE: "/admin-dashboard",
  OPERATIONS: "/admin-dashboard", DIVISION: "/admin-dashboard", HR: "/hr",
  FINANCE: "/finance", TERRITORY: "/territory-relationship-manager",
  ZONAL_MANAGER: "/zonal-manager-dashboard", SUPPORT: "/support",
  GROWTH: "/marketing-growth", RELATIONSHIP_MANAGER: "/manager",
};

function safeEmployeeDestination(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
  const allowed = [
    "/admin-dashboard", "/admin", "/hr", "/finance", "/support",
    "/marketing-growth", "/territory-relationship-manager",
    "/manager", "/zonal-manager-dashboard",
  ];
  return allowed.some((prefix) => value === prefix || value.startsWith(`${prefix}/`))
    ? value
    : null;
}

type Factor = { id: string; status: string; friendly_name?: string | null };

export default function EmployeeMfaManagePage() {
  const router = useRouter();
  const [factors, setFactors] = useState<Factor[]>([]);
  const [destination, setDestination] = useState("/portal/access-denied");
  const [factorId, setFactorId] = useState("");
  const [qrCode, setQrCode] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const params = new URLSearchParams(window.location.search);
        const safeNext = safeEmployeeDestination(params.get("next"));

        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError || !user) {
          router.replace("/portal/login");
          return;
        }

        const { data: roleValue, error: roleError } =
          await supabase.rpc("current_effective_app_role");
        const role = String(roleValue ?? "").trim().toUpperCase();
        if (roleError || !STAFF_ROLES.has(role)) {
          router.replace("/portal/access-denied");
          return;
        }

        const target = safeNext ?? ROLE_HOME[role] ?? "/portal/access-denied";
        if (active) setDestination(target);

        const [{ data: assurance, error: assuranceError }, { data: listed, error: factorsError }] =
          await Promise.all([
            supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
            supabase.auth.mfa.listFactors(),
          ]);

        if (assuranceError || factorsError || !assurance || !listed) {
          throw new Error("Authenticator status could not be checked. Please sign in again.");
        }
        if (assurance.currentLevel !== "aal2" || assurance.nextLevel !== "aal2") {
          router.replace(`/employee/mfa/challenge?next=${encodeURIComponent(target)}`);
          return;
        }

        const verified = (listed.totp ?? []).filter((factor) => factor.status === "verified") as Factor[];
        if (active) setFactors(verified);

        if (verified.length >= REQUIRED_FACTORS) {
          router.replace(target);
        } else if (verified.length === 0) {
          router.replace(`/employee/mfa/setup?next=${encodeURIComponent(target)}`);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load authenticators.");
      } finally {
        if (active) setBusy(false);
      }
    }

    void load();
    return () => { active = false; };
  }, [router]);

  async function beginEnrollment() {
    setEnrolling(true);
    setError("");
    setNotice("");

    try {
      const { data: listed, error: listError } = await supabase.auth.mfa.listFactors();
      if (listError || !listed) throw new Error("Could not load your current authenticators.");

      const verifiedCount = (listed.totp ?? []).filter((factor) => factor.status === "verified").length;
      if (verifiedCount >= REQUIRED_FACTORS) {
        setFactors((listed.totp ?? []).filter((factor) => factor.status === "verified") as Factor[]);
        setNotice("Your two required authenticators are already registered.");
        return;
      }
      if ((listed.totp ?? []).filter((factor) => factor.status === "verified").length >= MAX_FACTORS) {
        throw new Error("The maximum number of authenticators has been reached.");
      }

      // Clear only unfinished, unverified factors from interrupted setup attempts.
      for (const pending of (listed.totp ?? []).filter((factor) => factor.status !== "verified")) {
        const { error: removeError } = await supabase.auth.mfa.unenroll({ factorId: pending.id });
        if (removeError) throw new Error("An unfinished setup could not be cleared. Contact MKH Support.");
      }

      const { data: enrollment, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "MKH Employee Backup Authenticator",
      });
      if (enrollError || !enrollment?.id || !enrollment.totp?.qr_code || !enrollment.totp?.secret) {
        throw new Error("A second authenticator could not be created. Please try again.");
      }

      setFactorId(enrollment.id);
      setQrCode(enrollment.totp.qr_code);
      setSecret(enrollment.totp.secret);
      setCode("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start authenticator setup.");
    } finally {
      setEnrolling(false);
    }
  }

  async function verifySecondFactor() {
    const normalizedCode = code.trim().replace(/\s/g, "");
    if (!factorId || !/^\d{6}$/.test(normalizedCode)) {
      setError("Enter the six-digit code from the second authenticator.");
      return;
    }

    setVerifying(true);
    setError("");

    try {
      const { data: challenge, error: challengeError } =
        await supabase.auth.mfa.challenge({ factorId });
      if (challengeError || !challenge?.id) throw new Error("Could not create an authenticator challenge.");

      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code: normalizedCode,
      });
      if (verifyError) throw new Error("That code was not accepted. Check the authenticator clock and try again.");

      const { data: listed, error: listError } = await supabase.auth.mfa.listFactors();
      if (listError || !listed) throw new Error("The new authenticator was verified, but the factor list could not be refreshed.");

      const verified = (listed.totp ?? []).filter((factor) => factor.status === "verified") as Factor[];
      setFactors(verified);
      setQrCode("");
      setSecret("");
      setFactorId("");
      setCode("");

      if (verified.length >= REQUIRED_FACTORS) {
        setNotice("Two authenticators are now verified. Your employee dashboard is ready.");
        router.replace(destination);
        router.refresh();
      } else {
        setNotice("The first authenticator is verified. Register one more authenticator on a separate device.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The second authenticator could not be verified.");
    } finally {
      setVerifying(false);
    }
  }

  const qrImage = qrCode ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrCode)}` : "";

  return (
    <main className="min-h-screen bg-slate-950 px-5 py-12 text-slate-100">
      <div className="mx-auto max-w-xl rounded-3xl border border-slate-800 bg-slate-900 p-7 shadow-2xl sm:p-10">
        <div className="mb-7 inline-flex rounded-full border border-orange-400/30 bg-orange-400/10 px-3 py-1 text-xs font-semibold text-orange-200">
          MKH Employee Security
        </div>
        <h1 className="text-3xl font-bold">Register a backup authenticator</h1>
        <p className="mt-3 text-sm leading-6 text-slate-300">
          MKH requires two separately stored authenticator factors for employee access.
          Register this second factor on a different device and keep it somewhere safe.
          Both devices generate offline six-digit codes.
        </p>

        <div className="mt-7 rounded-2xl border border-slate-700 p-4">
          <p className="text-sm font-semibold">Verified authenticators: {factors.length} of {REQUIRED_FACTORS} required</p>
          {factors.map((factor) => (
            <p key={factor.id} className="mt-2 text-xs text-slate-300">
              <span className="font-semibold">{factor.friendly_name || "Authenticator"}</span> — verified
            </p>
          ))}
        </div>

        {!qrImage ? (
          <button
            type="button"
            onClick={beginEnrollment}
            disabled={busy || enrolling || factors.length >= REQUIRED_FACTORS}
            className="mt-6 w-full rounded-xl bg-orange-500 px-5 py-4 font-bold text-white transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {enrolling ? "Preparing second authenticator…" : "Add second authenticator"}
          </button>
        ) : (
          <>
            <div className="mt-7 flex flex-col items-center rounded-2xl bg-white p-5 text-slate-900">
              <img src={qrImage} alt="QR code for MKH second authenticator setup" className="h-56 w-56" />
              <p className="mt-3 text-xs text-slate-600">Scan with your backup device's authenticator app.</p>
            </div>

            <div className="mt-5 rounded-2xl border border-slate-700 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Manual setup key</p>
              <p className="mt-2 break-all font-mono text-sm select-all">{secret}</p>
              <p className="mt-2 text-xs text-slate-400">Keep this key private and do not store it in email or chat.</p>
            </div>

            <label htmlFor="backup-mfa-code" className="mt-6 block text-sm font-semibold">Code from the second device</label>
            <input
              id="backup-mfa-code"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-4 text-center font-mono text-2xl tracking-[0.4em] text-white outline-none focus:border-orange-400"
            />

            <button
              type="button"
              onClick={verifySecondFactor}
              disabled={verifying || code.length !== 6}
              className="mt-5 w-full rounded-xl bg-orange-500 px-5 py-4 font-bold text-white transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {verifying ? "Verifying backup device…" : "Verify backup authenticator"}
            </button>
          </>
        )}

        {notice ? <p role="status" className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">{notice}</p> : null}
        {error ? <p role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p> : null}

        <p className="mt-5 text-xs leading-5 text-slate-400">
          MKH does not allow self-service removal of registered factors. If both devices are lost,
          request a recovery reset through MKH Support. The reset must be identity-verified,
          approved by two authorised administrators, and recorded before re-enrolment.
        </p>
      </div>
    </main>
  );
}
