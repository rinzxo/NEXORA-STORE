"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { AlertCircle, Loader2 } from "lucide-react";
import rofLogo from "@/assets/logo/Nexora Logo + Typograph.png";
import { PaymentSessionPage } from "@/components/payment-session-page";
import { StorefrontNav } from "@/components/storefront-nav";
import { getCart, getOrder } from "@/lib/api";
import type { Cart, Order, StoreMode } from "@/lib/types";
import { formatCurrency, formatDateTime } from "@/lib/utils";

export function TrackingOrderDetailPage({
  orderId,
  mode = "production",
  basePath = "",
}: {
  orderId: string;
  mode?: StoreMode;
  basePath?: string;
}) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCancelled = false;

    async function loadOrder() {
      try {
        setIsLoading(true);
        setError(null);
        const [nextOrder, nextCart] = await Promise.all([
          getOrder(orderId, mode),
          getCart(mode).catch(() => null),
        ]);
        if (isCancelled) {
          return;
        }
        setOrder(nextOrder);
        setCart(nextCart);
      } catch (loadError) {
        if (!isCancelled) {
          setError(loadError instanceof Error ? loadError.message : "Gagal memuat detail pesanan.");
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadOrder();

    return () => {
      isCancelled = true;
    };
  }, [mode, orderId]);

  if (order?.paymentSessionId) {
    return <PaymentSessionPage sessionId={order.paymentSessionId} mode={mode} basePath={basePath} />;
  }

  const cartCount = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;

  return (
    <main className="min-h-screen bg-[#0d2a35] text-slate-950 dark:bg-[#081f28]">
      <StorefrontNav
        cartCount={cartCount}
        basePath={basePath}
        sandboxLabel={mode === "sandbox" ? "Sandbox mode" : undefined}
      />

      <section className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="rounded-[28px] border border-white/10 bg-white p-4 shadow-[0_24px_60px_rgba(2,6,23,0.18)] sm:p-6">
          {isLoading ? (
            <div className="rounded-[24px] border border-slate-200 bg-slate-50 p-8 text-center">
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-red-700" />
              <p className="mt-3 text-sm font-bold text-slate-600">Memuat detail pesanan...</p>
            </div>
          ) : error || !order ? (
            <div className="rounded-[24px] border border-red-200 bg-red-50 p-8 text-center">
              <AlertCircle className="mx-auto h-7 w-7 text-red-600" />
              <h1 className="mt-3 text-xl font-extrabold text-slate-950">Pesanan tidak ditemukan</h1>
              <p className="mt-2 text-sm font-medium text-red-700">{error ?? "Coba buka dari daftar pesanan."}</p>
              <Link
                href={`${basePath}/tracking` || "/tracking"}
                className="mt-5 inline-flex rounded-full bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700"
              >
                Kembali ke pesanan
              </Link>
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-red-700">Detail pesanan</p>
                <h1 className="mt-2 break-all text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
                  {order.id}
                </h1>
                <p className="mt-1 text-sm font-semibold text-slate-700">{order.customerName || "Pelanggan"}</p>
                <p className="break-all text-sm text-slate-500">{order.customerEmail}</p>
              </div>

              <div className="rounded-[24px] border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white">
                    <Image src={rofLogo} alt="Nexora Store" className="h-7 w-auto" />
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Invoice</p>
                    <p className="text-sm font-bold text-slate-700">Nexora Store</p>
                    <p className="text-lg font-extrabold text-slate-950">{formatCurrency(order.total)}</p>
                  </div>
                </div>

                <div className="mt-4 rounded-[18px] bg-white p-3.5">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Waktu pesanan</p>
                  <p className="mt-1 text-sm font-bold text-slate-900">{formatDateTime(order.createdAt)}</p>
                </div>

                <div className="mt-4 space-y-2.5">
                  {(order.items ?? []).map((item) => (
                    <div key={item.id} className="rounded-[18px] bg-white p-3">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900">{item.product?.name ?? "Produk"}</p>
                          <p className="mt-1 text-sm text-slate-500">
                            {item.quantity} x {formatCurrency(item.product?.price ?? 0)}
                          </p>
                        </div>
                        <p className="text-sm font-bold text-slate-900">{formatCurrency(item.lineTotal)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <Link
                href={`${basePath}/tracking` || "/tracking"}
                className="inline-flex rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
              >
                Kembali ke daftar pesanan
              </Link>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
