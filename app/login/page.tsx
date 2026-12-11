"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";
import { getEmployeeDashboardRoute, getEmployeeMfaRedirect, isMkhEmployeeRole } from "@/lib/auth/employee-mfa";

export default function LoginPage() {

  const router =
    useRouter();

  const supabase =
    createClient();

  const [email,
    setEmail] =
    useState("");

  const [password,
    setPassword] =
    useState("");

const [showPassword,
  setShowPassword] =
  useState(false);

  const [loading,
    setLoading] =
    useState(false);

  const [error,
    setError] =
    useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const googleState = params.get("google");
    const accountState = params.get("account");

    if (googleState === "profile-required" || accountState === "profile-required") {
      setError("Your MKH team account needs to be provisioned by MKH Support before you can sign in. Please contact the team.");
    } else if (googleState === "profile-setup-failed") {
      setError("Google sign-in was successful, but MKH could not finish setting up your customer profile. Please try again or contact MKH Support.");
    } else if (googleState === "failed") {
      setError("Google sign-in could not be completed. Please try again.");
    } else if (accountState === "inactive") {
      setError("Your account is not active. Please contact MKH Support.");
    } else if (accountState === "not-eligible") {
      setError("This account does not have access to this portal. Please use the correct MKH sign-in page or contact Support.");
    }
  }, []);

    function delay(ms: number) {

  return new Promise((resolve) =>

    setTimeout(resolve, ms)

  );

}

  async function handleLogin() {

    try {

      setLoading(true);

      setError("");



      
      const {

        data,
        error:loginError

      } =
      await supabase
        .auth
        .signInWithPassword({

          email,
          password

        });

      if (loginError) {

        setError(
          loginError.message
        );

        return;

      }

      if (!data.user) {

        setError(
          "User not found."
        );

        return;

      }

      const {

        data:profile,
        error:profileError

      } =
      await supabase
        .from("profiles")
        .select("role, must_change_password, status")
        .eq(
          "id",
          data.user.id
        )
        .single();

      console.log(
        "PROFILE:",
        profile
      );

      if (profileError) {

        setError(
          "Profile lookup failed."
        );

        return;

      }

      const accountStatus = String(profile?.status ?? "")
        .trim()
        .toLowerCase()
        .replace(/_/g, " ");

      if (
        ["pending", "pending activation", "pending approval"].includes(accountStatus) ||
        ["rejected", "inactive", "suspended", "disabled"].includes(accountStatus)
      ) {
        await supabase.auth.signOut();

        setError(
          ["pending", "pending activation", "pending approval"].includes(accountStatus)
            ? "Your account is awaiting HR approval. Please contact MKH Human Resources."
            : "Your account is not active. Please contact MKH Human Resources."
        );

        return;
      }

      // Rider applicants are verified account holders, not active riders.
      // Take them straight to the application instead of dashboard role resolution.
      const profileRole = String(profile?.role ?? "").trim().toLowerCase();
      if (profileRole === "rider_applicant") {
        await delay(300);
        router.replace("/rider/onboarding");
        return;
      }

      if (profile?.must_change_password) {
        await delay(700);
        router.push("/change-password");
        return;
      }

const { data: effectiveRole, error: effectiveRoleError } =
  await (supabase as any).rpc("current_effective_app_role");
console.log("LOGIN EFFECTIVE ROLE:", effectiveRole, effectiveRoleError);
if (effectiveRoleError) {
  await supabase.auth.signOut();
  setError("Unable to verify your dashboard access. Please try signing in again.");
  return;
}

const role = String(effectiveRole ?? "").trim().toUpperCase();

if (isMkhEmployeeRole(role)) {
  const destination = getEmployeeDashboardRoute(role);
  try {
    const mfaRedirect = await getEmployeeMfaRedirect(supabase, destination);
    router.replace(mfaRedirect ?? destination);
  } catch (mfaError) {
    console.error("EMPLOYEE MFA ROUTING ERROR:", mfaError);
    await supabase.auth.signOut();
    setError("Employee security verification is unavailable. Please sign in again.");
  }
  return;
}

if (!role || role === "NONE") {
  await supabase.auth.signOut();
  setError("Your account has no active dashboard access. Please contact MKH support.");
  return;
}

switch (role) {

  case "CUSTOMER":

  await delay(700);
    router.push("/dashboard");
    break;

  case "VENDOR":

  await delay(700);
    router.push("/vendor-dashboard-v2");
    break;

  case "RIDER":

  await delay(700);
    router.push("/rider-dashboard");
    break;

  case "ADMIN":

  await delay(700);
    router.push("/admin-dashboard");
    break;

  case "HR":

  await delay(700);
    router.push("/hr");
    break;

  case "FINANCE":

  await delay(700);
    router.push("/finance");
    break;

  case "EXECUTIVE":

  await delay(700);
    router.push("/admin-dashboard");
    break;

  case "COO":

  await delay(700);
    router.push("/admin-dashboard");
    break;

  case "OPERATIONS":

  await delay(700);
    router.push("/admin-dashboard");
    break;

  case "DIVISION":

  await delay(700);
    router.push("/admin-dashboard");
    break;

  case "TERRITORY":

  await delay(700);
    router.push("territory-relationship-manager");
    break;

  case "SUPPORT":

  await delay(700);
    router.push("/support");
    break;

  case "GROWTH":

  await delay(700);
    router.push("/marketing-growth");
    break;

  case "NONE":

  await delay(700);
    router.push("/dashboard");
    break;

  default:

  await delay(700);
    router.push("/dashboard");

}

    }

    catch(err) {

      console.error(err);

      setError(
        "Something went wrong."
      );

    }

    finally {

      setLoading(false);

    }

  }

  return (

    <main className="
      min-h-screen
      flex
      items-center
      justify-center
      bg-gray-100
      p-6
    ">

      <div className="
        bg-white
        p-8
        rounded-2xl
        shadow-sm
        w-full
        max-w-md
      ">

        <h1 className="
          text-3xl
          font-bold
          mb-6
        ">

          Login

        </h1>

        <div className="mb-6 space-y-3">
          <GoogleSignInButton flow="auto" />
          <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />
            <span>Or sign in with email</span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>
        </div>

        <div className="
          space-y-4
        ">

          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e)=>

              setEmail(
                e.target.value
              )

            }
            className="
              w-full
              border
              rounded-xl
              p-4
            "
          />

         <div className="relative">

  <input
    type={
      showPassword
        ? "text"
        : "password"
    }
    placeholder="Password"
    value={password}
    onChange={(e) =>

      setPassword(
        e.target.value
      )

    }
    className="
      w-full
      border
      rounded-xl
      p-4
      pr-12
    "
  />

  <button
    type="button"
    onClick={() =>

      setShowPassword(
        !showPassword
      )

    }
    className="
      absolute
      right-4
      top-1/2
      -translate-y-1/2
      text-gray-500
      hover:text-gray-700
    "
  >

    {

      showPassword

        ? <EyeOff size={20} />

        : <Eye size={20} />

    }

  </button>

</div>

          {

            error &&

            <p className="
              text-red-500
              text-sm
            ">

              {error}

            </p>

          }

          <button
            onClick={
              handleLogin
            }
            disabled={
              loading
            }
            className="
              w-full
              bg-black
              text-white
              rounded-xl
              p-4
            "
          >

            {

              loading
              ? "Signing in..."
              : "Login"

            }

          </button>

        </div>

      </div>

    </main>

  );

}