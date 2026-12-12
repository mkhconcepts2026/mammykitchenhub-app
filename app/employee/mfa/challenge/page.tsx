"use client";

import { useEffect, useState } from "react";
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

type TotpFactor = {
  id: string;
  status: string;
  friendly_name?: string | null;
};

export default function EmployeeMfaChallengePage() {
  const router = useRouter();
  const [factors, setFactors] = useState<TotpFactor[]>([]);
  const [factorId, setFactorId] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [code, setCode] = useState("");
  const [destination, setDestination] = useState("/portal/access-denied");
  const [busy, setBusy] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function prepareChallenge() {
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

        const { data: assurance, error: assuranceError } =
          await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (assuranceError || !assurance) {
          throw new Error("Your authenticator status could not be checked. Please sign in again.");
        }
        if (isAal2Assurance(assurance)) {
          window.location.replace(target);
          return;
        }

        const { data: factorData, error: factorError } =
          await supabase.auth.mfa.listFactors();
        if (factorError || !factorData) {
          throw new Error("Your registered authenticator could not be loaded.");
        }

        const verifiedFactors = (factorData.totp ?? []).filter(
          (factor) => factor.status === "verified",
        ) as TotpFactor[];

        if (verifiedFactors.length === 0) {
          router.replace(`/employee/mfa/setup?next=${encodeURIComponent(target)}`);
          return;
        }

        if (active) {
          setFactors(verifiedFactors);
          await createFactorChallenge(verifiedFactors[0].id);
        }
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Authenticator challenge failed.");
        }
      } finally {
        if (active) setBusy(false);
      }
    }

    void prepareChallenge();
    return () => { active = false; };
  }, [router]);

  async function createFactorChallenge(nextFactorId: string) {
    setFactorId(nextFactorId);
    setChallengeId("");
    const { data, error: challengeError } = await supabase.auth.mfa.challenge({
      factorId: nextFactorId,
    });
    if (challengeError || !data?.id) {
      throw new Error("A verification challenge could not be created. Please try again.");
    }
    setChallengeId(data.id);
  }

  async function changeFactor(nextFactorId: string) {
    setError("");
    setCode("");
    setBusy(true);
    try {
      await createFactorChallenge(nextFactorId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not switch authenticator.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode() {
    const normalizedCode = code.trim().replace(/\s/g, "");
    if (!/^\d{6}$/.test(normalizedCode) || !factorId || !challengeId) {
      setError("Enter the six-digit code from your authenticator app.");
      return;
    }

    setVerifying(true);
    setError("");

    try {
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId,
        challengeId,
        code: normalizedCode,
      });
      if (verifyError) {
        throw new Error("That code was not accepted. Check your phone's clock and try the latest code.");
      }

      // Confirm the refreshed session is persisted and accepted by Supabase
      // before the protected dashboard proxy receives the next request.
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
        throw new Error("The authenticator code was accepted, but the session did not reach the required security level. Sign in again.");
      }

      // Force a fresh document request so Next.js proxy receives the updated
      // AAL2 cookie rather than a soft-navigation request with stale auth state.
      window.location.replace(destination);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Authenticator verification failed.");
    } finally {
      setVerifying(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 px-5 py-12 text-slate-100">
      <div className="mx-auto max-w-lg rounded-3xl border border-slate-800 bg-slate-900 p-7 shadow-2xl sm:p-10">
        <div className="mb-7 inline-flex rounded-full border border-orange-400/30 bg-orange-400/10 px-3 py-1 text-xs font-semibold text-orange-200">
          MKH Employee Security
        </div>
        <h1 className="text-3xl font-bold">Verify it’s you</h1>
        <p className="mt-3 text-sm leading-6 text-slate-300">
          Open Google Authenticator, Microsoft Authenticator or another app that
          supports standard TOTP codes. Enter the current six-digit code to continue
          to your MKH employee workspace.
        </p>

        {busy ? (
          <div className="mt-8 rounded-2xl border border-slate-700 p-6 text-sm text-slate-300">
            Preparing your secure sign-in…
          </div>
        ) : (
          <>
            {factors.length > 1 ? (
              <div className="mt-7">
                <label htmlFor="authenticator-device" className="text-sm font-semibold">Authenticator device</label>
                <select
                  id="authenticator-device"
                  value={factorId}
                  onChange={(event) => void changeFactor(event.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white"
                >
                  {factors.map((factor) => (
                    <option key={factor.id} value={factor.id}>
                      {factor.friendly_name || "Authenticator"}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="mt-7">
              <label htmlFor="mfa-code" className="text-sm font-semibold">Six-digit code</label>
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
          onClick={verifyCode}
          disabled={busy || verifying || !challengeId || code.length !== 6}
          className="mt-6 w-full rounded-xl bg-orange-500 px-5 py-4 font-bold text-white transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {verifying ? "Verifying…" : "Verify and continue"}
        </button>

        <p className="mt-5 text-xs leading-5 text-slate-400">
          Never share your code with anyone. MKH Support will never ask you to read it out.
          If you lose access to every registered authenticator, use the official employee
          account recovery process.
        </p>
      </div>
    </main>
  );
}
