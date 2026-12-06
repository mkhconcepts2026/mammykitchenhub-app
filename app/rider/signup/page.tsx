"use client";

import Image from "next/image";
import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function RiderSignupPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const passwordsMatch = password.length >= 8 && password === confirmPassword;
  const hasPasswordMismatch = confirmPassword.length > 0 && password !== confirmPassword;
  const [busy, setBusy] = useState(false);
  const [awaitingOtp, setAwaitingOtp] = useState(false);
  const [emailOtp, setEmailOtp] = useState("");
  const [resendingCode, setResendingCode] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");


  async function ensureApplicantProfile(supabase: ReturnType<typeof createClient>, userId: string, emailValue: string, fullNameValue: string, phoneValue: string) {
    const { data: existing, error: readError } = await supabase.from("profiles").select("id,role,vendor_id").eq("id", userId).maybeSingle();
    if (readError) throw new Error("We could not confirm your MKH applicant profile. Please try again.");
    if (existing) {
      const role = String(existing.role ?? "").trim().toLowerCase();
      if (existing.vendor_id || (role && !["customer", "rider_applicant"].includes(role))) {
        throw new Error("This MKH account is not eligible for Rider Onboarding. Please contact Support.");
      }
      return;
    }
    const { error: insertError } = await supabase.from("profiles").insert({
      id: userId, full_name: fullNameValue.trim(), email: emailValue.trim().toLowerCase(),
      phone: phoneValue.trim(), role: "rider_applicant",
    });
    if (insertError) {
      const { data: racedProfile, error: retryError } = await supabase.from("profiles").select("id,role,vendor_id").eq("id", userId).maybeSingle();
      const role = String(racedProfile?.role ?? "").trim().toLowerCase();
      if (retryError || !racedProfile || racedProfile.vendor_id || !["customer", "rider_applicant"].includes(role)) {
        throw new Error("We could not create your MKH Rider applicant profile. Please retry or contact Support.");
      }
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (password.length < 8) return setError("Use a password with at least 8 characters.");
    if (password !== confirmPassword) return setError("The passwords do not match.");
    setBusy(true);
    try {
      const supabase = createClient();
      const normalizedEmail = email.trim().toLowerCase();
      const { data, error: signupError } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          data: { full_name: fullName.trim(), phone: phone.trim(), intended_role: "rider_applicant" },
        },
      });
      if (signupError) throw signupError;
      if (!data.user?.id) {
        // Supabase accepted the signup request, but this response did not include a user object.
        // The Production Auth logs and auth.users record confirm the account request was created.
        // Continue to OTP verification rather than showing a false account-response failure.
        setAwaitingOtp(true);
        setMessage(`Your MKH account request was accepted. Check your inbox and spam folder for the six-digit confirmation code sent to ${normalizedEmail}, then enter it below.`);
        return;
      }
      const accountAlreadyExists = Array.isArray(data.user.identities) && data.user.identities.length === 0;
      if (accountAlreadyExists && !data.user.email_confirmed_at) {
        // Supabase returns an existing, unconfirmed identity with an empty identities array.
        // The signup request can still send a confirmation email; allow the applicant to enter that OTP.
        setAwaitingOtp(true);
        setMessage(`An account with this email already exists but has not been confirmed. Enter the latest six-digit confirmation code sent to ${normalizedEmail}. You can request another code below if needed.`);
        return;
      }
      if (accountAlreadyExists && data.user.email_confirmed_at) {
        throw new Error("An account with this email is already verified. Please sign in to continue.");
      }
      if (data.session || data.user.email_confirmed_at) {
        await ensureApplicantProfile(supabase, data.user.id, normalizedEmail, fullName, phone);
        router.replace("/rider/onboarding");
        return;
      }
      setAwaitingOtp(true);
      setMessage(`A six-digit confirmation code has been sent to ${normalizedEmail}. Enter it below to continue.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rider account creation failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={`mkh-brand-font min-h-screen bg-[#F4F6FA] px-4 py-8 sm:py-12`}>
      <div className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-[0_20px_70px_rgba(15,23,42,0.10)] lg:grid-cols-[0.9fr_1.1fr]">
        <aside className="flex flex-col justify-between bg-[#0F172A] p-7 text-white sm:p-10">
          <div>
            <div className="rounded-2xl bg-white p-3">
              <Image src="/logo.png" alt="Mammy Kitchen Hub" width={700} height={280} priority className="h-auto w-full object-contain" />
            </div>
            <p className="mt-9 text-xs font-extrabold uppercase tracking-[0.2em] text-[#D4AF37]">MKH Rider Onboarding</p>
            <h1 className="mt-3 text-3xl font-extrabold tracking-tight sm:text-4xl">Join the MKH Rider Network</h1>
            <p className="mt-4 text-sm leading-7 text-slate-300">Create your account to begin the guided rider application. Identity verification is completed online; MKH does not accept a NIN slip as a substitute.</p>
          </div>
          <p className="mt-12 border-t border-white/15 pt-5 text-xs font-semibold tracking-wide text-slate-300">GOOD FOOD. <span className="text-[#F97316]">GREAT EXPERIENCE.</span></p>
        </aside>
        <section className="p-6 sm:p-10">
          <div className="mb-7">
            <span className="inline-flex rounded-full border border-[#D4AF37]/50 bg-[#FFF8E9] px-4 py-2 text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#0F172A]">Rider account registration</span>
            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-[#0F172A]">Create your account</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">Your account gives you access to the application form. It does not activate you for delivery assignments.</p>
          </div>
          {!awaitingOtp ? <form onSubmit={submit} className="space-y-4">
            <label className="block text-sm font-bold text-[#0F172A]">Full legal name
              <input required minLength={3} maxLength={160} autoComplete="name" value={fullName} onChange={e => setFullName(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none transition focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10" placeholder="Enter your full name" />
            </label>
            <label className="block text-sm font-bold text-[#0F172A]">Email address
              <input required type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none transition focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10" placeholder="you@example.com" />
            </label>
            <label className="block text-sm font-bold text-[#0F172A]">Phone number
              <input required type="tel" maxLength={20} autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none transition focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10" placeholder="080… or +234…" />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-bold text-[#0F172A]">Password
                <input required type={showPasswords ? "text" : "password"} minLength={8} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} aria-describedby="rider-password-guidance" className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none transition focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10" />
                <span id="rider-password-guidance" className="mt-1.5 block text-xs font-normal text-slate-500">Use at least 8 characters.</span>
              </label>
              <label className="block text-sm font-bold text-[#0F172A]">Confirm password
                <input required type={showPasswords ? "text" : "password"} minLength={8} autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} aria-invalid={hasPasswordMismatch} aria-describedby="rider-password-match" className={`mt-2 w-full rounded-xl border bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none transition focus:bg-white focus:ring-4 focus:ring-[#F97316]/10 ${hasPasswordMismatch ? "border-red-400 focus:border-red-400" : passwordsMatch ? "border-green-500 focus:border-green-500" : "border-slate-200 focus:border-[#F97316]"}`} />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600">
                <input type="checkbox" checked={showPasswords} onChange={e => setShowPasswords(e.target.checked)} className="h-4 w-4 accent-[#F97316]" />
                Show passwords
              </label>
              <p id="rider-password-match" role="status" aria-live="polite" className={`text-xs font-bold ${passwordsMatch ? "text-green-700" : hasPasswordMismatch ? "text-red-600" : "text-slate-500"}`}>
                {confirmPassword.length === 0 ? "Enter the same password in both fields." : passwordsMatch ? "✓ Passwords match." : "Passwords do not match."}
              </p>
            </div>
            {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            {message && <p role="status" className="rounded-xl border border-[#16A34A]/25 bg-[#16A34A]/[0.06] p-3 text-sm leading-6 text-[#166534]">{message}</p>}
            <button disabled={busy || !passwordsMatch} className="w-full rounded-xl bg-[#F97316] px-5 py-3.5 text-sm font-extrabold text-white transition hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Creating account…" : "Create Rider Account & Send Code"}</button>
          </form> : <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div><p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#F97316]">Email verification</p><h3 className="mt-2 text-xl font-extrabold text-[#0F172A]">Enter your 6-digit code</h3><p className="mt-2 text-sm leading-6 text-slate-500">Enter the confirmation code sent to <strong className="text-[#0F172A]">{email.trim().toLowerCase()}</strong>.</p></div>
            <label className="block text-sm font-bold text-[#0F172A]">Confirmation code
              <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={emailOtp} onChange={e => setEmailOtp(e.target.value.replace(/\D/g, "").slice(0, 6))} className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 text-center text-xl font-extrabold tracking-[0.45em] text-[#0F172A] outline-none focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10" placeholder="••••••" />
            </label>
            <button type="button" disabled={busy || !/^\d{6}$/.test(emailOtp)} onClick={async () => {
              setBusy(true); setError(""); setMessage("");
              try {
                const supabase = createClient();
                const { data, error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: emailOtp, type: "signup" });
                if (error) throw error;
                if (!data.user?.email_confirmed_at || !data.session) throw new Error("Email verification could not be completed. Request a new code and try again.");
                await ensureApplicantProfile(supabase, data.user.id, email, fullName, phone);
                router.replace("/rider/onboarding");
              } catch (err) { setError(err instanceof Error ? err.message : "The confirmation code is invalid or expired."); }
              finally { setBusy(false); }
            }} className="w-full rounded-xl bg-gradient-to-r from-[#F97316] to-[#D4AF37] px-5 py-3.5 text-sm font-extrabold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Verifying…" : "Verify email & continue"}</button>
            <button type="button" disabled={resendingCode || busy} onClick={async () => {
              setResendingCode(true); setError(""); setMessage("");
              try {
                const supabase = createClient();
                const { error } = await supabase.auth.resend({ type: "signup", email: email.trim().toLowerCase() });
                if (error) throw error;
                setMessage("A new confirmation code has been sent. Check your inbox and spam folder.");
              } catch (err) { setError(err instanceof Error ? err.message : "Unable to resend the confirmation code."); }
              finally { setResendingCode(false); }
            }} className="w-full rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-[#D4AF37] disabled:opacity-50">{resendingCode ? "Sending…" : "Resend confirmation code"}</button>
            <button type="button" onClick={() => { setAwaitingOtp(false); setEmailOtp(""); setMessage(""); }} className="w-full text-sm font-semibold text-[#F97316] hover:underline">Back to account details</button>
          </div>}
          <p className="mt-6 text-center text-sm text-slate-500">Already registered? <a className="font-extrabold text-[#F97316] hover:underline" href="/login">Sign in</a></p>
        </section>
      </div>
    </main>
  );
}
