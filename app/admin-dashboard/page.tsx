"use client";
import DeliveryAllocationSettings from "@/components/admin/DeliveryAllocationSettings";
import RiderAssignmentPolicyPanel from "@/components/admin/RiderAssignmentPolicyPanel";
import SearchableSelect from "@/components/ui/SearchableSelect";

import VendorCommissionSettings from "@/components/admin/VendorCommissionSettings";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  LayoutDashboard,
  Store,
  Bike,
  ShoppingBag,
  Wallet,
  ClipboardCheck,
  ChevronRight,
  ShieldCheck,
  LogOut
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const supabase = createClient();

export default function AdminDashboard() {
 const router = useRouter();
  const [activeTab, setActiveTab] =
  useState("dashboard");

 useEffect(() => {

   async function verifyAdminAccess() {

     const {
       data: { user },
     } = await supabase.auth.getUser();

     if (!user) {
       router.replace("/login");
       return;
     }

     const { data: effectiveRole, error: roleError } =
       await (supabase as any).rpc("current_effective_app_role");

     const role = String(effectiveRole ?? "").toUpperCase();

     const allowedAdminRoles = ["ADMIN", "COO"];

     if (roleError || !allowedAdminRoles.includes(role)) {
  router.replace("/login");
  return;
}

   }

   verifyAdminAccess();

 }, [router]);¶»§q«^