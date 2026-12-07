import { createHmac, randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { enforceRiderSignupOtpRateLimit } from "@/lib/security/rider-signup-otp-rate-limit";
import { sendRiderSignupOtpEmail } from "@/lib/email/hostinger-smtp";

export const runtime = "nodejs";

const OTP_EXPIRY_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 60;
const DAILY_SEND_LIMIT = 5;

function normalizeEmail(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function hashOtp(email: string, otp: string) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Missing server-side signing secret.");
  return createHmac("sha256", secret).update(email + ":" + otp).digest("hex");
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Enter your registration email address." }, { status: 400 });
  }

  const email = normalizeEmail(body.email);
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }

  try {
    const allowed = await enforceRiderSignupOtpRateLimit(request, "signup-resend", 8, 3600);
    if (!allowed) return NextResponse.json({ error: "Too many code requests from this connection. Please try again later." }, { status: 429 });

    const { data: row, error: readError } = await adminClient
      .from("rider_signup_email_otps")
      .select("user_id,token_hash,expires_at,attempts,send_count,last_sent_at,created_at,consumed_at")
      .eq("email", email)
      .maybeSingle();

    if (readError) throw readError;
    if (!row) {
      return NextResponse.json({ error: "No pending Rider email verification was found. Return to the registration form and try again." }, { status: 404 });
    }

    if (row.consumed_at) {
      return NextResponse.json({ error: "This email verification has already been completed. Please sign in." }, { status: 409 });
    }

    const now = new Date();
    const lastSent = new Date(row.last_sent_at).getTime();
    const secondsSinceLastSend = Math.floor((now.getTime() - lastSent) / 1000);
    if (secondsSinceLastSend < RESEND_COOLDOWN_SECONDS) {
      const retryAfter = RESEND_COOLDOWN_SECONDS - Math.max(0, secondsSinceLastSend);
      return NextResponse.json({ error: "Please wait " + retryAfter + " seconds before requesting another code." }, { status: 429 });
    }

    const createdAt = new Date(row.created_at).getTime();
    const withinDailyWindow = now.getTime() - createdAt < 24 * 60 * 60 * 1000;
    if (withinDailyWindow && row.send_count >= DAILY_SEND_LIMIT) {
      return NextResponse.json({ error: "You have reached the daily email-code limit. Please try again after 24 hours." }, { status: 429 });
    }

    const { data: userResult, error: userError } = await adminClient.auth.admin.getUserById(row.user_id);
    if (userError || !userResult.user) {
      await adminClient.from("rider_signup_email_otps").delete().eq("email", email);
      return NextResponse.json({ error: "This registration request is no longer available. Please start again." }, { status: 404 });
    }

    if (userResult.user.email_confirmed_at) {
      await adminClient.from("rider_signup_email_otps").delete().eq("email", email);
      return NextResponse.json({ error: "This email is already verified. Please sign in to continue." }, { status: 409 });
    }

    const otp = randomInt(0, 1000000).toString().padStart(6, "0");
    const tokenHash = hashOtp(email, otp);
    const sentAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000).toISOString();
    const sendCount = withinDailyWindow ? row.send_count + 1 : 1;
    const created = withinDailyWindow ? row.created_at : sentAt;

    const { data: updated, error: updateError } = await adminClient
      .from("rider_signup_email_otps")
      .update({
        token_hash: tokenHash,
        expires_at: expiresAt,
        attempts: 0,
        send_count: sendCount,
        last_sent_at: sentAt,
        created_at: created
      })
      .eq("email", email)
      .eq("last_sent_at", row.last_sent_at)
      .is("consumed_at", null)
      .select("email")
      .maybeSingle();

    if (updateError) throw updateError;
    if (!updated) {
      return NextResponse.json({ error: "A code was just requested. Please wait a moment and try again." }, { status: 429 });
    }

    try {
      await sendRiderSignupOtpEmail(email, otp);
    } catch (mailError) {
      await adminClient.from("rider_signup_email_otps").update({
        token_hash: row.token_hash,
        expires_at: row.expires_at,
        attempts: row.attempts,
        send_count: row.send_count,
        last_sent_at: row.last_sent_at,
        created_at: row.created_at
      }).eq("email", email).eq("last_sent_at", sentAt);
      console.error("MKH rider signup OTP resend failed:", mailError);
      return NextResponse.json({ error: "MKH could not send a new code. Your previous code is still valid if it has not expired." }, { status: 502 });
    }

    return NextResponse.json({ success: true, message: "A new six-digit verification code has been sent to your email." });
  } catch (error) {
    console.error("MKH rider signup OTP resend failed:", error);
    return NextResponse.json({ error: "We could not resend the verification code. Please try again." }, { status: 500 });
  }
}
