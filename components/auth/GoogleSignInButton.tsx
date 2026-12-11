"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type GoogleSignInFlow = "rider" | "vendor" | "auto";

type Props = {
  flow: GoogleSignInFlow;
  className?: string;
  onBeforeRedirect?: () => void | boolean;
};

export default function GoogleSignInButton({
  flow,
  className = "",
  onBeforeRedirect,
}: Props) {
  const googleAuthEnabled = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const buttonLabel =
    flow === "vendor"
      ? "Start Vendor Onboarding"
      : flow === "rider"
        ? "Start Rider Onboarding"
        : "Continue with Google";
  const busyLabel =
    flow === "vendor"
      ? "Starting Vendor Onboarding..."
      : flow === "rider"
        ? "Starting Rider Onboarding..."
        : "Connecting to Google...";

  async function startGoogleSignIn() {
    if (busy) return;
    setBusy(true);
    setError("");

    try {
      const shouldContinue = onBeforeRedirect?.();
      if (shouldContinue === false) {
        setBusy(false);
        return;
      }
      const supabase = createClient();
      const callback = new URL("/auth/callback", window.location.origin);
      callback.searchParams.set("flow", flow);

      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callback.toString(),
          queryParams: { prompt: "select_account" },
        },
      });

      if (oauthError) throw oauthError;
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Google sign-in could not be started. Please use email registration or try again.",
      );
      setBusy(false);
    }
  }

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={startGoogleSignIn}
        disabled={busy || !googleAuthEnabled}
        className={
          "flex w-full items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-sm font-bold text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 " +
          className
        }
      >
        <svg viewBox="0 0 48 48" aria-hidden="true" className="h-5 w-5">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" transform="translate(0 5)" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v8.63h12.92c-.58 2.97-2.28 5.48-4.82 7.17l7.75 6.02c4.52-4.18 7.13-10.33 7.13-17.27Z" />
          <path fill="#FBBC05" d="M10.54 28.59A14.4 14.4 0 0 1 9.77 24c0-1.59.27-3.12.77-4.59l-7.98-6.19A23.93 23.93 0 0 0 0 24c0 3.87.93 7.53 2.56 10.78l7.98-6.19Z" transform="translate(0 0)" />
          <path fill="#34A853" d="M24 48c6.47 0 11.9-2.13 15.87-5.78l-7.75-6.02c-2.15 1.45-4.9 2.3-8.12 2.3-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" />
        </svg>
        {busy ? busyLabel : googleAuthEnabled ? buttonLabel : "Google sign-in setup pending"}
      </button>
      {!googleAuthEnabled && (
        <p className="mt-2 text-center text-xs text-slate-500">Google sign-in will become available after the MKH Google OAuth provider is configured.</p>
      )}
      {error && (
        <p className="mt-2 text-sm text-red-600" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
