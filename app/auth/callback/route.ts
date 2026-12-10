import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";

type PortalFlow = "rider" | "vendor" | "auto";

function redirectTo(requestUrl: URL, path: string) {
  return NextResponse.redirect(new URL(path, requestUrl.origin));
}

function normaliseRole(value: unknown) {
  return String(value ?? "").trim().toLowerCase();
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const requestedFlow = requestUrl.searchParams.get("flow");
  const flow: PortalFlow =
    requestedFlow === "rider" || requestedFlow === "vendor" ? requestedFlow : "auto";

  const failurePath =
    flow === "vendor"
      ? "/vendor-onboarding?google=failed"
      : flow === "rider"
        ? "/rider/signup?verification=failed"
        : "/login?google=failed";

  if (!code) return redirectTo(requestUrl, failurePath);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) return redirectTo(requestUrl, failurePath);

  const user = data.user;
  const metadata = user.user_metadata ?? {};
  const fullName = String(metadata.full_name ?? metadata.name ?? "").trim();
  const email = String(user.email ?? "").trim().toLowerCase();

  if (!email) return redirectTo(requestUrl, failurePath);

  const { data: existingProfile, error: profileReadError } = await supabase
    .from("profiles")
    .select("id,role,vendor_id,status")
    .eq("id", user.id)
    .maybeSingle();

  if (profileReadError) return redirectTo(requestUrl, failurePath);

  let profile = existingProfile;
  if (!profile && flow === "vendor") {
    const { data: inserted, error: insertError } = await supabase
      .from("profiles")
      .insert({
        id: user.id,
        full_name: fullName || email.split("@")[0],
        email,
        role: "VENDOR_APPLICANT",
        status: "active",
        must_change_password: false,
      })
      .select("id,role,vendor_id,status")
      .single();

    if (insertError || !inserted) return redirectTo(requestUrl, failurePath);
    profile = inserted;
  } else if (!profile && flow === "rider") {
    const { data: inserted, error: insertError } = await supabase
      .from("profiles")
      .insert({
        id: user.id,
        full_name: fullName || email.split("@")[0],
        email,
        role: "rider_applicant",
        status: "active",
        must_change_password: false,
      })
      .select("id,role,vendor_id,status")
      .single();

    if (insertError || !inserted) return redirectTo(requestUrl, failurePath);
    profile = inserted;
  } else if (!profile && flow === "auto") {
    // A generic Google sign-in from /login is also the first-time customer
    // registration path. Never create a customer profile for an email already
    // present in MKH's employee register: staff profiles must be provisioned
    // and assigned by MKH, not self-created through public authentication.
    const { data: employeeRecord, error: employeeLookupError } = await adminClient
      .from("employees")
      .select("id")
      .ilike("email", email)
      .limit(1)
      .maybeSingle();

    if (employeeLookupError) {
      return redirectTo(requestUrl, "/login?google=profile-setup-failed");
    }

    if (employeeRecord) {
      await supabase.auth.signOut();
      return redirectTo(requestUrl, "/login?google=profile-required");
    }

    const { data: inserted, error: insertError } = await supabase
      .from("profiles")
      .insert({
        id: user.id,
        full_name: fullName || email.split("@")[0],
        email,
        role: "customer",
        status: "active",
        must_change_password: false,
      })
      .select("id,role,vendor_id,status")
      .single();

    if (insertError || !inserted) {
      // If two callbacks arrive together, accept the profile created by the
      // other request rather than sending a successful OAuth user back to login.
      const { data: racedProfile, error: racedProfileError } = await supabase
        .from("profiles")
        .select("id,role,vendor_id,status")
        .eq("id", user.id)
        .maybeSingle();

      if (racedProfileError || !racedProfile) {
        return redirectTo(requestUrl, "/login?google=profile-setup-failed");
      }
      profile = racedProfile;
    } else {
      profile = inserted;
    }
  }

  if (!profile) return redirectTo(requestUrl, failurePath);

  const role = normaliseRole(profile.role);
  const accountStatus = normaliseRole(profile.status);
  if (["suspended", "disabled", "inactive", "rejected"].includes(accountStatus)) {
    await supabase.auth.signOut();
    return redirectTo(requestUrl, "/login?account=inactive");
  }

  if (flow === "vendor") {
    if (profile.vendor_id || role === "vendor") {
      return redirectTo(requestUrl, "/vendor-dashboard-v2");
    }
    if (role === "vendor_applicant") {
      return redirectTo(requestUrl, "/vendor-onboarding?google=connected");
    }
    // A customer identity is intentionally not silently converted into a
    // vendor applicant. A vendor application must use its own authorised flow.
    return redirectTo(requestUrl, "/vendor-onboarding?google=account-not-eligible");
  }

  if (flow === "rider") {
    if (role === "rider") return redirectTo(requestUrl, "/rider-dashboard");
    if (role === "rider_applicant" || role === "customer") {
      return redirectTo(requestUrl, "/rider/onboarding");
    }
    return redirectTo(requestUrl, "/rider/signup?account=not-eligible");
  }

  // Generic customer login honours existing assigned roles; it never trusts
  // Google user_metadata to grant vendor, rider, or employee permissions.
  if (role === "rider_applicant") return redirectTo(requestUrl, "/rider/onboarding");
  if (role === "rider") return redirectTo(requestUrl, "/rider-dashboard");
  if (role === "vendor_applicant") return redirectTo(requestUrl, "/vendor-onboarding");
  if (role === "vendor" || profile.vendor_id) return redirectTo(requestUrl, "/vendor-dashboard-v2");
  if (role === "customer") return redirectTo(requestUrl, "/dashboard");

  await supabase.auth.signOut();
  return redirectTo(requestUrl, "/login?account=not-eligible");
}
