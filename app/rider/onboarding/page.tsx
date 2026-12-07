"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  ArrowLeft, ArrowRight, Bike, Check, CheckCircle2, CircleHelp,
  ClipboardCheck, IdCard, LoaderCircle, LockKeyhole,
  MapPin, ShieldCheck, UploadCloud, UserRound, Wallet,
} from "lucide-react";

type Engagement = "ride_to_own" | "freelancer";
type UploadType = "profile_photo" | "rider_license" | "vehicle_ownership" | "vehicle_authorization" | "vehicle_registration" | "vehicle_insurance" | "roadworthiness" | "commercial_permit" | "address_evidence";
type UploadedDocument = { id: string; document_type: UploadType; original_file_name: string; review_status: string; created_at: string };
type Bank = { code: string; name: string };
type IdentityResult = { id: string; status: string; environment: string; all_validation_passed: boolean; is_test_verification: boolean };
type Application = { id: string; status: string; engagement_type: Engagement; created_at: string; is_test_application: boolean; admin_review_notes?: string | null };

const TOTAL_STEPS = 8;
const CONSENT_VERSION = "MKH-RIDER-NIN-CONSENT-v1";
const DOCUMENT_BUCKET = "rider-onboarding-documents";
const ALLOWED_TYPES = new Set<UploadType>([
  "profile_photo", "rider_license", "vehicle_ownership", "vehicle_authorization",
  "vehicle_registration", "vehicle_insurance", "roadworthiness", "commercial_permit", "address_evidence",
]);

