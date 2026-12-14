import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

function normaliseRole(value: unknown) {
  return String(value ?? "").trim().toLowerCase();
}

const STAFF_ACCESS_ROLES = new Set([
  "ADMIN", "COO", "EXECUTIVE", "OPERATIONS", "DIVISION", "HR", "FINANCE",
  "TERRITORY", "ZONAL_MANAGER", "VENDOR_HUB_AGENT", "SUPPORT", "GROWTH",
  "RELATIONSHIP_MANAGER", "ZM", "ZONE_MANAGER", "ZONEMANAGER", "ZONALMANAGER",
  "VHA", "VENDORHUBAGENT",
]);

const STAFF_PAGE_PREFIXES = [
  "/admin-dashboard",
  "/admin",
  "/hr",
  "/finance",
  "/support",
  "/marketing-growth",
  "/territory-relationship-manager",
  "/manager",
  "/manager-v3",
  "/zonal-manager-dashboard",
  "/vendor-hub-agent-dashboard",
];

const STAFF_API_PREFIXES = [
  "/api/admin",
  "/api/hr",
  "/api/support",
  "/api/marketing-growth",
  "/api/zm",
  "/api/vha",
  "/api/employee-security",
];

function isUnderPath(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function matchesAnyPath(pathname: string, prefixes: string[]) {
  return prefixes.some((prefix) => isUnderPath(pathname, prefix));
}

function isEmployeeMfaRoute(pathname: string) {
  return isUnderPath(pathname, "/employee/mfa");
}

function isEmployeeMfaPreAuthRoute(pathname: string) {
  return pathname === "/employee/mfa/setup" || pathname === "/employee/mfa/challenge";
}

function staffPageRoleAllowed(pathname: string, role: string) {
  if (isUnderPath(pathname, "/admin-dashboard") || isUnderPath(pathname, "/admin")) {
    return ["ADMIN", "COO", "EXECUTIVE", "OPERATIONS", "DIVISION"].includes(role);
  }
  if (isUnderPath(pathname, "/hr")) return role === "HR";
  if (isUnderPath(pathname, "/finance")) return ["FINANCE", "ADMIN", "COO"].includes(role);
  if (isUnderPath(pathname, "/support")) return ["SUPPORT", "ADMIN", "COO"].includes(role);
  if (isUnderPath(pathname, "/marketing-growth")) {
    return ["GROWTH", "ADMIN", "COO", "EXECUTIVE"].includes(role);
  }
  if (isUnderPath(pathname, "/territory-relationship-manager")) {
    return ["TERRITORY", "ADMIN", "COO"].includes(role);
  }
  if (isUnderPath(pathname, "/manager") || isUnderPath(pathname, "/manager-v3")) {
    return ["RELATIONSHIP_MANAGER", "ADMIN", "COO"].includes(role);
  }
  if (isUnderPath(pathname, "/zonal-manager-dashboard")) {
    return ["ZONAL_MANAGER", "ZONE_MANAGER", "ZM", "ZONEMANAGER", "ZONALMANAGER", "ADMIN", "COO"].includes(role);
  }
  if (isUnderPath(pathname, "/vendor-hub-agent-dashboard")) {
    return ["VENDOR_HUB_AGENT", "VENDORHUBAGENT", "VHA"].includes(role);
  }
  return false;
}

function mfaApiResponse(code: string, message: string, status: number) {
  return NextResponse.json(
    { success: false, code, message },
    { status, headers: { "Cache-Control": "no-store, private" } },
  );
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
    // The device-management entry page is informational and must be visible
    // before sign-in. The actual /employee/mfa/manage page remains protected
    // by the employee role, verified TOTP factor and AAL2 checks below.
    if (pathname === "/employee/mfa/manage-access") {
      return response;
    }

    if (matchesAnyPath(pathname, STAFF_API_PREFIXES)) {
      return mfaApiResponse("AUTH_REQUIRED", "Please sign in to access this employee service.", 401);
    }
    const next = encodeURIComponent(pathname + request.nextUrl.search);
    const isStaffArea = isEmployeeMfaRoute(pathname) || matchesAnyPath(pathname, STAFF_PAGE_PREFIXES);
    const loginPath = isStaffArea ? `/portal/login?next=${next}` : `/login?next=${next}`;
    return redirectWithCookies(request, loginPath, response);
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role,status,vendor_id")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    if (matchesAnyPath(pathname, STAFF_API_PREFIXES)) {
      return mfaApiResponse("PROFILE_REQUIRED", "An active MKH account is required.", 403);
    }
    return redirectWithCookies(request, "/login?account=profile-required", response);
  }

  const role = normaliseRole(profile.role);
  const status = normaliseRole(profile.status);
  if (status !== "active") {
    await supabase.auth.signOut();
    if (matchesAnyPath(pathname, STAFF_API_PREFIXES)) {
      return mfaApiResponse("ACCOUNT_INACTIVE", "This account is not active.", 403);
    }
    return redirectWithCookies(request, "/login?account=inactive", response);
  }

  // Staff dashboards and their privileged API namespaces require Supabase
  // Auth TOTP MFA at AAL2. The enrollment/challenge screens are the only
  // pre-AAL2 staff routes and still require an active effective employee role.
  const employeeMfaRoute = isEmployeeMfaRoute(pathname);
  const employeePage = matchesAnyPath(pathname, STAFF_PAGE_PREFIXES);
  const employeeApi = matchesAnyPath(pathname, STAFF_API_PREFIXES);

  if (employeeMfaRoute || employeePage || employeeApi) {
    const { data: effectiveRole, error: effectiveRoleError } =
      await supabase.rpc("current_effective_app_role");
    const staffRole = String(effectiveRole ?? "").trim().toUpperCase();

    if (effectiveRoleError || !STAFF_ACCESS_ROLES.has(staffRole)) {
      if (employeeApi) {
        return mfaApiResponse("EMPLOYEE_ACCESS_REQUIRED", "An active employee dashboard assignment is required.", 403);
      }
      return redirectWithCookies(request, "/portal/access-denied", response);
    }

    if (employeePage && !staffPageRoleAllowed(pathname, staffRole)) {
      return redirectWithCookies(request, "/portal/access-denied", response);
    }

    if (isEmployeeMfaPreAuthRoute(pathname)) {
      return response;
    }

    const [{ data: factors, error: factorsError }, { data: assurance, error: assuranceError }] =
      await Promise.all([
        supabase.auth.mfa.listFactors(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);

    if (factorsError || assuranceError || !factors || !assurance) {
      if (employeeApi) {
        return mfaApiResponse("MFA_CHECK_UNAVAILABLE", "Employee MFA could not be verified. Please sign in again.", 503);
      }
      return redirectWithCookies(request, "/portal/access-denied?security=mfa-check-unavailable", response);
    }

    const hasVerifiedTotp = (factors.totp ?? []).some(
      (factor) => factor.status === "verified",
    );

    if (!hasVerifiedTotp) {
      if (employeeApi) {
        return mfaApiResponse("TOTP_SETUP_REQUIRED", "Register and verify your MKH employee authenticator before continuing.", 428);
      }
      const next = encodeURIComponent(pathname + request.nextUrl.search);
      return redirectWithCookies(request, `/employee/mfa/setup?next=${next}`, response);
    }

    if (assurance.currentLevel !== "aal2" || assurance.nextLevel !== "aal2") {
      if (employeeApi) {
        return mfaApiResponse("TOTP_REQUIRED", "Verify your authenticator code before using this employee service.", 428);
      }
      const next = encodeURIComponent(pathname + request.nextUrl.search);
      return redirectWithCookies(request, `/employee/mfa/challenge?next=${next}`, response);
    }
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
    "/customer-dashboard/:path*",
    "/admin-dashboard/:path*",
    "/employee/mfa/:path*",
    "/api/admin/:path*",
    "/api/hr/:path*",
    "/api/support/:path*",
    "/api/marketing-growth/:path*",
    "/api/zm/:path*",
    "/api/vha/:path*",
    "/api/employee-security/:path*",
    "/vendor/:path*",
    "/vendor-dashboard-v2/:path*",
    "/rider/:path*",
    "/manager/:path*",
    "/manager-v3/:path*",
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
