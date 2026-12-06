"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { createClient } from "@/lib/supabase/client";
import BusinessLocationSelector from "@/components/vendor-onboarding/BusinessLocationSelector";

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
¶»§q«^