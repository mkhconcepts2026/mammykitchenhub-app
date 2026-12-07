"use client";

import Image from "next/image";
import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";

export default function RiderSignupPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [otp, setOtp] = useState("");
  const [awaitingOtp, setAwaitingOtp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resendingCode, setResendingCode] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const passwordsMatch = password.length >= 8 && password === confirmPassword;
  const mismatch = confirmPassword.length > 0 && password !== confirmPassword;
  const passwordConfirmClass = "mt-2 w-full rounded-xl border bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none focus:bg-white focus:ring-4 focus:ring-[#F97316]/10 " + (mismatch ? "border-red-400" : passwordsMatch ? "border-green-500" : "border-slate-200");

  async function startSignup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (password.length < 8) return setError("Use a password with at least 8 characters.");
    if (password !== confirmPassword) return setError("The passwords do not match.");
    setBusy(true);
    try {
      const response = await fetch("/api/rider/signup/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: fullName.trim(), email: email.trim().toLowerCase(), phone: phone.trim(), password })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Rider account creation failed.");
      setOtp("");
      setAwaitingOtp(true);
      setMessage(result.message || "A six-digit verification code has been sent to your email.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rider account creation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function resendCode() {
    setResendingCode(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/rider/signup/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to resend the code.");
      setMessage(result.message || "A new six-digit code has been sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to resend the code.");
    } finally {
      setResendingCode(false);
    }
  }

  async function verifyEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!/^\d{6}$/.test(otp)) return setError("Enter all six digits from the email.");
    setBusy(true);
    try {
      const response = await fetch("/api/rider/signup/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp,
          password,
          fullName: fullName.trim(),
          phone: phone.trim()
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Email verification failed.");

      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password
      });
      if (signInError) {
        setMessage("Your email has been verified. Please sign in with the password you created to continue.");
        return;
      }
      router.replace("/rider/onboarding");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Email verification failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mkh-brand-font min-h-screen bg-[#F4F6FA] px-4 py-8 sm:py-12">
      <div className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-[0_20px_70px_rgba(15,23,42,0.10)] lg:grid-cols-[0.9fr_1.1fr]">
        <aside className="flex flex-col justify-between bg-[#0F172A] p-7 text-white sm:p-10">
          <div>
            <div className="rounded-2xl bg-white p-3"><Image src="/logo.png" alt="Mammy Kitchen Hub" width={700} height={280} priority className="h-auto w-full object-contain" /></div>
            <p className="mt-9 text-xs font-extrabold uppercase tracking-[0.2em] text-[#D4AF37]">MKH Rider Onboarding</p>
            <h1 className="mt-3 text-3xl font-extrabold tracking-tight sm:text-4xl">Join the MKH Rider Network</h1>
            <p className="mt-4 text-sm leading-7 text-slate-300">Create your account to begin the guided rider application. Identity verification is completed online; MKH does not accept a NIN slip as a substitute.</p>
          </div>
          <p className="mt-12 border-t border-white/15 pt-5 text-xs font-semibold tracking-wide text-slate-300">GOOD FOOD. <span className="text-[#F97316]">GREAT EXPERIENCE.</span></p>
        </aside>
        <section className="p-6 sm:p-10">
          <div className="mb-7">
            <span className="inline-flex rounded-full border border-[#D4AF37]/50 bg-[#FFF8E9] px-4 py-2 text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#0F172A]">Rider account registration</span>
            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-[#0F172A]">{awaitingOtp ? "Verify your email" : "Create your account"}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">{awaitingOtp ? "Enter the one-time code sent to your inbox. Successful verification takes you directly to Rider Onboarding." : "Your account gives you access to the application form. It does not activate you for delivery assignments."}</p>
          </div>

          {!awaitingOtp && (
            <div className="mb-6 space-y-3">
              <GoogleSignInButton flow="rider" />
              <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">
                <span className="h-px flex-1 bg-slate-200" />
                <span>Or register with email</span>
                <span className="h-px flex-1 bg-slate-200" />
              </div>
            </div>
          )}

          {!awaitingOtp ? (
            <form onSubmit={startSignup} className="space-y-4">
              <label className="block text-sm font-bold text-[#0F172A]">Full legal name
                <input required minLength={3} maxLength={160} autoComplete="name" value={fullName} onChange={e => setFullName(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10" placeholder="Enter your full name" />
              </label>
              <label className="block text-sm font-bold text-[#0F172A]">Email address
                <input required type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10" placeholder="you@example.com" />
              </label>
              <label className="block text-sm font-bold text-[#0F172A]">Phone number
                <input required type="tel" maxLength={20} autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10" placeholder="080… or +234…" />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-bold text-[#0F172A]">Password
                  <input required type={showPasswords ? "text" : "password"} minLength={8} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10" />
                  <span className="mt-1.5 block text-xs font-normal text-slate-500">Use at least 8 characters.</span>
                </label>
                <label className="block text-sm font-bold text-[#0F172A]">Confirm password
                  <input required type={showPasswords ? "text" : "password"} minLength={8} autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} aria-invalid={mismatch} className={passwordConfirmClass} />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" checked={showPasswords} onChange={e => setShowPasswords(e.target.checked)} className="h-4 w-4 accent-[#F97316]" />Show passwords</label>
                <p role="status" className={"text-xs font-bold " + (passwordsMatch ? "text-green-700" : mismatch ? "text-red-600" : "text-slate-500")}>{confirmPassword.length === 0 ? "Enter the same password in both fields." : passwordsMatch ? "✓ Passwords match." : "Passwords do not match."}</p>
              </div>
              {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
              {message && <p role="status" className="rounded-xl border border-[#16A34A]/25 bg-[#16A34A]/[0.06] p-3 text-sm leading-6 text-[#166534]">{message}</p>}
              <button disabled={busy || !passwordsMatch} className="w-full rounded-xl bg-[#F97316] px-5 py-3.5 text-sm font-extrabold text-white transition hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Creating account…" : "Create Rider Account & Send 6-Digit Code"}</button>
            </form>
          ) : (
            <form onSubmit={verifyEmail} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#F97316]">Email verification</p>
              <h3 className="text-xl font-extrabold text-[#0F172A]">Enter your six-digit code</h3>
              <p className="text-sm leading-6 text-slate-500">We sent a one-time code to <strong className="text-[#0F172A]">{email.trim().toLowerCase()}</strong>. The code expires in 10 minutes.</p>
              <label className="block text-sm font-bold text-[#0F172A]">Verification code
                <input required type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))} className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 text-center text-2xl font-extrabold tracking-[0.55em] text-[#0F172A] outline-none focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10" placeholder="000000" />
              </label>
              {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
              {message && <p role="status" className="rounded-xl border border-[#16A34A]/25 bg-[#16A34A]/[0.06] p-3 text-sm leading-6 text-[#166534]">{message}</p>}
              <button type="submit" disabled={busy || otp.length !== 6} className="w-full rounded-xl bg-[#F97316] px-5 py-3.5 text-sm font-extrabold text-white transition hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Verifying email…" : "Verify Email & Continue"}</button>
              <button type="button" disabled={resendingCode || busy} onClick={resendCode} className="w-full rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-[#D4AF37] disabled:opacity-50">{resendingCode ? "Sending…" : "Resend code"}</button>
              <button type="button" onClick={() => { setAwaitingOtp(false); setOtp(""); setMessage(""); setError(""); }} className="w-full text-sm font-semibold text-[#F97316] hover:underline">Back to account details</button>
            </form>
          )}
          <p className="mt-6 text-center text-sm text-slate-500">Already registered? <a className="font-extrabold text-[#F97316] hover:underline" href="/login">Sign in</a></p>
        </section>
      </div>
    </main>
  );
}
