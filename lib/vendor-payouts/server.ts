import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const vendorPayoutNoStoreHeaders = {
  "Cache-Control": "no-store, private",
};

// The MKH Supabase project below is intentionally used as the controlled QA
// database, even when the connected Vercel deployment is labelled Production.
// This explicit project-ref check keeps synthetic Youverify NIN testing bound
// to that one database and prevents it from carrying over to a future live DB.
const MKH_CONTROLLED_TEST_SUPABASE_PROJECT_REF = "ujjxnexhuuekrbrnnwcg";

export function isMkhControlledTestSupabaseProject() {
  const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!configuredUrl) return false;
  try {
    const hostname = new URL(configuredUrl).hostname.toLowerCase();
    return hostname === `${MKH_CONTROLLED_TEST_SUPABASE_PROJECT_REF}.supabase.co`;
  } catch {
    return false;
  }
}

export function vendorPayoutJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: vendorPayoutNoStoreHeaders,
  });
}

export async function requireVendorOnboardingUser() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user?.id || !user.email) {
    return {
      response: vendorPayoutJson(
        {
          success: false,
          code: "AUTHENTICATION_REQUI¶»§q«^