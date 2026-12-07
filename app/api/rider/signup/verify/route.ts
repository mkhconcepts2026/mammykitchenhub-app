import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { enforceRiderSignupOtpRateLimit } from "@/lib/security/rider-signup-otp-rate-limit";

export const runtime = "nodejs";

function normalizeEmail(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function hashOtp(email: string, otp: string) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Missing server-side signing secret.");
  return createHmac("sha256", secret).update(email + ":" + otp).digest("hex");
}

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Enter the verification code sent to your email." }, { status: 400 });
  }

  const email = normalizeEmail(body.email);
  const otp = typeof body.otp === "string" ? body.otp.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(otp) || password.length < 8 || password.length > 128 || fullName.length < 3 || fullName.length > 160 || phone.length < 7 || phone.length > 20) {
    return NextResponse.json({ error: "Enter your six-digit code and confirm your registration details." }, { status: 400 });
  }

  try {
    const allowed = await enforceRiderSignupOtpRateLimit(request, "signup-verify", 20, 3600);
    if (!allowed) return NextResponse.json({ error: "Too many verification attempts from this connection. Please try again later." }, { status: 429 });

    const { data: row, error: readError } = await adminClient
      .from("rider_signup_email_otps")
      .select("user_id,token_hash,expires_at,attempts,consumed_at")
      .eq("email", email)
      .maybeSingle();

    if (readError) throw readError;
    if (!row) {
      return NextResponse.json({ error: "No pending verification was found. Start registration again." }, { status: 404 });
    }

    if (row.consumed_at) {
      return NextResponse.json({ error: "This code has already been used. Sign in or request a fresh registration code." }, { status: 409 });
    }

    if (new Date(row.expires_at).getTime() <= Date.now()) {
      return NextResponse.json({ error: "This code has expired. Select Resend code to receive a new one." }, { status: 410 });
    }

    if (row.attempts >= 5) {
      return NextResponse.json({ error: "Too many incorrect attempts. Request a new code and try again." }, { status: 429 });
    }

    const expectedHash = hashOtp(email, otp);
    if (!safeEqual(row.token_hash, expectedHash)) {
      await adminClient
        .from("rider_signup_email_otps")
        .update({ attempts: row.attempts + 1 })
        .eq("email", email)
        .eq("attempts", row.attempts)
        .is("consumed_at", null);
      return NextResponse.json({ error: "That code is not correct. Check the email and try again." }, { status: 400 });
    }

    const { data: userResult, error: userError } = await adminClient.auth.admin.getUserById(row.user_id);
    if (userError || !userResult.user) {
      return NextResponse.json({ error: "This registration request is no longer available. Please start again." }, { status: 404 });
    }

    const { data: existingProfile, error: profileReadError } = await adminClient
      .from("profiles")
      .select("id,role,vendor_id")
      .eq("id", row.user_id)
      .maybeSingle();

    if (profileReadError) throw profileReadError;

    if (existingProfile) {
      const role = String(existingProfile.role ?? "").trim().toLowerCase();
      if (existingProfile.vendor_id || (role && !["customer", "rider_applicant"].includes(role))) {
        return NextResponse.json({ error: "This MKH account is not eligible for Rider Onboarding. Please contact Support." }, { status: 403 });
      }
    }

    // Atomically claim the OTP before changing account state. Only one concurrent request can win.
    const claimedAt = new Date().toISOString();
    const { data: claimedOtp, error: claimError } = await adminClient
      .from("rider_signup_email_otps")
      .update({ consumed_at: claimedAt })
      .eq("email", email)
      .eq("user_id", row.user_id)
      .eq("token_hash", row.token_hash)
      .is("consumed_at", null)
      .gt("expires_at", claimedAt)
      .lt("attempts", 5)
      .select("user_id")
      .maybeSingle();

    if (claimError) throw claimError;
    if (!claimedOtp) {
      return NextResponse.json({ error: "This code has expired or has already been used. Request a new code to continue." }, { status: 409 });
    }

    try {
      if (existingProfile) {
        const { error: profileUpdateError } = await adminClient
          .from("profiles")
          .update({
            full_name: fullName,
            email,
            phone,
            role: "rider_applicant",
            status: "active",
            must_change_password: false
          })
          .eq("id", row.user_id);
        if (profileUpdateError) throw profileUpdateError;
      } else {
        const { error: profileInsertError } = await adminClient.from("profiles").insert({
          id: row.user_id,
          full_name: fullName,
          email,
          phone,
          role: "rider_applicant",
          status: "active",
          must_change_password: false
        });
        if (profileInsertError) throw profileInsertError;
      }

      const { error: confirmError } = await adminClient.auth.admin.updateUserById(row.user_id, {
        email_confirm: true,
        password,
        user_metadata: {
          ...(userResult.user.user_metadata ?? {}),
          full_name: fullName,
          phone,
          intended_role: "rider_applicant"
        }
      });
      if (confirmError) throw confirmError;

      const { error: deleteError } = await adminClient
        .from("rider_signup_email_otps")
        .delete()
        .eq("email", email)
        .eq("user_id", row.user_id)
        .eq("consumed_at", claimedAt);
      if (deleteError) console.error("MKH rider signup OTP cleanup failed:", deleteError);
    } catch (error) {
      await adminClient
        .from("rider_signup_email_otps")
        .update({ consumed_at: null })
        .eq("email", email)
        .eq("user_id", row.user_id)
        .eq("consumed_at", claimedAt);
      throw error;
    }

    return NextResponse.json({ success: true, message: "Your email is verified. Taking you to Rider Onboarding." });
  } catch (error) {
    console.error("MKH rider signup OTP verification failed:", error);
    return NextResponse.json({ error: "We could not verify your email just now. Please try again." }, { status: 500 });
  }
}
