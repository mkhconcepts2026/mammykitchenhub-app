"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { createClient } from "@/lib/supabase/client";
import BusinessLocationSelector from "@/components/vendor-onboarding/BusinessLocationSelector";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";

const supabase = createClient();

type NINVerificationResult = {
  id: string;
  status: string;
  environment: "sandbox" | "live";
  all_validation_passed: boolean;
  approvable_for_live_onboarding: boolean;
  message: string;
};

const MKH_PRODUCTION_SUPABASE_HOST = "ujjxnexhuuekrbrnnwcg.supabase.co";
const MKH_PRODUCTION_APP_HOST = "app.mammykitchenhub.com";

function assertVendorOnboardingWritesAllowed() {
  if (typeof window === "undefined") return;

  const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!configuredUrl) {
    throw new Error("Vendor onboarding actions are disabled because Supabase is not configured.");
  }

  let configuredHost = "";
  try {
    configuredHost = new URL(configuredUrl).hostname.toLowerCase();
  } catch {
    throw new Error("The configured Supabase URL is invalid. Vendor onboarding actions are blocked.");
  }

  if (
    configuredHost === MKH_PRODUCTION_SUPABASE_HOST &&
    window.location.hostname.toLowerCase() !== MKH_PRODUCTION_APP_HOST
  ) {
    throw new Error(
      "Local and Preview vendor onboarding actions are blocked while connected to MKH Production Supabase. Use an isolated test database before testing account creation, email verification or document uploads."
    );
  }
}

export default function VendorOnboarding() {
  const [step, setStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [paystackBanks, setPaystackBanks] = useState<Array<{ code: string; name: string }>>([]);
  const [paystackBanksLoading, setPaystackBanksLoading] = useState(false);
  const [paystackBanksError, setPaystackBanksError] = useState("");
  const [bankAccountVerified, setBankAccountVerified] = useState(false);

   const totalSteps = 10;

const progress =
  Math.round((step / totalSteps) * 100);

  const stepTitles = [
  "",
  "Choose Vendor Type",
  "Kitchen Information",
  "Business Information",
  "Create Vendor Account",
  "Email Verification",
  "Owner Information",
  "Bank Verification",
  "KYC Verification",
  "Review Application",
  "Completed"
];

const [emailOtp, setEmailOtp] = useState("");
const [creatingAccount, setCreatingAccount] = useState(false);
const [resendingEmailCode, setResendingEmailCode] = useState(false);
const [ninNumber, setNinNumber] = useState("11111111111");
const [ninFirstName, setNinFirstName] = useState("");
const [ninLastName, setNinLastName] = useState("");
const [ninDateOfBirth, setNinDateOfBirth] = useState("");
const [ninSubjectType, setNinSubjectType] = useState<"owner" | "authorized_representative">("owner");
const [ninConsentAccepted, setNinConsentAccepted] = useState(false);
const [verifyingNin, setVerifyingNin] = useState(false);
const [ninVerificationId, setNinVerificationId] = useState("");
const [ninVerification, setNinVerification] = useState<NINVerificationResult | null>(null);
const [ninError, setNinError] = useState("");
const [showPassword, setShowPassword] =
  useState(false);

  const [slugAvailable, setSlugAvailable] =
  useState<boolean | null>(null);

const [showConfirmPassword, setShowConfirmPassword] =
  useState(false);
const [vendorData, setVendorData] = useState<{

  vendorType: string;

  kitchenName: string;

  phone: string;

  email: string;

  address: string;

  ownerName: string;

  ownerPhone: string;

  ownerEmail: string;

  storeSlug: string;

  password: string;

  confirmPassword: string;

  authUserId: string;

  bankCode: string;

  accountNumber: string;

  accountName: string;

  cacFile: File | null;

  selfieFile: File | null;

  kitchenPhoto: File | null;

}>({

  vendorType: "",

  kitchenName: "",

  phone: "",

  email: "",

  address: "",

  ownerName: "",

  ownerPhone: "",

  ownerEmail: "",

  storeSlug: "",

  password: "",

  confirmPassword: "",

  authUserId: "",

  bankCode: "",

  accountNumber: "",

  accountName: "",

  cacFile: null,

  selfieFile: null,

  kitchenPhoto: null,

});

const [verifyingAccount, setVerifyingAccount] =
  useState(false);


const [locationVerified, setLocationVerified] = useState(false);
const [verifiedBusinessLocation, setVerifiedBusinessLocation] = useState<{
  googlePlaceId: string;
  latitude: number;
  longitude: number;
  localityId: string;
  localityName: string;
  lcdaName: string;
  lgaName: string;
} | null>(null);
useEffect(() => {
  const params = new URLSearchParams(window.location.search);
  const googleState = params.get("google");

  if (googleState === "account-not-eligible") {
    window.alert(
      "This Google account is already registered with MKH under another role. The vendor application currently requires a separate Vendor Applicant account. Please use a different Google account or contact MKH Support."
    );
    window.history.replaceState({}, "", "/vendor-onboarding");
    return;
  }

  if (googleState !== "connected") return;

  let cancelled = false;
  const resumeGoogleVendorApplication = async () => {
    try {
      const stored = window.sessionStorage.getItem("mkh-vendor-onboarding-oauth-draft");
      let draft: Record<string, string> = {};
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            draft = parsed as Record<string, string>;
          }
        } catch {
          draft = {};
        }
      }

      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (cancelled) return;
      if (authError || !user?.id || !user.email) {
        window.alert("Google sign-in was not completed. Please try again.");
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();
      if (cancelled) return;

      if (profileError || String(profile?.role ?? "").trim().toLowerCase() !== "vendor_applicant") {
        window.alert("The signed-in account is not eligible to continue Vendor Onboarding.");
        return;
      }

      const googleName = String(
        user.user_metadata?.full_name ?? user.user_metadata?.name ?? ""
      ).trim();

      setVendorData((current) => ({
        ...current,
        vendorType: typeof draft.vendorType === "string" ? draft.vendorType : current.vendorType,
        kitchenName: typeof draft.kitchenName === "string" ? draft.kitchenName : current.kitchenName,
        phone: typeof draft.phone === "string" ? draft.phone : current.phone,
        address: typeof draft.address === "string" ? draft.address : current.address,
        ownerName: current.ownerName || (typeof draft.ownerName === "string" ? draft.ownerName : googleName),
        ownerPhone: typeof draft.ownerPhone === "string" ? draft.ownerPhone : current.ownerPhone,
        ownerEmail: typeof draft.ownerEmail === "string" ? draft.ownerEmail : (current.ownerEmail || user.email || ""),
        email: user.email || "",
        storeSlug: typeof draft.storeSlug === "string" ? draft.storeSlug : current.storeSlug,
        authUserId: user.id,
        password: "",
        confirmPassword: "",
      }));

      window.sessionStorage.removeItem("mkh-vendor-onboarding-oauth-draft");
      window.history.replaceState({}, "", "/vendor-onboarding");
      setStep(6);
    } catch (error) {
      console.error("MKH Google Vendor Onboarding resume failed:", error);
      window.alert("We could not restore your Vendor Onboarding details. Please refresh and contact MKH Support if the issue continues.");
    }
  };

  void resumeGoogleVendorApplication();
  return () => {
    cancelled = true;
  };
}, []);

useEffect(() => {
  if (step !== 7) return;
  let cancelled = false;
  const startTimer = window.setTimeout(() => {
    if (cancelled) return;
    setPaystackBanksLoading(true);
    setPaystackBanksError("");

    void fetch("/api/vendor-onboarding/banks", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result?.success !== true) {
          throw new Error(result?.message || "Unable to load the bank list.");
        }
        return Array.isArray(result.banks) ? result.banks : [];
      })
      .then((banks) => {
        if (!cancelled) setPaystackBanks(banks);
      })
      .catch((error) => {
        if (!cancelled) {
          setPaystackBanksError(error instanceof Error ? error.message : "Unable to load the bank list.");
        }
      })
      .finally(() => {
        if (!cancelled) setPaystackBanksLoading(false);
      });
  }, 0);

  return () => {
    cancelled = true;
    window.clearTimeout(startTimer);
  };
}, [step]);

// Check the store URL after the user pauses typing. Cancel stale lookups so an
// older response cannot overwrite the availability result for a newer slug.
useEffect(() => {
  const slug = vendorData.storeSlug.trim().toLowerCase();
  if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    const resetTimer = window.setTimeout(() => setSlugAvailable(null), 0);
    return () => window.clearTimeout(resetTimer);
  }

  const controller = new AbortController();
  let active = true;
  const timer = window.setTimeout(async () => {
    try {
      const response = await fetch("/api/vendor-onboarding/store-slug", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify({ slug }),
      });
      const result = await response.json().catch(() => ({}));
      if (active) setSlugAvailable(response.ok && result?.success === true ? Boolean(result.available) : null);
    } catch (error) {
      if (active && !(error instanceof DOMException && error.name === "AbortError")) setSlugAvailable(null);
    }
  }, 350);

  return () => {
    active = false;
    window.clearTimeout(timer);
    controller.abort();
  };
}, [vendorData.storeSlug]);

