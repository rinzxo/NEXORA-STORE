"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";

const publicToResellerPathMap: Record<string, string> = {
  "/": "/reseller/catalog",
  "/catalog": "/reseller/catalog",
  "/cart": "/reseller/cart",
  "/checkout": "/reseller/checkout",
  "/tracking": "/reseller/tracking",
};

export function RoleRedirector() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isLoading } = useAuth();

  useEffect(() => {
    if (isLoading || user?.role !== "reseller") {
      return;
    }

    if (
      pathname.startsWith("/reseller") ||
      pathname.startsWith("/sandbox") ||
      pathname.startsWith("/admin") ||
      pathname.startsWith("/account") ||
      pathname.startsWith("/login")
    ) {
      return;
    }

    const resellerTarget = publicToResellerPathMap[pathname];
    if (resellerTarget) {
      router.replace(resellerTarget);
    }
  }, [isLoading, pathname, router, user?.role]);

  return null;
}
