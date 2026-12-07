import { createHmac, randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { enforceRiderSignupOtpRateLimit } from "@/lib/security/rider-signup-otp-rate-limit";
import { sendRiderSignupOtpEmail } from "@/lib/email/hostinger-smtp";

export const runtime = "nodejs";

const OTP_EXPIRY_MINUTES = 10;

function normalizeEmail(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function hashOtp(email: string, otp: string) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Missing server-side signing secret.");
  return createHmac("sha256", secret).update(email + ":" + otp).digest("hex");
}

function validEmail(email: string) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Please check the registration details and try again." }, { status: 400 });
  }

  const email = normalizeEmail(body.email);
  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!validEmail(email) || fullName.length < 3 || fullName.length > 160 || phone.length < 7 || phone.length > 20 || password.length < 8 || password.length > 128) {
    return NextResponse.json({ error: "Enter a valid name, email, phone number and password of at least 8 characters." }, { status: 400 });
  }

  try {
    const allowed = await enforceRiderSignupOtpRateLimit(request, "signup-start", 8, 3600);
    if (!allowed) return NextResponse.json({ error: "Too many signup code requests from this connection. Please try again later." }, { status: 429 });

    const { data: pending, error: pendingError } = await adminClient
      .from("rider_signup_email_otps")
      .select("user_id")
      .eq("email", email)
      .maybeSingle();

    if (pendingError) throw pendingError;

    if (pending?.user_id) {
      const { data: userResult, error: userError } = await adminClient.auth.admin.getUserById(pending.user_id);
      if (userError || !userResult.user) {
        await adminClient.from("rider_signup_email_otps").delete().eq("email", email);
      } else if (userResult.user.email_confirmed_at) {
        await adminClient.from("rider_signup_email_otps").delete().eq("email", email);
        return NextResponse.json({ error: "This email already has a verified MKH account. Please sign in to continue." }, { status: 409 });
      } else {
        return NextResponse.json({
          success: true,
          alreadyPending: true,
          message: "A verification request is already open for this email. Enter the latest code or choose Resend code."
        });
      }
    }

    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: false,
      user_metadata: {
        full_name: fullName,
        phone,
        intended_role: "rider_applicant"
      }
    });

    if (createError || !created.user) {
      const duplicate = /already|registered|exists/i.test(createError?.message ?? "");
      return NextResponse.json({
        error: duplicate
          ? "An MKH account already exists for this email. Please sign in or contact MKH Support if you cannot access it."
          : "We could not start your Rider registration. Please try again."
      }, { status: duplicate ? 409 : 500 });
    }

    const userId = created.user.id;
    const otp = randomInt(0, 1000000).toString().padStart(6, "0");
    const now = new Date();
    const { error: otpInsertError } = await adminClient
      .from("rider_signup_email_otps")
      .insert({
        email,
        user_id: userId,
        token_hash: hashOtp(email, otp),
        expires_at: new Date(now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000).toISOString(),
        attempts: 0,
        send_count: 1,
        last_sent_at: now.toISOString(),
        created_at: now.toISOString()
      });

    if (otpInsertError) {
      await adminClient.auth.admin.deleteUser(userId);
      throw otpInsertError;
    }

    try {
      await sendRiderSignupOtpEmail(email, otp);
    } catch (mailError) {
      await adminClient.from("rider_signup_email_otps").delete().eq("email", email);
      await adminClient.auth.admin.deleteUser(userId);
      console.error("MKH rider signup email delivery failed:", mailError);
      return NextResponse.json({ error: "MKH could not send the verification email. Please try again shortly." }, { status: 502 });
    }

    return NextResponse.json({
      success: true,
      message: "A six-digit verification code has been sent to your email. Enter it below to continue to Rider Onboarding."
    });
  } catch (error) {
    console.error("MKH rider signup start failed:", error);
    return NextResponse.json({ error: "We could not start your Rider registration. Please try again." }, { status: 500 });
  }
}
