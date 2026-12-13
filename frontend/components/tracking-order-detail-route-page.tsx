"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TrackingOrderDetailPage } from "@/components/tracking-order-detail-page";
import type { StoreMode } from "@/lib/types";

function TrackingOrderDetailRouteContent({
  mode = "production",
  basePath = "",
}: {
  mode?: StoreMode;
  basePath?: string;
}) {
  const searchParams = useSearchParams();
  const orderId = searchParams.get("orderId")?.trim() ?? "";

  if (!orderId) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#0d2a35] px-4">
        <div className="w-full max-w-md rounded-[28px] bg-white p-6 text-center">
          <h1 className="text-xl font-extrabold text-slate-950">Pesanan tidak ditemukan</h1>
          <p className="mt-2 text-sm font-medium text-slate-500">
            Pilih pesanan dari daftar untuk membuka detailnya.
          </p>
          <Link
            href={`${basePath}/tracking` || "/tracking"}
            className="mt-5 inline-flex rounded-full bg-red-600 px-5 py-3 text-sm font-bold text-white"
          >
            Kembali ke pesanan
          </Link>
        </div>
      </main>
    );
  }

  return <TrackingOrderDetailPage orderId={orderId} mode={mode} basePath={basePath} />;
}

export function TrackingOrderDetailRoutePage(props: {
  mode?: StoreMode;
  basePath?: string;
}) {
  return (
    <Suspense fallback={null}>
      <TrackingOrderDetailRouteContent {...props} />
    </Suspense>
  );
}
