import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import {
  guardNonProductionProductionDatabaseWrite,
  isMkhControlledTestSupabaseProject,
  requireVendorOnboardingUser,
  vendorPayoutJson,
} from "@/lib/vendor-payouts/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type YouverifyPayload = {
  success?: boolean;
  statusCode?: number;
  data?: {
    status?: string;
    entityId?: string;
    allValidationPassed?: boolean;
  };
};

function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function sandboxConfiguration() {
  // MKH-Production Supabase is the controlled QA database. Allow the Youverify
  // sandbox from the app's Vercel Production runtime only while this exact
  // Supabase project is configured. The synthetic NIN is never accepted on a
  // different Supabase project or sent to a live Youverify endpoint.
  if (!isMkhControlledTestSupabaseProject()) return null;
  const apiKey = process.env.YOUVERIFY_TEST_API_KEY;
  const expectedNin = "11111111111";
  const baseUrl = process.env.YOUVERIFY_TEST_BASE_URL || "https://api.sandbox.youverify.co";
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return null;
  }
  if (
    !apiKey ||
    parsed.protocol !== "https:" ||
    parsed.hostname !== "api.sandbox.youverify.co" ||
    parsed.pathname !== "/"
  ) retur¶»§q«^