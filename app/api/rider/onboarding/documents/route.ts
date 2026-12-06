import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const BUCKET = "rider-onboarding-documents";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
const allowedTypes = new Set([
  "profile_photo", "rider_license", "vehicle_ownership", "vehicle_authorization",
  "vehicle_registration", "vehicle_insurance", "roadworthiness", "commercial_permit", "address_evidence",
]);
const allowedMime = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return json({ success: false, message: "Please sign in." }, 401);
  const { data: profile, error: profileError } = await adminClient.from("profiles").select("id,role,vendor_id").eq("id", user.id).maybeSingle();
  const role = String(profile?.role ?? "").trim().toLowerCase();
  if (profileError || !profile || profile.vendor_id || !["customer", "rider_applicant"].includes(role)) return json({ success: false, message: "This account is not eligible for Rider Onboarding documents." }, 403);
  const { data, error: readError } = await adminClient.from("rider_onboarding_docum¶»§q«^