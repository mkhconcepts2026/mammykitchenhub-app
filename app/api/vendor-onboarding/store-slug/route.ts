import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(message: string, status = 400) {
  return NextResponse.json({ success: false, message }, { status, headers: { "Cache-Control": "no-store, private" } });
}

function sameSiteRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (!host) return false;
  try { return new URL(origin).host.toLowerCase() === host.toLowerCase(); }
  catch { return false; }
}

export async function POST(request: Request) {
  if (!sameSiteRequest(request)) return fail("This store URL check must come from the MKH onboarding page.", 403);
  let body: any;
  try { body = await request.json(); }
  catch { return fail("Invalid request body."); }

  const slug = typeof body?.slug === "string" ? body.slug.trim().toLowerCase() : "";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 80) {
    return fail("Enter a valid store URL using letters, numbers and single hyphens.");
  }

  try {
    const [vendorResult, applicationResult] = await Promise.all([
      adminClient.from("vendors").select("id").ilike("slug", slug).limit(1),
      (adminClient as any).from("vendor_applications").select("id,status").ilike("store_slug", slug).limit(20),
    ]);
    if (vendorResult.error || ap¶»§q«^