const inputClass = "mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-[#0F172A] outline-none transition placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:ring-4 focus:ring-[#F97316]/10";
const labelClass = "block text-sm font-bold text-[#0F172A]";
const primaryButton = "inline-flex items-center justify-center gap-2 rounded-xl bg-[#F97316] px-5 py-3.5 text-sm font-extrabold text-white transition hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton = "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-sm font-bold text-[#0F172A] transition hover:border-[#D4AF37] hover:bg-[#FFF8E9] disabled:cursor-not-allowed disabled:opacity-50";

const stepTitles = ["", "Programme", "Personal details", "Home address", "Online NIN", "Licence & motorcycle", "Emergency contact", "Bank details", "Review & submit"];

function dateIsValid(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className={labelClass}>{label}{children}{hint && <span className="mt-1.5 block text-xs font-normal leading-5 text-slate-500">{hint}</span>}</label>;
}

function SectionHeading({ eyebrow, title, description, icon: Icon }: { eyebrow: string; title: string; description: string; icon: typeof UserRound }) {
  return (
    <div className="mb-7 flex items-start justify-between gap-4">
      <div>
        <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#F97316]">{eyebrow}</p>
        <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-[#0F172A] sm:text-3xl">{title}</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">{description}</p>
      </div>
      <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/40 bg-[#FFF8E9] text-[#0F172A] sm:flex"><Icon className="h-6 w-6" /></div>
    </div>
  );
}

export default function RiderOnboardingPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draftSaving, setDraftSaving] = useState(false);
  const [uploading, setUploading] = useState<string>("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [identity, setIdentity] = useState<IdentityResult | null>(null);
  const [identityMessage, setIdentityMessage] = useState("");
  const [ninConsent, setNinConsent] = useState(false);
  const [ninNumber, setNinNumber] = useState("11111111111");
  const [banks, setBanks] = useState<Bank[]>([]);
  const [banksLoading, setBanksLoading] = useState(false);
  const [bankMessage, setBankMessage] = useState("");
  const [bankAccountId, setBankAccountId] = useState("");
  const [verifiedAccountName, setVerifiedAccountName] = useState("");
  const [application, setApplication] = useState<Application | null>(null);
  const [correctionMessage, setCorrectionMessage] = useState("");
  const [uploaded, setUploaded] = useState<Partial<Record<UploadType, UploadedDocument>>>({});
  const [locationMessage, setLocationMessage] = useState("");

  const [engagement, setEngagement] = useState<Engagement | "">("");
  const [bikeOwnership, setBikeOwnership] = useState<"owned" | "authorized_use">("owned");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [phone, setPhone] = useState("");
  const [alternatePhone, setAlternatePhone] = useState("");
  const [stateOfOrigin, setStateOfOrigin] = useState("");
  const [lgaOfOrigin, setLgaOfOrigin] = useState("");
  const [homeAddress, setHomeAddress] = useState("");
  const [homeLandmark, setHomeLandmark] = useState("");
  const [homeState, setHomeState] = useState("Lagos");
  const [homeLga, setHomeLga] = useState("");
  const [serviceArea, setServiceArea] = useState("");
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [riderLicenseType, setRiderLicenseType] = useState("class_a");
  const [riderLicenseNumber, setRiderLicenseNumber] = useState("");
  const [riderLicenseExpiry, setRiderLicenseExpiry] = useState("");
  const [bikeMake, setBikeMake] = useState("");
  const [bikeModel, setBikeModel] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [engineNumber, setEngineNumber] = useState("");
  const [chassisNumber, setChassisNumber] = useState("");
  const [vehicleLicenseExpiry, setVehicleLicenseExpiry] = useState("");
  const [insuranceExpiry, setInsuranceExpiry] = useState("");
  const [roadworthinessExpiry, setRoadworthinessExpiry] = useState("");
  const [commercialPermitRequired, setCommercialPermitRequired] = useState("unknown");
  const [commercialPermitExpiry, setCommercialPermitExpiry] = useState("");
  const [nokName, setNokName] = useState("");
  const [nokRelationship, setNokRelationship] = useState("");
  const [nokPhone, setNokPhone] = useState("");
  const [nokAddress, setNokAddress] = useState("");
  const [bankCode, setBankCode] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [declarations, setDeclarations] = useState({ accurate: false, safety: false, privacy: false, noCod: false });

  const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();
  const progress = Math.round((step / TOTAL_STEPS) * 100);

  const refreshDocuments = useCallback(async () => {
    try {
      const response = await fetch("/api/rider/onboarding/documents", { cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.success && Array.isArray(result.documents)) {
        const latest: Partial<Record<UploadType, UploadedDocument>> = {};
        for (const document of result.documents as UploadedDocument[]) {
          if (ALLOWED_TYPES.has(document.document_type) && !latest[document.document_type]) latest[document.document_type] = document;
        }
        setUploaded(latest);
      }
    } catch { /* Keep the form usable; submission will re-check required evidence on the server. */ }
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (!active) return;
        if (authError || !user) { router.replace("/login"); return; }
        if (!user.email_confirmed_at) { setError("Please verify your email address before continuing your Rider Application."); return; }
        setEmail(user.email ?? "");
        const metadataName = String(user.user_metadata?.full_name ?? user.user_metadata?.name ?? "").trim();
        const { data: profile } = await supabase.from("profiles").select("full_name,phone,email").eq("id", user.id).maybeSingle();
        if (!active) return;
        const profileName = String(profile?.full_name ?? metadataName).trim();
        const parts = profileName.split(/\s+/).filter(Boolean);
        setFirstName(parts[0] ?? "");
        setLastName(parts.slice(1).join(" "));
        setPhone(String(profile?.phone ?? user.user_metadata?.phone ?? ""));
        setEmail(String(profile?.email ?? user.email ?? ""));
        const response = await fetch("/api/rider/onboarding/application", { cache: "no-store" });
        const result = await response.json().catch(() => ({}));
        if (!active) return;
        let applicationAlreadySubmitted = false;
        if (response.ok && result.success && Array.isArray(result.applications) && result.applications.length) {
          const current = result.applications[0] as Application;
          if (current.status === "requires_attention") setCorrectionMessage(current.admin_review_notes || "MKH has requested corrections. Review the application and upload the requested updates.");
          else if (["pending", "under_review", "approved_test"].includes(current.status)) {
            setApplication(current);
            applicationAlreadySubmitted = true;
          }
        }

        if (!applicationAlreadySubmitted) {
          const draftResponse = await fetch("/api/rider/onboarding/draft", { cache: "no-store" });
          const draftResult = await draftResponse.json().catch(() => ({}));
          if (!active) return;
          if (draftResponse.ok && draftResult.success && draftResult.draft) {
            const saved = draftResult.draft;
            const draft = saved.draft_data ?? {};
            setStep(Math.max(1, Math.min(TOTAL_STEPS, Number(saved.current_step) || 1)));
            setEngagement(draft.engagement === "ride_to_own" || draft.engagement === "freelancer" ? draft.engagement : "");
            setBikeOwnership(draft.bikeOwnership === "authorized_use" ? "authorized_use" : "owned");
            setFirstName(String(draft.firstName ?? ""));
            setLastName(String(draft.lastName ?? ""));
            setDateOfBirth(String(draft.dateOfBirth ?? ""));
            setPhone(String(draft.phone ?? profile?.phone ?? user.user_metadata?.phone ?? ""));
            setAlternatePhone(String(draft.alternatePhone ?? ""));
            setStateOfOrigin(String(draft.stateOfOrigin ?? ""));
            setLgaOfOrigin(String(draft.lgaOfOrigin ?? ""));
            setHomeAddress(String(draft.homeAddress ?? ""));
            setHomeLandmark(String(draft.homeLandmark ?? ""));
            setHomeState(String(draft.homeState ?? "Lagos"));
            setHomeLga(String(draft.homeLga ?? ""));
            setServiceArea(String(draft.serviceArea ?? ""));
            setLatitude(typeof draft.latitude === "number" ? draft.latitude : null);
            setLongitude(typeof draft.longitude === "number" ? draft.longitude : null);
            setNinConsent(draft.ninConsent === true);
            // Raw NIN and account numbers are intentionally never restored from a draft.
            setRiderLicenseType(String(draft.riderLicenseType ?? "class_a"));
            setRiderLicenseNumber(String(draft.riderLicenseNumber ?? ""));
            setRiderLicenseExpiry(String(draft.riderLicenseExpiry ?? ""));
            setBikeMake(String(draft.bikeMake ?? ""));
            setBikeModel(String(draft.bikeModel ?? ""));
            setRegistrationNumber(String(draft.registrationNumber ?? ""));
            setEngineNumber(String(draft.engineNumber ?? ""));
            setChassisNumber(String(draft.chassisNumber ?? ""));
            setVehicleLicenseExpiry(String(draft.vehicleLicenseExpiry ?? ""));
            setInsuranceExpiry(String(draft.insuranceExpiry ?? ""));
            setRoadworthinessExpiry(String(draft.roadworthinessExpiry ?? ""));
            setCommercialPermitRequired(String(draft.commercialPermitRequired ?? "unknown"));
            setCommercialPermitExpiry(String(draft.commercialPermitExpiry ?? ""));
            setNokName(String(draft.nokName ?? ""));
            setNokRelationship(String(draft.nokRelationship ?? ""));
            setNokPhone(String(draft.nokPhone ?? ""));
            setNokAddress(String(draft.nokAddress ?? ""));
            setBankCode(String(draft.bankCode ?? ""));
            setBankName(String(draft.bankName ?? ""));
            setIdentity(draftResult.identity_verification ?? null);
            setIdentityMessage(draftResult.identity_verification?.status === "verified" ? "Your saved online identity verification result has been restored." : "");
            setBankAccountId(String(draftResult.bank_account?.id ?? ""));
            setVerifiedAccountName(String(draftResult.bank_account?.account_name ?? ""));
            setBankMessage(draftResult.bank_account?.id ? "Your saved Paystack TEST bank verification has been restored." : "");
            setDeclarations({
              accurate: draft.declarations?.accurate === true,
              safety: draft.declarations?.safety === true,
              privacy: draft.declarations?.privacy === true,
              noCod: draft.declarations?.noCod === true,
            });
            setNotice("Welcome back. Your saved Rider Application progress has been restored.");
          }
        }
        void refreshDocuments();
      } catch {
        if (active) setError("We could not load your MKH account. Please refresh and try again.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [router, supabase, refreshDocuments]);

  useEffect(() => {
    if (step !== 7) return;
    let active = true;
    const startTimer = window.setTimeout(() => {
      if (!active) return;
      setBanksLoading(true);
      void fetch("/api/rider/onboarding/banks", { cache: "no-store" })
        .then(async response => {
          const result = await response.json().catch(() => ({}));
          if (!response.ok || result.success !== true) throw new Error(result.message || "Unable to load the bank list.");
          return Array.isArray(result.banks) ? result.banks as Bank[] : [];
        })
        .then(list => { if (active) setBanks(list); })
        .catch(err => { if (active) setError(err instanceof Error ? err.message : "Unable to load the bank list."); })
        .finally(() => { if (active) setBanksLoading(false); });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(startTimer);
    };
  }, [step]);

  async function uploadDocument(documentType: UploadType, file: File | null) {
    if (!file) return;
    setError(""); setNotice("");
    const isPhoto = documentType === "profile_photo";
    const allowed = isPhoto ? ["image/jpeg", "image/png", "image/webp"] : ["application/pdf", "image/jpeg", "image/png", "image/webp"];
    const maxBytes = isPhoto ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
    if (!allowed.includes(file.type)) { setError(isPhoto ? "Upload a JPEG, PNG or WebP passport-style photograph." : "Upload a PDF, JPEG, PNG or WebP file."); return; }
    if (file.size > maxBytes) { setError(`This file is larger than the ${isPhoto ? "5 MB" : "10 MB"} limit.`); return; }
    setUploading(documentType);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Your session has expired. Please sign in again.");
      const extension = file.type === "application/pdf" ? "pdf" : file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const objectName = `${crypto.randomUUID()}.${extension}`;
      const path = `${user.id}/${objectName}`;
      const { error: storageError } = await supabase.storage.from(DOCUMENT_BUCKET).upload(path, file, { upsert: false, contentType: file.type });
      if (storageError) throw new Error(storageError.message || "The file could not be uploaded securely.");
      const response = await fetch("/api/rider/onboarding/documents", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ document_type: documentType, storage_path: path, original_file_name: file.name, mime_type: file.type, size_bytes: file.size }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true || !result.document) {
        await supabase.storage.from(DOCUMENT_BUCKET).remove([path]);
        throw new Error(result.message || "The file was uploaded, but MKH could not register its document record.");
      }
      setUploaded(current => ({ ...current, [documentType]: result.document as UploadedDocument }));
      setNotice(`${file.name} uploaded to your private MKH application file.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Document upload failed.");
    } finally {
      setUploading("");
    }
  }

  async function captureAddressPin() {
    setError(""); setLocationMessage("");
    if (!navigator.geolocation) { setError("This device does not support location sharing. You can continue without a map pin."); return; }
    navigator.geolocation.getCurrentPosition(
      position => {
        setLatitude(position.coords.latitude); setLongitude(position.coords.longitude);
        setLocationMessage("Address pin captured. MKH Operations will review it where necessary.");
      },
      () => setError("Location permission was not granted. You can continue by entering your house address and landmark."),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  }

  async function verifyIdentity() {
    setBusy(true); setError(""); setIdentityMessage(""); setIdentity(null);
    try {
      if (!ninConsent) throw new Error("Please read the notice and give consent before online NIN verification.");
      if (!/^\d{11}$/.test(ninNumber.trim())) throw new Error("Enter the 11-digit sandbox test NIN: " + "1".repeat(11) + ".");
      if (!dateIsValid(dateOfBirth)) throw new Error("Enter a valid date of birth first.");
      const response = await fetch("/api/rider/onboarding/identity", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ nin: ninNumber.trim(), first_name: firstName, last_name: lastName, date_of_birth: dateOfBirth, consent_accepted: true, consent_version: CONSENT_VERSION }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true || !result.identity_verification?.id) throw new Error(result.message || "Online NIN verification could not be completed.");
      setIdentity(result.identity_verification as IdentityResult);
      setIdentityMessage(result.message || "Youverify sandbox verification returned a result.");
      if (result.identity_verification.status !== "verified" || result.identity_verification.all_validation_passed !== true) {
        throw new Error("The sandbox comparison did not pass. Review the applicant name and date of birth, then retry. The application remains unverified.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Identity verification failed.");
    } finally { setBusy(false); }
  }

  async function verifyBank() {
    setBusy(true); setError(""); setBankMessage(""); setBankAccountId(""); setVerifiedAccountName("");
    try {
      if (!bankCode || !bankName) throw new Error("Select your bank from MKH's bank list.");
      const response = await fetch("/api/rider/onboarding/bank-account", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ bank_code: bankCode, bank_name: bankName, account_number: accountNumber }),
      });
      const result = await response.json().catch(() => ({}));
      setAccountNumber("");
      if (!response.ok || result.success !== true || !result.bank_account?.id) throw new Error(result.message || "Bank details could not be verified.");
      setBankAccountId(String(result.bank_account.id));
      setVerifiedAccountName(String(result.bank_account.account_name ?? ""));
      setBankMessage(result.message || "Paystack TEST account resolution completed. No transfer recipient was created.");
    } catch (err) { setError(err instanceof Error ? err.message : "Bank verification failed."); }
    finally { setBusy(false); }
  }

  function requiredDocumentTypes(): UploadType[] {
    const required: UploadType[] = ["profile_photo", "rider_license"];
    if (engagement === "freelancer") {
      required.push(bikeOwnership === "owned" ? "vehicle_ownership" : "vehicle_authorization", "vehicle_registration", "vehicle_insurance", "roadworthiness");
    }
    if (commercialPermitRequired === "yes" && engagement === "freelancer") required.push("commercial_permit");
    return required;
  }

  function validateStep(target: number) {
    if (target === 2 && !engagement) return "Choose the rider pathway before continuing.";
    if (target === 3) {
      if (!firstName.trim() || !lastName.trim() || !dateIsValid(dateOfBirth) || phone.trim().length < 7 || !stateOfOrigin.trim() || !lgaOfOrigin.trim()) return "Complete your name, date of birth, phone number and State/LGA of origin.";
    }
    if (target === 4) {
      if (homeAddress.trim().length < 8 || homeLandmark.trim().length < 2 || !homeState.trim() || !homeLga.trim() || serviceArea.trim().length < 2) return "Complete your house address, landmark, State, LGA and preferred service area.";
    }
    if (target === 5) {
      if (!identity || identity.status !== "verified" || identity.all_validation_passed !== true || !identity.is_test_verification) return "Complete and pass online NIN verification first.";
    }
    if (target === 6) {
      if (!riderLicenseType || !uploaded.rider_license || !uploaded.profile_photo) return "Upload your passport-style photo and rider licence/permit evidence.";
      if (engagement === "freelancer") {
        if (!bikeMake.trim() || !bikeModel.trim() || !registrationNumber.trim()) return "Complete your motorcycle make, model and registration number.";
        for (const documentType of requiredDocumentTypes().filter(type => !["profile_photo", "rider_license"].includes(type))) if (!uploaded[documentType]) return "Upload each required motorcycle document for your Freelancer application.";
      }
    }
    if (target === 7 && (!nokName.trim() || !nokRelationship.trim() || nokPhone.trim().length < 7)) return "Complete your next-of-kin name, relationship and phone number.";
    if (target === 8 && (!bankAccountId || !verifiedAccountName)) return "Verify your bank account before reviewing the application.";
    return "";
  }

  function buildDraftData() {
    return {
      engagement,
      bikeOwnership,
      firstName, lastName, dateOfBirth, phone, alternatePhone,
      stateOfOrigin, lgaOfOrigin, homeAddress, homeLandmark, homeState, homeLga, serviceArea,
      latitude, longitude,
      ninConsent,
      riderLicenseType, riderLicenseNumber, riderLicenseExpiry,
      bikeMake, bikeModel, registrationNumber, engineNumber, chassisNumber,
      vehicleLicenseExpiry, insuranceExpiry, roadworthinessExpiry,
      commercialPermitRequired, commercialPermitExpiry,
      nokName, nokRelationship, nokPhone, nokAddress,
      bankCode, bankName,
      identityId: identity?.id ?? "",
      bankAccountId,
      declarations: { ...declarations },
    };
  }

  async function persistDraft(targetStep: number) {
    setDraftSaving(true);
    try {
      const response = await fetch("/api/rider/onboarding/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ current_step: targetStep, draft_data: buildDraftData() }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true) {
        throw new Error(result.message || "We could not save your application progress. Please try again.");
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "We could not save your application progress. Please try again.");
      return false;
    } finally {
      setDraftSaving(false);
    }
  }

  async function saveProgress() {
    setError("");
    setNotice("");
    const saved = await persistDraft(step);
    if (saved) setNotice("Progress saved securely. Sign in again whenever you are ready to continue.");
  }

  async function nextStep() {
    setError("");
    setNotice("");
    const targetStep = Math.min(TOTAL_STEPS, step + 1);
    const validation = validateStep(targetStep);
    if (validation) { setError(validation); return; }
    const saved = await persistDraft(targetStep);
    if (saved) {
      setStep(targetStep);
      setNotice("Saved. Your progress will be waiting for you when you sign in again.");
    }
  }

  async function previousStep() {
    setError("");
    setNotice("");
    const targetStep = Math.max(1, step - 1);
    if (targetStep === step) return;
    const saved = await persistDraft(targetStep);
    if (saved) {
      setStep(targetStep);
      setNotice("Your updated progress has been saved.");
    }
  }

  async function submitApplication() {
    setBusy(true); setError(""); setNotice("");
    try {
      const missingDocuments = requiredDocumentTypes().filter(type => !uploaded[type]);
      if (missingDocuments.length) throw new Error("One or more required KYC files are missing. Return to the Licence & Motorcycle step and upload them.");
      if (!identity || identity.status !== "verified" || !identity.all_validation_passed || !identity.is_test_verification) throw new Error("A passing Youverify sandbox NIN result is required.");
      if (!bankAccountId) throw new Error("A passing Paystack TEST bank account resolution is required.");
      if (!Object.values(declarations).every(Boolean)) throw new Error("Please confirm all applicant declarations before submitting.");
      const applicationDetails = {
        first_name: firstName.trim(), last_name: lastName.trim(), date_of_birth: dateOfBirth,
        alternate_phone: alternatePhone.trim() || null, state_of_origin: stateOfOrigin.trim(), lga_of_origin: lgaOfOrigin.trim(),
        residential_address: homeAddress.trim(), residential_landmark: homeLandmark.trim(), residential_state: homeState.trim(), residential_lga: homeLga.trim(),
        service_area: serviceArea.trim(), address_pin: latitude !== null && longitude !== null ? { latitude, longitude } : null,
        rider_license_type: riderLicenseType, rider_license_number: riderLicenseNumber.trim() || null, rider_license_expiry: riderLicenseExpiry || null,
        bike_ownership_type: engagement === "ride_to_own" ? "program_bike" : bikeOwnership,
        bike_make: engagement === "freelancer" ? bikeMake.trim() : null, bike_model: engagement === "freelancer" ? bikeModel.trim() : null,
        registration_number: engagement === "freelancer" ? registrationNumber.trim() : null,
        engine_number: engagement === "freelancer" ? engineNumber.trim() || null : null,
        chassis_number: engagement === "freelancer" ? chassisNumber.trim() || null : null,
        vehicle_license_expiry: vehicleLicenseExpiry || null, insurance_expiry: insuranceExpiry || null,
        roadworthiness_expiry: roadworthinessExpiry || null, commercial_permit_required: commercialPermitRequired,
        commercial_permit_expiry: commercialPermitExpiry || null,
        next_of_kin: { name: nokName.trim(), relationship: nokRelationship.trim(), phone: nokPhone.trim(), address: nokAddress.trim() || null },
        declarations: { ...declarations, accepted_at: new Date().toISOString(), version: "MKH-RIDER-APPLICATION-DECLARATIONS-v1" },
      };
      const response = await fetch("/api/rider/onboarding/application", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ engagement_type: engagement, phone: phone.trim(), service_area: serviceArea.trim(), applicant_details: applicationDetails, identity_verification_id: identity.id, bank_account_id: bankAccountId }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true || !result.application?.id) throw new Error(result.message || "Rider application could not be submitted.");
      setCorrectionMessage("");
      setApplication(result.application as Application);
    } catch (err) { setError(err instanceof Error ? err.message : "Application submission failed."); }
    finally { setBusy(false); }
  }

  if (loading) {
    return <main className="mkh-brand-font flex min-h-screen items-center justify-center bg-[#F4F6FA]"><div className="flex items-center gap-3 text-sm font-bold text-[#0F172A]"><LoaderCircle className="h-5 w-5 animate-spin text-[#F97316]" /> Loading your Rider Application…</div></main>;
  }

  if (application) {
    const testApproved = application.status === "approved_test";
    return (
      <main className="mkh-brand-font min-h-screen bg-[#F4F6FA] px-4 py-10 sm:py-14">
        <section className="mx-auto max-w-3xl rounded-[2rem] border border-slate-200 bg-white p-6 shadow-[0_20px_70px_rgba(15,23,42,0.08)] sm:p-10">
          <div className="mx-auto max-w-sm"><Image src="/logo.png" alt="Mammy Kitchen Hub" width={700} height={280} className="h-auto w-full object-contain" /></div>
          <div className="mt-8 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D4AF37]/45 bg-[#FFF8E9] text-[#0F172A]"><CheckCircle2 className="h-7 w-7" /></div>
          <p className="mt-6 text-xs font-extrabold uppercase tracking-[0.2em] text-[#F97316]">Rider application status</p>
          <h1 className="mt-2 text-3xl font-extrabold text-[#0F172A]">{testApproved ? "Test review completed" : "Application received"}</h1>
          <p className="mt-3 text-sm leading-7 text-slate-600">{testApproved ? "Your controlled sandbox application has completed its Admin test review." : "Your MKH Rider Application is in the review queue. MKH will review the online identity result, documents, vehicle evidence and readiness checks."}</p>
          <div className="mt-6 rounded-2xl border border-[#D4AF37]/40 bg-[#FFF8E9] p-4 text-sm text-[#0F172A]">
            <p><strong>Application reference:</strong> {application.id}</p>
            <p className="mt-1"><strong>Pathway:</strong> {application.engagement_type === "ride_to_own" ? "Ride-to-Own" : "Freelancer"}</p>
            <p className="mt-1"><strong>Status:</strong> {application.status.replaceAll("_", " ")}</p>
          </div>
          <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-600">
            <strong className="text-[#0F172A]">Controlled QA notice:</strong> This application uses the Youverify Sandbox and Paystack TEST verification. It does not create an operational Rider account, rider wallet, Paystack transfer recipient, Home Zone assignment or dispatch access. No live rider earnings or liabilities are created.
          </div>
          <button onClick={() => router.push("/login")} className={`${primaryButton} mt-7 w-full`}>Return to sign in</button>
        </section>
      </main>
    );
  }

  if (error && !email) {
    return <main className="mkh-brand-font flex min-h-screen items-center justify-center bg-[#F4F6FA] px-4"><div className="max-w-lg rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">{error}<button onClick={() => router.push("/login")} className="mt-4 block font-bold text-[#0F172A]">Return to sign in</button></div></main>;
  }

  return (
    <main className={`mkh-brand-font min-h-screen bg-[#F4F6FA] flex items-center justify-center p-4 sm:p-6`}>
      <div className="w-full max-w-7xl overflow-hidden rounded-[2rem] bg-white shadow-[0_30px_90px_rgba(15,23,42,0.12)] ring-1 ring-[#D4AF37]/20 grid grid-cols-1 lg:grid-cols-2">
        <aside className="relative isolate flex flex-col items-center justify-between overflow-hidden bg-[#0F172A] px-7 py-8 text-center text-white sm:px-10 sm:py-10 lg:px-12">
          <div aria-hidden="true" className="pointer-events-none absolute -right-24 top-10 h-72 w-72 rounded-full bg-[#F97316]/15 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -left-24 bottom-16 h-64 w-64 rounded-full bg-[#D4AF37]/10 blur-3xl" />
          <div className="relative z-10 w-full max-w-[250px] rounded-2xl border border-[#D4AF37]/50 bg-white p-3 shadow-[0_14px_35px_rgba(0,0,0,0.20)]"><Image src="/logo.png" alt="Mammy Kitchen Hub" width={700} height={280} priority className="h-auto w-full object-contain" /></div>
          <div className="relative z-10 my-10 max-w-xl">
            <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#D4AF37]">MKH Rider Onboarding</p>
            <h2 className="mt-4 text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">Join the MKH Rider Network</h2>
            <p className="mt-4 text-sm leading-7 text-white/85">Complete the guided application, online identity check and supporting rider requirements. Your application is reviewed before any operational access is considered.</p>
            <div className="mt-7 rounded-2xl border border-white/15 bg-white/5 p-4 text-left text-sm leading-6 text-white/90">
              <p className="font-extrabold text-[#D4AF37]">Your application journey</p>
              <p className="mt-2">Programme selection · Applicant details · Address · Online NIN · Rider and motorcycle evidence · Emergency contact · Bank verification · Review</p>
            </div>
          </div>
          <p className="relative z-10 text-xs font-semibold tracking-wide text-white/80">GOOD FOOD. <span className="text-[#F97316]">GREAT EXPERIENCE.</span></p>
        </aside>
        <section className="min-w-0 bg-white">
        <header className="border-b border-slate-100 bg-white px-5 py-5 sm:px-8 sm:py-7">
          <div className="text-center sm:text-right">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#F97316]">MKH Rider Onboarding</p>
            <p className="mt-1 text-xs text-slate-500">Signed-in account: {email}</p>
          </div>
          <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
            <div><h1 className="text-2xl font-extrabold tracking-tight text-[#0F172A] sm:text-3xl">Rider Application</h1><p className="mt-1 text-sm text-slate-500">Your progress is saved as you continue. Sign in again to resume from your last saved step.</p></div>
            <span className="rounded-full border border-[#D4AF37]/50 bg-[#FFF8E9] px-4 py-2 text-xs font-extrabold text-[#0F172A]">Step {step} of {TOTAL_STEPS}</span>
          </div>
          <div className="mt-6 h-2 overflow-hidden rounded-full bg-slate-100" aria-label={`Application progress ${progress}%`}><div className="h-full rounded-full bg-[#F97316] transition-all" style={{ width: `${progress}%` }} /></div>
          <div className="mt-3 flex flex-wrap gap-2">
            {stepTitles.slice(1).map((title, index) => {
              const n = index + 1; const complete = n < step;
              return <span key={title} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold ${n === step ? "bg-[#0F172A] text-white" : complete ? "bg-[#16A34A]/[0.08] text-[#166534]" : "bg-slate-50 text-slate-400"}`}>{complete && <Check className="h-3 w-3" />}{title}</span>;
            })}
          </div>
        </header>

        <div className="px-5 py-7 sm:px-8 sm:py-9">
          {correctionMessage && <div role="alert" className="mb-7 rounded-2xl border border-[#D4AF37]/50 bg-[#FFF8E9] p-4 text-sm leading-6 text-[#0F172A]"><strong>MKH requested a correction to your previous application</strong><p className="mt-1 whitespace-pre-wrap">{correctionMessage}</p><p className="mt-2 text-xs text-slate-600">Your previous submission remains in the audit history. Upload corrected information and submit a new application.</p></div>}
          {step === 1 && <>
            <SectionHeading eyebrow="Rider onboarding · 01 / 08" title="Choose your rider pathway" description="Choose the programme you are applying for. Both pathways use the same identity verification, safety and Admin review process." icon={Bike} />
            <div className="grid gap-4 sm:grid-cols-2">
              <button type="button" onClick={() => setEngagement("ride_to_own")} className={`rounded-2xl border p-5 text-left transition ${engagement === "ride_to_own" ? "border-[#F97316] bg-[#FFF8E9] ring-4 ring-[#F97316]/10" : "border-slate-200 bg-white hover:border-[#D4AF37]"}`}>
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D4AF37]/45 bg-white text-[#F97316]"><Bike className="h-6 w-6" /></span>
                <span className="mt-4 block text-lg font-extrabold text-[#0F172A]">Ride-to-Own</span>
                <span className="mt-2 block text-sm leading-6 text-slate-500">Apply to participate in the MKH motorcycle programme. Asset inspection, handover and final programme documents are handled separately after eligibility review.</span>
                <span className={`mt-4 inline-flex rounded-full px-3 py-1.5 text-xs font-extrabold ${engagement === "ride_to_own" ? "bg-[#F97316] text-white" : "bg-slate-100 text-slate-500"}`}>{engagement === "ride_to_own" ? "Selected" : "Select pathway"}</span>
              </button>
              <button type="button" onClick={() => setEngagement("freelancer")} className={`rounded-2xl border p-5 text-left transition ${engagement === "freelancer" ? "border-[#F97316] bg-[#FFF8E9] ring-4 ring-[#F97316]/10" : "border-slate-200 bg-white hover:border-[#D4AF37]"}`}>
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D4AF37]/45 bg-white text-[#F97316]"><Bike className="h-6 w-6" /></span>
                <span className="mt-4 block text-lg font-extrabold text-[#0F172A]">Freelancer</span>
                <span className="mt-2 block text-sm leading-6 text-slate-500">Apply using a motorcycle you own or are lawfully authorised to operate. MKH will review the applicable vehicle, insurance and permit evidence.</span>
                <span className={`mt-4 inline-flex rounded-full px-3 py-1.5 text-xs font-extrabold ${engagement === "freelancer" ? "bg-[#F97316] text-white" : "bg-slate-100 text-slate-500"}`}>{engagement === "freelancer" ? "Selected" : "Select pathway"}</span>
              </button>
            </div>
            <div className="mt-5 rounded-2xl border border-[#D4AF37]/40 bg-[#FFF8E9] p-4 text-sm leading-6 text-[#0F172A]"><strong>Important:</strong> Selecting a pathway does not create a repayment deduction or activate a rider account. Any Ride-to-Own financial terms must be contained in a separately approved agreement.</div>
          </>}

          {step === 2 && <>
            <SectionHeading eyebrow="Rider onboarding · 02 / 08" title="Personal information" description="Enter your legal details exactly as they should be compared during online NIN verification." icon={UserRound} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name"><input className={inputClass} value={firstName} onChange={e => { const value = e.target.value; if (value !== firstName && identity) { setIdentity(null); setIdentityMessage("Your name or date of birth changed. Please repeat online NIN verification before submitting."); } setFirstName(value); }} maxLength={80} autoComplete="given-name" required /></Field>
              <Field label="Surname"><input className={inputClass} value={lastName} onChange={e => { const value = e.target.value; if (value !== lastName && identity) { setIdentity(null); setIdentityMessage("Your name or date of birth changed. Please repeat online NIN verification before submitting."); } setLastName(value); }} maxLength={80} autoComplete="family-name" required /></Field>
              <Field label="Date of birth"><input type="date" className={inputClass} value={dateOfBirth} onChange={e => { const value = e.target.value; if (value !== dateOfBirth && identity) { setIdentity(null); setIdentityMessage("Your name or date of birth changed. Please repeat online NIN verification before submitting."); } setDateOfBirth(value); }} required /></Field>
              <Field label="Primary phone number"><input type="tel" className={inputClass} value={phone} onChange={e => setPhone(e.target.value)} maxLength={25} autoComplete="tel" required /></Field>
              <Field label="Alternate phone number" hint="Optional, where available."><input type="tel" className={inputClass} value={alternatePhone} onChange={e => setAlternatePhone(e.target.value)} maxLength={25} /></Field>
              <Field label="Email address"><input type="email" className={inputClass} value={email} readOnly /></Field>
              <Field label="State of origin"><input className={inputClass} value={stateOfOrigin} onChange={e => setStateOfOrigin(e.target.value)} maxLength={80} required /></Field>
              <Field label="LGA of origin"><input className={inputClass} value={lgaOfOrigin} onChange={e => setLgaOfOrigin(e.target.value)} maxLength={100} required /></Field>
            </div>
          </>}

          {step === 3 && <>
            <SectionHeading eyebrow="Rider onboarding · 03 / 08" title="Residential address" description="Provide your current residential address, landmark and intended service area. An address pin is optional and may help Operations where a location check is needed." icon={MapPin} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><Field label="House address"><textarea className={`${inputClass} min-h-24 resize-y`} value={homeAddress} onChange={e => setHomeAddress(e.target.value)} maxLength={500} required placeholder="House number, street and neighbourhood" /></Field></div>
              <Field label="Nearest bus stop / landmark"><input className={inputClass} value={homeLandmark} onChange={e => setHomeLandmark(e.target.value)} maxLength={180} required /></Field>
              <Field label="State"><input className={inputClass} value={homeState} onChange={e => setHomeState(e.target.value)} maxLength={80} required /></Field>
              <Field label="LGA"><input className={inputClass} value={homeLga} onChange={e => setHomeLga(e.target.value)} maxLength={100} required /></Field>
              <Field label="Preferred service area / locality" hint="This helps Operations plan coverage. It does not assign your permanent Zone."><input className={inputClass} value={serviceArea} onChange={e => setServiceArea(e.target.value)} maxLength={180} required placeholder="e.g. Maryland, Ikeja" /></Field>
            </div>
            <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div><p className="text-sm font-extrabold text-[#0F172A]">Optional home address pin</p><p className="mt-1 text-xs text-slate-500">Your browser may ask for location permission. You can continue without sharing a pin.</p>{locationMessage && <p className="mt-2 text-xs font-semibold text-[#166534]">{locationMessage}</p>}</div>
              <button type="button" onClick={captureAddressPin} className={secondaryButton}><MapPin className="h-4 w-4" />{latitude !== null ? "Pin captured" : "Capture address pin"}</button>
            </div>
            <div className="mt-4 rounded-2xl border border-[#D4AF37]/40 bg-[#FFF8E9] p-4 text-xs leading-5 text-[#0F172A]">Proof of address may be requested by an authorised reviewer only where the approved review process requires it. Do not send a NIN slip as proof of address or identity.</div>
          </>}

          {step === 4 && <>
            <SectionHeading eyebrow="Rider onboarding · 04 / 08" title="Online NIN identity verification" description="MKH uses an online identity verification journey. Your NIN is checked through the configured provider; a NIN slip upload or video is not accepted." icon={ShieldCheck} />
            <div className="rounded-2xl border border-[#D4AF37]/45 bg-[#FFF8E9] p-4 text-sm leading-6 text-[#0F172A]">
              <div className="flex items-center gap-2 font-extrabold"><LockKeyhole className="h-4 w-4 text-[#F97316]" /> Identity verification notice</div>
              <p className="mt-2">Your NIN and the details you enter for comparison will be sent securely from MKH&apos;s server to Youverify for this identity check. MKH records the verification reference, outcome, consent and timestamp. Your raw NIN is not saved in the application record or ordinary logs.</p>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label="First name for identity comparison"><input className={inputClass} value={firstName} readOnly /></Field>
              <Field label="Surname for identity comparison"><input className={inputClass} value={lastName} readOnly /></Field>
              <Field label="Date of birth for identity comparison"><input className={inputClass} type="date" value={dateOfBirth} onChange={e => { setDateOfBirth(e.target.value); setIdentity(null); setIdentityMessage(""); }} /></Field>
              <Field label="NIN number" hint={"Use the Youverify sandbox test NIN: " + "1".repeat(11) + ". Do not enter a real person’s NIN in the test environment."}><input className={`${inputClass} font-bold tracking-[0.18em]`} value={ninNumber} onChange={e => { setNinNumber(e.target.value.replace(/\D/g, "").slice(0, 11)); setIdentity(null); setIdentityMessage(""); }} inputMode="numeric" autoComplete="off" maxLength={11} /></Field>
            </div>
            <label className="mt-5 flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm leading-6 text-slate-600"><input type="checkbox" className="mt-1 h-4 w-4 accent-[#F97316]" checked={ninConsent} onChange={e => setNinConsent(e.target.checked)} /><span>I have read the notice and expressly consent to MKH sending the information required for online NIN verification to its configured verification provider for this QA test.</span></label>
            <button type="button" disabled={busy || !ninConsent || !firstName.trim() || !lastName.trim() || !/^\d{11}$/.test(ninNumber.trim()) || !dateIsValid(dateOfBirth)} onClick={verifyIdentity} className={`${primaryButton} mt-5 w-full sm:w-auto`}>{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}Verify NIN in Youverify Sandbox</button>
            {identityMessage && <div className={`mt-4 rounded-2xl border p-4 text-sm leading-6 ${identity?.status === "verified" && identity.all_validation_passed ? "border-[#16A34A]/25 bg-[#16A34A]/[0.06] text-[#166534]" : "border-[#D4AF37]/40 bg-[#FFF8E9] text-[#0F172A]"}`}><strong>{identity?.status === "verified" && identity.all_validation_passed ? "Sandbox comparison passed" : "Provider result"}</strong><p className="mt-1">{identityMessage}</p>{identity?.id && <p className="mt-2 text-xs">Verification reference: {identity.id}</p>}</div>}
          </>}

          {step === 5 && <>
            <SectionHeading eyebrow="Rider onboarding · 05 / 08" title="Rider licence & motorcycle" description="Provide your riding qualification and the documents that apply to your selected pathway. Operations will verify territory-specific permits and vehicle requirements." icon={IdCard} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Rider licence / permit type"><select className={inputClass} value={riderLicenseType} onChange={e => setRiderLicenseType(e.target.value)}><option value="class_a">Class A Rider Licence</option><option value="learner_permit">Learner&apos;s Permit</option><option value="commercial_rider_card">Commercial Rider Card</option><option value="other_permit">Other applicable permit</option></select></Field>
              <Field label="Licence / permit number" hint="Enter the number printed on the licence or permit, if available."><input className={inputClass} value={riderLicenseNumber} onChange={e => setRiderLicenseNumber(e.target.value)} maxLength={80} /></Field>
              <Field label="Licence expiry date" hint="Leave blank if no expiry date is printed."><input className={inputClass} type="date" value={riderLicenseExpiry} onChange={e => setRiderLicenseExpiry(e.target.value)} /></Field>
              <Field label="Passport-style profile photo" hint="Recent clear photograph. JPEG, PNG or WebP, maximum 5 MB."><input className={inputClass} type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading === "profile_photo"} onChange={e => void uploadDocument("profile_photo", e.target.files?.[0] ?? null)} /></Field>
              <div className="sm:col-span-2"><DocumentStatus title="Profile photo" doc={uploaded.profile_photo} busy={uploading === "profile_photo"} /></div>
              <div className="sm:col-span-2"><Field label="Rider licence / permit evidence" hint="Upload the licence or learner permit you selected above. PDF, JPEG, PNG or WebP, maximum 10 MB."><input className={inputClass} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={uploading === "rider_license"} onChange={e => void uploadDocument("rider_license", e.target.files?.[0] ?? null)} /></Field><DocumentStatus title="Rider licence" doc={uploaded.rider_license} busy={uploading === "rider_license"} /></div>
            </div>
            {engagement === "freelancer" ? <>
              <div className="my-7 border-t border-slate-100" />
              <h3 className="text-lg font-extrabold text-[#0F172A]">Your motorcycle details</h3>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="Motorcycle use status"><select className={inputClass} value={bikeOwnership} onChange={e => setBikeOwnership(e.target.value as "owned" | "authorized_use")}><option value="owned">I own this motorcycle</option><option value="authorized_use">I am authorised to use this motorcycle</option></select></Field>
                <Field label="Motorcycle make"><input className={inputClass} value={bikeMake} onChange={e => setBikeMake(e.target.value)} maxLength={80} required /></Field>
                <Field label="Motorcycle model"><input className={inputClass} value={bikeModel} onChange={e => setBikeModel(e.target.value)} maxLength={80} required /></Field>
                <Field label="Registration / plate number"><input className={inputClass} value={registrationNumber} onChange={e => setRegistrationNumber(e.target.value)} maxLength={40} required /></Field>
                <Field label="Engine number" hint="Enter where available and required for your vehicle record."><input className={inputClass} value={engineNumber} onChange={e => setEngineNumber(e.target.value)} maxLength={80} /></Field>
                <Field label="Chassis number" hint="Enter where available and required for your vehicle record."><input className={inputClass} value={chassisNumber} onChange={e => setChassisNumber(e.target.value)} maxLength={80} /></Field>
                <Field label="Vehicle licence expiry"><input type="date" className={inputClass} value={vehicleLicenseExpiry} onChange={e => setVehicleLicenseExpiry(e.target.value)} /></Field>
                <Field label="Insurance expiry"><input type="date" className={inputClass} value={insuranceExpiry} onChange={e => setInsuranceExpiry(e.target.value)} /></Field>
                <Field label="Roadworthiness expiry"><input type="date" className={inputClass} value={roadworthinessExpiry} onChange={e => setRoadworthinessExpiry(e.target.value)} /></Field>
                <Field label="Commercial motorcycle permit required in your service area?"><select className={inputClass} value={commercialPermitRequired} onChange={e => setCommercialPermitRequired(e.target.value)}><option value="unknown">Not sure — MKH Operations to confirm</option><option value="yes">Yes, it is required</option><option value="no">No, not required for my service area</option></select></Field>
                <div className="sm:col-span-2"><Field label={bikeOwnership === "owned" ? "Proof of motorcycle ownership" : "Proof of authority to use this motorcycle"}><input className={inputClass} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={uploading === (bikeOwnership === "owned" ? "vehicle_ownership" : "vehicle_authorization")} onChange={e => void uploadDocument(bikeOwnership === "owned" ? "vehicle_ownership" : "vehicle_authorization", e.target.files?.[0] ?? null)} /></Field><DocumentStatus title={bikeOwnership === "owned" ? "Ownership evidence" : "Authorisation evidence"} doc={uploaded[bikeOwnership === "owned" ? "vehicle_ownership" : "vehicle_authorization"]} busy={uploading === (bikeOwnership === "owned" ? "vehicle_ownership" : "vehicle_authorization")} /></div>
                <div><Field label="Vehicle registration / licence document"><input className={inputClass} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={uploading === "vehicle_registration"} onChange={e => void uploadDocument("vehicle_registration", e.target.files?.[0] ?? null)} /></Field><DocumentStatus title="Vehicle registration" doc={uploaded.vehicle_registration} busy={uploading === "vehicle_registration"} /></div>
                <div><Field label="Insurance certificate"><input className={inputClass} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={uploading === "vehicle_insurance"} onChange={e => void uploadDocument("vehicle_insurance", e.target.files?.[0] ?? null)} /></Field><DocumentStatus title="Insurance" doc={uploaded.vehicle_insurance} busy={uploading === "vehicle_insurance"} /></div>
                <div><Field label="Roadworthiness evidence"><input className={inputClass} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={uploading === "roadworthiness"} onChange={e => void uploadDocument("roadworthiness", e.target.files?.[0] ?? null)} /></Field><DocumentStatus title="Roadworthiness" doc={uploaded.roadworthiness} busy={uploading === "roadworthiness"} /></div>
                {commercialPermitRequired === "yes" && <div><Field label="Commercial permit / Rider Card"><input className={inputClass} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={uploading === "commercial_permit"} onChange={e => void uploadDocument("commercial_permit", e.target.files?.[0] ?? null)} /></Field><DocumentStatus title="Commercial permit" doc={uploaded.commercial_permit} busy={uploading === "commercial_permit"} /></div>}
                <Field label="Commercial permit expiry"><input type="date" className={inputClass} value={commercialPermitExpiry} onChange={e => setCommercialPermitExpiry(e.target.value)} /></Field>
              </div>
            </> : <div className="mt-6 rounded-2xl border border-[#D4AF37]/40 bg-[#FFF8E9] p-4 text-sm leading-6 text-[#0F172A]"><strong>Ride-to-Own pathway:</strong> You do not need to provide personal motorcycle ownership documents at this stage. MKH Operations will record the programme motorcycle, inspection, condition, insurance and signed handover evidence separately if you progress.</div>}
            <div className="mt-6 border-t border-slate-100 pt-5">
              <Field label="Optional proof of residential address" hint="Only where your application is selected for an authorised address check. A recent utility bill or tenancy evidence may be used; do not upload a NIN slip."><input className={inputClass} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={uploading === "address_evidence"} onChange={e => void uploadDocument("address_evidence", e.target.files?.[0] ?? null)} /></Field>
              <DocumentStatus title="Address evidence" doc={uploaded.address_evidence} busy={uploading === "address_evidence"} />
            </div>
          </>}

          {step === 6 && <>
            <SectionHeading eyebrow="Rider onboarding · 06 / 08" title="Next of kin & emergency contact" description="Provide a contact MKH can reach if there is an incident or an urgent safety matter. This person is not a guarantor." icon={CircleHelp} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Next-of-kin full name"><input className={inputClass} value={nokName} onChange={e => setNokName(e.target.value)} maxLength={160} required /></Field>
              <Field label="Relationship"><input className={inputClass} value={nokRelationship} onChange={e => setNokRelationship(e.target.value)} maxLength={80} required placeholder="e.g. spouse, sibling, parent" /></Field>
              <Field label="Next-of-kin phone number"><input className={inputClass} type="tel" value={nokPhone} onChange={e => setNokPhone(e.target.value)} maxLength={25} required /></Field>
              <Field label="Next-of-kin address" hint="Optional. Provide only what is needed for emergency contact purposes."><input className={inputClass} value={nokAddress} onChange={e => setNokAddress(e.target.value)} maxLength={300} /></Field>
            </div>
            <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-600">MKH will use this information for emergency response and contact purposes only. Your next of kin is not a guarantor and will not assume any financial obligation through this form.</div>
          </>}

          {step === 7 && <>
            <SectionHeading eyebrow="Rider onboarding · 07 / 08" title="Bank settlement details" description="Provide the account where any approved rider earnings may be settled. MKH will verify the account name using Paystack TEST during this controlled QA phase." icon={Wallet} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Bank"><select className={inputClass} value={bankCode} onChange={e => { const selected = banks.find(bank => bank.code === e.target.value); setBankCode(e.target.value); setBankName(selected?.name ?? ""); setBankAccountId(""); setVerifiedAccountName(""); setBankMessage(""); }} disabled={banksLoading} required><option value="">{banksLoading ? "Loading banks…" : "Select bank"}</option>{banks.map(bank => <option key={bank.code} value={bank.code}>{bank.name}</option>)}</select></Field>
              <Field label="10-digit account number"><input className={inputClass} inputMode="numeric" maxLength={10} value={accountNumber} onChange={e => { setAccountNumber(e.target.value.replace(/\D/g, "").slice(0, 10)); setBankAccountId(""); setVerifiedAccountName(""); setBankMessage(""); }} placeholder="Enter account number" /></Field>
            </div>
            <button type="button" onClick={verifyBank} disabled={busy || !bankCode || !/^\d{10}$/.test(accountNumber)} className={`${primaryButton} mt-5 w-full sm:w-auto`}>{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}Verify bank account</button>
            {bankMessage && <div className="mt-4 rounded-2xl border border-[#16A34A]/25 bg-[#16A34A]/[0.06] p-4 text-sm leading-6 text-[#166534]"><strong>Bank account verification result</strong><p className="mt-1">{bankMessage}</p>{verifiedAccountName && <p className="mt-2"><strong>Paystack returned account name:</strong> {verifiedAccountName}</p>}</div>}
            <div className="mt-5 rounded-2xl border border-[#D4AF37]/40 bg-[#FFF8E9] p-4 text-xs leading-5 text-[#0F172A]">Your account number is encrypted before it is stored. MKH does not create a transfer recipient or enable withdrawals from this QA application. BVN is not requested by this form.</div>
          </>}

          {step === 8 && <>
            <SectionHeading eyebrow="Rider onboarding · 08 / 08" title="Review & submit your application" description="Check your details and confirm the declarations. Your application will go to Admin review; submission does not activate a rider account." icon={ClipboardCheck} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Summary label="Applicant" value={fullName} />
              <Summary label="Email" value={email} />
              <Summary label="Phone" value={phone} />
              <Summary label="Date of birth" value={dateOfBirth} />
              <Summary label="Pathway" value={engagement === "ride_to_own" ? "Ride-to-Own" : "Freelancer"} />
              <Summary label="Service area" value={serviceArea} />
              <Summary label="Residential address" value={`${homeAddress}, ${homeLandmark}, ${homeLga}, ${homeState}`} wide />
              <Summary label="Identity verification" value={identity?.status === "verified" ? "Youverify sandbox comparison passed" : "Not verified"} />
              <Summary label="Bank verification" value={verifiedAccountName ? `Paystack TEST · ${verifiedAccountName}` : "Not verified"} />
              <Summary label="Next of kin" value={`${nokName} · ${nokRelationship} · ${nokPhone}`} wide />
            </div>
            <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="mb-3 text-sm font-extrabold text-[#0F172A]">Application documents</p>
              <div className="grid gap-2 sm:grid-cols-2">{requiredDocumentTypes().map(type => <div key={type} className="flex items-center gap-2 text-xs font-semibold text-slate-600"><CheckCircle2 className="h-4 w-4 text-[#16A34A]" />{documentLabel(type)} · {uploaded[type]?.original_file_name ?? "Missing"}</div>)}</div>
            </div>
            <div className="mt-6 space-y-3 rounded-2xl border border-[#D4AF37]/40 bg-[#FFF8E9] p-4">
              <p className="text-sm font-extrabold text-[#0F172A]">Applicant declarations</p>
              <Declaration checked={declarations.accurate} onChange={value => setDeclarations(current => ({ ...current, accurate: value }))}>I confirm the information and files I have provided are accurate and belong to me or relate to a motorcycle I am lawfully authorised to use.</Declaration>
              <Declaration checked={declarations.safety} onChange={value => setDeclarations(current => ({ ...current, safety: value }))}>I agree to follow MKH rider safety, road-use, food-care, customer privacy, conduct and incident-reporting requirements.</Declaration>
              <Declaration checked={declarations.privacy} onChange={value => setDeclarations(current => ({ ...current, privacy: value }))}>I have read the MKH onboarding privacy notice and understand that authorised reviewers will assess my application and supporting evidence.</Declaration>
              <Declaration checked={declarations.noCod} onChange={value => setDeclarations(current => ({ ...current, noCod: value }))}>I understand that Cash on Delivery is not enabled for the MKH Production launch and I must not collect cash from customers for MKH orders.</Declaration>
            </div>
            <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 text-xs leading-5 text-slate-500"><strong className="text-[#0F172A]">Controlled QA limitation:</strong> This application uses a synthetic NIN in Youverify Sandbox and Paystack TEST. It can be reviewed as a test application only. It cannot make you an operational rider, create a wallet or transfer recipient, assign a Zone, or enable dispatch.</div>
          </>}

          {error && <p role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 p-3 text-sm leading-6 text-red-700">{error}</p>}
          {notice && <p role="status" className="mt-4 rounded-xl border border-[#16A34A]/25 bg-[#16A34A]/[0.06] p-3 text-sm text-[#166534]">{notice}</p>}
          <div className="mt-8 flex flex-col-reverse justify-between gap-3 border-t border-slate-100 pt-6 sm:flex-row">
            <button type="button" onClick={previousStep} disabled={step === 1 || busy || draftSaving || Boolean(uploading)} className={secondaryButton}><ArrowLeft className="h-4 w-4" />Previous</button>
            <div className="flex flex-col gap-3 sm:flex-row">
              <button type="button" onClick={saveProgress} disabled={busy || draftSaving || Boolean(uploading)} className={secondaryButton}>{draftSaving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}Save progress</button>
              {step < TOTAL_STEPS ? <button type="button" onClick={nextStep} disabled={busy || draftSaving || Boolean(uploading)} className={primaryButton}>{draftSaving ? "Saving…" : "Save & Continue"}<ArrowRight className="h-4 w-4" /></button> : <button type="button" onClick={submitApplication} disabled={busy || draftSaving || Boolean(uploading) || !identity?.id || !bankAccountId || !Object.values(declarations).every(Boolean)} className={primaryButton}>{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}Submit Rider Application</button>}
            </div>
          </div>
        </div>
        <footer className="border-t border-slate-100 bg-[#0F172A] px-5 py-4 text-center text-[11px] font-semibold tracking-wide text-slate-300">MAMMY KITCHEN HUB · <span className="text-[#D4AF37]">GOOD FOOD.</span> <span className="text-[#F97316]">GREAT EXPERIENCE.</span></footer>
        </section>
      </div>
    </main>
  );
}

function DocumentStatus({ title, doc, busy }: { title: string; doc?: UploadedDocument; busy: boolean }) {
  return <p className="mt-2 flex items-center gap-2 text-xs font-semibold">{busy ? <LoaderCircle className="h-4 w-4 animate-spin text-[#F97316]" /> : doc ? <CheckCircle2 className="h-4 w-4 text-[#16A34A]" /> : <UploadCloud className="h-4 w-4 text-slate-400" />}<span className={doc ? "text-[#166534]" : "text-slate-500"}>{busy ? `Uploading ${title.toLowerCase()}…` : doc ? `${title} uploaded · ${doc.original_file_name}` : `${title} not uploaded yet`}</span></p>;
}

function Summary({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return <div className={`rounded-xl border border-slate-200 bg-white p-3 ${wide ? "sm:col-span-2" : ""}`}><p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-1 break-words text-sm font-semibold text-[#0F172A]">{value || "Not provided"}</p></div>;
}

function Declaration({ checked, onChange, children }: { checked: boolean; onChange: (value: boolean) => void; children: ReactNode }) {
  return <label className="flex items-start gap-3 text-sm leading-6 text-slate-600"><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[#F97316]" /><span>{children}</span></label>;
}

function documentLabel(type: UploadType) {
  const labels: Record<UploadType, string> = {
    profile_photo: "Profile photo", rider_license: "Rider licence", vehicle_ownership: "Vehicle ownership", vehicle_authorization: "Vehicle use authorisation", vehicle_registration: "Vehicle registration", vehicle_insurance: "Insurance", roadworthiness: "Roadworthiness", commercial_permit: "Commercial permit", address_evidence: "Address evidence",
  };
  return labels[type];
}
