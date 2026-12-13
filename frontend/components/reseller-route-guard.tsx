"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { SkeletonBlock } from "@/components/loading-ui";
import { useAuth } from "@/components/auth-provider";

export function ResellerRouteGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, firebaseUser, isLoading, refreshProfile } = useAuth();
  const [isResolvingRole, setIsResolvingRole] = useState(false);
  const [hasRetriedProfileSync, setHasRetriedProfileSync] = useState(false);

  useEffect(() => {
    setHasRetriedProfileSync(false);
    setIsResolvingRole(false);
  }, [firebaseUser?.id, pathname]);

  useEffect(() => {
    if (isLoading || hasRetriedProfileSync || !firebaseUser) {
      return;
    }

    const needsRoleSync =
      !user || (user.role !== "reseller" && user.role !== "owner");

    if (!needsRoleSync) {
      return;
    }

    let cancelled = false;
    setHasRetriedProfileSync(true);
    setIsResolvingRole(true);

    void refreshProfile()
      .catch(() => {
        // Guard UI will decide next step after retry settles.
      })
      .finally(() => {
        if (!cancelled) {
          setIsResolvingRole(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [firebaseUser, hasRetriedProfileSync, isLoading, refreshProfile, user]);

  useEffect(() => {
    if (isLoading || isResolvingRole) {
      return;
    }

    if (!firebaseUser && !user) {
      router.replace(`/login?returnTo=${encodeURIComponent(pathname)}`);
      return;
    }

    if (firebaseUser && !user) {
      return;
    }

    if (user && user.role !== "reseller" && user.role !== "owner") {
      router.replace("/");
    }
  }, [firebaseUser, isLoading, isResolvingRole, pathname, router, user]);

  if (isLoading || isResolvingRole || (firebaseUser && !user)) {
    return (
      <main className="min-h-screen bg-[linear-gradient(180deg,#f6f9ff_0%,#ffffff_24%,#f4f8ff_100%)] px-4 py-10">
        <div className="mx-auto max-w-lg rounded-[28px] border border-slate-200 bg-white p-6 shadow-[0_12px_30px_rgba(220,38,38,0.08)]">
          <SkeletonBlock className="h-7 w-48 max-w-full" />
          <SkeletonBlock className="mt-3 h-4 w-56 max-w-full" />
          <div className="mt-6 space-y-3">
            <SkeletonBlock className="h-14 w-full" />
            <SkeletonBlock className="h-14 w-full" />
          </div>
        </div>
      </main>
    );
  }

  if (!firebaseUser && !user) {
    return (
      <main className="min-h-screen bg-[linear-gradient(180deg,#f6f9ff_0%,#ffffff_24%,#f4f8ff_100%)] px-4 py-10">
        <div className="mx-auto max-w-lg rounded-[28px] border border-red-100 bg-white p-6 text-center shadow-[0_12px_30px_rgba(220,38,38,0.08)]">
          <p className="text-lg font-bold text-slate-950">Mengalihkan ke login reseller...</p>
          <p className="mt-2 text-sm text-slate-500">Halaman reseller hanya bisa dibuka setelah login.</p>
        </div>
      </main>
    );
  }

  if (user && user.role !== "reseller" && user.role !== "owner") {
    return (
      <main className="min-h-screen bg-[linear-gradient(180deg,#f6f9ff_0%,#ffffff_24%,#f4f8ff_100%)] px-4 py-10">
        <div className="mx-auto max-w-lg rounded-[28px] border border-amber-200 bg-white p-6 text-center shadow-[0_12px_30px_rgba(220,38,38,0.08)]">
          <p className="text-lg font-bold text-slate-950">Akses reseller ditolak.</p>
          <p className="mt-2 text-sm text-slate-500">Mengalihkan kembali ke beranda karena akun ini bukan reseller.</p>
          <Link
            href="/"
            className="mt-5 inline-flex rounded-full bg-red-600 px-5 py-3 text-sm font-bold text-white"
          >
            Kembali ke beranda
          </Link>
        </div>
      </main>
    );
  }

  return <>{children}</>;
}
