import { createHmac } from "node:crypto";
import { adminClient } from "@/lib/supabase/admin";

export async function enforceRiderSignupOtpRateLimit(
  request: Request,
  scope: string,
  limit: number,
  windowSeconds: number
) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Missing server-side signing secret.");

  const realIp = request.headers.get("x-real-ip")?.trim();
  const vercelIp = request.headers.get("x-vercel-forwarded-for")?.trim();
  const forwardedFor = request.headers.get("x-forwarded-for")?.split(",").map(value => value.trim()).filter(Boolean);
  const ip = realIp || vercelIp || (forwardedFor?.length ? forwardedFor[forwardedFor.length - 1] : "") || "unknown";

  // Store only a keyed digest, never the caller's raw IP address.
  const ipHash = createHmac("sha256", secret).update(scope + ":" + ip).digest("hex");
  const { data, error } = await adminClient.rpc("consume_rider_signup_email_otp_rate_limit", {
    p_ip_hash: ipHash,
    p_limit: limit,
    p_window_seconds: windowSeconds
  });

  if (error) throw error;
  return data === true;
}
