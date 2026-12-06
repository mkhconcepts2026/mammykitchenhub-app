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
  "vehicle_registration", "vehicle_insuran¶»§q«^