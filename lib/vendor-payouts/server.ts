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
          code: "AUTHENTICATION_REQUIRED",
          message: "Please finish signing in to your vendor account before continuing onboarding.",
        },
        401,
      ),
    } as const;
  }

  return { user, supabase } as const;
}

/**
 * Local/Preview safety rail: the local development branch must never write
 * onboarding test records into MKH-PRODUCTION's Supabase project.
 * Production runtime is deliberately not blocked by this helper.
 */
export function guardNonProductionProductionDatabaseWrite() {
  if (process.env.VERCEL_ENV === "production") return null;

  const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!configuredUrl) {
    return vendorPayoutJson(
      { success: false, message: "Supabase is not configured on the server." },
      503,
    );
  }

  try {
    const hostname = new URL(configuredUrl).hostname.toLowerCase();
    if (hostname.startsWith("ujjxnexhuuekrbrnnwcg.")) {
      return vendorPayoutJson(
        {
          success: false,
          code: "PRODUCTION_DATABASE_WRITE_BLOCKED",
          message: "Onboarding test writes are disabled while this non-production app is connected to MKH-PRODUCTION. Use a dedicated local/test database before testing submissions.",
        },
        503,
      );
    }
  } catch {
    return vendorPayoutJson(
      { success: false, message: "The configured Supabase URL is invalid." },
      503,
    );
  }

  return null;
}

function requirePaystackTestKey() {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key || !key.startsWith("sk_test_")) {
    throw new Error(
      "Vendor bank verification is TEST-only in this build. Configure PAYSTACK_SECRET_KEY with an sk_test_ key.",
    );
  }
  return key;
}

export async function paystackVendorRequest<T = any>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const key = requirePaystackTestKey();
  const response = await fetch(`https://api.paystack.co${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.status !== true) {
    const error = new Error("Paystack request failed.");
    (error as Error & { httpStatus?: number }).httpStatus = response.status;
    throw error;
  }

  return payload as T;
}

function vendorEncryptionKey() {
  const encoded = process.env.MKH_VENDOR_PAYOUT_ENCRYPTION_KEY;
  if (!encoded) {
    throw new Error("MKH_VENDOR_PAYOUT_ENCRYPTION_KEY is not configured on the server.");
  }

  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) {
    throw new Error("MKH_VENDOR_PAYOUT_ENCRYPTION_KEY must be Base64-encoded 32-byte key material.");
  }
  return key;
}

export function encryptVendorAccountNumber(accountNumber: string) {
  if (!/^\d{10}$/.test(accountNumber)) {
    throw new Error("A valid 10-digit Nigerian bank account number is required.");
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", vendorEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(accountNumber, "utf8"),
    cipher.final(),
  ]);
  return [
    "v1",
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    encrypted.toString("base64"),
  ].join(":");
}

export function decryptVendorAccountNumber(payload: string) {
  const [version, ivEncoded, authTagEncoded, ciphertextEncoded, extra] = String(payload ?? "").split(":");
  if (version !== "v1" || !ivEncoded || !authTagEncoded || !ciphertextEncoded || extra !== undefined) {
    throw new Error("Stored vendor bank-account ciphertext has an unsupported format.");
  }
  const iv = Buffer.from(ivEncoded, "base64");
  const authTag = Buffer.from(authTagEncoded, "base64");
  const ciphertext = Buffer.from(ciphertextEncoded, "base64");
  if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length !== 10) {
    throw new Error("Stored vendor bank-account ciphertext is invalid.");
  }
  const decipher = createDecipheriv("aes-256-gcm", vendorEncryptionKey(), iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  if (!/^\d{10}$/.test(plaintext)) {
    throw new Error("Stored vendor bank-account number failed validation.");
  }
  return plaintext;
}