const continueToAccountSetup = () => {
  const email = vendorData.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    alert("Please enter a valid business email address.");
    return;
  }
  setVendorData((current) => ({ ...current, email }));
  setStep(4);
};

const resendEmailConfirmation = async () => {
  if (resendingEmailCode) return;
  setResendingEmailCode(true);
  try {
    assertVendorOnboardingWritesAllowed();
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: vendorData.email.trim().toLowerCase(),
    });
    if (error) throw error;
    alert("A new confirmation code has been sent. Check your inbox and spam folder.");
  } catch (error) {
    alert(error instanceof Error ? error.message : "Unable to resend the confirmation code. Please try again later.");
  } finally {
    setResendingEmailCode(false);
  }
};
  return (
    <main className="min-h-screen bg-[#F4F6FA] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-7xl overflow-hidden rounded-[2rem] bg-white shadow-[0_30px_90px_rgba(15,23,42,0.12)] ring-1 ring-[#D4AF37]/20 grid grid-cols-1 lg:grid-cols-2">
        {/* Left Side */}

        <div aria-hidden="true" className="pointer-events-none absolute bottom-0 left-1/2 z-0 h-24 w-1/2 -translate-x-0 overflow-hidden">
          <svg viewBox="0 0 600 120" preserveAspectRatio="none" className="h-full w-full">
            <path d="M0 118 C180 112 390 95 600 2" fill="none" stroke="#F5A900" strokeWidth="10" />
          </svg>
        </div>
        <div className="relative isolate overflow-hidden bg-gradient-to-br from-[#012757] via-[#002B5C] to-[#002352] px-8 pt-6 pb-12 sm:px-10 sm:pt-8 sm:pb-14 lg:px-12 lg:pt-10 lg:pb-16 flex flex-col items-center justify-start text-center text-white">
          {step === 2 && (
            <>
              <div aria-hidden="true" className="pointer-events-none absolute -right-24 top-10 h-72 w-72 rounded-full bg-[#F97316]/15 blur-3xl" />
              <div aria-hidden="true" className="pointer-events-none absolute -left-24 bottom-16 h-64 w-64 rounded-full bg-[#D4AF37]/10 blur-3xl" />

            </>
          )}

          {step === 1 && (

            <>

              <div aria-hidden="true" className="pointer-events-none absolute -left-20 top-12 z-0 h-56 w-56 rounded-full border border-white/70 bg-white/20" />

              <div aria-hidden="true" className="pointer-events-none absolute -right-24 bottom-16 z-0 h-72 w-72 rounded-full bg-orange-200/40 blur-3xl" />

              <div aria-hidden="true" className="pointer-events-none absolute right-12 top-10 z-0 h-20 w-20 rounded-full border border-white/70" />

            </>

          )}
                    {step === 2 && (
  <div data-mkh-step2-brand-logo="true" className="relative z-10 mb-4 flex w-full justify-center">
    <div className="w-40 rounded-2xl border border-[#D4AF37]/50 bg-white p-2.5 shadow-[0_14px_35px_rgba(0,0,0,0.20)] sm:w-44">
      <Image src="/logo.png" alt="Mammy Kitchen Hub" width={560} height={224} priority className="h-auto w-full object-contain" />
    </div>
  </div>
)}
{step === 3 && (

  <div className="relative z-10 mb-7 flex flex-col items-center gap-5">

    <div className="w-48 rounded-2xl border border-[#D4AF37]/45 bg-white p-3 shadow-[0_14px_35px_rgba(0,0,0,0.20)]">

      <Image src="/logo.png" alt="Mammy Kitchen Hub" width={560} height={224} className="h-auto w-full object-contain" />

    </div>

    <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-[#D4AF37]/50 bg-white/5 text-[#D4AF37] shadow-lg">

      <svg viewBox="0 0 48 48" className="h-12 w-12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">

        <path d="M8 13h32v27H8z" />

        <path d="M14 13V8h20v5" />

        <path d="M15 22h18M15 29h18M15 36h11" />

      </svg>

    </div>

  </div>

)}<div className={step === 1 || step === 2 || step === 3 ? "hidden" : "relative z-10 mb-6 flex h-20 w-20 items-center justify-center rounded-3xl border border-[#D4AF37]/35 bg-white/85 text-xs font-extrabold tracking-[0.12em] text-[#F97316] shadow-sm"}>
  {step === 3 ? "INFO" : step === 4 ? "STORE" : step === 5 ? "EMAIL" : step === 6 ? "OWNER" : step === 7 ? "BANK" : step === 8 ? "KYC" : step === 9 ? "REVIEW" : "DONE"}
</div>

<h1 className="relative z-10 mb-5 max-w-xl text-center text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl lg:text-5xl">

  {
  step === 1
    ? "Tell Us About Your Kitchen"
  : step === 2 ? <>Join Mammy Kitchen Hub<br /><span className="text-[#F5B301]">as a Vendor</span></>
  : step === 3
    ? "Business Information"
  : step === 4
    ? "Create Your Store"
  : step === 5
    ? "Verify Your Email"
  : step === 6
    ? "Owner Information"
  : step === 7
    ? "Verify Bank Account"
  : step === 8
    ? "KYC Verification"
  : step === 9
    ? "Review Application"
  : "Your Business Journey Starts Here"
}

</h1>

<p className="relative z-10 max-w-md text-center text-base leading-relaxed text-white/85 sm:text-lg">

  {
  step === 1
    ? "Choose the type of food business you operate."
  : step === 2 ? "Grow your food business, reach more customers and deliver with MKH."
  : step === 3
    ? "Provide your business information."
  : step === 4
    ? "Create your vendor login credentials. We will send a confirmation code to your email."
  : step === 5
    ? "Enter the confirmation code sent by Supabase Auth to verify your email address."
  : step === 6
    ? "Tell us about the owner of this business."
  : step === 7
    ? "Verify your payout account."
  : step === 8
    ? "Complete online NIN verification and provide the required business and selfie evidence."
  : step === 9
    ? "Review everything before submission."
  :  "You're one step away from joining the Mammy Kitchen Hub marketplace."
}

</p>
{step === 2 && (
  <div data-mkh-vendor-benefits="step-2" className="relative z-10 mt-4 mb-1 w-full max-w-md space-y-2.5 text-left">
    <div className="flex items-center gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/70 bg-white/5 text-[#F5B301]">
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10h18l-2-6H5l-2 6Z"/><path d="M5 10v10h14V10M9 20v-6h6v6M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/></svg>
      </span>
      <span className="text-sm font-semibold leading-5 text-white sm:text-base">Get your own online store</span>
    </div>
    <div className="flex items-center gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/70 bg-white/5 text-[#F5B301]">
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM20 8v6M23 11h-6"/></svg>
      </span>
      <span className="text-sm font-semibold leading-5 text-white sm:text-base">Reach more customers in your area</span>
    </div>
    <div className="flex items-center gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/70 bg-white/5 text-[#F5B301]">
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="M8 15v-4M13 15V7M18 15V4"/></svg>
      </span>
      <span className="text-sm font-semibold leading-5 text-white sm:text-base">Grow your sales with MKH&apos;s delivery network</span>
    </div>
  </div>
)}

<div className="relative z-10 mt-5 w-full max-w-md rounded-3xl border border-white/90 bg-white/85 p-6 text-left text-[#0F172A] shadow-[0_18px_55px_rgba(130,75,31,0.10)] backdrop-blur-md">

  <h3 className="mb-4 font-bold text-[#0F172A]">
    Your Progress
  </h3>

  <div className="space-y-3 text-left">

    <div className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${step >= 1 ? "bg-emerald-50" : "bg-white"}`}>
      <span
        aria-hidden="true"
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-black ${
          step >= 1
            ? "border-emerald-500 bg-emerald-500 text-white"
            : "border-slate-400 bg-white text-transparent"
        }`}
      >
        {step >= 1 ? (
  <svg data-mkh-progress-checkmark="1" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
    <path d="M4 10.5 8 14.5 16 5.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
) : null}
      </span>
      <span className="text-sm font-semibold text-[#0F172A]">
        {step >= 1 ? "Done" : "Pending"} Vendor Type
      </span>
    </div>

    <div className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${step >= 2 ? "bg-emerald-50" : "bg-white"}`}>
      <span
        aria-hidden="true"
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-black ${
          step >= 2
            ? "border-emerald-500 bg-emerald-500 text-white"
            : "border-slate-400 bg-white text-transparent"
        }`}
      >
        {step >= 2 ? (
  <svg data-mkh-progress-checkmark="2" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
    <path d="M4 10.5 8 14.5 16 5.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
) : null}
      </span>
      <span className="text-sm font-semibold text-[#0F172A]">
        {step >= 2 ? "Done" : "Pending"} Kitchen Information
      </span>
    </div>

    <div className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${step >= 3 ? "bg-emerald-50" : "bg-white"}`}>
      <span
        aria-hidden="true"
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-black ${
          step >= 3
            ? "border-emerald-500 bg-emerald-500 text-white"
            : "border-slate-400 bg-white text-transparent"
        }`}
      >
        {step >= 3 ? (
  <svg data-mkh-progress-checkmark="3" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
    <path d="M4 10.5 8 14.5 16 5.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
) : null}
      </span>
      <span className="text-sm font-semibold text-[#0F172A]">
        {step >= 3 ? "Done" : "Pending"} Business Information
      </span>
    </div>

    <div className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${step >= 4 ? "bg-emerald-50" : "bg-white"}`}>
      <span
        aria-hidden="true"
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-black ${
          step >= 4
            ? "border-emerald-500 bg-emerald-500 text-white"
            : "border-slate-400 bg-white text-transparent"
        }`}
      >
        {step >= 4 ? (
  <svg data-mkh-progress-checkmark="4" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
    <path d="M4 10.5 8 14.5 16 5.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
) : null}
      </span>
      <span className="text-sm font-semibold text-[#0F172A]">
        {step >= 4 ? "Done" : "Pending"} Vendor Account
      </span>
    </div>

    <div className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${step >= 5 ? "bg-emerald-50" : "bg-white"}`}>
      <span
        aria-hidden="true"
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-black ${
          step >= 5
            ? "border-emerald-500 bg-emerald-500 text-white"
            : "border-slate-400 bg-white text-transparent"
        }`}
      >
        {step >= 5 ? (
  <svg data-mkh-progress-checkmark="5" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
    <path d="M4 10.5 8 14.5 16 5.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
) : null}
      </span>
      <span className="text-sm font-semibold text-[#0F172A]">
        {step >= 5 ? "Done" : "Pending"} Email Verification
      </span>
    </div>

    <div className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${step >= 6 ? "bg-emerald-50" : "bg-white"}`}>
      <span
        aria-hidden="true"
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-black ${
          step >= 6
            ? "border-emerald-500 bg-emerald-500 text-white"
            : "border-slate-400 bg-white text-transparent"
        }`}
      >
        {step >= 6 ? (
  <svg data-mkh-progress-checkmark="6" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
    <path d="M4 10.5 8 14.5 16 5.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
) : null}
      </span>
      <span className="text-sm font-semibold text-[#0F172A]">
        {step >= 6 ? "Done" : "Pending"} Owner Information
      </span>
    </div>

    <div className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${step >= 7 ? "bg-emerald-50" : "bg-white"}`}>
      <span
        aria-hidden="true"
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-black ${
          step >= 7
            ? "border-emerald-500 bg-emerald-500 text-white"
            : "border-slate-400 bg-white text-transparent"
        }`}
      >
        {step >= 7 ? (
  <svg data-mkh-progress-checkmark="7" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
    <path d="M4 10.5 8 14.5 16 5.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
) : null}
      </span>
      <span className="text-sm font-semibold text-[#0F172A]">
        {step >= 7 ? "Done" : "Pending"} Bank Verification
      </span>
    </div>

    <div className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${step >= 8 ? "bg-emerald-50" : "bg-white"}`}>
      <span
        aria-hidden="true"
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-black ${
          step >= 8
            ? "border-emerald-500 bg-emerald-500 text-white"
            : "border-slate-400 bg-white text-transparent"
        }`}
      >
        {step >= 8 ? (
  <svg data-mkh-progress-checkmark="8" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
    <path d="M4 10.5 8 14.5 16 5.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
) : null}
      </span>
      <span className="text-sm font-semibold text-[#0F172A]">
        {step >= 8 ? "Done" : "Pending"} KYC Verification
      </span>
    </div>

    <div className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${step >= 9 ? "bg-emerald-50" : "bg-white"}`}>
      <span
        aria-hidden="true"
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-black ${
          step >= 9
            ? "border-emerald-500 bg-emerald-500 text-white"
            : "border-slate-400 bg-white text-transparent"
        }`}
      >
        {step >= 9 ? (
  <svg data-mkh-progress-checkmark="9" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
    <path d="M4 10.5 8 14.5 16 5.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
) : null}
      </span>
      <span className="text-sm font-semibold text-[#0F172A]">
        {step >= 9 ? "Done" : "Pending"} Review Application
      </span>
    </div>

  </div>

