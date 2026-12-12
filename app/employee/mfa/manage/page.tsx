"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { toTotpQrImageSrc } from "@/lib/security/totpQr";

const supabase = createClient();

const STAFF_ROLES = new Set([
  "ADMIN", "COO", "EXECUTIVE", "OPERATIONS", "DIVISION", "HR",
  "FINANCE", "TERRITORY", "ZONAL_MANAGER", "VENDOR_HUB_AGENT",
  "SUPPORT", "GROWTH", "RELATIONSHIP_MANAGER",
  "ZM", "ZONE_MANAGER", "ZONEMANAGER", "ZONALMANAGER",
  "VHA", "VENDORHUBAGENT",
]);

const RECOVERY_ROLES = new Set(["ADMIN", "COO", "HR"]);

type TotpFactor = {
  id: string;
  status: string;
  friendly_name?: string | null;
};

export default function EmployeeMfaManagePage() {
  const router = useRouter();
  const [role, setRole] = useState("");
  const [factors, setFactors] = useState<TotpFactor[]>([]);
  const [factorId, setFactorId] = useState("");
  const [qrCode, setQrCode] = useState("");
  const [qrImageError, setQrImageError] = useState(false);
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [removingId, setRemovingId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const verifiedFactors = useMemo(
    () => factors.filter((factor) => factor.status === "verified"),
    [factors],
  );

  const qrImage = toTotpQrImageSrc(qrCode);

  async function loadFactors() {
    const [
      { data: factorData, error: factorError },
      { data: assurance, error: assuranceError },
    ] = await Promise.all([
      supabase.auth.mfa.listFactors(),
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    ]);

    if (factorError || assuranceError || !factorData || !assurance) {
      throw new Error("MKH could not verify your authenticator status. Please sign in again.");
    }

    if (assurance.currentLevel !== "aal2" || assurance.nextLevel !== "aal2") {
      router.replace("/employee/mfa/challenge?next=/employee/mfa/manage");
      return null;
    }

    const verified = (factorData.totp ?? []).filter(
      (factor) => factor.status === "verified",
    ) as TotpFactor[];

    if (verified.length === 0) {
      router.replace("/employee/mfa/setup?next=/employee/mfa/manage");
      return null;
    }

    setFactors((factorData.totp ?? []) as TotpFactor[]);
    return verified;
  }

  useEffect(() => {
    let active = true;

    async function prepare() {
      try {
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError || !user) {
          router.replace("/portal/login?next=%2Femployee%2Fmfa%2Fmanage");
          return;
        }

        const { data: effectiveRole, error: roleError } =
          await supabase.rpc("current_effective_app_role");
        const nextRole = String(effectiveRole ?? "").trim().toUpperCase();

        if (roleError || !STAFF_ROLES.has(nextRole)) {
          router.replace("/portal/access-denied");
          return;
        }

        if (active) setRole(nextRole);
        await loadFactors();
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Authenticator details could not be loaded.");
        }
      } finally {
        if (active) setBusy(false);
      }
    }

    void prepare();
    return () => { active = false; };
  }, [router]);

  async function beginBackupEnrollment() {
    if (verifiedFactors.length >= 2) {
      setError("Two verified authenticator devices are already registered. Remove one before adding another.");
      return;
    }

    setEnrolling(true);
    setError("");
    setNotice("");
    setCode("");

    try {
      const pendingFactors = factors.filter((factor) => factor.status !== "verified");
      for (const pending of pendingFactors) {
        const { error: removeError } = await supabase.auth.mfa.unenroll({ factorId: pending.id });
        if (removeError) {
          throw new Error("An unfinished authenticator setup could not be cleared. Please contact MKH Support.");
        }
      }

      const { data, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "MKH Backup Authenticator",
      });

      if (enrollError || !data?.id || !data.totp?.qr_code || !data.totp.secret) {
        throw new Error("MKH could not start backup authenticator setup. Please try again.");
      }

      setFactorId(data.id);
      setQrImageError(false);
      setQrCode(data.totp.qr_code);
      setSecret(data.totp.secret);
      setFactors((current) => [
        ...current.filter((factor) => factor.status === "verified"),
        { id: data.id, status: "unverified", friendly_name: "MKH Backup Authenticator" },
      ]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Backup authenticator setup failed.");
    } finally {
      setEnrolling(false);
    }
  }

  async function verifyBackupEnrollment() {
    const normalizedCode = code.trim().replace(/\s/g, "");
    if (!factorId || !/^\d{6}$/.test(normalizedCode)) {
      setError("Enter the current six-digit code from your new backup authenticator.");
      return;
    }

    setVerifying(true);
    setError("");
    setNotice("");

    try {
      const { data: challenge, error: challengeError } =
        await supabase.auth.mfa.challenge({ factorId });
      if (challengeError || !challenge?.id) {
        throw new Error("A verification challenge could not be created. Please try again.");
      }

      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code: normalizedCode,
      });
      if (verifyError) {
        throw new Error("That code was not accepted. Check your phone's clock and try the latest code.");
      }

      const { data: assurance, error: assuranceError } =
        await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError || assurance?.currentLevel !== "aal2" || assurance?.nextLevel !== "aal2") {
        throw new Error("The backup factor was enrolled, but the session has not reached the required security level.");
      }

      setQrCode("");
      setSecret("");
      setFactorId("");
      setCode("");
      await loadFactors();
      setNotice("Your backup authenticator is now verified. Keep it on a separate device from your primary authenticator.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Backup authenticator verification failed.");
    } finally {
      setVerifying(false);
    }
  }

  async function removeFactor(factor: TotpFactor) {
    if (verifiedFactors.length <= 1) {
      setError("MKH requires at least one verified authenticator. Add and verify another device before removing this one.");
      return;
    }

    const approved = window.confirm(
      'Remove "' + (factor.friendly_name || "this authenticator") + '" from your MKH account? You must still have another verified authenticator. You will be signed out after removal.'
    );
    if (!approved) return;

    setRemovingId(factor.id);
    setError("");
    setNotice("");

    try {
      const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
      if (unenrollError) throw new Error("MKH could not remove that authenticator. Your account was not changed.");

      // Start a clean sign-in so the remaining factor is explicitly verified
      // on the next session before any employee dashboard can be accessed.
      await supabase.auth.signOut();
      router.replace("/portal/login");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Authenticator removal failed.");
    } finally {
      setRemovingId("");
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 px-5 py-12 text-slate-100">
      <div className="mx-auto max-w-3xl rounded-3xl border border-slate-800 bg-slate-900 p-7 shadow-2xl sm:p-10">
        <div className="mb-7 inline-flex rounded-full border border-orange-400/30 bg-orange-400/10 px-3 py-1 text-xs font-semibold text-orange-200">
          MKH EMPLOYEE SECURITY
        </div>
        <h1 className="text-3xl font-bold">Authenticator devices</h1>
        <p className="mt-3 text-sm leading-6 text-slate-300">
          Register a second authenticator on a separate device so you have a backup.
          Google Authenticator and Microsoft Authenticator both support MKH's standard
          TOTP QR code. No SMS or paid authenticator service is required.
        </p>

        {busy ? (
          <div className="mt-8 rounded-2xl border border-slate-700 p-6 text-sm text-slate-300">
            Checking your registered authenticator devices…
          </div>
        ) : (
          <>
            <section className="mt-8 rounded-2xl border border-slate-700 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold">Verified devices ({verifiedFactors.length}/2)</h2>
                  <p className="mt-1 text-xs text-slate-400">At least one verified device is always required.</p>
                </div>
                <button
                  type="button"
                  onClick={() => void beginBackupEnrollment()}
                  disabled={enrolling || verifying || verifiedFactors.length >= 2}
                  className="rounded-xl bg-orange-500 px-4 py-3 text-sm font-bold text-white transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {enrolling ? "Preparing…" : "Add backup device"}
                </button>
              </div>

              <div className="mt-5 space-y-3">
                {verifiedFactors.map((factor, index) => (
                  <div key={factor.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-950 p-4">
                    <div>
                      <p className="font-semibold">{factor.friendly_name || ("Authenticator " + (index + 1))}</p>
                      <p className="mt-1 text-xs text-emerald-300">Verified and ready to use</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void removeFactor(factor)}
                      disabled={verifiedFactors.length <= 1 || Boolean(removingId)}
                      className="rounded-lg border border-slate-600 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-red-400 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {removingId === factor.id ? "Removing…" : "Remove device"}
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {qrImage ? (
              <section className="mt-6 rounded-2xl border border-orange-400/30 bg-slate-950 p-5">
                <h2 className="font-bold">Register your backup device</h2>
                <p className="mt-2 text-sm leading-6 text-slate-300">
                  Scan this QR code using Google Authenticator, Microsoft Authenticator
                  or another standard TOTP app on a separate device.
                </p>
                <div className="mt-5 flex flex-col items-center rounded-2xl bg-white p-5 text-slate-900">
                  {qrImage && !qrImageError ? (
                    <img
                      src={qrImage}
                      alt="QR code for MKH backup authenticator"
                      onError={() => setQrImageError(true)}
                      className="h-56 w-56"
                    />
                  ) : (
                    <p role="status" className="max-w-sm py-16 text-center text-sm text-slate-700">
                      The QR image could not be displayed. Use the manual setup key below in your authenticator app.
                    </p>
                  )}
                  <p className="mt-3 text-xs text-slate-600">
                    {qrImageError ? "Manual setup is available below." : "Do not share or photograph this setup code."}
                  </p>
                </div>
                <div className="mt-4 rounded-xl border border-slate-700 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Manual setup key</p>
                  <p className="mt-2 break-all font-mono text-sm select-all">{secret}</p>
                </div>
                <label htmlFor="backup-code" className="mt-5 block text-sm font-semibold">Current six-digit code</label>
                <input
                  id="backup-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-900 px-4 py-4 text-center font-mono text-2xl tracking-[0.4em] text-white outline-none focus:border-orange-400"
                />
                <button
                  type="button"
                  onClick={() => void verifyBackupEnrollment()}
                  disabled={verifying || code.length !== 6}
                  className="mt-4 w-full rounded-xl bg-orange-500 px-5 py-4 font-bold text-white hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {verifying ? "Verifying backup device…" : "Verify backup device"}
                </button>
              </section>
            ) : null}
          </>
        )}

        {error ? <p role="alert" className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p> : null}
        {notice ? <p role="status" className="mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">{notice}</p> : null}

        <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
          {RECOVERY_ROLES.has(role) ? (
            <Link href="/employee/mfa/recovery" className="text-sm font-semibold text-orange-300 hover:text-orange-200">
              HR / Admin MFA recovery requests
            </Link>
          ) : <span />}
          <Link href="/portal/login" className="text-sm font-semibold text-slate-300 hover:text-white">
            Back to employee portal
          </Link>
        </div>
      </div>
    </main>
  );
}
