"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { toTotpQrImageSrc } from "@/lib/security/totpQr";
import { isAal2Assurance } from "@/lib/security/aal2";

const supabase = createClient();

const STAFF_ROLES = new Set([
  "ADMIN", "COO", "EXECUTIVE", "OPERATIONS", "DIVISION", "HR",
  "FINANCE", "TERRITORY", "ZONAL_MANAGER", "VENDOR_HUB_AGENT",
  "SUPPORT", "GROWTH", "RELATIONSHIP_MANAGER",
  "ZM", "ZONE_MANAGER", "ZONEMANAGER", "ZONALMANAGER",
  "VHA", "VENDORHUBAGENT",
]);

const ROLE_HOME: Record<string, string> = {
  ADMIN: "/admin-dashboard",
  COO: "/admin-dashboard",
  EXECUTIVE: "/admin-dashboard",
  OPERATIONS: "/admin-dashboard",
  DIVISION: "/admin-dashboard",
  HR: "/hr",
  FINANCE: "/finance",
  TERRITORY: "/territory-relationship-manager",
  ZONAL_MANAGER: "/zonal-manager-dashboard",
  ZONE_MANAGER: "/zonal-manager-dashboard",
  ZONEMANAGER: "/zonal-manager-dashboard",
  ZONALMANAGER: "/zonal-manager-dashboard",
  ZM: "/zonal-manager-dashboard",
  VENDOR_HUB_AGENT: "/vendor-hub-agent-dashboard",
  VENDORHUBAGENT: "/vendor-hub-agent-dashboard",
  VHA: "/vendor-hub-agent-dashboard",
  SUPPORT: "/support",
  GROWTH: "/marketing-growth",
  RELATIONSHIP_MANAGER: "/manager",
};

function safeEmployeeDestination(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
  const allowed = [
    "/admin-dashboard", "/admin", "/hr", "/finance", "/support",
    "/marketing-growth", "/territory-relationship-manager",
    "/manager", "/zonal-manager-dashboard", "/vendor-hub-agent-dashboard",
    "/employee/mfa/manage", "/employee/mfa/recovery",
  ];
  return allowed.some((prefix) => value === prefix || value.startsWith(`${prefix}/`))
    ? value
    : null;
}