</div>
        </div>

        {/* Right Side */}

        <div className="relative isolate overflow-hidden bg-white p-7 sm:p-10 lg:p-12 flex min-h-[640px] flex-col justify-center">
            {step > 1 && step < 10 && step !== 5 && (

  <button
    onClick={() => setStep(step - 1)}
    className="
      mb-8
      text-orange-500
      font-semibold
      text-left
    "
  >
    Previous Step
  </button>

)}


          {step === 1 && (

            <>

              <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 z-0 h-80 w-80 rounded-full bg-orange-200/40 blur-3xl" />

              <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 -left-24 z-0 h-72 w-72 rounded-full bg-amber-100/80 blur-3xl" />



              <div className="relative z-10 mx-auto flex w-full max-w-lg flex-col items-center">



                <div className="mb-8 flex w-full justify-center">

                  <div className="w-full max-w-[380px] rounded-3xl border border-orange-100 bg-white p-3 shadow-[0_16px_45px_rgba(183,89,25,0.10)]">

                    <Image

                      src="/logo.png"

                      alt="Mammy Kitchen Hub"

                      width={700}

                      height={280}

                      priority

                      className="h-auto w-full object-contain"

                    />

                  </div>

                </div>



                <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-orange-200/80 bg-orange-50 px-4 py-2 text-[11px] font-extrabold tracking-[0.2em] text-orange-700">

                  <span className="h-2 w-2 animate-pulse rounded-full bg-orange-500 shadow-[0_0_0_4px_rgba(249,115,22,0.12)]" />

                  MKH VENDOR ONBOARDING

                </div>



                <div className="mb-8 flex items-center justify-center gap-2.5">

                  <span className="h-2.5 w-11 rounded-full bg-orange-500 shadow-[0_3px_10px_rgba(249,115,22,0.25)]" />

                  <span className="h-2.5 w-2.5 rounded-full bg-orange-200" />

                  <span className="h-2.5 w-2.5 rounded-full bg-orange-200" />

                  <span className="h-2.5 w-2.5 rounded-full bg-orange-200" />

                  <span className="h-2.5 w-2.5 rounded-full bg-orange-200" />

                  <span className="h-2.5 w-2.5 rounded-full bg-orange-200" />

                </div>



                <h1 className="mb-4 text-center text-4xl font-extrabold tracking-tight text-slate-950 sm:text-5xl">

                  Welcome to <span className="text-orange-500">MKH</span>

                </h1>



                <p className="max-w-md text-center text-lg leading-relaxed text-slate-500 sm:text-xl">

                  Bring your kitchen to the table. Set up your business profile through a simple guided process and take your first step with Mammy Kitchen Hub.

                </p>



                <div className="mt-8 flex flex-wrap justify-center gap-2">

                  <span className="rounded-full border border-orange-100 bg-white/90 px-4 py-2 text-sm font-semibold text-slate-600 shadow-sm">

                    Kitchen details

                  </span>

                  <span className="rounded-full border border-orange-100 bg-white/90 px-4 py-2 text-sm font-semibold text-slate-600 shadow-sm">

                    Owner information

                  </span>

                  <span className="rounded-full border border-orange-100 bg-white/90 px-4 py-2 text-sm font-semibold text-slate-600 shadow-sm">

                    Verification

                  </span>

                </div>



                <button

                  onClick={() => setStep(2)}

                  className="group mt-10 flex w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-orange-500 via-orange-500 to-amber-500 px-6 py-5 text-lg font-extrabold text-white shadow-[0_14px_30px_rgba(234,88,12,0.25)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_20px_40px_rgba(234,88,12,0.32)] active:translate-y-0 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-orange-200"

                >

                  <span>Get Started</span>

                  <span aria-hidden="true" className="inline-flex">
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="h-6 w-6 transition-transform duration-300 group-hover:translate-x-1"
  >
    <path d="M5 12h14" />
    <path d="m13 6 6 6-6 6" />
  </svg>
</span>

                </button>



                <p className="mt-5 text-center text-sm font-medium text-slate-400">

                  Your application, guided one step at a time.

                </p>



              </div>

            </>

          )}

        {step === 2 && (

  <div className="relative z-10 mx-auto w-full max-w-xl">

    <div className="mb-8 flex items-center gap-2.5">

      <div className="h-2.5 w-10 rounded-full bg-orange-500 shadow-[0_2px_8px_rgba(234,88,12,0.20)]" />
      <div className="h-2.5 w-10 rounded-full bg-orange-500 shadow-[0_2px_8px_rgba(234,88,12,0.20)]" />
      <div className="h-2.5 w-2.5 rounded-full bg-orange-200" />
      <div className="h-2.5 w-2.5 rounded-full bg-orange-200" />
      <div className="h-2.5 w-2.5 rounded-full bg-orange-200" />
      <div className="h-2.5 w-2.5 rounded-full bg-orange-200" />

    </div>

    <div className="mb-3 inline-flex w-fit items-center rounded-full border border-[#D4AF37]/50 bg-white px-3 py-1.5 text-[10px] font-extrabold tracking-[0.18em] text-[#F97316]">CHOOSE YOUR BUSINESS CATEGORY</div><h1 className="mb-3 text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">
      Select Your Kitchen Type
    </h1>

    <p className="mb-8 text-base leading-relaxed text-slate-500">
      Choose the category that best represents the food business you operate.
    </p>

    <div className="space-y-4">

      <button
        onClick={() => {

  setVendorData({
    ...vendorData,
    vendorType: "Kitchen / Restaurant"
  });

  setStep(3);

}}
        className="group relative w-full overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 text-left shadow-[0_5px_18px_rgba(15,23,42,0.05)] transition-all duration-300 hover:-translate-y-1 hover:border-orange-400 hover:bg-orange-50/30 hover:shadow-[0_18px_40px_rgba(249,115,22,0.13)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-orange-100 sm:p-6"
      >
        <h3 className="flex items-center gap-4 text-lg font-bold text-slate-900 sm:text-xl">
  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#0F172A]/[0.04] text-[#F97316] ring-1 ring-[#D4AF37]/55 transition-transform duration-300 group-hover:scale-105">
    <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 11a3.5 3.5 0 0 1 3-3.5A4.1 4.1 0 0 1 16 7a3.5 3.5 0 0 1 3 4v3H5v-3Z" />
      <path d="M5 14h14v4H5z" />
      <path d="M8 18v2m8-2v2M10 5V3m4 2V3" />
    </svg>
  </span>
  <span className="min-w-0 flex-1">Kitchen / Restaurant</span>
  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-slate-300 transition-transform duration-300 group-hover:translate-x-1 group-hover:text-[#F97316]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m9 18 6-6-6-6" />
  </svg>
</h3>

        <p className="mt-3 pl-[4.5rem] text-sm leading-6 text-slate-500 sm:text-base">
          Restaurants, cloud kitchens, catering services.
        </p>
      </button>

      <button
        onClick={() => {

  setVendorData({
    ...vendorData,
    vendorType: "Home Food Vendor"
  });

  setStep(3);

}}
        className="group relative w-full overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 text-left shadow-[0_5px_18px_rgba(15,23,42,0.05)] transition-all duration-300 hover:-translate-y-1 hover:border-orange-400 hover:bg-orange-50/30 hover:shadow-[0_18px_40px_rgba(249,115,22,0.13)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-orange-100 sm:p-6"
      >
        <h3 className="flex items-center gap-4 text-lg font-bold text-slate-900 sm:text-xl">
  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#0F172A]/[0.04] text-[#F97316] ring-1 ring-[#D4AF37]/55 transition-transform duration-300 group-hover:scale-105">
    <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m3 10 9-7 9 7" />
      <path d="M5 9.5V21h14V9.5" />
      <path d="M9 21v-7h6v7" />
    </svg>
  </span>
  <span className="min-w-0 flex-1">Home Food Vendor</span>
  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-slate-300 transition-transform duration-300 group-hover:translate-x-1 group-hover:text-[#F97316]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m9 18 6-6-6-6" />
  </svg>
</h3>

        <p className="mt-3 pl-[4.5rem] text-sm leading-6 text-slate-500 sm:text-base">
          Small-scale food sellers operating from home.
        </p>
      </button>

      <button
        onClick={() => {

  setVendorData({
    ...vendorData,
    vendorType: "Drinks & Beverages"
  });

  setStep(3);

}}
        className="group relative w-full overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 text-left shadow-[0_5px_18px_rgba(15,23,42,0.05)] transition-all duration-300 hover:-translate-y-1 hover:border-orange-400 hover:bg-orange-50/30 hover:shadow-[0_18px_40px_rgba(249,115,22,0.13)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-orange-100 sm:p-6"
      >
        <h3 className="flex items-center gap-4 text-lg font-bold text-slate-900 sm:text-xl">
  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#0F172A]/[0.04] text-[#F97316] ring-1 ring-[#D4AF37]/55 transition-transform duration-300 group-hover:scale-105">
    <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 3h10l-1.5 18h-7L7 3Z" />
      <path d="M8 13h8M12 3V1" />
      <path d="M18 6c2 1 2 3 0 4" />
    </svg>
  </span>
  <span className="min-w-0 flex-1">Drinks &amp; Beverages</span>
  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-slate-300 transition-transform duration-300 group-hover:translate-x-1 group-hover:text-[#F97316]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m9 18 6-6-6-6" />
  </svg>
</h3>

        <p className="mt-3 pl-[4.5rem] text-sm leading-6 text-slate-500 sm:text-base">
          Smoothies, cocktails, juice bars and beverage vendors.
        </p>
      </button>

    </div>

  </div>

)}
{step === 3 && (
  <section className="w-full">
    <div className="mb-7 flex items-center justify-between gap-4">
      <div>
        <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#F97316]">Vendor onboarding  -  03 / 10</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#0F172A] sm:text-4xl">Business Information</h1>
        <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">Add your business contact details and confirm its real-world location before continuing.</p>
      </div>
      <div className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/40 bg-[#FFF8E9] text-[#0F172A] sm:flex">
        <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 10.5 12 3l9 7.5" /><path d="M5.5 9.5V21h13V9.5" /><path d="M9 21v-7h6v7" />
        </svg>
      </div>
    </div>

    <div className="mb-6 flex items-center gap-2" aria-label="Onboarding progress, step 3 of 10">
      <span className="h-2.5 w-9 rounded-full bg-[#F97316]" />
      <span className="h-2.5 w-9 rounded-full bg-[#F97316]" />
      <span className="h-2.5 w-9 rounded-full bg-[#F97316]" />
      <span className="h-2.5 w-2.5 rounded-full bg-[#D4AF37]/50" />
      <span className="h-2.5 w-2.5 rounded-full bg-[#D4AF37]/50" />
      <span className="h-2.5 w-2.5 rounded-full bg-[#D4AF37]/50" />
      <span className="ml-2 text-xs font-semibold text-slate-400">Vendor type: {vendorData.vendorType}</span>
    </div>

    <div className="space-y-5 rounded-[1.75rem] border border-slate-200 bg-white p-4 shadow-[0_18px_50px_rgba(15,23,42,0.07)] sm:p-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-2 block text-xs font-bold text-[#0F172A]">Business / Kitchen Name</span>
          <input
            value={vendorData.kitchenName}
            onChange={(e) => setVendorData({ ...vendorData, kitchenName: e.target.value })}
            placeholder="Enter your business name"
            autoComplete="organization"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none transition placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10"
          />
        </label>
        <label className="block">
          <span className="mb-2 block text-xs font-bold text-[#0F172A]">Business Phone Number</span>
          <input
            type="tel"
            value={vendorData.phone}
            onChange={(e) => setVendorData({ ...vendorData, phone: e.target.value })}
            placeholder="e.g. 08012345678"
            autoComplete="tel"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none transition placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10"
          />
        </label>
        <label className="block sm:col-span-2">
          <span className="mb-2 block text-xs font-bold text-[#0F172A]">Business Email Address</span>
          <input
            type="email"
            value={vendorData.email}
            onChange={(e) => setVendorData({ ...vendorData, email: e.target.value })}
            placeholder="you@yourbusiness.com"
            autoComplete="email"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none transition placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10"
          />
        </label>
      </div>

      <div className="border-t border-slate-100 pt-5">
        <BusinessLocationSelector
          onVerified={(result) => {
            setLocationVerified(result.verified);
            setVerifiedBusinessLocation(result.verified && result.googlePlaceId && result.localityId &&
              Number.isFinite(result.latitude) && Number.isFinite(result.longitude)
              ? {
                  googlePlaceId: result.googlePlaceId,
                  latitude: Number(result.latitude),
                  longitude: Number(result.longitude),
                  localityId: result.localityId,
                  localityName: result.localityName || "",
                  lcdaName: result.lcdaName || "",
                  lgaName: result.lgaName || "",
                }
              : null);
            setVendorData((current) => ({ ...current, address: result.verified ? result.address : "" }));
          }}
        />
      </div>

      <div className="border-t border-slate-100 pt-5">
        <button
          type="button"
          disabled={!locationVerified || !vendorData.address.trim()}
          onClick={() => {
            if (!locationVerified || !vendorData.address.trim()) {
              alert("Verify your Google Maps address and confirm an active MKH locality before continuing.");
              return;
            }
            continueToAccountSetup();
          }}
          className="group flex w-full items-center justify-center gap-3 rounded-xl bg-gradient-to-r from-[#F97316] to-[#D4AF37] px-5 py-4 text-sm font-extrabold text-white shadow-[0_12px_28px_rgba(249,115,22,0.22)] transition hover:-translate-y-0.5 hover:shadow-[0_16px_34px_rgba(249,115,22,0.28)] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
        >
          <span>Continue to Account Setup</span>
          <svg viewBox="0 0 24 24" className="h-5 w-5 transition-transform group-hover:translate-x-1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>
        </button>
        <p className="mt-3 text-center text-[11px] leading-5 text-slate-400">Your location must be selected from Google Maps and matched to an active locality in the MKH territory database.</p>
      </div>
    </div>
  </section>
)}{step === 4 && (

  <div>

    <div className="mb-8">

  <div className="flex justify-between mb-2">

    <span className="text-sm font-medium">
      Onboarding Progress
    </span>

    <span className="text-sm font-bold text-orange-500">
      {progress}%
    </span>

  </div>

  <div
    className="
      w-full
      h-3
      bg-gray-200
      rounded-full
      overflow-hidden
    "
  >

    <div
      className="
        h-full
        bg-orange-500
        transition-all
        duration-700
      "
      style={{
        width: `${progress}%`
      }}
    />

  </div>

  <p className="text-gray-500 text-sm mt-2">

    {stepTitles[step]}

  </p>

</div>


    <h1 className="text-4xl font-bold mb-3">
      Create Vendor Account
    </h1>

    <p className="text-gray-500 mb-8">
      Create your MKH login credentials.
    </p>

    <div className="space-y-4">

      <GoogleSignInButton
        flow="vendor"
        onBeforeRedirect={() => {
          if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(vendorData.storeSlug) || !vendorData.storeSlug) {
            alert("Please choose a valid store URL before continuing with Google.");
            return false;
          }
          if (slugAvailable !== true) {
            alert("Please wait until the store URL is confirmed as available before continuing with Google.");
            return false;
          }
          const draft = {
            vendorType: vendorData.vendorType,
            kitchenName: vendorData.kitchenName,
            phone: vendorData.phone,
            address: vendorData.address,
            ownerName: vendorData.ownerName,
            ownerPhone: vendorData.ownerPhone,
            ownerEmail: vendorData.ownerEmail,
            storeSlug: vendorData.storeSlug,
          };
          window.sessionStorage.setItem(
            "mkh-vendor-onboarding-oauth-draft",
            JSON.stringify(draft)
          );
          return true;
        }}
      />
      <div className="flex items-center gap-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">
        <span className="h-px flex-1 bg-slate-200" />
        <span>Or create an email and password</span>
        <span className="h-px flex-1 bg-slate-200" />
      </div>

      <input
        placeholder="Choose your store URL (e.g. mamas-kitchen)"
        value={vendorData.storeSlug} maxLength={80}
       onChange={(e) => {
         const slug = e.target.value.slice(0, 80)
           .normalize("NFKD")
           .toLowerCase()
           .trim()
           .replace(/[^a-z0-9\s-]/g, "")
           .replace(/\s+/g, "-")
           .replace(/-+/g, "-")
           .replace(/^-|-$/g, "");
         setVendorData((current) => ({ ...current, storeSlug: slug }));
       }}
        className="w-full rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[15px] text-[#0F172A] shadow-sm outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10"
      />
<div
  className="rounded-3xl border border-[#D4AF37]/35 bg-[#FFF8EF] p-5 text-sm text-[#0F172A] shadow-sm"
>

  <div>
    Your proposed store link
  </div>

  <div className="font-bold text-orange-600 mt-1">
    https://mammykitchenhub.com/store/
    {vendorData.storeSlug || "your-store"}
  </div>
<div
  className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_12px_32px_rgba(15,23,42,0.06)]"
>

  <div className="font-bold text-lg mb-3">
    Store Preview
  </div>

  <div className="font-semibold text-orange-600">
    {vendorData.kitchenName || "Your Kitchen"}
  </div>

  <div className="text-sm text-gray-500 mt-1">
    https://mammykitchenhub.com/store/
    {vendorData.storeSlug || "your-store"}
  </div>

  <div className="mt-4 space-y-2 text-sm">

    <div>Email verified</div>

    <div>Phone verified</div>

    <div>Ready for MKH review</div>

  </div>

</div>
  {slugAvailable === true && (

    <div className="text-green-600 mt-2">

      Store URL is available

    </div>

  )}

  {slugAvailable === false && (

    <div className="text-red-600 mt-2">

      Store URL is already taken

    </div>

  )}

</div>

      <div className="relative">

  <input
    type={showPassword ? "text" : "password"}
    placeholder="Create a password"
    value={vendorData.password}
    onChange={(e)=>
      setVendorData({
        ...vendorData,
        password: e.target.value
      })
    }
    className="
      w-full
      border
      p-4
      rounded-xl
      pr-14
    "
  />

  <button
    type="button"
    onClick={() =>
      setShowPassword(!showPassword)
    }
    className="
      absolute
      right-4
      top-1/2
      -translate-y-1/2
      text-gray-500
    "
  >
    {showPassword ? "Hide" : "Show"}
  </button>

</div>

      <div className="relative">

  <input
    type={showConfirmPassword ? "text" : "password"}
    placeholder="Confirm Password"
    value={vendorData.confirmPassword}
    onChange={(e)=>
      setVendorData({
        ...vendorData,
        confirmPassword: e.target.value
      })
    }
    className="
      w-full
      border
      p-4
      rounded-xl
      pr-14
    "
  />

  <button
    type="button"
    onClick={() =>
      setShowConfirmPassword(
        !showConfirmPassword
      )
    }
    className="
      absolute
      right-4
      top-1/2
      -translate-y-1/2
      text-gray-500
    "
  >
    {showConfirmPassword ? "Hide" : "Show"}
  </button>

</div>


      <div
  className="
    bg-gray-100
    rounded-full
    h-2
    overflow-hidden
  "
>

  <div
    className={`
      h-full
      transition-all
      ${
        vendorData.password.length < 6
          ? "w-1/4 bg-red-500"
          : vendorData.password.length < 8
          ? "w-2/4 bg-yellow-500"
          : vendorData.password.length < 12
          ? "w-3/4 bg-blue-500"
          : "w-full bg-green-500"
      }
    `}
  />

</div>

<p className="text-sm text-gray-500">

  {
    vendorData.password.length < 6
      ? "Weak password"
      : vendorData.password.length < 8
      ? "Fair password"
      : vendorData.password.length < 12
      ? "Strong password"
      : "Very strong password"
  }

</p>

{vendorData.confirmPassword && (

  <p
    className={`text-sm font-medium ${
      vendorData.password === vendorData.confirmPassword
        ? "text-green-600"
        : "text-red-600"
    }`}
  >

    {
      vendorData.password === vendorData.confirmPassword
        ? "Passwords match"
        : "Passwords do not match"
    }

  </p>

)}
      <button
        disabled={creatingAccount}
        onClick={async () => {
          if (creatingAccount) return;
          if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(vendorData.storeSlug) || !vendorData.storeSlug) {
            alert("Please choose a valid store URL before creating your vendor account.");
            return;
          }

          if (vendorData.password.length < 8) {
            alert("Please use a password with at least 8 characters.");
            return;
          }
          if (vendorData.password !== vendorData.confirmPassword) {
            alert("Passwords do not match.");
            return;
          }

          setCreatingAccount(true);
          try {
            const slugResponse = await fetch("/api/vendor-onboarding/store-slug", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              cache: "no-store",
              body: JSON.stringify({ slug: vendorData.storeSlug }),
            });
            const slugResult = await slugResponse.json().catch(() => ({}));
            if (!slugResponse.ok || slugResult?.success !== true || slugResult.available !== true) {
              throw new Error(slugResult?.message || "That store URL is no longer available. Choose another URL and try again.");
            }

            assertVendorOnboardingWritesAllowed();
            const { data, error } = await supabase.auth.signUp({
              email: vendorData.email.trim().toLowerCase(),
              password: vendorData.password,
            });
            if (error) throw error;
            if (!data.user?.id || (Array.isArray(data.user.identities) && data.user.identities.length === 0)) {
              throw new Error("We could not create a new account with this email. Please sign in to your existing account or contact MKH Support.");
            }

            setVendorData((current) => ({ ...current, authUserId: data.user!.id }));
            if (data.session || data.user.email_confirmed_at) {
              setStep(6);
            } else {
              setStep(5);
            }
          } catch (error) {
            alert(error instanceof Error ? error.message : "Unable to create the vendor account. Please try again.");
          } finally {
            setCreatingAccount(false);
          }
        }}
        className="group flex w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-[#F97316] to-[#D4AF37] px-6 py-4 text-base font-extrabold text-white shadow-[0_12px_26px_rgba(249,115,22,0.22)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_34px_rgba(249,115,22,0.25)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#D4AF37]/25 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {creatingAccount ? "Creating account..." : "Create Account & Send Confirmation Code"}
      </button>

    </div>

  </div>

)}
{step === 5 && (

  <div>

    {/* Progress */}

    <div className="mb-7 flex items-center gap-2.5">

      <div className="h-2.5 w-8 rounded-full bg-[#F97316]" />
      <div className="h-2.5 w-8 rounded-full bg-[#F97316]" />
      <div className="h-2.5 w-8 rounded-full bg-[#F97316]" />
      <div className="h-2.5 w-8 rounded-full bg-[#F97316]" />
      <div className="h-2.5 w-2.5 rounded-full bg-[#D4AF37]/55" />
      <div className="h-2.5 w-2.5 rounded-full bg-[#D4AF37]/55" />

    </div>

    <button
      onClick={() => setStep(3)}
      className="hidden"
    >

    </button>

    <p className="mb-2 text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#F97316]">EMAIL VERIFICATION / STEP 05</p>

<h1 className="mb-3 text-3xl font-extrabold tracking-tight text-[#0F172A] sm:text-4xl">
      Verify Email Address
    </h1>

    <p className="mb-7 max-w-xl text-sm leading-6 text-slate-500">
      Enter the verification code sent to your email.
    </p>

    <div className="space-y-5 rounded-[1.75rem] border border-slate-200 bg-white p-5 shadow-[0_18px_50px_rgba(15,23,42,0.07)] sm:p-6">

      <p className="mb-2 text-xs font-extrabold uppercase tracking-[0.12em] text-slate-500">Email address</p>
<input
        value={vendorData.email}
        readOnly
        className="w-full rounded-xl border border-slate-200 bg-slate-100 px-4 py-4 text-sm font-semibold text-[#0F172A] outline-none transition"
      />

      <p className="mb-2 text-xs font-extrabold uppercase tracking-[0.12em] text-slate-500">6-digit verification code</p>
<input
        type="text" placeholder="Enter the 6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label="Email verification code"
        value={emailOtp}
        onChange={(e)=>
          setEmailOtp(e.target.value)
        }
        className="w-full rounded-xl border border-slate-200 bg-white px-4 py-4 text-lg font-bold tracking-[0.35em] text-[#0F172A] outline-none transition placeholder:tracking-normal placeholder:font-normal placeholder:text-slate-400 focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10"
      />

      <button
        disabled={emailOtp.trim().length < 6}
        onClick={async () => {
          const token = emailOtp.trim();
          if (!/^\d{6}$/.test(token)) {
            alert("Enter the six-digit confirmation code from your email.");
            return;
          }
          try {
            assertVendorOnboardingWritesAllowed();
            const { data, error } = await supabase.auth.verifyOtp({
              email: vendorData.email.trim().toLowerCase(),
              token,
              type: "signup",
            });
            if (error) throw error;
            if (!data.user?.email_confirmed_at || !data.session) {
              throw new Error("Email confirmation could not be completed. Request a new code and try again.");
            }
            setEmailOtp("");
            alert("Email address verified successfully.");
            setStep(6);
          } catch (error) {
            alert(error instanceof Error ? error.message : "The email confirmation code is invalid or expired.");
          }
        }}
        className="group flex w-full items-center justify-center rounded-xl bg-gradient-to-r from-[#F97316] to-[#D4AF37] px-5 py-4 text-sm font-extrabold text-white shadow-[0_12px_28px_rgba(249,115,22,0.20)] transition hover:-translate-y-0.5 hover:shadow-[0_16px_34px_rgba(249,115,22,0.25)]"
      >
        Verify Email
      </button>

      <button
        disabled={resendingEmailCode}
        onClick={resendEmailConfirmation}
        className="w-full rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-sm font-bold text-slate-700 transition hover:border-[#D4AF37] hover:bg-[#FFF9EF] focus:outline-none focus:ring-4 focus:ring-[#D4AF37]/15"
      >
        {resendingEmailCode ? "Sending..." : "Resend confirmation code"}
      </button>

    </div>

  </div>

)}
{step === 6 && (

  <div>

    <div className="flex gap-3 mb-8">

      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-200" />
      <div className="w-4 h-4 rounded-full bg-orange-200" />

    </div>

    <h1 className="text-4xl font-bold mb-3">
      Owner Information
    </h1>

    <p className="text-gray-500 mb-8">
      Tell us about the owner of this business.
    </p>

    <div className="space-y-4">

      <input
        value={vendorData.ownerName}
        onChange={(e)=>
          setVendorData({
            ...vendorData,
            ownerName:e.target.value
          })
        }
        placeholder="Owner Full Name"
        className="w-full rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[15px] text-[#0F172A] shadow-sm outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10"
      />

      <input
        value={vendorData.ownerPhone}
        onChange={(e)=>
          setVendorData({
            ...vendorData,
            ownerPhone:e.target.value
          })
        }
        placeholder="Owner Phone Number"
        className="w-full rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[15px] text-[#0F172A] shadow-sm outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10"
      />

      <input
        value={vendorData.ownerEmail}
        onChange={(e)=>
          setVendorData({
            ...vendorData,
            ownerEmail:e.target.value
          })
        }
        placeholder="Owner Email Address"
        className="w-full rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[15px] text-[#0F172A] shadow-sm outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10"
      />

      <button
        onClick={() => setStep(7)}
        className="group flex w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-[#F97316] to-[#D4AF37] px-6 py-4 text-base font-extrabold text-white shadow-[0_12px_26px_rgba(249,115,22,0.22)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_34px_rgba(249,115,22,0.25)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#D4AF37]/25 disabled:cursor-not-allowed disabled:opacity-60"
      >
        Continue
      </button>

    </div>

  </div>

)}
{step === 7 && (
  <div>
    <div className="flex gap-3 mb-8">
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-200" />
    </div>

    <h1 className="text-4xl font-bold mb-3">Bank Account Verification</h1>
    <p className="text-gray-500 mb-8">
      We&apos;ll pay your approved earnings into this account. Paystack will verify the account and create a secure payout beneficiary.
    </p>

    <div className="space-y-4">
      <select
        value={vendorData.bankCode}
        onChange={(e) => {
          setVendorData((previous) => ({ ...previous, bankCode: e.target.value, accountName: "" }));
          setBankAccountVerified(false);
        }}
        disabled={paystackBanksLoading}
        className="w-full rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[15px] text-[#0F172A] shadow-sm outline-none transition hover:border-slate-300 focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10 disabled:opacity-60"
      >
        <option value="">{paystackBanksLoading ? "Loading banks..." : "Select Bank"}</option>
        {paystackBanks.map((bank) => (
          <option key={bank.code} value={bank.code}>{bank.name}</option>
        ))}
      </select>

      {paystackBanksError && (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {paystackBanksError}
        </div>
      )}

      <input
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        value={vendorData.accountNumber}
        onChange={(e) => {
          const accountNumber = e.target.value.replace(/\D/g, "").slice(0, 10);
          setVendorData((previous) => ({ ...previous, accountNumber, accountName: "" }));
          setBankAccountVerified(false);
        }}
        placeholder="10-digit Account Number"
        className="w-full rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[15px] text-[#0F172A] shadow-sm outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10"
      />

      <div className="border p-4 rounded-xl bg-gray-50">
        <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">Paystack account-name verification</div>
        <div className="font-semibold text-gray-900">
          {vendorData.accountName || "Verified account name appears here"}
        </div>
        {bankAccountVerified && (
          <p className="mt-2 text-sm font-medium text-emerald-700">
            Bank account verified. Paystack recipient created and beneficiary details securely saved.
          </p>
        )}
      </div>

      <button
        type="button"
        disabled={verifyingAccount || paystackBanksLoading || !vendorData.bankCode || !/^\d{10}$/.test(vendorData.accountNumber)}
        onClick={async () => {
          if (!vendorData.bankCode || !/^\d{10}$/.test(vendorData.accountNumber)) {
            alert("Select a bank and enter a valid 10-digit account number.");
            return;
          }
          setVerifyingAccount(true);
          setBankAccountVerified(false);
          try {
            const response = await fetch("/api/vendor-onboarding/bank-account", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              cache: "no-store",
              body: JSON.stringify({
                action: "verify_account",
                email: vendorData.email,
                bank_code: vendorData.bankCode,
                account_number: vendorData.accountNumber,
              }),
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok || result?.success !== true || !result?.bankAccount?.account_name) {
              alert(result?.message || "Unable to verify and securely save this bank account.");
              return;
            }
            setVendorData((previous) => ({ ...previous, accountName: result.bankAccount.account_name }));
            setBankAccountVerified(true);
          } catch (error) {
            console.error("Vendor bank verification request failed:", error);
            alert("Unable to verify the bank account. Please retry.");
          } finally {
            setVerifyingAccount(false);
          }
        }}
        className="group flex w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-[#F97316] to-[#D4AF37] px-6 py-4 text-base font-extrabold text-white shadow-[0_12px_26px_rgba(249,115,22,0.22)] transition-all duration-200 hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {verifyingAccount ? "Verifying and saving..." : "Verify Bank Account"}
      </button>

      <button
        type="button"
        disabled={!bankAccountVerified || verifyingAccount}
        onClick={() => {
          if (!bankAccountVerified) {
            alert("Verify and securely save your bank account before continuing.");
            return;
          }
          setStep(8);
        }}
        className="group flex w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-[#F97316] to-[#D4AF37] px-6 py-4 text-base font-extrabold text-white shadow-[0_12px_26px_rgba(249,115,22,0.22)] transition-all duration-200 hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60"
      >
        Continue
      </button>
    </div>
  </div>
)}

