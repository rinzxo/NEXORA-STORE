"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CheckCircle2, CreditCard, Loader2, RefreshCw, X, Download } from "lucide-react";
import rofLogo from "@/assets/logo/Nexora Logo + Typograph.png";
import { AccountAccessCard } from "@/components/account-access-card";
import { OrderRatingPanel } from "@/components/order-rating-panel";
import { StorefrontNav } from "@/components/storefront-nav";
import {
  getCart,
  getPaymentSession,
  getPaymentSessionEventsUrl,
  submitOrderProductRating,
} from "@/lib/api";
import type { Cart, Order, PaymentSession, StoreMode } from "@/lib/types";
import { cn, formatCurrency, formatDateTime } from "@/lib/utils";

function hasDeliveredAccessData(order: Order) {
  return (order.deliveredAccounts?.length ?? 0) > 0 || order.deliveredCredentials.length > 0;
}

function isAutoRefreshableOrderStatus(status: Order["status"]) {
  return ["awaiting_payment", "proof_uploaded", "ocr_checking", "payment_verified", "needs_review"].includes(status);
}

function shouldPollPaymentStatus(order: Order, session: PaymentSession) {
  if (!isAutoRefreshableOrderStatus(order.status)) {
    return false;
  }

  if (order.status === "awaiting_payment" && new Date(session.expiresAt).getTime() < Date.now()) {
    return false;
  }

  return true;
}

function getPaymentGatewayLabel(session: PaymentSession | null) {
  if (session?.paymentGateway === "deposit") {
    return "Saldo Deposit";
  }
  if (session?.paymentGateway === "pakasir") {
    return "Pakasir";
  }
  if (session?.paymentGateway === "kitapay") {
    return "KitaPay";
  }
  if (session?.paymentGateway === "sayabayar") {
    return "Sayabayar";
  }
  return "QRIS";
}