export default function EmployeeMfaSetupPage() {
  const router = useRouter();
  const [factorId, setFactorId] = useState("");
  const [qrCode, setQrCode] = useState("");
  const [qrImageError, setQrImageError] = useState(false);
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [destination, setDestination] = useState("/portal/access-denied");
  const [busy, setBusy] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState("");

  const qrImage = toTotpQrImageSrc(qrCode);

  useEffect(() => {
    let active = true;

    async function prepareEnrollment() {
      try {
        const params = new URLSearchParams(window.location.search);
        const safeNext = safeEmployeeDestination(params.get("next"));

        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError || !user) {
          router.replace("/portal/login");
          return;
        }

        const { data: effectiveRole, error: roleError } =
          await supabase.rpc("current_effective_app_role");
        const role = String(effectiveRole ?? "").trim().toUpperCase();
        if (roleError || !STAFF_ROLES.has(role)) {
          router.replace("/portal/access-denied");
          return;
        }

        const target = safeNext ?? ROLE_HOME[role] ?? "/portal/access-denied";
        if (active) setDestination(target);

        const [{ data: assurance, error: assuranceError }, { data: factors, error: factorsError }] =
          await Promise.all([
            supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
            supabase.auth.mfa.listFactors(),
          ]);

        if (assuranceError || factorsError || !assurance || !factors) {
          throw new Error("The authenticator service is temporarily unavailable. Please sign in again.");
        }

        const verified = (factors.totp ?? []).find((factor) => factor.status === "verified");
        if (verified) {
          if (isAal2Assurance(assurance)) {
            window.location.replace(target);
          } else {
            router.replace(`/employee/mfa/challenge?next=${encodeURIComponent(target)}`);
          }
          return;
        }

        // Remove only incomplete TOTP enrollments belonging to this signed-in
        // user so repeated setup attempts cannot accumulate unusable factors.
        const pending = (factors.totp ?? []).filter((factor) => factor.status !== "verified");
        for (const factor of pending) {
          const { error: removeError } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
          if (removeError) {
            throw new Error("An unfinished authenticator setup could not be cleared. Please contact MKH Support.");
          }
        }

        const { data: enrollment, error: enrollError } = await supabase.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: "MKH Employee Authenticator",
        });

        if (enrollError || !enrollment?.totp?.qr_code || !enrollment.id || !enrollment.totp.secret) {
          throw new Error("MKH could not create your authenticator setup. Please try again.");
        }

        if (active) {
          setFactorId(enrollment.id);
          setQrImageError(false);
          setQrCode(enrollment.totp.qr_code);
          setSecret(enrollment.totp.secret);
        }
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Authenticator setup failed.");
        }
      } finally {
        if (active) setBusy(false);
      }
    }

    void prepareEnrollment();
    return () => { active = false; };
  }, [router]);

  async function verifySetup() {
    const normalizedCode = code.trim().replace(/\s/g, "");
    if (!/^\d{6}$/.test(normalizedCode) || !factorId) {
      setError("Enter the six-digit code shown in your authenticator app.");
      return;
    }

    setVerifying(true);
    setError("");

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

      // Re-read the browser session and ask Supabase to validate the user
      // before navigating. This lets the updated AAL2 cookie settle before
      // the protected dashboard proxy evaluates the next document request.
      const { data: { session }, error: sessionError } =
        await supabase.auth.getSession();
      if (sessionError || !session) {
        throw new Error("Your secure session could not be confirmed. Please sign in again.");
      }

      const { data: { user }, error: userError } =
        await supabase.auth.getUser();
      if (userError || !user) {
        throw new Error("Your employee sign-in could not be confirmed. Please sign in again.");
      }

      const { data: assurance, error: assuranceError } =
        await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError || !isAal2Assurance(assurance)) {
        throw new Error("The authenticator was enrolled, but the session has not reached the required security level. Sign in again.");
      }

      // One verified TOTP factor is sufficient. Staff may register another
      // authenticator later as an optional backup device.
      setQrCode("");
      setSecret("");
      setFactorId("");
      setCode("");

      // Use a full document navigation so the server-side proxy receives the
      // persisted AAL2 cookie before authorising the employee workspace.
      window.location.replace(destination);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Authenticator verification failed.");
    } finally {
      setVerifying(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 px-5 py-12 text-slate-100">
      <div className="mx-auto max-w-xl rounded-3xl border border-slate-800 bg-slate-900 p-7 shadow-2xl sm:p-10">
        <div className="mb-7 inline-flex rounded-full border border-orange-400/30 bg-orange-400/10 px-3 py-1 text-xs font-semibold text-orange-200">
          MKH Employee Security
        </div>
        <h1 className="text-3xl font-bold">Set up your authenticator</h1>
        <p className="mt-3 text-sm leading-6 text-slate-300">
          MKH requires a time-based authenticator for employee dashboard access.
          Use Google Authenticator or Microsoft Authenticator on your phone. Both
          support the standard TOTP QR code shown below. Scan it, then enter the
          current six-digit code to finish setup.
        </p>

        {busy ? (
          <div className="mt-8 rounded-2xl border border-slate-700 p-6 text-sm text-slate-300">
            Preparing your secure authenticator setup…
          </div>
        ) : (
          <>
            <div className="mt-8 flex flex-col items-center rounded-2xl bg-white p-5 text-slate-900">
              {qrImage && !qrImageError ? (
                <img
                  src={qrImage}
                  alt="QR code for MKH employee authenticator setup"
                  onError={() => setQrImageError(true)}
                  className="h-56 w-56"
                />
              ) : (
                <p role="status" className="max-w-sm py-16 text-center text-sm text-slate-700">
                  The QR image could not be displayed. Use the manual setup key below in your authenticator app.
                </p>
              )}
              <p className="mt-3 text-xs text-slate-600">
                {qrImageError ? "Manual setup is available below." : "Scan this code with your authenticator app."}
              </p>
            </div>

            {secret ? (
              <div className="mt-5 rounded-2xl border border-slate-700 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Manual setup key
                </p>
                <p className="mt-2 break-all font-mono text-sm select-all">{secret}</p>
                <p className="mt-2 text-xs text-slate-400">
                  Keep this key private. MKH Support will never ask you to send it.
                </p>
              </div>
            ) : null}

            <div className="mt-6">
              <label htmlFor="mfa-code" className="text-sm font-semibold">Authenticator code</label>
              <input
                id="mfa-code"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="000000"
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-4 text-center font-mono text-2xl tracking-[0.4em] text-white outline-none focus:border-orange-400"
              />
            </div>
          </>
        )}

        {error ? <p role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p> : null}

        <button
          type="button"
          onClick={verifySetup}
          disabled={busy || verifying || !factorId || code.length !== 6}
          className="mt-6 w-full rounded-xl bg-orange-500 px-5 py-4 font-bold text-white transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {verifying ? "Verifying authenticator…" : "Verify and secure my account"}
        </button>

        <p className="mt-5 text-xs leading-5 text-slate-400">
          Do not share your authenticator code or setup key. If you lose your device,
          contact MKH Support through the official recovery process.
        </p>
      </div>
    </main>
  );
}