{step === 8 && (

  <div>

    <div className="flex gap-3 mb-8">

      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />

    </div>

    <h1 className="text-4xl font-bold mb-3">
      KYC Verification
    </h1>

    <p className="text-gray-500 mb-8">
      Complete online identity verification, then provide the required business and selfie evidence.
    </p>

    <div className="space-y-4">

     {vendorData.vendorType === "Kitchen / Restaurant" && (

  <div>

    <label className="font-semibold">
      CAC Certificate
    </label>

    <input
      type="file"
      accept=".pdf,.png,.jpg,.jpeg"
      onChange={(e)=>
        setVendorData({

          ...vendorData,

          cacFile:
            e.target.files?.[0] || null

        })
      }
      className="w-full rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[15px] text-[#0F172A] shadow-sm outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10"
    />

  </div>

)}

      <section className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5">
        <div>
          <p className="text-sm font-extrabold text-[#0F172A]">Online NIN Verification</p>
          <p className="mt-1 text-xs leading-5 text-amber-900">Development testing is restricted to the synthetic Youverify sandbox identity. Do not enter your own NIN or any other real person&apos;s NIN here. Live NIN verification is not enabled in this build.</p>
        </div>

        <label className="block">
          <span className="mb-2 block text-xs font-bold text-[#0F172A]">Who is being verified?</span>
          <select
            value={ninSubjectType}
            onChange={(event) => {
              setNinSubjectType(event.target.value as "owner" | "authorized_representative");
              setNinVerification(null);
              setNinVerificationId("");
              setNinError("");
            }}
            className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-[#0F172A] outline-none focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10"
          >
            <option value="owner">Business owner</option>
            <option value="authorized_representative">Authorised representative</option>
          </select>
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-2 block text-xs font-bold text-[#0F172A]">Verified person&apos;s first name</span>
            <input value={ninFirstName} onChange={(event) => { setNinFirstName(event.target.value); setNinVerification(null); setNinVerificationId(""); }} autoComplete="off" className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10" />
          </label>
          <label className="block">
            <span className="mb-2 block text-xs font-bold text-[#0F172A]">Verified person&apos;s surname</span>
            <input value={ninLastName} onChange={(event) => { setNinLastName(event.target.value); setNinVerification(null); setNinVerificationId(""); }} autoComplete="off" className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10" />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-2 block text-xs font-bold text-[#0F172A]">Date of birth</span>
            <input type="date" value={ninDateOfBirth} onChange={(event) => { setNinDateOfBirth(event.target.value); setNinVerification(null); setNinVerificationId(""); }} className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10" />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-2 block text-xs font-bold text-[#0F172A]">Synthetic sandbox NIN (11 digits)</span>
            <input
              inputMode="numeric"
              autoComplete="off"
              maxLength={11}
              value={ninNumber}
              onChange={(event) => { setNinNumber(event.target.value.replace(/\D/g, "").slice(0, 11)); setNinVerification(null); setNinVerificationId(""); }}
              placeholder="11111111111 â€” Youverify sandbox test identity"
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10"
            />
          </label>
        </div>

        <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-5 text-slate-700">
          <input type="checkbox" checked={ninConsentAccepted} onChange={(event) => { setNinConsentAccepted(event.target.checked); setNinVerification(null); setNinVerificationId(""); }} className="mt-1 h-4 w-4 accent-orange-500" />
          <span>I confirm that the person being verified has given consent for MKH to send their NIN and the entered comparison details to Youverify for identity verification. I understand that this screen currently accepts only synthetic sandbox test data.</span>
        </label>

        <button
          type="button"
          disabled={verifyingNin || !/^\d{11}$/.test(ninNumber) || !ninFirstName.trim() || !ninLastName.trim() || !ninDateOfBirth || !ninConsentAccepted}
          onClick={async () => {
            if (verifyingNin) return;
            setVerifyingNin(true);
            setNinError("");
            setNinVerification(null);
            setNinVerificationId("");
            try {
              const response = await fetch("/api/vendor-onboarding/nin", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                cache: "no-store",
                body: JSON.stringify({
                  nin: ninNumber,
                  first_name: ninFirstName.trim(),
                  last_name: ninLastName.trim(),
                  date_of_birth: ninDateOfBirth,
                  subject_type: ninSubjectType,
                  consent_accepted: true,
                  consent_version: "MKH-NIN-CONSENT-v1",
                }),
              });
              const result = await response.json().catch(() => ({}));
              if (!response.ok || result?.success !== true || !result?.identity_verification?.id) {
                throw new Error(result?.message || "Online NIN verification could not be completed.");
              }
              const verification = result.identity_verification;
              setNinVerificationId(String(verification.id));
              setNinVerification({
                id: String(verification.id),
                status: String(verification.status || "requires_review"),
                environment: verification.environment === "live" ? "live" : "sandbox",
                all_validation_passed: verification.all_validation_passed === true,
                approvable_for_live_onboarding: verification.approvable_for_live_onboarding === true,
                message: String(result.message || "Identity check completed."),
              });
              setNinNumber("");
            } catch (error) {
              setNinError(error instanceof Error ? error.message : "Online NIN verification failed. Please try again.");
            } finally {
              setVerifyingNin(false);
            }
          }}
          className="flex w-full items-center justify-center rounded-xl bg-[#0F172A] px-5 py-3.5 text-sm font-extrabold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {verifyingNin ? "Verifying with Youverify..." : "Verify NIN Online"}
        </button>

        {ninError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-700">{ninError}</p>}
        {ninVerification && (
          <div role="status" className={`rounded-xl border p-4 ${ninVerification.status === "verified" && ninVerification.all_validation_passed ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
            <p className="text-sm font-extrabold text-slate-900">{ninVerification.status === "verified" && ninVerification.all_validation_passed ? "Sandbox comparison passed" : "Identity check requires review"}</p>
            <p className="mt-1 text-xs leading-5 text-slate-700">Environment: {ninVerification.environment}. All comparisons passed: {ninVerification.all_validation_passed ? "Yes" : "No"}.</p>
            <p className="mt-2 text-xs leading-5 text-amber-900">{ninVerification.message} A sandbox result is for development testing only and cannot approve a real vendor.</p>
          </div>
        )}
      </section>

      <div>
<div>

  <label className="font-semibold">
    Kitchen Photo
  </label>

  <input
    type="file"
    accept=".png,.jpg,.jpeg"
    onChange={(e)=>
      setVendorData({

        ...vendorData,

        kitchenPhoto:
          e.target.files?.[0] || null

      })
    }
    className="w-full rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[15px] text-[#0F172A] shadow-sm outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10"
  />

  <p className="text-sm text-gray-500 mt-2">
    Upload a clear photo of your kitchen or food preparation area.
  </p>

</div>

        <label className="font-semibold">
          Selfie Verification
        </label>

        <input
          type="file"
          accept=".png,.jpg,.jpeg"
          onChange={(e)=>
            setVendorData({

              ...vendorData,

              selfieFile:
                e.target.files?.[0] || null

            })
          }
          className="w-full rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[15px] text-[#0F172A] shadow-sm outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#F97316] focus:ring-4 focus:ring-[#F97316]/10"
        />

      </div>

      <button
        disabled={!ninVerificationId || ninVerification?.status !== "verified" || !ninVerification.all_validation_passed}
        onClick={() => setStep(9)}
        className="group flex w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-[#F97316] to-[#D4AF37] px-6 py-4 text-base font-extrabold text-white shadow-[0_12px_26px_rgba(249,115,22,0.22)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_34px_rgba(249,115,22,0.25)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#D4AF37]/25 disabled:cursor-not-allowed disabled:opacity-60"
      >
        Continue
      </button>

    </div>

  </div>

)}
{step === 9 && (

  <div>

    <div className="flex gap-3 mb-8">

      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />
      <div className="w-4 h-4 rounded-full bg-orange-500" />

    </div>

    <h1 className="text-4xl font-bold mb-3">
      Review Application
    </h1>

    <p className="text-gray-500 mb-8">
      Confirm your information before submitting.
    </p>

    <div className="space-y-4">

      <div className="border rounded-xl p-4">

        <div className="font-semibold">
          Vendor Type
        </div>

        <div className="text-gray-600">
          {vendorData.vendorType || "Not Selected"}
        </div>

      </div>

      <div className="border rounded-xl p-4">

        <div className="font-semibold">
          Kitchen Name
        </div>

        <div className="text-gray-600">
          {vendorData.kitchenName}
        </div>

      </div>

      <div className="border rounded-xl p-4">

        <div className="font-semibold">
          Kitchen Phone
        </div>

        <div className="text-gray-600">
          {vendorData.phone}
        </div>

      </div>

      <div className="border rounded-xl p-4">

        <div className="font-semibold">
          Business Address
        </div>

        <div className="text-gray-600">
          {vendorData.address}
        </div>

      </div>

      <div className="border rounded-xl p-4">

        <div className="font-semibold">
          Owner Name
        </div>

        <div className="text-gray-600">
          {vendorData.ownerName}
        </div>

      </div>

      <div className="border rounded-xl p-4">

        <div className="font-semibold">
          Owner Phone
        </div>

        <div className="text-gray-600">
          {vendorData.ownerPhone}
        </div>

      </div>

      <div className="border rounded-xl p-4">

        <div className="font-semibold">
          Verified Account
        </div>

        <div className="text-gray-600">
          {vendorData.accountName}
        </div>

      </div>

      <div className="border rounded-xl p-4">

<div
  className="
    bg-green-50
    border
    border-green-200
    rounded-xl
    p-5
    mb-4
  "
>

  <h3 className="font-bold text-lg mb-2">
    Application Completion
  </h3>

  <div className="w-full bg-green-100 rounded-full h-3">

    <div
      className="
        bg-green-500
        h-3
        rounded-full
      "
      style={{ width: "100%" }}
    />

  </div>

  <p className="text-sm text-green-700 mt-2">
    Your application is ready for submission.
  </p>

</div>
        <div className="font-semibold mb-2">
          Uploaded Documents
     <div>

  {vendorData.vendorType === "Kitchen / Restaurant" ? (

    vendorData.cacFile
      ? "CAC Registration Uploaded"
      : "CAC Registration Required"

  ) : (

    "CAC registration is not required for this vendor type"

  )}

</div>
          {ninVerificationId && ninVerification ? `Online NIN verification: ${ninVerification.status} (${ninVerification.environment})` : "Online NIN verification missing"}
        </div>

        <div>
          {vendorData.selfieFile ? "Selfie Uploaded" : "Selfie Missing"}
        </div>

      </div>

     <button
  onClick={async () => {

      if (isSubmitting) return;

      setIsSubmitting(true);

    try {

      assertVendorOnboardingWritesAllowed();

      if (!ninVerificationId || ninVerification?.status !== "verified" || !ninVerification.all_validation_passed) {
        alert("Complete online NIN verification successfully before submitting your application.");
        return;
      }

      const requiredUploads = [
        ...(vendorData.vendorType === "Kitchen / Restaurant"
          ? [{ label: "CAC certificate", file: vendorData.cacFile }]
          : []),
        { label: "Selfie", file: vendorData.selfieFile },
      ];
      const missingUpload = requiredUploads.find((item) => !item.file);
      if (missingUpload) {
        alert(`${missingUpload.label} is required before submitting your application.`);
        return;
      }

      const documentFiles = [
        { label: "CAC certificate", file: vendorData.cacFile, allowed: ["application/pdf", "image/jpeg", "image/png", "image/webp"] },
        { label: "Selfie", file: vendorData.selfieFile, allowed: ["image/jpeg", "image/png", "image/webp"] },
        { label: "Kitchen photo", file: vendorData.kitchenPhoto, allowed: ["image/jpeg", "image/png", "image/webp"] },
      ];
      for (const item of documentFiles) {
        if (!item.file) continue;
        if (!item.allowed.includes(item.file.type)) {
          alert(`${item.label} must be a PDF, JPEG, PNG, or WebP file as appropriate.`);
          return;
        }
        if (item.file.size > 10 * 1024 * 1024) {
          alert(`${item.label} must be 10 MB or smaller.`);
          return;
        }
      }

      const { data: authData, error: authError } = await supabase.auth.getUser();
      const applicant = authData.user;
      if (authError || !applicant?.id || !applicant.email_confirmed_at) {
        throw new Error("Your email must be confirmed before you submit the vendor application. Please sign in again if your session has expired.");
      }
      if (vendorData.authUserId && vendorData.authUserId !== applicant.id) {
        throw new Error("The signed-in account does not match the account created for this application. Sign out and restart vendor onboarding.");
      }

      const extensionFor = (file: File) => {
        const extensionByMime: Record<string, string> = {
          "application/pdf": "pdf",
          "image/jpeg": "jpg",
          "image/png": "png",
          "image/webp": "webp",
        };
        const extension = extensionByMime[file.type];
        if (!extension) throw new Error("A selected document has an unsupported file type.");
        return extension;
      };
      const objectName = (file: File) => `${applicant.id}-${crypto.randomUUID()}.${extensionFor(file)}`;

      let cacPath = "";
      let selfiePath = "";
      let kitchenPhotoPath = "";

      if (vendorData.cacFile) {
        const { data, error } = await supabase.storage
          .from("vendor-documents")
          .upload(`cac/${objectName(vendorData.cacFile)}`, vendorData.cacFile, { upsert: false });
        if (error || !data) throw new Error("CAC upload failed. Please retry.");
        cacPath = data.path;
      }

      if (vendorData.selfieFile) {
        const { data, error } = await supabase.storage
          .from("vendor-documents")
          .upload(`selfies/${objectName(vendorData.selfieFile)}`, vendorData.selfieFile, { upsert: false });
        if (error || !data) throw new Error("Selfie upload failed. Please retry.");
        selfiePath = data.path;
      }

      if (vendorData.kitchenPhoto) {
        const { data, error } = await supabase.storage
          .from("vendor-kitchen-images")
          .upload(`kitchens/${applicant.id}/${objectName(vendorData.kitchenPhoto)}`, vendorData.kitchenPhoto, { upsert: false });
        if (error || !data) throw new Error("Kitchen photo upload failed. Please retry.");
        kitchenPhotoPath = data.path;
      }

      const applicationResponse = await fetch("/api/vendor-onboarding/application", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          vendor_type: vendorData.vendorType,
          kitchen_name: vendorData.kitchenName,
          phone: vendorData.phone,
          business_address: vendorData.address,
          business_google_place_id: verifiedBusinessLocation?.googlePlaceId || null,
          business_latitude: verifiedBusinessLocation?.latitude ?? null,
          business_longitude: verifiedBusinessLocation?.longitude ?? null,
          business_locality_id: verifiedBusinessLocation?.localityId || null,
          owner_name: vendorData.ownerName,
          owner_phone: vendorData.ownerPhone,
          store_slug: vendorData.storeSlug,
          identity_subject_type: ninSubjectType,
          identity_verification_id: ninVerificationId,
          cac_path: cacPath || null,
          selfie_path: selfiePath,
          kitchen_photo_path: kitchenPhotoPath || null,
        }),
      });
      const applicationResult = await applicationResponse.json().catch(() => ({}));
      if (!applicationResponse.ok || applicationResult?.success !== true || !applicationResult?.application_id) {
        throw new Error(applicationResult?.message || "The vendor application could not be submitted. Please retry or contact MKH Support.");
      }

      // The database submission function creates the applicant profile and links the staged bank beneficiary in the same transaction.
      // Do not make a second application insert or an independent profile/bank-link request here.
      setStep(10);

    } catch (error) {

      console.error(error);

      alert(error instanceof Error ? error.message : "Submission failed");

    }

finally {

      setIsSubmitting(false);

    }

  }}

  disabled={isSubmitting}
  className="group flex w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-[#F97316] to-[#D4AF37] px-6 py-4 text-base font-extrabold text-white shadow-[0_12px_26px_rgba(249,115,22,0.22)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_34px_rgba(249,115,22,0.25)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#D4AF37]/25 disabled:cursor-not-allowed disabled:opacity-60"
>
  {isSubmitting ? "Submitting..." : "Submit Application"}
</button>

    </div>

  </div>

)}
{step === 10 && (

  <div className="text-center">

    <div
  className="
    text-7xl
    mb-6
    animate-bounce
  "
>
  MKH
</div>

    <h1 className="text-4xl font-bold mb-4">
      Application Submitted
    </h1>

    <p className="text-gray-500 text-lg mb-8">
      Your vendor application has been received.
    </p>

<div
  className="
    bg-green-50
    border
    border-green-200
    rounded-xl
    p-4
    mt-6
    mb-6
  "
>

  <p className="font-semibold text-green-700">
    Welcome to Mammy Kitchen Hub MKH
  </p>

  <p className="text-sm text-gray-600 mt-1">
    Your store is now in the review queue.
    Once approved, you&apos;ll gain access to your
    Vendor Dashboard and can start listing
    meals immediately.
  </p>

</div>
    <div
      className="
        bg-orange-50
        border
        border-orange-200
        rounded-2xl
        p-6
        mb-8
      "
    >

      <h3 className="font-bold text-xl mb-2">
        Application Status
      </h3>

      <p className="text-orange-600 font-semibold">
        Pending Review
      </p>

      <p className="text-gray-500 mt-3">
        Estimated review time:
        24 - 48 hours
      </p>

    </div>

    <button
  onClick={() => {
    window.location.href = "/login";
  }}
  className="group flex w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-[#F97316] to-[#D4AF37] px-6 py-4 text-base font-extrabold text-white shadow-[0_12px_26px_rgba(249,115,22,0.22)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_34px_rgba(249,115,22,0.25)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#D4AF37]/25 disabled:cursor-not-allowed disabled:opacity-60"
>
  Return Home
</button>

  </div>

)}

        </div>
      </div>
    </main>
  );
}