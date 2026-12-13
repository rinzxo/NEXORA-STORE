"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PaymentSessionPage } from "@/components/payment-session-page";
import type { StoreMode } from "@/lib/types";

function PaymentSessionRouteContent({
  mode = "production",
  basePath = "",
}: {
  mode?: StoreMode;
  basePath?: string;
}) {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("sessionId")?.trim() ?? "";

  if (!sessionId) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[linear-gradient(180deg,#f6f9ff_0%,#ffffff_24%,#f4f8ff_100%)] px-4">
        <div className="w-full max-w-md rounded-[28px] bg-white p-6 text-center">
          <h1 className="text-xl font-extrabold text-slate-950">Sesi pembayaran tidak ditemukan</h1>
          <p className="mt-2 text-sm font-medium text-slate-500">
            Buka ulang pembayaran dari halaman checkout atau daftar pesanan.
          </p>
          <Link
            href={`${basePath}/checkout` || "/checkout"}
            className="mt-5 inline-flex rounded-full bg-red-600 px-5 py-3 text-sm font-bold text-white"
          >
            Kembali ke checkout
          </Link>
        </div>
      </main>
    );
  }

  return <PaymentSessionPage sessionId={sessionId} mode={mode} basePath={basePath} />;
}

export function PaymentSessionRoutePage(props: {
  mode?: StoreMode;
  basePath?: string;
}) {
  return (
    <Suspense fallback={null}>
      <PaymentSessionRouteContent {...props} />
    </Suspense>
  );
}
