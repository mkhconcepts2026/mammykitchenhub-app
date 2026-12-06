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
        throw new Error("This MKH account is not eligible for Rider Onb¶»§q«^