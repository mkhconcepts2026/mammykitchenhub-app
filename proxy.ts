import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

function normaliseRole(value: unknown) {
  return String(value ?? "").trim().toLowerCase();
}

function dashboardForRole(role: string, hasVendorId: boolean) {
  if (role === "rider_applicant") return "/rider/onboarding";
  if (role === "rider") return "/rider-dashboard";
  if (role === "vendor_applicant") return "/vendor-onboarding";
  if (role === "vendor" || hasVendorId) return "/vendor-dashboard-v2";
  if (role === "customer") return "/dashboard";
  if (["admin", "coo", "executive", "operations", "division"].includes(role)) return "/admin-dashboard";
  if (role === "hr") return "/hr";
  if (role === "finance") return "/finance";
  if (role === "territory") return "/territory-relationship-manager";
  if (["zonal_manager", "zone_manager", "zonemanager", "zonalmanager", "zm"].includes(role)) return "/zonal-manager-dashboard";
  if (["vendor_hub_agent", "vendorhubagent", "vha"].includes(role)) return "/vendor-hub-agent-dashboard";
  if (role === "support") return "/support";
  if (role === "growth" || role === "marketing") return "/marketing-growth";
  if (role === "relationship_manager") return "/manager";
  return "/login?account=no-dashboard";
}

function redirectWithCookies(
  request: NextRequest,
  destination: string,
  response: NextResponse,
) {
  const url = request.nextUrl.clone();
  const [pathname, query] = destination.split("?", 2);
  url.pathname = pathname;
  url.search = query ? `?${query}` : "";
  const redirectResponse = NextResponse.redirect(url);
  for (const cookie of response.cookies.getAll()) {
    redirectResponse.cookies.set(cookie);
  }
  return redirectResponse;
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // Rider registration is public. The onboarding form itself requires a
  // signed-in account and is handled by the role checks below.
  if (pathname === "/rider/signup") {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  // Validate the actual Supabase session rather than trusting the presence
  // of a cookie whose name contains "auth-token".
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    const next = encodeURIComponent(pathname + request.nextUrl.search);
    return redirectWithCookies(request, `/login?next=${next}`, response);
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role,status,vendor_id")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return redirectWithCookies(request, "/login?account=profile-required", response);
  }

  const role = normaliseRole(profile.role);
  const status = normaliseRole(profile.status);
  if (status !== "active") {
    await supabase.auth.signOut();
    return redirectWithCookies(request, "/login?account=inactive", response);
  }

  const roleHome = dashboardForRole(role, Boolean(profile.vendor_id));
  const isCustomerDashboard = pathname === "/dashboard" || pathname.startsWith("/dashboard/");
  const isVendorDashboard =
    pathname === "/vendor-dashboard-v2" ||
    pathname.startsWith("/vendor-dashboard-v2/") ||
    pathname === "/vendor" ||
    pathname.startsWith("/vendor/");
  const isRiderPortal = pathname === "/rider" || pathname.startsWith("/rider/");
  const isRiderDashboard =
    pathname === "/rider-dashboard" || pathname.startsWith("/rider-dashboard/");
  const isZmDashboard = pathname === "/zonal-manager-dashboard" || pathname.startsWith("/zonal-manager-dashboard/");
  const isVhaDashboard = pathname === "/vendor-hub-agent-dashboard" || pathname.startsWith("/vendor-hub-agent-dashboard/");

  if (isCustomerDashboard && role !== "customer") {
    return redirectWithCookies(request, roleHome, response);
  }

  if (isVendorDashboard && !(role === "vendor" || Boolean(profile.vendor_id))) {
    return redirectWithCookies(request, roleHome, response);
  }

  if (isRiderDashboard && role !== "rider") {
    return redirectWithCookies(request, roleHome, response);
  }

  if (isZmDashboard && !["zonal_manager", "zone_manager", "zonemanager", "zonalmanager", "zm"].includes(role)) {
    return redirectWithCookies(request, roleHome, response);
  }

  if (isVhaDashboard && !["vendor_hub_agent", "vendorhubagent", "vha"].includes(role)) {
    return redirectWithCookies(request, roleHome, response);
  }

  if (isRiderPortal) {
    const isOnboarding = pathname === "/rider/onboarding" || pathname.startsWith("/rider/onboarding/");
    if (isOnboarding) {
      if (!["rider_applicant", "customer"].includes(role) && role !== "rider") {
        return redirectWithCookies(request, roleHome, response);
      }
      if (role === "rider") {
        return redirectWithCookies(request, "/rider-dashboard", response);
      }
    } else if (role !== "rider") {
      return redirectWithCookies(request, roleHome, response);
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/vendor/:path*",
    "/vendor-dashboard-v2/:path*",
    "/rider/:path*",
    "/manager/:path*",
    "/admin/:path*",
    "/hr/:path*",
    "/finance/:path*",
    "/support/:path*",
    "/marketing-growth/:path*",
    "/rider-dashboard/:path*",
    "/zonal-manager-dashboard/:path*",
    "/vendor-hub-agent-dashboard/:path*",
  ],
};
