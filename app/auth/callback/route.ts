import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  // Rider signup only redirects to this fixed, same-origin destination.
  const onboardingUrl = new URL("/rider/onboarding", origin);
  const signupErrorUrl = new URL("/rider/signup", origin);
  signupErrorUrl.searchParams.set("verification", "failed");

  if (!code) {
    return NextResponse.redirect(signupErrorUrl);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user) {
    return NextResponse.redirect(signupErrorUrl);
  }

  const user = data.user;
  const metadata = user.user_metadata ?? {};
  const fullName = String(metadata.full_name ?? metadata.name ?? "").trim();
  const phone = String(metadata.phone ?? "").trim();
  const email = String(user.email ?? "").trim().toLowerCase();

  const { data: existingProfile, error: profileReadError } = await supabase
    .from("profiles")
    .select("id,role,vendor_id")
    .eq("id", user.id)
    .maybeSingle();

  if (profileReadError) {
    return NextResponse.redirect(signupErrorUrl);
  }

  if (existingProfile) {
    const role = String(existingProfile.role ?? "").trim().toLowerCase();
    if (
      existingProfile.vendor_id ||
      (role && !["customer", "rider_applicant"].includes(role))
    ) {
      const notEligibleUrl = new URL("/rider/signup", origin);
      notEligibleUrl.searchParams.set("account", "not-eligible");
      return NextResponse.redirect(notEligibleUrl);
    }
  } else {
    const { error: profileInsertError } = await supabase.from("profiles").insert({
      id: user.id,
      full_name: fullName,
      email,
      phone,
      role: "rider_applicant",
      must_change_password: false,
    });

    if (profileInsertError) {
      const { data: racedProfile, error: retryError } = await supabase
        .from("profiles")
        .select("id,role,vendor_id")
        .eq("id", user.id)
        .maybeSingle();

      const role = String(racedProfile?.role ?? "").trim().toLowerCase();
      if (
        retryError ||
        !racedProfile ||
        racedProfile.vendor_id ||
        (role && !["customer", "rider_applicant"].includes(role))
      ) {
        return NextResponse.redirect(signupErrorUrl);
      }
    }
  }

  return NextResponse.redirect(onboardingUrl);
}
