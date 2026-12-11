import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const STAFF_ACCESS_ROLES = new Set([
  "ADMIN",
  "COO",
  "EXECUTIVE",
  "OPERATIONS",
  "DIVISION",
  "HR",
  "FINANCE",
  "TERRITORY",
  "ZONAL_MANAGER",
  "VENDOR_HUB_AGENT",
  "SUPPORT",
  "GROWTH",
  "RELATIONSHIP_MANAGER",
]);

const EMPLOYEE_PAGE_PREFIXES = [
  "/admin-dashboard",
  "/admin",
  "/hr",
  "/finance",
  "/support",
  "/marketing-growth",
  "/territory-relationship-manager",
  "/manager",
  "/zonal-manager-dashboard",
];

const EMPLOYEE_API_PREFIXES = [
  "/api/admin",
  "/api/hr",
  "/api/support",
  "/api/marketing-growth",
];

function normaliseRole(value: unknown) {
  return String(value ?? "").trim().toUpperCase();
}

function isPathUnder(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isEmployeePage(pathname: string) {
  return EMPLOYEE_PAGE_PREFIXES.some((prefix) => isPathUnder(pathname, prefix));
}

function isEmployeeApi(pathname: string) {
  return EMPLOYEE_API_PREFIXES.some((prefix) => isPathUnder(pathname, prefix));
}

function isEmployeeMfaRoute(pathname: string) {
  return isPathUnder(pathname, "/employee/mfa");
}

function isEmployeeMfaPreAuthRoute(pathname: string) {
  return pathname === "/employee/mfa/setup" || pathname === "/employee/mfa/challenge";
}

function employeePageRoleAllowed(pathname: string, role: string) {
  if (isPathUnder(pathname, "/admin-dashboard") || isPathUnder(pathname, "/admin")) {
    return ["ADMIN", "COO"].includes(role);
  }
  if (isPathUnder(pathname, "/hr")) return role === "HR";
  if (isPathUnder(pathname, "/finance")) return ["FINANCE", "ADMIN", "COO"].includes(role);
  if (isPathUnder(pathname, "/support")) return ["SUPPORT", "ADMIN", "COO"].includes(role);
  if (isPathUnder(pathname, "/marketing-growth")) {
    return ["GROWTH", "ADMIN", "COO", "EXECUTIVE"].includes(role);
  }
  if (isPathUnder(pathname, "/territory-relationship-manager")) {
    return ["TERRITORY", "ADMIN", "COO"].includes(role);
  }
  if (isPathUnder(pathname, "/manager")) {
    return ["RELATIONSHIP_MANAGER", "ADMIN", "COO"].includes(role);
  }
  if (isPathUnder(pathname, "/zonal-manager-dashboard")) {
    return ["ZONAL_MANAGER", "ADMIN", "COO"].includes(role);
  }
  return true;
}

function dashboardForRole(role: string, hasVendorId: boolean) {
  if (role === "RIDER_APPLICANT") return "/rider/onboarding";
  if (role === "RIDER") return "/rider-dashboard";
  if (role === "VENDOR_APPLICANT") return "/vendor-onboarding";
  if (role === "VENDOR" || hasVendorId) return "/vendor-dashboard-v2";
  if (role === "CUSTOMER") return "/dashboard";
  if (["ADMIN", "COO", "EXECUTIVE", "OPERATIONS", "DIVISION"].includes(role)) return "/admin-dashboard";
  if (role === "HR") return "/hr";
  if (role === "FINANCE") return "/finance";
  if (role === "TERRITORY") return "/territory-relationship-manager";
  if (role === "ZONAL_MANAGER") return "/zonal-manager-dashboard";
  if (role === "SUPPORT") return "/support";
  if (role === "GROWTH") return "/marketing-growth";
  if (role === "RELATIONSHIP_MANAGER") return "/manager";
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

function employeeApiError(message: string, status: number, code: string) {
  return NextResponse.json(
    { success: false, code, message },
    { status, headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // Manager V3 is retired. Keep its old route from exposing an unprotected
  // legacy dashboard while the supported employee routes are secured.
  if (isPathUnder(pathname, "/manager-v3")) {
    return NextResponse.redirect(new URL("/portal/access-denied", request.url));
  }

  const employeePage = isEmployeePage(pathname);
  const employeeApi = isEmployeeApi(pathname);
  const employeeMfaRoute = isEmployeeMfaRoute(pathname);
  const employeeMfaPreAuthRoute = isEmployeeMfaPreAuthRoute(pathname);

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
    if (employeeApi) {
      return employeeApiError("Please sign in to access this employee service.", 401, "AUTH_REQUIRED");
    }
    const next = encodeURIComponent(pathname + request.nextUrl.search);
    return redirectWithCookies(request, `/login?next=${next}`, response);
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role,status,vendor_id")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    if (employeeApi) {
      return employeeApiError("An active MKH account is required.", 403, "PROFILE_REQUIRED");
    }
    return redirectWithCookies(request, "/login?account=profile-required", response);
  }

  const profileRole = normaliseRole(profile.role);
  const status = String(profile.status ?? "").trim().toLowerCase();

  if (status !== "active") {
    await supabase.auth.signOut();
    if (employeeApi) {
      return employeeApiError("This account is not active.", 403, "ACCOUNT_INACTIVE");
    }
    return redirectWithCookies(request, "/login?account=inactive", response);
  }

  let accessRole = profileRole;
  if (employeePage || employeeApi || employeeMfaRoute) {
    // Use the same effective-role resolver used by employee APIs and role
    // change workflows. Do not assume that profiles.role alone is the source
    // of truth when an explicit employee access assignment exists.
    const { data: effectiveRole, error: effectiveRoleError } =
      await supabase.rpc("current_effective_app_role");

    const resolvedRole = normaliseRole(effectiveRole);
    if (effectiveRoleError || !STAFF_ACCESS_ROLES.has(resolvedRole)) {
      if (employeeApi) {
        return employeeApiError("An active employee dashboard assignment is required.", 403, "EMPLOYEE_ACCESS_REQUIRED");
      }
      return redirectWithCookies(request, "/portal/access-denied", response);
    }
    accessRole = resolvedRole;

    if (employeePage && !employeePageRoleAllowed(pathname, resolvedRole)) {
      return redirectWithCookies(request, "/portal/access-denied", response);
    }

    // The enrollment/challenge pages are the only employee routes that may
    // be reached before AAL2. They still require a valid active employee role.
    if (!employeeMfaPreAuthRoute) {
      const [{ data: assurance, error: assuranceError }, { data: factors, error: factorsError }] =
        await Promise.all([
          supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
          supabase.auth.mfa.listFactors(),
        ]);

      if (assuranceError || factorsError || !assurance || !factors) {
        if (employeeApi) {
          return employeeApiError("Employee MFA could not be verified. Please sign in again.", 503, "MFA_CHECK_UNAVAILABLE");
        }
        return redirectWithCookies(request, "/login?account=mfa-check-failed", response);
      }

      const verifiedTotpCount = (factors.totp ?? []).filter(
        (factor) => factor.status === "verified",
      ).length;

      const nextPath = encodeURIComponent(pathname + request.nextUrl.search);

      if (verifiedTotpCount === 0) {
        if (employeeApi) {
          return employeeApiError("Set up an authenticator before using employee services.", 428, "MFA_SETUP_REQUIRED");
        }
        return redirectWithCookies(request, `/employee/mfa/setup?next=${nextPath}`, response);
      }

      if (assurance.currentLevel !== "aal2" || assurance.nextLevel !== "aal2") {
        if (employeeApi) {
          return employeeApiError("Complete your authenticator check before using employee services.", 428, "MFA_CHALLENGE_REQUIRED");
        }
        return redirectWithCookies(request, `/employee/mfa/challenge?next=${nextPath}`, response);
      }

      // JavaScript Supabase Auth does not expose recovery codes. Require two
      // independently stored TOTP factors before allowing employee access.
      // The manage page itself remains behind AAL2.
      if (verifiedTotpCount < 2 && pathname !== "/employee/mfa/manage") {
        if (employeeApi) {
          return employeeApiError("Register a second authenticator before using employee services.", 428, "MFA_BACKUP_FACTOR_REQUIRED");
        }
        return redirectWithCookies(request, `/employee/mfa/manage?next=${nextPath}`, response);
      }
    }
  }

  const role = accessRole.toLowerCase();
  const roleHome = dashboardForRole(accessRole, Boolean(profile.vendor_id));

  // Legacy pages are still present in the repository. Redirect them to the
  // supported dashboards so their old client-side access logic cannot diverge.
  if (isPathUnder(pathname, "/vendor-dashboard")) {
    if (role === "vendor" || Boolean(profile.vendor_id)) {
      return redirectWithCookies(request, "/vendor-dashboard-v2", response);
    }
    return redirectWithCookies(request, roleHome, response);
  }

  if (isPathUnder(pathname, "/customer-dashboard")) {
    if (role === "customer") {
      return redirectWithCookies(request, "/dashboard", response);
    }
    return redirectWithCookies(request, roleHome, response);
  }

  const isCustomerDashboard = pathname === "/dashboard" || pathname.startsWith("/dashboard/");
  const isVendorDashboard =
    pathname === "/vendor-dashboard-v2" ||
    pathname.startsWith("/vendor-dashboard-v2/") ||
    pathname === "/vendor" ||
    pathname.startsWith("/vendor/");
  const isRiderPortal = pathname === "/rider" || pathname.startsWith("/rider/");
  const isRiderDashboard =
    pathname === "/rider-dashboard" || pathname.startsWith("/rider-dashboard/");

  if (isCustomerDashboard && role !== "customer") {
    return redirectWithCookies(request, roleHome, response);
  }

  if (isVendorDashboard && !(role === "vendor" || Boolean(profile.vendor_id))) {
    return redirectWithCookies(request, roleHome, response);
  }

  if (isRiderDashboard && role !== "rider") {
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
    "/vendor-dashboard/:path*",
    "/manager-v3/:path*",
    "/vendor/:path*",
    "/vendor-dashboard-v2/:path*",
    "/rider/:path*",
    "/manager/:path*",
    "/admin/:path*",
    "/admin-dashboard/:path*",
    "/hr/:path*",
    "/finance/:path*",
    "/support/:path*",
    "/marketing-growth/:path*",
    "/territory-relationship-manager/:path*",
    "/zonal-manager-dashboard/:path*",
    "/rider-dashboard/:path*",
    "/employee/mfa/:path*",
    "/api/admin/:path*",
    "/api/hr/:path*",
    "/api/support/:path*",
    "/api/marketing-growth/:path*",
  ],
};
