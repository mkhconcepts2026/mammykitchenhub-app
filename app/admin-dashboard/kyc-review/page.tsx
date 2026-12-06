"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type KycApplication = {
  source: "application" | "vendor_kyc";
  id: string;
  vendorId?: string;
  displayName: string;
  email: string | null;
  vendorType: string | null;
  applicationStatus: string | null;
  kycStatus: string;
  createdAt: string | null;
  documentAvailability: {
    cac: boolean;
    nationalId: boolean;
    onlineNin?: boolean;
    selfie: boolean;
    kitchenPhoto: boolean;
  };
  identityVerification?: {
    provider: string;
    environment: "sandbox" | "live";
    status: string;
    allValidationPassed: boolean;
    consentRecorded: boolean;
    subjectType: "owner" | "authorized_representative";
    subjectFullName: string;
    verifiedAt: string | null;
  } | null;
};

type KycDocument = {
  key: string;
  label: string;
  available: boolean;
  url: string | null;
};
type QueueResult = { success: boolean; applications?: KycApplication[]; message?: string };

const supabase = createClient();

export default function AdminKycReviewPage() {
  const router = useRouter();
  const [applications, setApplications] = useState<KycApplication[]>([]);
  const [selected, setSelected] = useState<KycApplication | null>(null);
  const [documents, setDocuments] = useState<KycDocument[]>([]);
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [loa¶»§q«^