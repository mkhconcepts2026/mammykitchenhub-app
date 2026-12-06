import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { isMkhControlledTestSupabaseProject } from "@/lib/vendor-payouts/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type YouverifyPayload = {
  success?: boolean;
  statusCode?: number;
  data?: { status?: string; entityId?: string; allValidationPassed?: boolean };
};

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function sandboxConfiguration() {
  // MKH-Production is the explicitly approved controlled QA Supabase project.
  // Synthetic test NIN verification may run from Vercel Production only while
  // the server points to this exact project and uses Youverify's sandbox host.
  if (!isMkhControlledTestSupabaseProject()) return null;
  const apiKey = process.env.YOUVERIFY_TEST_API_KEY;
  if (!apiKey) return null;
  return { apiKey, baseUrl: "https://api.sandbox.youverify.co", testNin: "11111111111" };
}

export ¶»§q«^