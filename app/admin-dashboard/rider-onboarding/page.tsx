"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ClipboardList, ExternalLink, LoaderCircle, RefreshCw, ShieldCheck } from "lucide-react";

type RiderApplicantDetails = {
  date_of_birth?: string | null;
  alternate_phone?: string | null;
  state_of_origin?: string | null;
  lga_of_origin?: string | null;
  residential_address?: string | null;
  residential_landmark?: string | null;
  residential_lga?: string | null;
  residential_state?: string | null;
  address_pin?: { latitude?: number | string | null; longitude?: number | string | null } | null;
  rider_license_type?: string | null;
  rider_license_number?: string | null;
  rider_license_expiry?: string | null;
  bike_make?: string | null;
  bike_model?: string | null;
  registration_number?: string | null;
  engine_number?: string | null;
  chassis_number?: string | null;
  vehicle_license_expiry?: string | null;
  insurance_expiry?: string | null;
  roadworthiness_expiry?: string | null;
  next_of_kin?: {
    name?: string | null;
    relationship?: string | null;
    phone?: string | null;
    address?: string | null;
  } | null;
};

type RiderApplication = {
  id: string; applicant_user_id: string; full_name: string; email: string; phone: string;
  engagement_type: "ride_to_own" | "freelancer"; service_area: string; applicant_details: RiderApplicantDetails;
  status: string; assessment_status: string; training_status: string; is_test_applicat¶»§q«^