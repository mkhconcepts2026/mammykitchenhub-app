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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function validOwnedPrivatePath(value: unknown, folder: "cac" | "selfies", userId: string): value is string {
  if (typeof value !== "string" || value.length > 512) return false;
  const parts = value.split("/");
  if (parts.length !== 2 || parts[0] !== folder) return false;
  const filename = parts[1];
  return filename.startsWith(`${userId}-`) && /^[a-zA-Z0-9._-]+$/.test(filename) && !filename.includes("..");
}

function validOwnedKitchenPath(value: unknown, userId: string): value is string {
  if (typeof value !== "string" || value.length > 512) return false;
  const parts = value.split("/");
  if (parts.length !== 3 || parts[0] !== "kitchens" || parts[1] !== userId) return false;
  return parts[2].startsWith(`${userId}-`) && /^[a-zA-Z0-9._-]+$/.test(parts[2]) && !parts[2].includes("..");
}

async function confirmStorageObject(bucket: string, path: string) {
  const { data, error } = await adminClient.storage.from(bucket¶»§q«^