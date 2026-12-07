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
  const { data, error: readError } = await adminClient.from("rider_onboarding_documents")
    .select("id,document_type,original_file_name,mime_type,size_bytes,review_status,created_at")
    .eq("applicant_user_id", user.id).is("application_id", null).order("created_at", { ascending: false }).limit(100);
  if (readError) return json({ success: false, message: "Unable to load your application documents." }, 500);
  return json({ success: true, documents: data ?? [] });
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return json({ success: false, message: "Please sign in before uploading documents." }, 401);
  if (!user.email_confirmed_at) return json({ success: false, message: "Verify your email before uploading documents." }, 409);
  const { data: profile, error: profileError } = await adminClient.from("profiles").select("id,role,vendor_id").eq("id", user.id).maybeSingle();
  const role = String(profile?.role ?? "").trim().toLowerCase();
  if (profileError || !profile || profile.vendor_id || !["customer", "rider_applicant"].includes(role)) return json({ success: false, message: "This account is not eligible for Rider Onboarding documents." }, 403);

  let body: any;
  try { body = await request.json(); } catch { return json({ success: false, message: "A valid JSON request is required." }, 400); }
  const { data: openApplication, error: applicationError } = await adminClient.from("rider_applications")
    .select("id,status").eq("applicant_user_id", user.id).in("status", ["pending", "under_review", "approved_test"]).limit(1).maybeSingle();
  if (applicationError) return json({ success: false, message: "Unable to confirm whether your Rider Application is under review." }, 500);
  if (openApplication) return json({ success: false, message: "Your documents are locked while the Rider Application is under review. Upload corrections only after MKH marks the application Requires Attention or Rejected." }, 409);

  const documentType = String(body?.document_type ?? "");
  const storagePath = typeof body?.storage_path === "string" ? body.storage_path.trim() : "";
  const originalName = typeof body?.original_file_name === "string" ? body.original_file_name.trim().slice(0, 200) : "";
  const mimeType = typeof body?.mime_type === "string" ? body.mime_type.trim().toLowerCase() : "";
  const sizeBytes = Number(body?.size_bytes);
  const parts = storagePath.split("/");
  if (!allowedTypes.has(documentType) || !allowedMime.has(mimeType) || !originalName || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 10 * 1024 * 1024) {
    return json({ success: false, message: "The document type, file name, format or size is invalid." }, 400);
  }
  if (documentType === "profile_photo" && (!mimeType.startsWith("image/") || sizeBytes > 5 * 1024 * 1024)) return json({ success: false, message: "Profile photographs must be JPEG, PNG or WebP and no larger than 5 MB." }, 400);
  if (parts.length !== 2 || parts[0] !== user.id || !/^[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/i.test(parts[1])) return json({ success: false, message: "The uploaded file path is invalid." }, 400);

  const { data: listed, error: listError } = await adminClient.storage.from(BUCKET).list(user.id, { search: parts[1], limit: 20 });
  if (listError || !Array.isArray(listed) || !listed.some(item => item.name === parts[1])) {
    return json({ success: false, message: "MKH could not confirm the private upload. Please upload the file again." }, 400);
  }

  const { data: saved, error: saveError } = await adminClient.from("rider_onboarding_documents").insert({
    applicant_user_id: user.id,
    document_type: documentType,
    storage_path: storagePath,
    original_file_name: originalName,
    mime_type: mimeType,
    size_bytes: sizeBytes,
    review_status: "pending",
  }).select("id,document_type,original_file_name,review_status,created_at").single();
  if (saveError || !saved) {
    console.error("Rider application document metadata save failed:", saveError?.message ?? "No row returned");
    return json({ success: false, message: "The private file was received, but MKH could not record its document reference." }, 500);
  }
  return json({ success: true, document: saved });
}
