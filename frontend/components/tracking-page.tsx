"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  ListOrdered,
  Loader2,
  Truck,
  X,
  Download,
} from "lucide-react";
import rofLogo from "@/assets/logo/Nexora Logo + Typograph.png";
import trxProofExample from "@/assets/trx/Bukti Gopay.jpeg";
import { AccountAccessCard } from "@/components/account-access-card";
import { SkeletonBlock } from "@/components/loading-ui";
import { OrderRatingPanel } from "@/components/order-rating-panel";
import { StorefrontNav } from "@/components/storefront-nav";
import {
  getOrders,
  getPaymentSession,
  submitOrderProductRating,
  uploadPaymentProof,
  verifyPaymentSession,
} from "@/lib/api";
import type { Order, PaymentSession, StoreMode } from "@/lib/types";
import { cn, formatCurrency, formatDateTime, readFileAsDataUrl } from "@/lib/utils";

const ADMIN_CONTACT_URL = process.env.NEXT_PUBLIC_ADMIN_CONTACT_URL?.trim() ?? "";

function TrackingOrdersSkeleton() {
  return (
    <div className="mt-5 space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="rounded-[22px] border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <SkeletonBlock className="h-5 w-28 max-w-full" />
              <SkeletonBlock className="mt-2 h-3 w-24" />
              <SkeletonBlock className="mt-2 h-3 w-36 max-w-full" />
            </div>
            <SkeletonBlock className="h-6 w-20 rounded-full" />
          </div>
          <div className="mt-4 flex items-center justify-between">
            <SkeletonBlock className="h-3 w-16" />
            <SkeletonBlock className="h-4 w-20" />
          </div>
        </div>
      ))}
    </div>
  );
}

function TrackingDetailSkeleton() {
  return (
    <div className="mt-5 space-y-4">
      <div className="flex flex-wrap gap-2">
        <SkeletonBlock className="h-7 w-24 rounded-full" />
        <SkeletonBlock className="h-7 w-28 rounded-full" />
      </div>
      <SkeletonBlock className="h-32 w-full" />
      <div className="grid gap-3">
        <SkeletonBlock className="h-20 w-full" />
        <SkeletonBlock className="h-20 w-full" />
        <SkeletonBlock className="h-20 w-full" />
      </div>
    </div>
  );
}

function SayabayarInlinePayment({ paymentUrl }: { paymentUrl: string }) {
  return (
    <div className="sayabayar-scroll mx-auto mt-4 w-full max-w-[560px] overflow-hidden rounded-[22px] border border-red-100 bg-[#05070a]">
      <iframe
        src={paymentUrl}
        title="Pembayaran Sayabayar"
        className="mx-auto h-[980px] w-full bg-[#05070a]"
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
      />
    </div>
  );
}

function hasDeliveredAccessData(order: Order) {
  return (order.deliveredAccounts?.length ?? 0) > 0 || order.deliveredCredentials.length > 0;
}

function isLateProofReview(order: Order | null, session: PaymentSession | null) {
  return Boolean(order?.status === "needs_review" && session?.status === "expired");
}

function getOrderStatusMeta(status: Order["status"]) {
  switch (status) {
    case "cart_active":
      return { label: "Masih di keranjang", tone: "slate" as const };
    case "awaiting_payment":
      return { label: "Menunggu pembayaran", tone: "amber" as const };
    case "proof_uploaded":
      return { label: "Bukti pembayaran diterima", tone: "amber" as const };
    case "ocr_checking":
      return { label: "Pembayaran sedang dicek", tone: "amber" as const };
    case "payment_verified":
      return { label: "Pembayaran sudah cocok", tone: "green" as const };
    case "needs_review":
      return { label: "Sedang dicek tim kami", tone: "amber" as const };
    case "delivery_in_progress":
      return { label: "Pesanan sedang disiapkan", tone: "amber" as const };
    case "success":
      return { label: "Selesai", tone: "green" as const };
    case "refund":
      return { label: "Refund", tone: "red" as const };
    case "rejected_proof":
      return { label: "Bukti pembayaran belum cocok", tone: "red" as const };
    case "failed_verification":
      return { label: "Pembayaran belum berhasil dicek", tone: "red" as const };
    case "expired":
      return { label: "Waktu pembayaran habis", tone: "red" as const };
    default:
      return { label: status, tone: "slate" as const };
  }
}

function getVerificationStatusMeta(status: Order["verificationStatus"]) {
  switch (status) {
    case "pending_payment":
      return { label: "Menunggu pembayaran", tone: "amber" as const };
    case "proof_uploaded":
      return { label: "Bukti pembayaran diterima", tone: "amber" as const };
    case "ocr_checking":
      return { label: "Pembayaran sedang dicek", tone: "amber" as const };
    case "payment_verified":
      return { label: "Pembayaran sudah cocok", tone: "green" as const };
    case "needs_review":
      return { label: "Sedang dicek tim kami", tone: "amber" as const };
    case "refunded":
      return { label: "Refund", tone: "red" as const };
    case "rejected_proof":
      return { label: "Bukti pembayaran belum cocok", tone: "red" as const };
    case "failed_verification":
      return { label: "Pembayaran belum berhasil dicek", tone: "red" as const };
    default:
      return { label: status, tone: "slate" as const };
  }
}

