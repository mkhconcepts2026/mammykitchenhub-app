import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { guardNonProductionProductionDatabaseWrite } from "@/lib/vendor-payouts/server";

export const dynamic = "force-dynamic";

function jsonError(message: string, status: number) {
  return NextResponse.json(
    { success: false, message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function normalizeStatus(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function isOwnedObjectPath(value: unknown, folder: string, userId: string): value is string {
  if (typeof value !== "string" || value.length > 1024) return false;
  const segments = value.split("/");
  if (segments.length !== 2 || segments[0] !== folder) return false;
  const name = segments[1];
  return name.startsWith(userId + "-") && !name.includes("..") && !name.includes(String.fromCharCode(92));
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return jsonError("Authentication required.", 401);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request body.", 400);
  }

  const source = body?.source;
  const kitchenPhotoPath = body?.kitchenPhotoPath;
  if ((source !== "application" && source !== "v¶»§q«^