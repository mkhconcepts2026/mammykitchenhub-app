import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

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
        full_name: fullName,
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
        full_name: fullName,
        email,
        role: "rider_applicant",
        status: "active",
        must_change_password: false,
      })
      .select("id,role,vendor_id,status")
      .single();

    if (insertError || !inserted) return redirectTo(requestUrl, failurePath);
    profile = inserted;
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
    // vendor applicant. The current application procedure requires a
    // VENDOR_APPLICANT profile and a single-profile role change would remove
    // that account's existing customer role.
    return redirectTo(requestUrl, "/vendor-onboarding?google=account-not-eligible");
  }

  if (flow === "rider") {
    if (role === "rider") return redirectTo(requestUrl, "/rider-dashboard");
    if (role === "rider_applicant" || role === "customer") {
      return redirectTo(requestUrl, "/rider/onboarding");
    }
    return redirectTo(requestUrl, "/rider/signup?account=not-eligible");
  }

  // The generic /login Google option (if used later) must honour the
  // existing database role, never the provider's user_metadata.
  if (role === "rider_applicant") return redirectTo(requestUrl, "/rider/onboarding");
  if (role === "rider") return redirectTo(requestUrl, "/rider-dashboard");
  if (role === "vendor_applicant") return redirectTo(requestUrl, "/vendor-onboarding");
  if (role === "vendor" || profile.vendor_id) return redirectTo(requestUrl, "/vendor-dashboard-v2");
  if (role === "customer") return redirectTo(requestUrl, "/dashboard");

  await supabase.auth.signOut();
  return redirectTo(requestUrl, "/login?account=not-eligible");
}