function getDeliveryStatusMeta(status: Order["deliveryStatus"]) {
  switch (status) {
    case "queued":
      return { label: "Menunggu diproses", tone: "slate" as const };
    case "delivery_in_progress":
      return { label: "Pesanan sedang disiapkan", tone: "amber" as const };
    case "delivered":
      return { label: "Akses sudah dikirim", tone: "green" as const };
    case "unavailable":
      return { label: "Stok sedang tidak tersedia", tone: "red" as const };
    default:
      return { label: status, tone: "slate" as const };
  }
}

function OrderBadge({
  label,
  tone = "slate",
}: {
  label: string;
  tone?: "slate" | "green" | "amber" | "red";
}) {
  const toneClass = {
    slate: "bg-slate-100 text-slate-700",
    green: "bg-green-50 text-green-700",
    amber: "bg-amber-50 text-amber-700",
    red: "bg-red-50 text-red-700",
  }[tone];

  return <span className={cn("rounded-full px-3 py-1 text-xs font-bold", toneClass)}>{label}</span>;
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

function PaymentProofInstructionCard() {
  return (
    <div className="mt-4 rounded-[22px] border border-sky-200 bg-sky-50 p-4 text-left text-slate-700 dark:border-sky-900/70 dark:bg-slate-900 dark:text-slate-200">
      <p className="text-sm font-bold text-slate-950 dark:text-slate-50">Sebelum upload bukti pembayaran</p>
      <p className="mt-1 text-xs leading-6 text-slate-600 dark:text-slate-300">
        Pastikan bukti yang diunggah menampilkan detail transaksi dengan jelas agar verifikasi OCR lebih mudah lolos otomatis.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="rounded-[18px] bg-white/90 p-3 dark:bg-slate-800/90">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700 dark:text-sky-300">Yang harus terlihat</p>
          <ul className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">
            <li>Nominal transfer harus terlihat utuh</li>
            <li>Nama merchant / penerima terbaca jelas</li>
            <li>Waktu transaksi sebaiknya ikut terlihat</li>
            <li>Gunakan screenshot penuh, jangan crop terlalu sempit</li>
          </ul>
        </div>
        <div className="rounded-[18px] bg-white/90 p-3 dark:bg-slate-800/90">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700 dark:text-sky-300">Contoh bukti yang rapi</p>
          <Image
            src={trxProofExample}
            alt="Contoh bukti pembayaran"
            className="mt-2 h-auto w-full rounded-2xl border border-slate-200 object-contain dark:border-slate-700"
          />
        </div>
      </div>
    </div>
  );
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

function getDisplayedServiceFee(session: PaymentSession | null) {
  if (!session) {
    return 0;
  }

  const derivedFee = Number((Number(session.amount) - Number(session.baseAmount)).toFixed(2));
  return Number.isFinite(derivedFee) && derivedFee > 0 ? derivedFee : 0;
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

function isExternalGatewayPayment(session: PaymentSession | null) {
  return Boolean(session?.paymentGateway && session.paymentGateway !== "manual_qris");
}

function getPaymentGatewayLabel(session: PaymentSession | null) {
  if (session?.paymentGateway === "pakasir") {
    return "Pakasir";
  }
  if (session?.paymentGateway === "sayabayar") {
    return "Sayabayar";
  }
  return "payment gateway";
}

function isTerminalOrderStatus(status: Order["status"]) {
  return ["success", "refund", "rejected_proof", "failed_verification", "expired"].includes(status);
}

function getProofProcessingMessage(order: Order) {
  switch (order.status) {
    case "proof_uploaded":
      return "Bukti pembayaran sudah diterima dan sedang mulai dicek.";
    case "ocr_checking":
      return "Pembayaran Anda sedang kami cek otomatis.";
    case "needs_review":
      return "Pembayaran Anda sedang dicek langsung oleh tim kami.";
    default:
      return "Bukti pembayaran sudah diterima dan sedang diproses.";
  }
}

function getUnratedOrderProductIds(order: Order) {
  if (order.orderType === "reseller_upgrade" || order.orderType === "reseller_deposit") {
    return [];
  }

  const ratedProductIds = new Set((order.productRatings ?? []).map((entry) => entry.productId));
  const uniqueProductIds = new Set<string>();

  for (const item of order.items) {
    uniqueProductIds.add(item.productId);
  }

  return [...uniqueProductIds].filter((productId) => !ratedProductIds.has(productId));
}

export function TrackingPage({
  mode = "production",
  basePath = "",
}: {
  mode?: StoreMode;
  basePath?: string;
}) {
  const [initialOrderId, setInitialOrderId] = useState("");
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [paymentSession, setPaymentSession] = useState<PaymentSession | null>(null);
  const [proofFileName, setProofFileName] = useState<string | null>(null);
  const [proofDataUrl, setProofDataUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoadingOrders, setIsLoadingOrders] = useState(true);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [showSuccessNotice, setShowSuccessNotice] = useState(false);
  const [showRejectedNotice, setShowRejectedNotice] = useState(false);
  const [ratingProductId, setRatingProductId] = useState<string | null>(null);
  const [manualOrderId, setManualOrderId] = useState("");
  const autoVerifyInFlightRef = useRef<string | null>(null);
  const lastSuccessNoticeOrderIdRef = useRef<string | null>(null);
  const lastRejectedNoticeOrderIdRef = useRef<string | null>(null);

  const cartCount = useMemo(
    () => (selectedOrder?.items ?? []).reduce((sum, item) => sum + item.quantity, 0),
    [selectedOrder?.items],
  );

  const selectedItems = selectedOrder?.items ?? [];
  const selectedAccounts = selectedOrder?.deliveredAccounts ?? [];
  const selectedCredentials = selectedOrder?.deliveredCredentials ?? [];

  const showSuccessNoticeOnce = useCallback((order: Order) => {
    if (order.status !== "success" || !hasDeliveredAccessData(order)) {
      return;
    }

    if (lastSuccessNoticeOrderIdRef.current === order.id) {
      return;
    }

    lastSuccessNoticeOrderIdRef.current = order.id;
    setShowSuccessNotice(true);
  }, []);

  const showRejectedNoticeOnce = useCallback((order: Order) => {
    if (order.status !== "rejected_proof") {
      return;
    }

    if (lastRejectedNoticeOrderIdRef.current === order.id) {
      return;
    }

    lastRejectedNoticeOrderIdRef.current = order.id;
    setShowRejectedNotice(true);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const orderId = params.get("orderId") ?? "";
    if (orderId) {
      window.location.replace(`${basePath}/tracking/detail?orderId=${encodeURIComponent(orderId)}`);
      return;
    }
    setInitialOrderId("");
  }, [basePath]);

  useEffect(() => {
    if (!paymentSession) {
      return;
    }

    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, [paymentSession]);

  useEffect(() => {
    if (!paymentSession?.id || !selectedOrder) {
      return;
    }

    if (isMutating) {
      return;
    }

    if (!shouldPollPaymentStatus(selectedOrder, paymentSession)) {
      return;
    }

    const poller = window.setInterval(() => {
      if (document.visibilityState !== "visible") {
        return;
      }

      void (async () => {
        try {
          const result = await getPaymentSession(paymentSession.id, mode);
          if (!result.order) {
            return;
          }

          setPaymentSession(result.paymentSession);
          setSelectedOrder((current) => {
            if (
              current?.status !== "success" &&
              result.order?.status === "success" &&
              hasDeliveredAccessData(result.order)
            ) {
              showSuccessNoticeOnce(result.order);
            }
            if (current?.status !== "rejected_proof" && result.order?.status === "rejected_proof") {
              showRejectedNoticeOnce(result.order);
            }
            return result.order;
          });
          setOrders((current) =>
            current.map((entry) => (entry.id === result.order!.id ? result.order! : entry)),
          );
        } catch {
          // Keep silent during background polling.
        }
      })();
    }, 10_000);

    return () => window.clearInterval(poller);
  }, [
    isMutating,
    mode,
    paymentSession,
    selectedOrder,
    showRejectedNoticeOnce,
    showSuccessNoticeOnce,
  ]);

  const openOrderDetail = useCallback(async (nextOrder: Order) => {
    setSelectedOrder(nextOrder);
    setProofDataUrl(null);
    setProofFileName(null);
    setError(null);

    if (!nextOrder.paymentSessionId) {
      setPaymentSession(null);
      return nextOrder;
    }

    try {
      setIsLoadingDetail(true);
      const sessionResult = await getPaymentSession(nextOrder.paymentSessionId, mode);
      const resolvedOrder = sessionResult.order ?? nextOrder;
      setPaymentSession(sessionResult.paymentSession);
      setSelectedOrder(resolvedOrder);
      setOrders((current) =>
        current.map((entry) => (entry.id === resolvedOrder.id ? resolvedOrder : entry)),
      );
      return resolvedOrder;
    } catch (loadError) {
      setPaymentSession(null);
      setError(loadError instanceof Error ? loadError.message : "Failed to load order detail.");
      return nextOrder;
    } finally {
      setIsLoadingDetail(false);
    }
  }, [mode]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data && data.type === 'KITAPAY_SNAP_SUCCESS' && selectedOrder) {
          void openOrderDetail(selectedOrder);
        }
      } catch (e) {}
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [selectedOrder, openOrderDetail]);


  useEffect(() => {
    void (async () => {
      try {
        setIsLoadingOrders(true);
        setError(null);
        const nextOrders = await getOrders(mode);
        setOrders(nextOrders);

        if (nextOrders.length === 0) {
          setSelectedOrder(null);
          setPaymentSession(null);
          return;
        }

        const preferredOrder = nextOrders.find((entry) => entry.id === initialOrderId) ?? null;
        if (preferredOrder) {
          await openOrderDetail(preferredOrder);
        }
      } catch (loadError) {
        setOrders([]);
        setSelectedOrder(null);
        setPaymentSession(null);
        setError(loadError instanceof Error ? loadError.message : "Failed to load orders.");
      } finally {
        setIsLoadingOrders(false);
      }
    })();
  }, [initialOrderId, mode, openOrderDetail]);

  async function handleProofUpload(file: File | null) {
    if (!file || !paymentSession || isMutating) {
      return;
    }

    if (autoVerifyInFlightRef.current === paymentSession.id) {
      return;
    }

    try {
      autoVerifyInFlightRef.current = paymentSession.id;
      setIsMutating(true);
      setError(null);
      const dataUrl = await readFileAsDataUrl(file);
      const uploaded = await uploadPaymentProof(paymentSession.id, dataUrl, file.name, mode);
      setProofDataUrl(dataUrl);
      setProofFileName(file.name);
      setPaymentSession(uploaded.paymentSession);
      setSelectedOrder(uploaded.order);
      setOrders((current) =>
        current.map((entry) => (entry.id === uploaded.order.id ? uploaded.order : entry)),
      );
      if (uploaded.order.status === "needs_review" || uploaded.paymentSession.status === "expired") {
        return;
      }
      const verified = await verifyPaymentSession(uploaded.paymentSession.id, mode);
      setPaymentSession(verified.paymentSession);
      setSelectedOrder((current) => {
        if (
          current?.status !== "success" &&
          verified.order.status === "success" &&
          hasDeliveredAccessData(verified.order)
        ) {
          showSuccessNoticeOnce(verified.order);
        }
        if (current?.status !== "rejected_proof" && verified.order.status === "rejected_proof") {
          showRejectedNoticeOnce(verified.order);
        }
        return verified.order;
      });
      setOrders((current) =>
        current.map((entry) => (entry.id === verified.order.id ? verified.order : entry)),
      );
      if (!isTerminalOrderStatus(verified.order.status)) {
        void getPaymentSession(uploaded.paymentSession.id, mode)
          .then((latest) => {
            if (!latest.order) {
              return;
            }

            setPaymentSession(latest.paymentSession);
            setSelectedOrder((current) => {
              if (
                current?.status !== "success" &&
                latest.order?.status === "success" &&
                hasDeliveredAccessData(latest.order)
              ) {
                showSuccessNoticeOnce(latest.order);
              }
              if (current?.status !== "rejected_proof" && latest.order?.status === "rejected_proof") {
                showRejectedNoticeOnce(latest.order);
              }
              return latest.order;
            });
            setOrders((current) =>
              current.map((entry) => (entry.id === latest.order!.id ? latest.order! : entry)),
            );
          })
          .catch(() => {
            // Keep silent; background refresh will continue polling.
          });
      }
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : "Failed to upload proof.");
    } finally {
      autoVerifyInFlightRef.current = null;
      setIsMutating(false);
    }
  }

  async function handleSubmitRating(productId: string, rating: number) {
    if (!selectedOrder || ratingProductId) {
      return;
    }

    try {
      setRatingProductId(productId);
      setError(null);
      const result = await submitOrderProductRating(selectedOrder.id, productId, rating, mode);
      setSelectedOrder(result.order);
      setOrders((current) => current.map((entry) => (entry.id === result.order.id ? result.order : entry)));
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : "Failed to submit product rating.");
    } finally {
      setRatingProductId(null);
    }
  }

  async function closeSelectedOrderDetail() {
    if (selectedOrder?.status === "success" && selectedOrder.mode !== "sandbox") {
      const unratedProductIds = getUnratedOrderProductIds(selectedOrder);

      for (const productId of unratedProductIds) {
        try {
          const result = await submitOrderProductRating(selectedOrder.id, productId, 4, mode);
          setSelectedOrder(result.order);
          setOrders((current) => current.map((entry) => (entry.id === result.order.id ? result.order : entry)));
        } catch {
          // Keep close action resilient even if auto-rating fails.
        }
      }
    }

    setSelectedOrder(null);
    setPaymentSession(null);
    setProofDataUrl(null);
    setProofFileName(null);
    setError(null);
  }

  const isPendingOrder = Boolean(
    selectedOrder &&
      paymentSession &&
      ["awaiting_payment", "proof_uploaded", "ocr_checking", "needs_review", "rejected_proof"].includes(
        selectedOrder.status,
      ),
  );

  const isPaymentExpired = Boolean(
    paymentSession &&
      (paymentSession.status === "expired" ||
        new Date(paymentSession.expiresAt).getTime() < now ||
        selectedOrder?.status === "expired"),
  );

  const canShowQr = Boolean(isPendingOrder && paymentSession && !isPaymentExpired);
  const isSayabayarSession = paymentSession?.paymentGateway === "sayabayar";
  const isExternalGatewaySession = isExternalGatewayPayment(paymentSession);
  const paymentGatewayLabel = getPaymentGatewayLabel(paymentSession);
  const canUploadProof = Boolean(
    selectedOrder &&
      paymentSession &&
      !isExternalGatewaySession &&
      !["success", "failed_verification", "rejected_proof"].includes(selectedOrder.status) &&
      !(selectedOrder.status === "needs_review" && paymentSession.status === "expired"),
  );
  const isExpiredLateProof = isLateProofReview(selectedOrder, paymentSession);
  const isSandboxSession = Boolean(mode === "sandbox" || paymentSession?.mode === "sandbox");
  const remainingPaymentMs = paymentSession
    ? Math.max(new Date(paymentSession.expiresAt).getTime() - now, 0)
    : 0;
  const displayedServiceFee = getDisplayedServiceFee(paymentSession);
  const sortedOrders = useMemo(
    () =>
      [...orders].sort(
        (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
      ),
    [orders],
  );

  const orderStatusMeta = selectedOrder ? getOrderStatusMeta(selectedOrder.status) : null;
  const verificationStatusMeta = selectedOrder
    ? getVerificationStatusMeta(selectedOrder.verificationStatus)
    : null;
  const deliveryStatusMeta = selectedOrder ? getDeliveryStatusMeta(selectedOrder.deliveryStatus) : null;

  return (
    <main className="storefront-mobile-shell min-h-screen overflow-x-clip bg-[linear-gradient(180deg,#f6f9ff_0%,#ffffff_24%,#f4f8ff_100%)] text-slate-950">
      <StorefrontNav
        cartCount={cartCount}
        basePath={basePath}
        sandboxLabel={mode === "sandbox" ? "Mode pratinjau pesanan" : undefined}
      />

      <section className="mobile-section-gap">
        <div className="mx-auto max-w-6xl">
          <div className="rounded-[28px] border border-red-100 bg-white p-4 shadow-[0_12px_30px_rgba(220,38,38,0.08)] sm:p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-red-50 text-red-700">
                <ListOrdered className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-950">Daftar Pesanan</h2>
                <p className="text-sm text-slate-500">Pilih salah satu pesanan untuk melihat rinciannya.</p>
              </div>
            </div>

            <div className="mt-5 rounded-[22px] border border-slate-200 bg-slate-50 p-4 sm:p-5">
              <h3 className="text-sm font-bold text-slate-900">Lacak Pesanan Manual</h3>
              <p className="mt-1 text-xs text-slate-500">Masukkan Kode Pesanan Anda untuk melacak status pesanan (khususnya jika Anda tidak login saat checkout).</p>
              <form 
                onSubmit={(e) => {
                  e.preventDefault();
                  if (manualOrderId.trim()) {
                    window.location.href = `${basePath}/tracking/detail?orderId=${encodeURIComponent(manualOrderId.trim())}`;
                  }
                }}
                className="mt-3 flex gap-2"
              >
                <input
                  type="text"
                  placeholder="Contoh: ord-..."
                  value={manualOrderId}
                  onChange={(e) => setManualOrderId(e.target.value)}
                  className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none transition focus:border-red-400 focus:ring-4 focus:ring-red-50"
                />
                <button
                  type="submit"
                  disabled={!manualOrderId.trim()}
                  className="flex h-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-bold text-white transition hover:bg-slate-800 disabled:opacity-50"
                >
                  Lacak
                </button>
              </form>
            </div>

            {isLoadingOrders ? (
              <TrackingOrdersSkeleton />
            ) : orders.length === 0 ? (
              <div className="mt-5 rounded-[22px] border border-dashed border-slate-300 bg-slate-50 px-4 py-12 text-center text-sm font-medium text-slate-500">
                Belum ada pesanan yang tercatat.
              </div>
              ) : (
                <div className="mt-5 space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0 xl:grid-cols-3">
                  {sortedOrders.map((entry) => {
                    const statusMeta = getOrderStatusMeta(entry.status);
                    const orderItems = entry.items ?? [];
                    const primaryProductName = orderItems[0]?.product?.name ?? "Pesanan";
                    const additionalItemCount = Math.max(orderItems.length - 1, 0);

                    return (
                      <Link
                        key={entry.id}
                        href={`${basePath}/tracking/detail?orderId=${encodeURIComponent(entry.id)}`}
                        className="rounded-[22px] border border-slate-200 bg-slate-50 p-4 text-left transition hover:border-red-200 hover:bg-red-50/60"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-bold leading-5 text-slate-900">{primaryProductName}</p>
                            {additionalItemCount > 0 ? (
                              <p className="mt-1 text-xs font-medium text-slate-500">
                                +{additionalItemCount} item lain
                              </p>
                            ) : null}
                            <p className="mt-2 break-all text-xs leading-5 text-slate-500">ID {entry.id}</p>
                            <p className="mt-1 text-xs text-slate-400">{formatDateTime(entry.createdAt)}</p>
                          </div>
                          <OrderBadge label={statusMeta.label} tone={statusMeta.tone} />
                        </div>
                        <div className="mt-3 flex items-center justify-between text-sm">
                          <span className="text-slate-500">{orderItems.length} item</span>
                        <span className="font-bold text-slate-900">{formatCurrency(entry.total)}</span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}

            {error ? (
              <div className="mt-4 rounded-[20px] border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                {error}
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {selectedOrder ? (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/55 px-3 py-3 sm:items-center sm:px-4 sm:py-8">
          <div className="sayabayar-scroll max-h-[calc(100vh-1rem)] w-full max-w-lg overflow-y-auto rounded-[28px] border border-slate-200 bg-white p-4 shadow-[0_24px_60px_rgba(15,23,42,0.18)] sm:max-h-[calc(100vh-4rem)] sm:max-w-xl sm:p-5">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-red-700">Detail Pesanan</p>
                <h2 className="mt-2 break-all text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
                  {selectedOrder.id}
                </h2>
                <p className="mt-1 text-sm font-semibold text-slate-700">{selectedOrder.customerName || "Pelanggan"}</p>
                <p className="mt-1 break-all text-sm text-slate-500">{selectedOrder.customerEmail}</p>
              </div>
              <button
                type="button"
                onClick={() => void closeSelectedOrderDetail()}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-600"
                aria-label="Tutup detail pesanan"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isLoadingDetail ? (
              <TrackingDetailSkeleton />
            ) : (
              <div className="mt-5 space-y-4">
                <div className="flex flex-wrap gap-2">
                  {orderStatusMeta ? (
                    <OrderBadge label={orderStatusMeta.label} tone={orderStatusMeta.tone} />
                  ) : null}
                  {verificationStatusMeta ? (
                    <OrderBadge
                      label={verificationStatusMeta.label}
                      tone={verificationStatusMeta.tone}
                    />
                  ) : null}
                  {deliveryStatusMeta ? (
                    <OrderBadge label={deliveryStatusMeta.label} tone={deliveryStatusMeta.tone} />
                  ) : null}
                </div>

                {canShowQr && paymentSession ? (
                  <div className="rounded-[24px] border border-red-100 bg-red-50 p-4 text-center">
                    {isSandboxSession ? (
                      <div className="mb-4 rounded-[20px] border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm font-medium text-amber-900">
                        Halaman ini berada pada mode pratinjau. Kode QR ditampilkan hanya untuk simulasi tampilan.
                      </div>
                    ) : null}
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-red-700">
                      <CreditCard className="h-5 w-5" />
                    </div>
                    <p className="mt-4 text-xs font-bold uppercase tracking-[0.14em] text-red-700">Selesaikan pembayaran</p>
                    <p className="mt-2 text-3xl font-extrabold tracking-tight text-slate-950">
                      {formatCurrency(paymentSession.amount)}
                    </p>
                    <p className="mt-2 text-sm font-bold text-red-700">
                      Sisa waktu {formatCountdown(remainingPaymentMs)}
                    </p>
                    <p className="mt-1 text-xs font-medium text-slate-500">
                      Berlaku sampai {formatDateTime(paymentSession.expiresAt)}
                    </p>
                    <div className="mt-4 rounded-[20px] bg-white/90 p-3 text-left">
                      <div className="flex items-center justify-between gap-3 text-sm text-slate-600">
                        <span>Subtotal item</span>
                        <span>{formatCurrency(paymentSession.baseAmount)}</span>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-3 text-sm text-slate-600">
                        <span>Biaya Layanan</span>
                        <span>{formatCurrency(displayedServiceFee)}</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-200 pt-3 text-sm font-bold text-slate-950">
                        <span>Total bayar</span>
                        <span>{formatCurrency(paymentSession.amount)}</span>
                      </div>
                    </div>
                    {isExternalGatewaySession ? (
                      <div className="mt-4 rounded-[20px] border border-red-100 bg-white px-4 py-3 text-left text-sm font-medium text-red-800">
                        Pembayaran diproses melalui {paymentGatewayLabel}. Status pesanan akan berubah otomatis setelah transaksi berhasil.
                      </div>
                    ) : null}
                    {isSayabayarSession && paymentSession.gatewayPaymentUrl ? (
                      <SayabayarInlinePayment paymentUrl={paymentSession.gatewayPaymentUrl} />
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
                        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-red-600 px-5 py-3.5 text-sm font-bold text-white transition hover:bg-red-700"
                      >
                        Buka pembayaran {paymentGatewayLabel}
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    ) : null}
                    {!isSayabayarSession && paymentSession.qrImageDataUrl ? (
                      <div className="mx-auto mt-4 w-full max-w-[220px]">
                        <Image
                          src={paymentSession.qrImageDataUrl}
                          alt="Dynamic QRIS"
                          width={224}
                          height={224}
                          unoptimized
                          className="w-full rounded-[24px] border border-white bg-white p-3"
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

                    {!isSandboxSession && canUploadProof ? <PaymentProofInstructionCard /> : null}

                    {!isSandboxSession && canUploadProof ? (
                      <label className="mt-4 block cursor-pointer rounded-[22px] border border-dashed border-slate-300 bg-white p-4 text-center transition hover:border-red-300 hover:bg-red-50">
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          onChange={(event) => void handleProofUpload(event.target.files?.[0] ?? null)}
                        />
                        <p className="text-sm font-bold text-slate-900">
                          {proofFileName ?? "Unggah bukti pembayaran"}
                        </p>
                        <p className="mt-1 text-xs font-medium text-slate-500">
                          Setelah diunggah, pembayaran akan diperiksa secara otomatis.
                        </p>
                      </label>
                    ) : null}

                    {proofDataUrl ? (
                      <div className="mt-4 rounded-[22px] border border-slate-200 bg-white p-3">
                        <Image
                          src={proofDataUrl}
                          alt="Payment proof"
                          width={640}
                          height={360}
                          unoptimized
                          className="mx-auto h-auto max-h-64 w-full rounded-2xl border border-slate-100 object-contain"
                        />
                      </div>
                    ) : null}

                    {proofDataUrl && !isTerminalOrderStatus(selectedOrder.status) ? (
                      <div className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-slate-950 px-5 py-3.5 text-sm font-bold text-white">
                        {isMutating ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        {isMutating ? "Memeriksa pembayaran..." : getProofProcessingMessage(selectedOrder)}
                      </div>
                    ) : null}

                    {selectedOrder.status === "payment_verified" && !hasDeliveredAccessData(selectedOrder) ? (
                      <div className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-red-600 px-5 py-3.5 text-sm font-bold text-white">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Pembayaran sudah cocok, pesanan sedang kami siapkan...
                      </div>
                    ) : null}

                    {selectedOrder.status === "rejected_proof" && !isPaymentExpired ? (
                      <div className="mt-4 rounded-[20px] border border-red-200 bg-red-50 px-4 py-4 text-left text-sm font-medium text-red-700">
                        Bukti pembayaran belum dapat diverifikasi. Silakan unggah ulang bukti yang lebih jelas.
                      </div>
                    ) : null}
                  </div>
                ) : isExpiredLateProof ? (
                  <div className="rounded-[24px] border border-amber-200 bg-amber-50 p-4 text-left">
                    <p className="text-sm font-bold text-slate-950">Bukti pembayaran menunggu peninjauan</p>
                    <p className="mt-1 text-sm text-amber-800">
                      Masa berlaku sesi pembayaran telah berakhir, namun bukti Anda tetap diteruskan ke peninjauan manual.
                    </p>
                    {ADMIN_CONTACT_URL ? (
                      <a
                        href={ADMIN_CONTACT_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-4 inline-flex rounded-full bg-amber-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-amber-700"
                      >
                        Hubungi Tim Kami
                      </a>
                    ) : null}
                  </div>
                ) : isPendingOrder && isPaymentExpired ? (
                  <div className="rounded-[24px] border border-red-200 bg-red-50 p-4 text-left">
                    <p className="text-sm font-bold text-slate-950">Waktu pembayaran habis</p>
                    <p className="mt-1 text-sm text-red-700">
                      Masa berlaku QR telah berakhir. Jika pembayaran sudah dilakukan, Anda tetap dapat mengunggah bukti untuk peninjauan manual.
                    </p>
                    {canUploadProof ? (
                      <label className="mt-4 block cursor-pointer rounded-[22px] border border-dashed border-red-300 bg-white p-4 text-center transition hover:border-red-400 hover:bg-red-50">
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          onChange={(event) => void handleProofUpload(event.target.files?.[0] ?? null)}
                        />
                        <p className="text-sm font-bold text-slate-900">
                          {proofFileName ?? "Unggah bukti pembayaran untuk peninjauan"}
                        </p>
                        <p className="mt-1 text-xs font-medium text-slate-500">
                          Bukti pembayaran tidak diproses otomatis dan akan diteruskan ke peninjauan manual.
                        </p>
                      </label>
                    ) : null}
                    {proofDataUrl ? (
                      <div className="mt-4 rounded-[22px] border border-slate-200 bg-white p-3">
                        <Image
                          src={proofDataUrl}
                          alt="Payment proof"
                          width={640}
                          height={360}
                          unoptimized
                          className="mx-auto h-auto max-h-64 w-full rounded-2xl border border-slate-100 object-contain"
                        />
                      </div>
                    ) : null}
                    {ADMIN_CONTACT_URL ? (
                      <a
                        href={ADMIN_CONTACT_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-4 inline-flex rounded-full bg-red-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-red-700"
                      >
                        Hubungi Tim Kami
                      </a>
                    ) : null}
                  </div>
                ) : null}

                <div className="rounded-[24px] border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-slate-700">
                      <Image src={rofLogo} alt="Nexora Store" className="h-7 w-auto" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Invoice</p>
                      <p className="text-sm font-bold text-slate-700">Nexora Store</p>
                      <p className="text-lg font-bold text-slate-950">{formatCurrency(selectedOrder.total)}</p>
                    </div>
                  </div>

                  <div className="mt-4 rounded-[18px] bg-white p-3.5">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Customer</p>
                    <p className="mt-1 text-sm font-bold text-slate-900">{selectedOrder.customerName || "-"}</p>
                    <p className="mt-1 break-all text-sm text-slate-500">{selectedOrder.customerEmail}</p>
                    <p className="mt-1 text-sm text-slate-500">{selectedOrder.customerWhatsapp || "-"}</p>
                  </div>

                  <div className="mt-4 rounded-[18px] bg-white p-3.5">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Waktu pesanan</p>
                    <p className="mt-1 text-sm font-bold text-slate-900">{formatDateTime(selectedOrder.createdAt)}</p>
                  </div>

                  <div className="mt-4 space-y-2.5">
                    {selectedItems.map((item) => (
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

                  <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-4">
                    <span className="text-sm font-medium text-slate-500">Total invoice</span>
                    <span className="text-xl font-extrabold text-slate-950">
                      {formatCurrency(selectedOrder.total)}
                    </span>
                  </div>
                </div>

                {selectedOrder.status === "success" &&
                (selectedAccounts.length > 0 || selectedCredentials.length > 0) ? (
                  <div className="rounded-[24px] border border-red-100 bg-red-50 p-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-red-700">
                        <Truck className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-slate-950">Akses Akun</h3>
                        <p className="text-sm text-red-700">Informasi akun telah tersedia dan siap digunakan.</p>
                      </div>
                    </div>

                    <div className="mt-4 space-y-3">
                      {selectedAccounts.length > 0
                        ? selectedAccounts.map((account, index) => (
                            <AccountAccessCard
                              key={`${account.productId}-${index}`}
                              productId={account.productId}
                              productName={selectedOrder.items.find(item => item.productId === account.productId)?.product?.name}
                              deliveredAccount={account}
                            />
                          ))
                        : selectedCredentials.map((credential) => (
                            <AccountAccessCard
                              key={`${credential.productId}-${credential.email}`}
                              productId={credential.productId}
                              productName={selectedOrder.items.find(item => item.productId === credential.productId)?.product?.name}
                              deliveredCredential={credential}
                            />
                          ))}
                    </div>
                  </div>
                ) : null}

                {selectedOrder.status === "success" ? (
                  <OrderRatingPanel
                    order={selectedOrder}
                    busyProductId={ratingProductId}
                    onRate={(productId, rating) => void handleSubmitRating(productId, rating)}
                  />
                ) : null}

                {selectedOrder.verificationMessage ? (
                  <div className="rounded-[20px] bg-slate-50 p-4">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Catatan</p>
                    <p className="mt-1 font-medium text-slate-700">{formatCustomerVerificationMessage(selectedOrder.verificationMessage)}</p>
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-3">
                  <Link
                    href={`${basePath}/catalog` || "/catalog"}
                    className="inline-flex items-center justify-center rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                  >
                    Kembali ke Katalog
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {showSuccessNotice ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/35 px-4">
          <div className="w-full max-w-sm rounded-[28px] border border-red-100 bg-white p-6 text-center shadow-[0_24px_60px_rgba(15,23,42,0.18)]">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-700">
              <CheckCircle2 className="h-9 w-9" />
            </div>
            <h3 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-950">Pembayaran Berhasil</h3>
            <p className="mt-2 text-sm font-medium text-slate-500">
              Pembayaran telah dikonfirmasi dan akses akun tersedia pada rincian pesanan ini.
            </p>
            <button
              type="button"
              onClick={() => setShowSuccessNotice(false)}
              className="mt-5 inline-flex rounded-full bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700"
            >
              Lihat akun
            </button>
          </div>
        </div>
      ) : null}

      {showRejectedNotice ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/35 px-4">
          <div className="w-full max-w-sm rounded-[28px] border border-red-100 bg-white p-6 text-center shadow-[0_24px_60px_rgba(15,23,42,0.18)]">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-600">
              <X className="h-9 w-9" />
            </div>
            <h3 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-950">Verifikasi Belum Berhasil</h3>
            <p className="mt-2 text-sm font-medium text-slate-500">
              Silakan unggah kembali bukti pembayaran dengan tampilan yang lebih jelas.
            </p>
            <button
              type="button"
              onClick={() => setShowRejectedNotice(false)}
              className="mt-5 inline-flex rounded-full bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700"
            >
              Unggah Kembali
            </button>
          </div>
        </div>
      ) : null}
    </main>
  );
}
