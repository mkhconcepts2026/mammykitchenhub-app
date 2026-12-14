"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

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
    "/marketing-growth", "/territory-relationship-manager", "/manager",
    "/zonal-manager-dashboard", "/vendor-hub-agent-dashboard",
    "/employee/mfa/manage", "/employee/mfa/recovery",
  ];
  return allowed.some((prefix) => value === prefix || value.startsWith(prefix + "/")) ? value : null;
}

export default function EmployeeLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [managementMode, setManagementMode] = useState(false);

  useEffect(() => {
    const requestedDestination = new URLSearchParams(window.location.search).get("next");
    setManagementMode(requestedDestination === "/employee/mfa/manage");
  }, []);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;

    setLoading(true);
    setError("");

    try {
      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (authError || !authData.user) {
        throw new Error("The email address or password is incorrect.");
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("status, must_change_password")
        .eq("id", authData.user.id)
        .maybeSingle();

      if (profileError || !profile) {
        await supabase.auth.signOut();
        throw new Error("Your MKH employee profile could not be verified. Please contact Human Resources.");
      }

      const accountStatus = String(profile.status ?? "").trim().toLowerCase().replace(/_/g, " ");
      if (accountStatus !== "active") {
        await supabase.auth.signOut();
        throw new Error(
          ["pending", "pending activation", "pending approval"].includes(accountStatus)
            ? "Your employee account is awaiting HR approval."
            : "Your employee account is not active. Please contact MKH Human Resources.",
        );
      }

      const { data: effectiveRole, error: roleError } =
        await supabase.rpc("current_effective_app_role");
      const role = String(effectiveRole ?? "").trim().toUpperCase();

      if (roleError || !STAFF_ROLES.has(role)) {
        await supabase.auth.signOut();
        throw new Error("This portal is reserved for authorised MKH staff and employees. Customers, vendors and riders should use the main login option.");
      }

      if (profile.must_change_password) {
        router.replace("/change-password");
        return;
      }

      const requestedDestination = safeEmployeeDestination(new URLSearchParams(window.location.search).get("next"));
      const destination = requestedDestination === "/employee/mfa/recovery" && !["ADMIN", "COO", "HR"].includes(role)
        ? ROLE_HOME[role]
        : requestedDestination ?? ROLE_HOME[role];
      if (!destination) {
        await supabase.auth.signOut();
        throw new Error("Your employee role does not have an assigned workspace. Please contact MKH Human Resources.");
      }

      const [
        { data: factors, error: factorsError },
        { data: assurance, error: assuranceError },
      ] = await Promise.all([
        supabase.auth.mfa.listFactors(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);

      if (factorsError || assuranceError || !factors || !assurance) {
        await supabase.auth.signOut();
        throw new Error("MKH could not verify your authenticator status. Please sign in again.");
      }

      const hasVerifiedAuthenticator = (factors.totp ?? []).some(
        (factor) => factor.status === "verified",
      );
      const next = encodeURIComponent(destination);

      if (!hasVerifiedAuthenticator) {
        router.replace(`/employee/mfa/setup?next=${next}`);
        return;
      }

      if (assurance.currentLevel !== "aal2" || assurance.nextLevel !== "aal2") {
        router.replace(`/employee/mfa/challenge?next=${next}`);
        return;
      }

      router.replace(destination);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Secure employee sign-in could not be completed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 px-5 py-12 text-slate-100">
      <div className="mx-auto w-full max-w-lg rounded-3xl border border-slate-800 bg-slate-900 p-7 shadow-2xl sm:p-10">
        <div className="mb-7 inline-flex rounded-full border border-orange-400/30 bg-orange-400/10 px-3 py-1 text-xs font-semibold text-orange-200">
          MKH STAFF & EMPLOYEE ACCESS
        </div>
        <h1 className="text-3xl font-bold">{managementMode ? "Sign in to manage your authenticators" : "Employee secure login"}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-300">
          {managementMode
            ? "This is the secure sign-in step for authenticator management. Sign in with your existing MKH staff account and verify with a currently registered authenticator. You will then go directly to your device-management screen."
            : "This portal is only for authorised MKH staff and employees. Sign in with your existing MKH staff account, then verify using your authenticator app before entering your assigned workspace."}
        </p>
        <div className="mt-6 rounded-2xl border border-orange-400/25 bg-orange-400/10 p-4 text-sm leading-6 text-orange-100">
          {managementMode ? (
            <>
              <strong>Authenticator management selected.</strong> This is not your dashboard sign-in destination.
              After your password and six-digit authenticator check, MKH will open the separate device-management screen.
            </>
          ) : (
            <>
              <strong>Two-step security is required.</strong> You will use a six-digit code
              from Google Authenticator, Microsoft Authenticator or another compatible
              authenticator app.
            </>
          )}
        </div>

        <form onSubmit={handleLogin} className="mt-8 space-y-5">
          <label className="block text-sm font-semibold text-slate-200" htmlFor="employee-email">
            MKH employee email
            <input
              id="employee-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="yourname@mammykitchenhub.com"
              className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-4 text-white outline-none transition focus:border-orange-400"
            />
          </label>

          <label className="block text-sm font-semibold text-slate-200" htmlFor="employee-password">
            Password
            <input
              id="employee-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-4 text-white outline-none transition focus:border-orange-400"
            />
          </label>

          {error ? (
            <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm leading-6 text-red-200">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={loading || !email.trim() || !password}
            className="w-full rounded-xl bg-orange-500 px-5 py-4 font-bold text-white transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "Verifying employee account…" : managementMode ? "Sign in and manage devices" : "Sign in securely"}
          </button>
        </form>

        <p className="mt-6 text-xs leading-5 text-slate-400">
          {managementMode
            ? "Your authenticator settings will open only after MKH confirms your employee identity and AAL2 session. Keep at least one verified device available."
            : "Access is granted only to active staff accounts with an assigned MKH employee role and a verified authenticator. If you need help, contact MKH Human Resources."}
        </p>
        <div className="mt-6 flex flex-wrap gap-4 text-sm font-semibold">
          {managementMode ? (
            <a href="/portal/login" className="text-orange-300 hover:text-orange-200">
              Return to normal dashboard sign-in
            </a>
          ) : (
            <a href="/employee/mfa/manage-access" className="text-orange-300 hover:text-orange-200">
              Manage authenticator devices
            </a>
          )}
          <a href="/login" className="text-slate-300 hover:text-white">
            Customer, vendor and rider login
          </a>
        </div>
      </div>
    </main>
  );
}