function formatCountdown(ms: number) {
  if (ms <= 0) {
    return "00:00";
  }

  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function StatusPill({
  children,
  tone = "slate",
}: {
  children: ReactNode;
  tone?: "slate" | "green" | "amber" | "red";
}) {
  const toneClass = {
    slate: "border-slate-200 bg-white text-slate-600",
    green: "theme-payment-status-success",
    amber: "border-amber-200 bg-amber-50 text-amber-700",
    red: "border-red-200 bg-red-50 text-red-700",
  }[tone];

  return (
    <span className={cn("inline-flex rounded-full border px-3 py-1 text-xs font-bold", toneClass)}>
      {children}
    </span>
  );
}

function getOrderTone(order: Order | null, isExpired: boolean): "slate" | "green" | "amber" | "red" {
  if (!order) {
    return "slate";
  }
  if (order.status === "success") {
    return "green";
  }
  if (["refund", "rejected_proof", "failed_verification", "expired"].includes(order.status) || isExpired) {
    return "red";
  }
  return "amber";
}

function getOrderLabel(order: Order | null, isExpired: boolean) {
  if (!order) {
    return "Memuat";
  }
  if (order.status === "success") {
    return "Pembayaran berhasil";
  }
  if (order.status === "payment_verified") {
    return "Pembayaran terverifikasi";
  }
  if (order.status === "refund") {
    return "Refund";
  }
  if (order.status === "rejected_proof") {
    return "Verifikasi ditolak";
  }
  if (order.status === "failed_verification") {
    return "Verifikasi gagal";
  }
  if (order.status === "expired" || isExpired) {
    return "Kedaluwarsa";
  }
  return "Menunggu pembayaran";
}

function formatCustomerVerificationMessage(message: string) {
  switch (message) {
    case "Payment proof approved by admin. Account data is being finalized.":
    case "Payment proof passed automatic verification. Account data is being finalized.":
      return "Pembayaran sudah dikonfirmasi. Pesanan Anda sedang disiapkan.";
    case "Payment proof approved by admin. Account data has been released to the customer.":
    case "Payment proof passed automatic verification. Account data has been released to the customer.":
      return "Pembayaran berhasil dikonfirmasi. Detail pesanan dan akses akun sudah tersedia.";
    case "Payment proof was rejected by admin review.":
    case "Payment proof was rejected because the detected details do not match.":
      return "Pembayaran belum dapat dikonfirmasi. Silakan hubungi admin untuk bantuan lebih lanjut.";
    case "Payment proof is being verified automatically.":
      return "Pembayaran sedang diperiksa. Mohon tunggu beberapa saat.";
    case "Payment proof needs admin review before credentials can be released.":
      return "Pembayaran sedang ditinjau oleh admin sebelum akses akun dikirim.";
    default:
      if (/^(Gagal order ke |Supplier API |Belum ada Supplier API )/i.test(message)) {
        return "Pembayaran sudah diterima dan terverifikasi. Pesanan sedang diproses oleh admin.";
      }
      return message;
  }
}

function SayabayarInlinePayment({ paymentUrl }: { paymentUrl: string }) {
  return (
    <div className="sayabayar-scroll mt-5 w-full overflow-hidden rounded-[24px] border border-red-100 bg-white">
      <iframe
        src={paymentUrl}
        title="Pembayaran Sayabayar"
        className="mx-auto h-[760px] w-full bg-white"
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
      />
    </div>
  );
}

export function PaymentSessionPage({
  sessionId,
  mode = "production",
  basePath = "",
}: {
  sessionId: string;
  mode?: StoreMode;
  basePath?: string;
}) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [paymentSession, setPaymentSession] = useState<PaymentSession | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [ratingProductId, setRatingProductId] = useState<string | null>(null);
  const lastRefreshAtRef = useRef(0);

  const refreshPaymentSession = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setIsRefreshing(true);
    }
    try {
      const result = await getPaymentSession(sessionId, mode);
      setPaymentSession(result.paymentSession);
      setOrder(result.order);
      setError(null);
      return result;
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : "Gagal memuat status pembayaran.");
      return null;
    } finally {
      if (!options?.silent) {
        setIsRefreshing(false);
      }
      setIsLoading(false);
    }
  }, [mode, sessionId]);

  const refreshSoon = useCallback((minimumGapMs = 10_000) => {
    const elapsedMs = Date.now() - lastRefreshAtRef.current;
    if (elapsedMs < minimumGapMs) {
      return;
    }

    lastRefreshAtRef.current = Date.now();
    void refreshPaymentSession({ silent: true });
  }, [refreshPaymentSession]);

  useEffect(() => {
    void refreshPaymentSession();
    void getCart(mode)
      .then((nextCart) => setCart(nextCart))
      .catch(() => {});
  }, [mode, refreshPaymentSession]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!paymentSession || !order || !shouldPollPaymentStatus(order, paymentSession)) {
      return;
    }

    const poller = window.setInterval(() => {
      if (document.visibilityState !== "visible") {
        return;
      }
      refreshSoon();
    }, 10_000);

    return () => window.clearInterval(poller);
  }, [order, order?.status, paymentSession, paymentSession?.id, paymentSession?.status, refreshSoon]);

  useEffect(() => {
    if (
      !paymentSession ||
      !order ||
      !shouldPollPaymentStatus(order, paymentSession) ||
      typeof window.EventSource === "undefined"
    ) {
      return;
    }

    const eventsUrl = getPaymentSessionEventsUrl(paymentSession.id, mode);
    if (!eventsUrl) {
      return;
    }

    const eventSource = new window.EventSource(eventsUrl);
    const handlePaymentSessionEvent = () => {
      if (document.visibilityState !== "visible") {
        return;
      }
      lastRefreshAtRef.current = Date.now();
      void refreshPaymentSession({ silent: true });
    };

    eventSource.addEventListener("payment-session", handlePaymentSessionEvent);

    return () => {
      eventSource.removeEventListener("payment-session", handlePaymentSessionEvent);
      eventSource.close();
    };
  }, [mode, order, paymentSession, refreshPaymentSession]);

  useEffect(() => {
    if (!paymentSession || !order || !shouldPollPaymentStatus(order, paymentSession)) {
      return;
    }

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") {
        refreshSoon(3_000);
      }
    };

    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [order, paymentSession, refreshSoon]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data && data.type === 'KITAPAY_SNAP_SUCCESS') {
          refreshSoon(100);
        }
      } catch (e) {}
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [refreshSoon]);

  const isExpired = Boolean(
    paymentSession?.status === "expired" ||
      (paymentSession ? new Date(paymentSession.expiresAt).getTime() < now : false),
  );
  const remainingPaymentMs = paymentSession
    ? Math.max(new Date(paymentSession.expiresAt).getTime() - now, 0)
    : 0;
  const gatewayLabel = getPaymentGatewayLabel(paymentSession);
  const isExternalGateway = Boolean(
    paymentSession?.paymentGateway &&
      paymentSession.paymentGateway !== "manual_qris" &&
      paymentSession.paymentGateway !== "deposit",
  );
  const isSayabayarSession = paymentSession?.paymentGateway === "sayabayar";
  const orderTone = getOrderTone(order, isExpired);
  const orderLabel = getOrderLabel(order, isExpired);
  const cartCount = useMemo(
    () => cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0,
    [cart],
  );

  async function handleSubmitRating(productId: string, rating: number) {
    if (!order || ratingProductId) {
      return;
    }

    try {
      setRatingProductId(productId);
      const result = await submitOrderProductRating(order.id, productId, rating, mode);
      setOrder(result.order);
    } catch (ratingError) {
      setError(ratingError instanceof Error ? ratingError.message : "Gagal mengirim rating.");
    } finally {
      setRatingProductId(null);
    }
  }

  return (
    <main className="min-h-screen bg-[linear-gradient(180deg,#f6f9ff_0%,#ffffff_24%,#f4f8ff_100%)] text-slate-950">
      <StorefrontNav
        cartCount={cartCount}
        basePath={basePath}
        sandboxLabel={mode === "sandbox" ? "Sandbox mode" : undefined}
      />

      <section className="mx-auto w-full max-w-5xl px-4 py-6 pb-28 sm:px-6 sm:pb-32 lg:px-8 lg:pb-12">
        <div className="rounded-[28px] border border-red-100 bg-white p-4 shadow-[0_12px_30px_rgba(220,38,38,0.08)] sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-red-700">Status pembayaran</p>
              <h1 className="mt-2 break-all text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                {order?.id ?? sessionId}
              </h1>
              <p className="mt-1 text-sm font-medium text-slate-500">
                Status pembayaran akan diperbarui otomatis setelah konfirmasi dari payment gateway.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill tone={orderTone}>{orderLabel}</StatusPill>
              {paymentSession ? <StatusPill>{gatewayLabel}</StatusPill> : null}
              <button
                type="button"
                onClick={() => void refreshPaymentSession()}
                disabled={isRefreshing}
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:bg-slate-100 hover:text-red-700 disabled:opacity-60"
              >
                <RefreshCw className={cn("h-4 w-4", isRefreshing && "animate-spin")} />
                Refresh
              </button>
            </div>
          </div>

          {error ? (
            <div className="mt-5 rounded-[22px] border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              {error}
            </div>
          ) : null}

          {isLoading ? (
            <div className="mt-6 rounded-[24px] border border-red-100 bg-white p-6 shadow-sm text-center">
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-red-700" />
              <p className="mt-3 text-sm font-bold text-slate-600">Memuat sesi pembayaran...</p>
            </div>
          ) : paymentSession && order ? (
            <div className="mt-6 grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
              <div className="space-y-5">
                {order.status === "success" ? (
                  <div className="theme-payment-positive rounded-[26px] border p-5">
                    <div className="flex items-start gap-4">
                      <div className="theme-payment-positive-icon relative flex h-14 w-14 items-center justify-center rounded-2xl">
                        <span className="absolute inset-0 animate-ping rounded-2xl bg-red-400/25" />
                        <CheckCircle2 className="relative h-7 w-7" />
                      </div>
                      <div>
                        <h2 className="theme-payment-positive-title text-xl font-extrabold">Pembayaran berhasil</h2>
                        <p className="theme-payment-positive-copy mt-1 text-sm font-semibold">
                          Transaksi Anda telah dikonfirmasi. Detail pesanan dan akses akun tersedia di halaman ini.
                        </p>
                      </div>
                    </div>
                  </div>
                ) : order.status === "payment_verified" || order.status === "delivery_in_progress" ? (
                  <div className="theme-payment-positive rounded-[26px] border p-5">
                    <div className="flex items-start gap-4">
                      <div className="theme-payment-positive-icon relative flex h-14 w-14 items-center justify-center rounded-2xl">
                        <CheckCircle2 className="relative h-7 w-7" />
                      </div>
                      <div>
                        <h2 className="theme-payment-positive-title text-xl font-extrabold">Pembayaran diterima</h2>
                        <p className="theme-payment-positive-copy mt-1 text-sm font-semibold">
                          Pembayaran Anda sudah terverifikasi. Pesanan sedang diproses dan akses akun akan segera tersedia.
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="theme-payment-positive rounded-[26px] border p-5 text-center">
                    <div className="theme-payment-positive-icon mx-auto flex h-12 w-12 items-center justify-center rounded-2xl">
                      <CreditCard className="h-6 w-6" />
                    </div>
                    <p className="theme-payment-positive-copy mt-4 text-xs font-extrabold uppercase tracking-[0.18em]">
                      Selesaikan pembayaran
                    </p>
                    <p className="theme-payment-positive-title mt-2 text-4xl font-extrabold tracking-tight">
                      {formatCurrency(paymentSession.amount)}
                    </p>
                    <p className="theme-payment-positive-copy mt-2 text-sm font-extrabold">
                      Sisa waktu {formatCountdown(remainingPaymentMs)}
                    </p>
                    <p className="theme-payment-muted mt-1 text-xs font-semibold">
                      Berlaku sampai {formatDateTime(paymentSession.expiresAt)}
                    </p>

                    <div className="mt-5 rounded-[22px] bg-slate-50 p-4 text-left border border-slate-100">
                      <div className="flex items-center justify-between gap-3 text-sm font-medium text-slate-600">
                        <span>Subtotal item</span>
                        <span>{formatCurrency(paymentSession.subtotalAmount)}</span>
                      </div>
                      {paymentSession.discountAmount > 0 ? (
                        <div className="mt-2 flex items-center justify-between gap-3 text-sm font-semibold text-red-600">
                          <span>Voucher {paymentSession.voucherCode || ""}</span>
                          <span>-{formatCurrency(paymentSession.discountAmount)}</span>
                        </div>
                      ) : null}
                      <div className="mt-2 flex items-center justify-between gap-3 text-sm font-medium text-slate-600">
                        <span>Biaya layanan</span>
                        <span>{formatCurrency(Math.max(0, paymentSession.amount - paymentSession.baseAmount))}</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-200 pt-3 font-extrabold text-slate-900">
                        <span>Total bayar</span>
                        <span>{formatCurrency(paymentSession.amount)}</span>
                      </div>
                    </div>

                    {isExternalGateway ? (
                      <div className="mt-5 rounded-[22px] border border-red-200 bg-red-50 px-4 py-3 text-left text-sm font-semibold text-red-700">
                        Scan QR dari aplikasi bank/e-wallet. Biarkan halaman ini tetap terbuka supaya status {gatewayLabel} masuk otomatis.
                      </div>
                    ) : null}

                    {isSayabayarSession && paymentSession.gatewayPaymentUrl ? (
                      <SayabayarInlinePayment paymentUrl={paymentSession.gatewayPaymentUrl} />
                    ) : null}

                    {!isSayabayarSession && paymentSession.qrImageDataUrl ? (
                      <div className="mx-auto mt-5 w-full max-w-[260px]">
                        <Image
                          src={paymentSession.qrImageDataUrl}
                          alt="Dynamic QRIS"
                          width={260}
                          height={260}
                          unoptimized
                          className="w-full rounded-[26px] border border-white bg-white p-3"
                        />
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            const link = document.createElement("a");
                            link.href = paymentSession.qrImageDataUrl!;
                            link.download = `QRIS-${paymentSession.orderId || "nexora"}.png`;
                            document.body.appendChild(link);
                            link.click();
                            document.body.removeChild(link);
                          }}
                          className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-red-100 px-4 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-200"
                        >
                          <Download className="h-4 w-4" />
                          Unduh QR
                        </button>
                      </div>
                    ) : null}

                    {paymentSession.gatewayPaymentUrl && !isSayabayarSession ? (
                      <button
                        onClick={(e) => {
                          e.preventDefault();
                          if (paymentSession.paymentGateway === "kitapay") {
                            window.open(paymentSession.gatewayPaymentUrl!, "KitaPaySnap", "width=400,height=650");
                          } else {
                            window.open(paymentSession.gatewayPaymentUrl!, "_blank");
                          }
                        }}
                        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full border border-red-200 bg-red-50 px-5 py-3.5 text-sm font-bold text-red-700 transition hover:bg-red-100 hover:border-red-300"
                      >
                        Buka halaman {gatewayLabel} jika QR tidak muncul
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    ) : null}

                  </div>
                )}

                {order.status === "success" && hasDeliveredAccessData(order) ? (
                  <div className="theme-payment-positive rounded-[26px] border p-5">
                    <h2 className="theme-payment-positive-title text-xl font-extrabold">Akses Akun</h2>
                    <p className="theme-payment-positive-copy mt-1 text-sm font-semibold">
                      Informasi akun telah tersedia dan siap digunakan.
                    </p>
                    <div className="mt-4 space-y-3">
                      {(order.deliveredAccounts?.length ?? 0) > 0
                        ? order.deliveredAccounts.map((account, index) => (
                            <AccountAccessCard
                              key={`${account.productId}-${index}`}
                              productId={account.productId}
                              deliveredAccount={account}
                            />
                          ))
                        : order.deliveredCredentials.map((credential) => (
                            <AccountAccessCard
                              key={`${credential.productId}-${credential.email}`}
                              productId={credential.productId}
                              deliveredCredential={credential}
                            />
                          ))}
                    </div>
                  </div>
                ) : null}
              </div>

              <aside className="space-y-5">
                <div className="rounded-[26px] border border-slate-200 bg-slate-50 p-5">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-200">
                      <Image src={rofLogo} alt="Nexora Store" className="h-8 w-auto" />
                    </div>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-400">Invoice</p>
                      <p className="text-sm font-bold text-slate-900">Nexora Store</p>
                      <p className="text-xl font-extrabold text-slate-900">{formatCurrency(order.total)}</p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-3">
                    <div className="rounded-[18px] border border-slate-200 bg-white p-3.5">
                      <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Customer</p>
                      <p className="mt-1 text-sm font-bold text-slate-900">{order.customerName || "-"}</p>
                      <p className="mt-1 break-all text-sm text-slate-500">{order.customerEmail}</p>
                      <p className="mt-1 text-sm text-slate-500">{order.customerWhatsapp || "-"}</p>
                    </div>
                    <div className="rounded-[18px] border border-slate-200 bg-white p-3.5">
                      <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Waktu pesanan</p>
                      <p className="mt-1 text-sm font-bold text-slate-900">{formatDateTime(order.createdAt)}</p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2.5">
                    {(order.items ?? []).map((item) => (
                      <div key={item.id} className="rounded-[18px] border border-slate-200 bg-white p-3">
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

                  <div className="mt-4 border-t border-slate-200 pt-4 text-sm">
                    <div className="flex items-center justify-between gap-4 text-slate-500">
                      <span>Subtotal invoice</span>
                      <span>{formatCurrency(order.subtotal)}</span>
                    </div>
                    {order.discountAmount > 0 ? (
                      <div className="mt-2 flex items-center justify-between gap-4 text-red-700">
                        <span>Voucher {order.voucherCode || ""}</span>
                        <span>-{formatCurrency(order.discountAmount)}</span>
                      </div>
                    ) : null}
                    {order.total > order.subtotal - order.discountAmount ? (
                      <div className="mt-2 flex items-center justify-between gap-4 text-slate-500">
                        <span>Biaya layanan</span>
                        <span>{formatCurrency(order.total - (order.subtotal - order.discountAmount))}</span>
                      </div>
                    ) : null}
                    <div className="mt-3 flex items-center justify-between gap-4 border-t border-slate-200 pt-3 font-extrabold text-slate-900">
                      <span>Total invoice</span>
                      <span>{formatCurrency(order.total)}</span>
                    </div>
                  </div>
                </div>

                {order.status === "success" ? (
                  <OrderRatingPanel
                    order={order}
                    busyProductId={ratingProductId}
                    onRate={(productId, rating) => void handleSubmitRating(productId, rating)}
                  />
                ) : null}

                {order.verificationMessage ? (
                  <div className="rounded-[22px] border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Catatan</p>
                    <p className="mt-1 font-medium text-slate-700">{formatCustomerVerificationMessage(order.verificationMessage)}</p>
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-3">
                  <Link
                    href={`${basePath}/tracking/detail?orderId=${encodeURIComponent(order.id)}`}
                    className="inline-flex items-center justify-center rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:bg-slate-50 hover:text-red-700"
                  >
                    Lihat pesanan
                  </Link>
                  <Link
                    href={`${basePath}/catalog` || "/catalog"}
                    className="inline-flex items-center justify-center rounded-full bg-slate-950 px-5 py-3 text-sm font-bold text-white transition hover:bg-slate-800"
                  >
                    Kembali belanja
                  </Link>
                </div>
              </aside>
            </div>
          ) : (
            <div className="mt-6 rounded-[24px] border border-[#fecaca] bg-[#fff1f2] p-6 text-center text-[#7f1d1d]">
              <X className="mx-auto h-7 w-7 text-[#dc2626]" />
              <h2 className="mt-3 text-lg font-extrabold text-[#7f1d1d]">Sesi pembayaran tidak ditemukan</h2>
              <p className="mt-1 text-sm font-semibold text-[#b91c1c]">
                Coba buka ulang dari halaman pesanan atau buat pembayaran baru.
              </p>
              <Link
                href={`${basePath}/checkout` || "/checkout"}
                className="mt-4 inline-flex rounded-full bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700"
              >
                Kembali ke checkout
              </Link>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
