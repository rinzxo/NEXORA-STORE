"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, CheckCircle2, CreditCard, Loader2, Plus, Truck, Wallet, X, Download } from "lucide-react";
import rofLogo from "@/assets/logo/Nexora Logo + Typograph.png";
import trxProofExample from "@/assets/trx/Bukti Gopay.jpeg";
import { AccountAccessCard } from "@/components/account-access-card";
import { LogoLoader, SkeletonBlock } from "@/components/loading-ui";
import { OrderRatingPanel } from "@/components/order-rating-panel";
import { StorefrontNav } from "@/components/storefront-nav";
import { useAuth } from "@/components/auth-provider";
import {
  createPaymentSession,
  getCart,
  getPaymentSession,
  getPaymentSessionEventsUrl,
  getProducts,
  previewCheckoutPayment,
  previewVoucher,
  submitOrderProductRating,
  uploadPaymentProof,
  verifyPaymentSession,
} from "@/lib/api";
import type { Cart, CheckoutPaymentPreview, Order, PaymentSession, Product, StoreMode, VoucherPreview } from "@/lib/types";
import {
  clearDirectCheckoutDraft,
  clearCheckoutSelection,
  cn,
  DirectCheckoutDraftItem,
  estimateKitapayServiceFee,
  formatCurrency,
  formatDateTime,
  getDirectCheckoutDraft,
  getCheckoutSelection,
  readFileAsDataUrl,
} from "@/lib/utils";

const ADMIN_CONTACT_URL = process.env.NEXT_PUBLIC_ADMIN_CONTACT_URL?.trim() ?? "";

function hasDeliveredAccessData(order: Order) {
  return (order.deliveredAccounts?.length ?? 0) > 0 || order.deliveredCredentials.length > 0;
}

function isLateProofReview(order: Order | null, session: PaymentSession | null) {
  return Boolean(order?.status === "needs_review" && session?.status === "expired");
}

function StatusBadge({
  label,
  tone = "slate",
}: {
  label: string;
  tone?: "slate" | "green" | "amber" | "red";
}) {
  const toneClass = {
    slate: "bg-slate-100 text-slate-700",
    green: "bg-red-50 text-red-700",
    amber: "bg-amber-50 text-amber-700",
    red: "bg-red-50 text-red-700",
  }[tone];

  return <span className={cn("rounded-full px-3 py-1 text-xs font-bold", toneClass)}>{label}</span>;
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
  return Boolean(
    session?.paymentGateway &&
      session.paymentGateway !== "manual_qris" &&
      session.paymentGateway !== "deposit",
  );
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
  return "payment gateway";
}

function isTerminalOrderStatus(status: Order["status"]) {
  return ["success", "refund", "rejected_proof", "failed_verification", "expired"].includes(status);
}

function CheckoutPageSkeleton() {
  return (
    <div className="mt-5 space-y-5">
      <div className="space-y-3">
        {Array.from({ length: 2 }).map((_, index) => (
          <div key={index} className="rounded-[22px] border border-slate-200 bg-slate-50 p-4">
            <SkeletonBlock className="h-5 w-40 max-w-full" />
            <SkeletonBlock className="mt-3 h-3 w-24" />
            <SkeletonBlock className="mt-3 h-4 w-28" />
          </div>
        ))}
      </div>
      <div className="rounded-[24px] border border-slate-200 bg-white p-4">
        <SkeletonBlock className="h-5 w-32" />
        <SkeletonBlock className="mt-3 h-3 w-64 max-w-full" />
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <SkeletonBlock className="h-12 flex-1 rounded-2xl" />
          <SkeletonBlock className="h-12 w-36 rounded-full" />
        </div>
      </div>
      <div className="rounded-[24px] border border-slate-200 bg-white p-4">
        <SkeletonBlock className="h-5 w-44" />
        <SkeletonBlock className="mt-4 h-44 w-full" />
      </div>
    </div>
  );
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

function getCheckoutStatusBadgeMeta(order: Order, isPaymentExpired: boolean) {
  if (order.status === "refund") {
    return {
      label: "Refund",
      tone: "red" as const,
    };
  }

  return {
    label: isPaymentExpired ? "Kedaluwarsa" : "Menunggu pembayaran",
    tone: isPaymentExpired ? "red" as const : "amber" as const,
  };
}

function getCheckoutProgressBadgeMeta(order: Order) {
  switch (order.status) {
    case "success":
      return {
        label: "Selesai",
        tone: "green" as const,
      };
    case "refund":
      return {
        label: "Dibatalkan",
        tone: "red" as const,
      };
    default:
      return {
        label: "Berjalan",
        tone: "slate" as const,
      };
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

export function CheckoutPage({
  mode = "production",
  basePath = "",
}: {
  mode?: StoreMode;
  basePath?: string;
}) {
  const router = useRouter();
  const { user, isLoading: isAuthLoading, refreshProfile } = useAuth();
  const [cart, setCart] = useState<Cart | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [directCheckoutDraft, setDirectCheckoutDraft] = useState<DirectCheckoutDraftItem | null>(null);
  const [directCheckoutProduct, setDirectCheckoutProduct] = useState<Product | null>(null);
  const [activeOrder, setActiveOrder] = useState<Order | null>(null);
  const [paymentSession, setPaymentSession] = useState<PaymentSession | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("buyer@nexora.store");
  const [customerWhatsapp, setCustomerWhatsapp] = useState("");
  const [proofFileName, setProofFileName] = useState<string | null>(null);
  const [proofDataUrl, setProofDataUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [showSuccessNotice, setShowSuccessNotice] = useState(false);
  const [showRejectedNotice, setShowRejectedNotice] = useState(false);
  const [paymentPopupStep, setPaymentPopupStep] = useState<"instruction" | "qr" | null>(null);
  const [ratingProductId, setRatingProductId] = useState<string | null>(null);
  const [voucherCodeInput, setVoucherCodeInput] = useState("");
  const [appliedVoucherPreview, setAppliedVoucherPreview] = useState<VoucherPreview | null>(null);
  const [voucherLoading, setVoucherLoading] = useState(false);
  const [checkoutPaymentPreview, setCheckoutPaymentPreview] = useState<CheckoutPaymentPreview | null>(null);
  const [checkoutPaymentPreviewLoading, setCheckoutPaymentPreviewLoading] = useState(false);
  const [checkoutPaymentPreviewError, setCheckoutPaymentPreviewError] = useState<string | null>(null);
  const [hasAcceptedLegalTerms, setHasAcceptedLegalTerms] = useState(false);
  const autoVerifyInFlightRef = useRef<string | null>(null);
  const lastSuccessNoticeOrderIdRef = useRef<string | null>(null);
  const lastRejectedNoticeOrderIdRef = useRef<string | null>(null);
  const lastPaymentRefreshAtRef = useRef(0);

  const cartCount = useMemo(
    () => cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0,
    [cart],
  );

  const selectedItems = useMemo(
    () => cart?.items.filter((item) => selectedItemIds.includes(item.id)) ?? [],
    [cart, selectedItemIds],
  );
  const selectedItemDependency = useMemo(() => selectedItemIds.join("|"), [selectedItemIds]);
  const directItems = useMemo(
    () =>
      directCheckoutDraft && directCheckoutProduct
        ? [
            {
              id: `direct-${directCheckoutDraft.productId}`,
              productId: directCheckoutDraft.productId,
              quantity: directCheckoutDraft.quantity,
              lineTotal: directCheckoutProduct.price * directCheckoutDraft.quantity,
              product: {
                ...directCheckoutProduct,
                category: "",
                sellerName: "Nexora Direct",
                compareAtPrice: directCheckoutProduct.compareAtPrice,
                billingPeriod: "item",
                deliverySpeed: "instant",
                stockStatus: directCheckoutProduct.stockStatus,
                stockCount: directCheckoutProduct.stockCount,
                rating: directCheckoutProduct.rating,
                reviewCount: directCheckoutProduct.reviewCount,
                purchaseCount: directCheckoutProduct.purchaseCount,
                featured: directCheckoutProduct.featured,
                highlight: "Direct Checkout",
                iconKey: directCheckoutProduct.iconKey,
                description: directCheckoutProduct.description,
              },
            },
          ]
        : [],
    [directCheckoutDraft, directCheckoutProduct],
  );
  const checkoutItems = directCheckoutDraft ? directItems : selectedItems;
  const checkoutPayloadItems = useMemo(
    () =>
      checkoutItems.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      })),
    [checkoutItems],
  );
  const checkoutPayloadDependency = useMemo(
    () => checkoutPayloadItems.map((item) => `${item.productId}:${item.quantity}`).join("|"),
    [checkoutPayloadItems],
  );
  const subtotal = useMemo(
    () => checkoutItems.reduce((sum, item) => sum + item.lineTotal, 0),
    [checkoutItems],
  );
  const effectiveDiscountAmount = appliedVoucherPreview?.discountAmount ?? 0;
  const discountedSubtotal = Math.max(0, subtotal - effectiveDiscountAmount);
  const isDepositCheckout = Boolean(
    checkoutPaymentPreview?.paymentGateway === "deposit" ||
      user?.role === "reseller" ||
      basePath === "/reseller",
  );
  const fallbackKitapayFee = isDepositCheckout ? 0 : estimateKitapayServiceFee(discountedSubtotal);
  const previewServiceFee = isDepositCheckout
    ? 0
    : (checkoutPaymentPreview?.serviceFee ?? fallbackKitapayFee);
  const previewPaymentGatewayLabel =
    checkoutPaymentPreview?.paymentGateway === "deposit" || isDepositCheckout
      ? "Saldo Deposit Reseller"
      : checkoutPaymentPreview?.paymentGateway === "pakasir"
        ? "Pakasir"
        : checkoutPaymentPreview?.paymentGateway === "kitapay"
          ? "KitaPay"
          : checkoutPaymentPreview?.paymentGateway === "sayabayar"
            ? "Sayabayar"
            : "KitaPay";
  const previewTotal = isDepositCheckout
    ? discountedSubtotal
    : (checkoutPaymentPreview?.total ?? (discountedSubtotal + fallbackKitapayFee));
  const currentDepositBalance = checkoutPaymentPreview?.depositBalance ?? user?.depositBalance ?? 0;
  const hasInsufficientDeposit = isDepositCheckout && checkoutItems.length > 0 && currentDepositBalance < previewTotal;
  const displayedServiceFee = getDisplayedServiceFee(paymentSession);
  const checkoutStockIssue = useMemo(
    () =>
      checkoutItems.find(
        (item) => item.product.stockCount < 1 || item.quantity > item.product.stockCount,
      ) ?? null,
    [checkoutItems],
  );
  const isPaymentExpired = Boolean(
    paymentSession && paymentSession.status === "expired"
      ? true
      : paymentSession
        ? new Date(paymentSession.expiresAt).getTime() < now
        : false,
  );
  const remainingPaymentMs = paymentSession
    ? Math.max(new Date(paymentSession.expiresAt).getTime() - now, 0)
    : 0;
  const showPaymentPopup = Boolean(paymentSession && activeOrder && paymentPopupStep !== null);
  const showInstructionPopup = Boolean(paymentSession && activeOrder && paymentPopupStep === "instruction");
  const showQrPopup = Boolean(paymentSession && activeOrder && paymentPopupStep === "qr");
  const showActiveQrPanel = Boolean(
    paymentSession &&
      activeOrder &&
      !isPaymentExpired &&
      !["success", "payment_verified", "delivery_in_progress", "refund", "rejected_proof", "failed_verification", "expired"].includes(activeOrder.status),
  );

  const showSuccessNoticeOnce = useCallback((order: Order) => {
    if (order.status !== "success" || !hasDeliveredAccessData(order)) {
      return;
    }

    if (lastSuccessNoticeOrderIdRef.current === order.id) {
      return;
    }

    lastSuccessNoticeOrderIdRef.current = order.id;
    if (paymentPopupStep === "qr") {
      return;
    }
    setShowSuccessNotice(true);
  }, [paymentPopupStep]);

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

  const refreshActivePaymentSession = useCallback(async () => {
    if (!paymentSession?.id) {
      return null;
    }

    const result = await getPaymentSession(paymentSession.id, mode);
    if (!result.order) {
      return result;
    }

    setPaymentSession(result.paymentSession);
    setActiveOrder((current) => {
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
    return result;
  }, [mode, paymentSession?.id, showRejectedNoticeOnce, showSuccessNoticeOnce]);

  const refreshActivePaymentSessionSoon = useCallback((minimumGapMs = 10_000) => {
    const elapsedMs = Date.now() - lastPaymentRefreshAtRef.current;
    if (elapsedMs < minimumGapMs) {
      return;
    }

    lastPaymentRefreshAtRef.current = Date.now();
    void refreshActivePaymentSession().catch(() => {});
  }, [refreshActivePaymentSession]);

  useEffect(() => {
    // Guest checkout is allowed, no redirect to login needed.
  }, [basePath, isAuthLoading, mode, router, user]);

  useEffect(() => {
    if (!user) {
      return;
    }

    setCustomerName((current) => current || user.displayName || "");
    setCustomerEmail((current) => current === "buyer@nexora.store" || !current ? user.email : current);
    setCustomerWhatsapp((current) => current || user.whatsappNumber || "");
  }, [user]);

  useEffect(() => {
    async function loadCheckout() {
      try {
        setError(null);
        const nextCart = await getCart(mode);
        const storedSelection = getCheckoutSelection(mode);
        const directDraft = getDirectCheckoutDraft(mode);
        const hasCartSelection = storedSelection.length > 0;
        let latestDirectProduct: Product | null = null;

        if (!hasCartSelection && directDraft) {
          const products = await getProducts(undefined, undefined, mode);
          latestDirectProduct = products.find((product) => product.id === directDraft.productId) ?? null;
        }

        setCart(nextCart);
        setDirectCheckoutDraft(hasCartSelection ? null : directDraft);
        setDirectCheckoutProduct(hasCartSelection ? null : latestDirectProduct);
        setSelectedItemIds(
          hasCartSelection ? storedSelection : nextCart.items.map((item) => item.id),
        );
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Failed to load checkout.");
      } finally {
        setIsLoading(false);
      }
    }

    void loadCheckout();
  }, [mode]);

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
    setAppliedVoucherPreview(null);
    setVoucherCodeInput("");
  }, [directCheckoutDraft?.productId, directCheckoutDraft?.quantity, selectedItemDependency]);

  useEffect(() => {
    if (isLoading || checkoutPayloadItems.length === 0) {
      setCheckoutPaymentPreview(null);
      setCheckoutPaymentPreviewError(null);
      setCheckoutPaymentPreviewLoading(false);
      return;
    }

    let isCancelled = false;
    setCheckoutPaymentPreviewLoading(true);
    setCheckoutPaymentPreviewError(null);

    const previewTimer = window.setTimeout(() => {
      void previewCheckoutPayment(
        {
          selectedItemIds: directCheckoutDraft ? undefined : selectedItemIds,
          checkoutSource: directCheckoutDraft ? "direct_buy" : "cart",
          checkoutItems: checkoutPayloadItems,
          voucherCode: appliedVoucherPreview?.voucher.code ?? null,
          customerEmail,
        },
        mode,
      )
        .then((preview) => {
          if (isCancelled) {
            return;
          }
          setCheckoutPaymentPreview(preview);
        })
        .catch((previewError) => {
          if (isCancelled) {
            return;
          }
          setCheckoutPaymentPreview(null);
          setCheckoutPaymentPreviewError(
            previewError instanceof Error ? previewError.message : "Gagal menghitung total pembayaran.",
          );
        })
        .finally(() => {
          if (!isCancelled) {
            setCheckoutPaymentPreviewLoading(false);
          }
        });
    }, 250);

    return () => {
      isCancelled = true;
      window.clearTimeout(previewTimer);
    };
  }, [
    appliedVoucherPreview?.voucher.code,
    checkoutPayloadDependency,
    checkoutPayloadItems,
    customerEmail,
    directCheckoutDraft,
    isLoading,
    mode,
    selectedItemDependency,
    selectedItemIds,
  ]);

  useEffect(() => {
    if (!paymentSession?.id || !activeOrder) {
      return;
    }

    if (isMutating) {
      return;
    }

    if (!shouldPollPaymentStatus(activeOrder, paymentSession)) {
      return;
    }

    const poller = window.setInterval(() => {
      if (document.visibilityState !== "visible") {
        return;
      }

      refreshActivePaymentSessionSoon();
    }, 10_000);

    return () => window.clearInterval(poller);
  }, [
    activeOrder,
    activeOrder?.id,
    activeOrder?.status,
    isMutating,
    paymentSession,
    paymentSession?.expiresAt,
    paymentSession?.id,
    paymentSession?.status,
    refreshActivePaymentSessionSoon,
  ]);

  useEffect(() => {
    if (
      !paymentSession?.id ||
      !activeOrder ||
      !shouldPollPaymentStatus(activeOrder, paymentSession) ||
      typeof window === "undefined" ||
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

      lastPaymentRefreshAtRef.current = Date.now();
      void refreshActivePaymentSession().catch(() => {});
    };

    eventSource.addEventListener("payment-session", handlePaymentSessionEvent);

    return () => {
      eventSource.removeEventListener("payment-session", handlePaymentSessionEvent);
      eventSource.close();
    };
  }, [
    activeOrder,
    mode,
    paymentSession,
    refreshActivePaymentSession,
  ]);

  useEffect(() => {
    if (!paymentSession?.id || !activeOrder || !shouldPollPaymentStatus(activeOrder, paymentSession)) {
      return;
    }

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") {
        refreshActivePaymentSessionSoon(3_000);
      }
    };

    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [
    activeOrder,
    activeOrder?.id,
    activeOrder?.status,
    paymentSession,
    paymentSession?.expiresAt,
    paymentSession?.id,
    paymentSession?.status,
    refreshActivePaymentSessionSoon,
  ]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data && data.type === 'KITAPAY_SNAP_SUCCESS') {
          refreshActivePaymentSessionSoon(100);
        }
      } catch (e) {}
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [refreshActivePaymentSessionSoon]);

  async function handleCreatePaymentSession() {
    if (!cart) {
      return;
    }

    if (!hasAcceptedLegalTerms) {
      setError("Anda perlu menyetujui Syarat & Ketentuan serta Kebijakan Privasi sebelum melanjutkan pembayaran.");
      return;
    }

    try {
      setIsMutating(true);
      setError(null);
      const result = await createPaymentSession(
        cart.id ?? "direct-buy",
        {
          email: customerEmail,
          name: customerName,
          whatsapp: customerWhatsapp,
        },
        directCheckoutDraft ? undefined : selectedItemIds,
        {
          checkoutSource: directCheckoutDraft ? "direct_buy" : "cart",
          checkoutItems: checkoutPayloadItems,
          voucherCode: appliedVoucherPreview?.voucher.code ?? null,
          mode,
        },
      );
      clearCheckoutSelection(mode);
      clearDirectCheckoutDraft(mode);
      setDirectCheckoutDraft(null);
      setDirectCheckoutProduct(null);
      setPaymentSession(result.paymentSession);
      setActiveOrder(result.order);
      setProofDataUrl(null);
      setProofFileName(null);
      setAppliedVoucherPreview(null);
      setVoucherCodeInput("");
      if (result.order.paymentMethod === "DEPOSIT" || result.order.status === "success") {
        await refreshProfile();
      }
      router.push(`${basePath}/checkout/payment?sessionId=${encodeURIComponent(result.paymentSession.id)}`);
    } catch (mutationError) {
      setError(
        mutationError instanceof Error ? mutationError.message : "Failed to create payment session.",
      );
    } finally {
      setIsMutating(false);
    }
  }

  async function handleApplyVoucher() {
    if (!cart || checkoutItems.length === 0) {
      return;
    }

    const normalizedVoucherCode = voucherCodeInput.trim();
    if (!normalizedVoucherCode) {
      setError("Masukkan kode voucher terlebih dahulu.");
      return;
    }

    try {
      setVoucherLoading(true);
      setError(null);
      const checkoutPayloadItems = checkoutItems.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      }));
      const result = await previewVoucher(
        {
          selectedItemIds: directCheckoutDraft ? undefined : selectedItemIds,
          checkoutSource: directCheckoutDraft ? "direct_buy" : "cart",
          checkoutItems: checkoutPayloadItems,
          voucherCode: normalizedVoucherCode,
        },
        mode,
      );
      setAppliedVoucherPreview(result);
      setVoucherCodeInput(result.voucher.code);
    } catch (voucherError) {
      setAppliedVoucherPreview(null);
      setError(voucherError instanceof Error ? voucherError.message : "Voucher tidak dapat digunakan.");
    } finally {
      setVoucherLoading(false);
    }
  }

  function handleClearVoucher() {
    setAppliedVoucherPreview(null);
    setVoucherCodeInput("");
    setError(null);
  }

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
      setActiveOrder(uploaded.order);
      if (uploaded.order.status === "needs_review" || uploaded.paymentSession.status === "expired") {
        return;
      }
      const verified = await verifyPaymentSession(uploaded.paymentSession.id, mode);
      setPaymentSession(verified.paymentSession);
      setActiveOrder((current) => {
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
      if (!isTerminalOrderStatus(verified.order.status)) {
        void getPaymentSession(uploaded.paymentSession.id, mode)
          .then((latest) => {
            if (!latest.order) {
              return;
            }

            setPaymentSession(latest.paymentSession);
            setActiveOrder((current) => {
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
          })
          .catch(() => {
            // Keep silent; background refresh will continue polling.
          });
      }
      void getCart(mode)
        .then((nextCart) => setCart(nextCart))
        .catch(() => {
          // Keep silent; cart refresh is non-critical after payment verification.
        });
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : "Failed to upload proof.");
    } finally {
      autoVerifyInFlightRef.current = null;
      setIsMutating(false);
    }
  }

  async function handleSubmitRating(productId: string, rating: number) {
    if (!activeOrder || ratingProductId) {
      return;
    }

    try {
      setRatingProductId(productId);
      setError(null);
      const result = await submitOrderProductRating(activeOrder.id, productId, rating, mode);
      setActiveOrder(result.order);
      void getCart(mode)
        .then((nextCart) => setCart(nextCart))
        .catch(() => {});
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : "Failed to submit product rating.");
    } finally {
      setRatingProductId(null);
    }
  }

  function closePaymentPopup() {
    setPaymentPopupStep(null);
    setShowSuccessNotice(false);
    setShowRejectedNotice(false);
  }

  const isSayabayarSession = paymentSession?.paymentGateway === "sayabayar";
  const isExternalGatewaySession = isExternalGatewayPayment(paymentSession);
  const paymentGatewayLabel = getPaymentGatewayLabel(paymentSession);
  const canUploadProof = Boolean(
    paymentSession &&
      activeOrder &&
      !isExternalGatewaySession &&
      !["success", "refund", "failed_verification", "rejected_proof"].includes(activeOrder.status) &&
      !(activeOrder.status === "needs_review" && paymentSession.status === "expired"),
  );
  const isExpiredUnpaid = Boolean(activeOrder?.status === "expired");
  const isExpiredLateProof = isLateProofReview(activeOrder, paymentSession);
  const isSandboxSession = Boolean(mode === "sandbox" || paymentSession?.mode === "sandbox");

  return (
    <main className="storefront-mobile-shell min-h-screen overflow-x-clip bg-[linear-gradient(180deg,#f6f9ff_0%,#ffffff_24%,#f4f8ff_100%)] text-slate-950">
      <StorefrontNav
        cartCount={cartCount}
        basePath={basePath}
        sandboxLabel={mode === "sandbox" ? "Mode pratinjau checkout" : undefined}
      />

      <section className="mobile-section-gap">
        <div className="mx-auto max-w-5xl">
          <div className="rounded-[28px] border border-red-100 bg-white p-4 shadow-[0_12px_30px_rgba(220,38,38,0.08)] sm:p-5">
            <h2 className="text-lg font-bold text-slate-950">Ringkasan Pembelian</h2>

            {error ? (
              <div className="mt-5 rounded-[20px] border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                {error}
              </div>
            ) : null}

            <label className="mt-5 block">
              <span className="mb-2 block text-sm font-semibold text-slate-700">Nama customer</span>
              <input
                type="text"
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
                className="h-11 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 outline-none transition focus:border-red-400 focus:ring-4 focus:ring-red-50"
              />
            </label>

            <label className="mt-5 block">
              <span className="mb-2 block text-sm font-semibold text-slate-700">Email penerima akun</span>
              <input
                type="email"
                value={customerEmail}
                onChange={(event) => setCustomerEmail(event.target.value)}
                className="h-11 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 outline-none transition focus:border-red-400 focus:ring-4 focus:ring-red-50"
              />
            </label>

            <label className="mt-5 block">
              <span className="mb-2 block text-sm font-semibold text-slate-700">No WhatsApp</span>
              <input
                type="text"
                value={customerWhatsapp}
                onChange={(event) => setCustomerWhatsapp(event.target.value)}
                className="h-11 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 outline-none transition focus:border-red-400 focus:ring-4 focus:ring-red-50"
              />
            </label>

            {isLoading ? (
              <CheckoutPageSkeleton />
            ) : checkoutItems.length === 0 ? (
              <div className="mt-5 rounded-[22px] border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center">
                <p className="text-lg font-bold text-slate-900">Belum ada produk yang dipilih</p>
                <Link
                  href={`${basePath}/cart` || "/cart"}
                  className="mt-5 inline-flex rounded-full bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700"
                >
                  Kembali ke Keranjang
                </Link>
              </div>
            ) : (
              <>
                {!user && (
                  <div className="mt-5 flex items-start gap-3 rounded-[22px] border border-amber-200 bg-amber-50 p-4">
                    <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
                    <p className="text-sm font-medium text-amber-900">
                      Masuk/Login untuk menyimpan riwayat pesanan otomatis. Jika checkout tanpa login, Anda harus mengingat <strong className="font-bold">Kode Pesanan</strong> untuk melacak status pesanan.
                    </p>
                  </div>
                )}
                <div className="mt-5 space-y-3">
                  {checkoutItems.map((item) => (
                    <div key={item.id} className="rounded-[22px] border border-slate-200 bg-slate-50 p-4">
                      <p className="font-bold text-slate-900">{item.product.name}</p>
                      <p className="mt-2 text-sm text-slate-500">
                        {item.quantity} x {formatCurrency(item.product.price)}
                      </p>
                      <p className="mt-2 text-sm font-bold text-slate-900">{formatCurrency(item.lineTotal)}</p>
                    </div>
                  ))}
                </div>

                {checkoutStockIssue ? (
                  <div className="mt-5 rounded-[20px] border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                    {checkoutStockIssue.product.stockCount < 1
                      ? `${checkoutStockIssue.product.name} stok habis dan tidak bisa di-checkout.`
                      : `${checkoutStockIssue.product.name} hanya tersedia ${checkoutStockIssue.product.stockCount}. Kurangi jumlahnya dulu.`}
                  </div>
                ) : null}

                <div className="mt-5 rounded-[24px] border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-slate-950">Voucher promo</p>
                      <p className="mt-1 text-xs leading-6 text-slate-500">
                        Masukkan voucher sebelum membuat QR pembayaran. Voucher aktif akan menghitung potongan otomatis.
                      </p>
                    </div>
                    {appliedVoucherPreview ? (
                      <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-bold uppercase tracking-[0.16em] text-red-700">
                        {appliedVoucherPreview.voucher.code}
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                    <input
                      type="text"
                      value={voucherCodeInput}
                      onChange={(event) => setVoucherCodeInput(event.target.value.toUpperCase())}
                      placeholder="Contoh: HEMAT10"
                      className="h-11 flex-1 rounded-2xl border border-slate-200 bg-white px-4 text-sm font-medium uppercase tracking-[0.08em] text-slate-700 outline-none transition focus:border-red-400 focus:ring-4 focus:ring-red-50"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleApplyVoucher()}
                        disabled={voucherLoading || isMutating || checkoutStockIssue != null}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-slate-950 px-4 py-2 text-sm font-bold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {voucherLoading ? "Memeriksa..." : "Pakai voucher"}
                      </button>
                      {appliedVoucherPreview ? (
                        <button
                          type="button"
                          onClick={handleClearVoucher}
                          disabled={voucherLoading || isMutating}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          Hapus
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {appliedVoucherPreview ? (
                    <div className="mt-4 rounded-[20px] border border-red-100 bg-red-50 px-4 py-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold text-slate-950">{appliedVoucherPreview.voucher.code}</p>
                          <p className="mt-1 text-xs text-red-800">
                            {appliedVoucherPreview.voucher.description || "Voucher berhasil diterapkan ke checkout ini."}
                          </p>
                        </div>
                        <p className="text-sm font-extrabold text-red-700">
                          -{formatCurrency(appliedVoucherPreview.discountAmount)}
                        </p>
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="mt-5 rounded-[24px] bg-slate-950 p-5 text-white">
                  <div className="flex items-center justify-between text-sm text-slate-300">
                    <span>Subtotal</span>
                    <span>{formatCurrency(subtotal)}</span>
                  </div>
                  {effectiveDiscountAmount > 0 ? (
                    <div className="mt-2 flex items-center justify-between text-sm text-red-300">
                      <span>Voucher {appliedVoucherPreview?.voucher.code}</span>
                      <span>-{formatCurrency(effectiveDiscountAmount)}</span>
                    </div>
                  ) : null}
                  <div className="mt-4 space-y-2 border-t border-white/10 pt-4">
                    <div className="flex items-center justify-between gap-4 text-sm text-slate-300">
                      <span>Subtotal setelah voucher</span>
                      <span className="text-right font-bold text-white">{formatCurrency(discountedSubtotal)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 text-sm text-slate-300">
                      <span>{isDepositCheckout ? "Metode pembayaran" : `Biaya layanan ${previewPaymentGatewayLabel}`}</span>
                      <span className="inline-flex items-center gap-1.5 text-right font-bold text-white">
                        {checkoutPaymentPreviewLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        {checkoutPaymentPreviewLoading
                          ? "Menghitung..."
                          : isDepositCheckout
                            ? "Saldo Deposit (Bebas Biaya)"
                            : formatCurrency(previewServiceFee)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4 border-t border-white/10 pt-3">
                      <span className="text-sm font-medium text-slate-300">
                        {isDepositCheckout ? "Total potong deposit" : "Total bayar"}
                      </span>
                      <span className="text-right text-2xl font-extrabold">{formatCurrency(previewTotal)}</span>
                    </div>
                    {isDepositCheckout ? (
                      <div className="mt-3 rounded-[18px] border border-white/10 bg-white/5 p-3.5 text-sm">
                        <div className="flex items-center justify-between gap-4">
                          <span className="inline-flex items-center gap-1.5 text-slate-300">
                            <Wallet className="h-4 w-4 text-red-400" />
                            Saldo deposit saat ini
                          </span>
                          <span className="font-extrabold text-white">{formatCurrency(currentDepositBalance)}</span>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-4">
                          <span className="text-slate-300">
                            {hasInsufficientDeposit ? "Kekurangan saldo" : "Estimasi sisa saldo"}
                          </span>
                          <span
                            className={cn(
                              "font-extrabold",
                              hasInsufficientDeposit ? "text-red-400" : "text-red-400",
                            )}
                          >
                            {hasInsufficientDeposit
                              ? `-${formatCurrency(previewTotal - currentDepositBalance)}`
                              : formatCurrency(Math.max(0, currentDepositBalance - previewTotal))}
                          </span>
                        </div>
                      </div>
                    ) : null}
                  </div>
                  {checkoutPaymentPreviewError ? (
                    <p className="mt-3 text-xs font-medium text-red-300">{checkoutPaymentPreviewError}</p>
                  ) : hasInsufficientDeposit ? (
                    <div className="mt-4 flex flex-col gap-3 rounded-[18px] border border-red-400/30 bg-red-500/15 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-xs font-semibold text-red-200">
                        Saldo deposit Anda belum mencukupi untuk transaksi ini. Silakan isi saldo terlebih dahulu.
                      </p>
                      <Link
                        href={`${basePath}/account#deposit` || "/account#deposit"}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-red-500 px-4 py-2 text-xs font-extrabold text-slate-950 transition hover:bg-red-400"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Top Up Deposit
                      </Link>
                    </div>
                  ) : (
                    <p className="mt-3 text-xs font-medium text-slate-400">
                      {isDepositCheckout
                        ? "Saldo deposit akan langsung dipotong otomatis dan akun dikirim seketika."
                        : "Total final akan diverifikasi ulang saat kode QR dibuat."}
                    </p>
                  )}
                </div>

                <div className="sticky bottom-[5.9rem] mt-5 rounded-[24px] border border-red-100 bg-white/95 p-2 backdrop-blur lg:bottom-auto">
                  <label className="flex cursor-pointer items-start gap-3 px-3 pb-3 pt-2 text-xs font-medium leading-5 text-slate-500">
                    <input
                      type="checkbox"
                      checked={hasAcceptedLegalTerms}
                      onChange={(event) => setHasAcceptedLegalTerms(event.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-red-600 focus:ring-red-500"
                    />
                    <span>
                      Saya menyetujui{" "}
                      <Link href="/terms-of-service" className="font-bold text-red-700 underline underline-offset-2">
                        Syarat & Ketentuan
                      </Link>{" "}
                      dan memahami{" "}
                      <Link href="/privacy-policy" className="font-bold text-red-700 underline underline-offset-2">
                        Kebijakan Privasi
                      </Link>
                      .
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={handleCreatePaymentSession}
                    disabled={
                      isMutating ||
                      !hasAcceptedLegalTerms ||
                      checkoutStockIssue != null ||
                      checkoutPaymentPreviewLoading ||
                      checkoutPaymentPreviewError != null ||
                      hasInsufficientDeposit ||
                      checkoutItems.length === 0
                    }
                    className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-red-600 px-5 py-3.5 text-sm font-bold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isDepositCheckout ? <Wallet className="h-4 w-4" /> : <CreditCard className="h-4 w-4" />}
                    {isMutating
                      ? "Memproses..."
                      : isDepositCheckout
                        ? "Bayar dengan Saldo Deposit"
                        : "Lanjut ke Pembayaran"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {paymentSession && activeOrder && paymentPopupStep === null ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[65] flex justify-center px-4">
          <button
            type="button"
            onClick={() => setPaymentPopupStep("instruction")}
            className="pointer-events-auto inline-flex items-center justify-center rounded-full bg-red-600 px-5 py-3 text-sm font-bold text-white shadow-[0_16px_32px_rgba(220,38,38,0.28)] transition hover:bg-red-700"
          >
            Buka lagi pembayaran
          </button>
        </div>
      ) : null}

      {showInstructionPopup && activeOrder && paymentSession ? (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/55 px-3 py-3 sm:items-center sm:px-4 sm:py-8">
          <div className="max-h-[calc(100vh-1rem)] w-full max-w-lg overflow-y-auto rounded-[28px] border border-slate-200 bg-white p-4 shadow-[0_24px_60px_rgba(15,23,42,0.18)] sm:max-h-[calc(100vh-4rem)] sm:max-w-xl sm:p-5 dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-red-700 dark:text-red-300">Instruksi Pembayaran</p>
                <h2 className="mt-2 break-all text-xl font-bold tracking-tight text-slate-950 sm:text-2xl dark:text-slate-50">
                  {activeOrder.id}
                </h2>
                <p className="mt-1 break-all text-sm text-slate-500 dark:text-slate-300">{activeOrder.customerEmail}</p>
              </div>
              <button
                type="button"
                onClick={() => void closePaymentPopup()}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                aria-label="Tutup instruksi pembayaran"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isExternalGatewaySession ? (
              <div className="mt-5 rounded-[22px] border border-red-100 bg-red-50 px-4 py-4 text-sm font-medium text-red-900">
                Pembayaran akan diproses melalui {paymentGatewayLabel}. Anda tidak perlu upload bukti pembayaran; status pesanan akan dikonfirmasi otomatis.
              </div>
            ) : (
              <PaymentProofInstructionCard />
            )}

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setPaymentPopupStep("qr")}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700"
              >
                Lanjut ke QR
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {showQrPopup && activeOrder && paymentSession ? (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/55 px-3 py-3 sm:items-center sm:px-4 sm:py-8">
          <div className={cn(
            "max-h-[calc(100vh-1rem)] w-full overflow-y-auto rounded-[28px] border border-slate-200 bg-white p-4 shadow-[0_24px_60px_rgba(15,23,42,0.18)] sm:max-h-[calc(100vh-4rem)] sm:p-5",
            isSayabayarSession ? "sayabayar-scroll max-w-2xl" : "max-w-lg sm:max-w-xl",
          )}>
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-red-700">Pembayaran</p>
                <h2 className="mt-2 break-all text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
                  {activeOrder.id}
                </h2>
                <p className="mt-1 break-all text-sm text-slate-500">{activeOrder.customerEmail}</p>
              </div>
              <button
                type="button"
                onClick={() => void closePaymentPopup()}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-600"
                aria-label="Tutup pembayaran"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div className="flex flex-wrap gap-2">
                {(() => {
                  const paymentBadge = getCheckoutStatusBadgeMeta(activeOrder, isPaymentExpired);
                  const progressBadge = getCheckoutProgressBadgeMeta(activeOrder);

                  return (
                    <>
                      <StatusBadge label={paymentBadge.label} tone={paymentBadge.tone} />
                      <StatusBadge label={progressBadge.label} tone={progressBadge.tone} />
                    </>
                  );
                })()}
              </div>

              {showActiveQrPanel ? (
                <div className="rounded-[24px] border border-red-100 bg-red-50 p-4 text-center">
                  {isSandboxSession ? (
                    <div className="mb-4 rounded-[20px] border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm font-medium text-amber-900">
                      Kode QR ini hanya ditampilkan untuk kebutuhan pratinjau. Tidak diperlukan pembayaran nyata pada mode ini.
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
                        <span>{formatCurrency(paymentSession.subtotalAmount)}</span>
                      </div>
                      {paymentSession.discountAmount > 0 ? (
                        <div className="mt-2 flex items-center justify-between gap-3 text-sm text-red-700">
                          <span>Voucher {paymentSession.voucherCode || ""}</span>
                          <span>-{formatCurrency(paymentSession.discountAmount)}</span>
                        </div>
                      ) : null}
                      <div className="mt-2 flex items-center justify-between gap-3 text-sm text-slate-600">
                        <span>Subtotal setelah voucher</span>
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
                      Scan QR dari aplikasi bank/e-wallet. Tetap biarkan halaman ini terbuka supaya konfirmasi {paymentGatewayLabel} masuk otomatis.
                    </div>
                  ) : null}
                  {isSayabayarSession && paymentSession.gatewayPaymentUrl ? (
                    <SayabayarInlinePayment paymentUrl={paymentSession.gatewayPaymentUrl} />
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
                      className={cn(
                        "inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3.5 text-sm font-bold transition",
                        paymentSession.qrImageDataUrl
                          ? "mt-3 border border-red-200 bg-white text-red-700 hover:bg-red-50"
                          : "mt-4 bg-red-600 text-white hover:bg-red-700",
                      )}
                    >
                      {paymentSession.qrImageDataUrl
                        ? `Buka halaman ${paymentGatewayLabel} jika QR tidak muncul`
                        : `Buka pembayaran ${paymentGatewayLabel}`}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  ) : null}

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

                  {proofDataUrl && !isTerminalOrderStatus(activeOrder.status) ? (
                    <div className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-slate-950 px-5 py-3.5 text-sm font-bold text-white">
                      {isMutating ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      {isMutating ? "Memeriksa pembayaran..." : getProofProcessingMessage(activeOrder)}
                    </div>
                  ) : null}

                  {activeOrder.status === "payment_verified" && !hasDeliveredAccessData(activeOrder) ? (
                    <div className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-red-600 px-5 py-3.5 text-sm font-bold text-white">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Pembayaran sudah cocok, pesanan sedang kami siapkan...
                    </div>
                  ) : null}

                  {activeOrder.status === "rejected_proof" && !isPaymentExpired ? (
                    <div className="mt-4 rounded-[20px] border border-red-200 bg-red-50 px-4 py-4 text-left text-sm font-medium text-red-700">
                      Bukti pembayaran belum dapat diverifikasi. Silakan unggah bukti yang lebih jelas.
                    </div>
                  ) : null}
                </div>
              ) : activeOrder.status === "success" ? (
                <div className="rounded-[24px] border border-red-100 bg-red-50 p-4 text-left">
                  <div className="flex items-start gap-3">
                    <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-red-700">
                      <span className="absolute inset-0 rounded-2xl bg-red-400/30 animate-ping" />
                      <CheckCircle2 className="relative h-6 w-6" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-slate-950">Pembayaran berhasil dikonfirmasi</p>
                      <p className="mt-1 text-sm text-slate-600">
                        Status berhasil diterima otomatis. Rincian pesanan dan akses akun tersedia di bawah.
                      </p>
                    </div>
                  </div>
                </div>
              ) : activeOrder.status === "refund" ? (
                <div className="rounded-[24px] border border-red-200 bg-red-50 p-4 text-left">
                  <div className="flex items-start gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-red-600">
                      <X className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-slate-950">Transaksi sudah di-refund</p>
                      <p className="mt-1 text-sm text-red-700">
                        Sesi pembayaran ini sudah ditutup dan pesanan tidak lagi diproses.
                      </p>
                    </div>
                  </div>
                </div>
              ) : activeOrder.status === "rejected_proof" ? (
                <div className="rounded-[24px] border border-red-200 bg-red-50 p-4 text-left">
                  <div className="flex items-start gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-red-600">
                      <X className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-slate-950">Verifikasi pembayaran belum berhasil</p>
                      <p className="mt-1 text-sm text-red-700">
                        Sesi pembayaran sebelumnya telah ditutup. Silakan buat pembayaran baru bila ingin melanjutkan.
                      </p>
                    </div>
                  </div>
                </div>
              ) : isExpiredLateProof ? (
                <div className="rounded-[24px] border border-amber-200 bg-amber-50 p-4 text-left">
                  <p className="text-sm font-bold text-slate-950">Bukti pembayaran menunggu peninjauan</p>
                  <p className="mt-1 text-sm text-amber-800">
                    Masa berlaku QR telah berakhir, namun bukti pembayaran Anda tetap diteruskan ke peninjauan manual.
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
              ) : isExpiredUnpaid ? (
                <div className="rounded-[24px] border border-red-200 bg-red-50 p-4 text-left">
                  <p className="text-sm font-bold text-slate-950">Waktu pembayaran habis</p>
                  <p className="mt-1 text-sm text-red-700">
                    Masa berlaku QR telah berakhir. Jika Anda membutuhkan bantuan atau telah melakukan transfer, silakan hubungi tim kami.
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
                        Jika pembayaran telah dilakukan, bukti akan diteruskan ke peninjauan manual.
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
                  <div className="mt-4 flex flex-wrap gap-3">
                    {ADMIN_CONTACT_URL ? (
                      <a
                        href={ADMIN_CONTACT_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex rounded-full bg-red-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-red-700"
                      >
                        Hubungi Tim Kami
                      </a>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="rounded-[22px] border border-red-200 bg-red-50 px-4 py-5 text-sm font-medium text-red-700">
                  Sesi pembayaran ini tidak dapat diproses secara otomatis. Silakan hubungi tim kami untuk bantuan lebih lanjut.
                </div>
              )}

                <div className="rounded-[24px] border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-slate-700">
                    <Image src={rofLogo} alt="Nexora Store" className="h-7 w-auto" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Invoice</p>
                    <p className="text-sm font-bold text-slate-700">Nexora Store</p>
                    <p className="text-lg font-bold text-slate-950">{formatCurrency(activeOrder.total)}</p>
                  </div>
                </div>

                <div className="mt-4 rounded-[18px] bg-white p-3.5">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Customer</p>
                  <p className="mt-1 text-sm font-bold text-slate-900">{activeOrder.customerName || "-"}</p>
                  <p className="mt-1 break-all text-sm text-slate-500">{activeOrder.customerEmail}</p>
                  <p className="mt-1 text-sm text-slate-500">{activeOrder.customerWhatsapp || "-"}</p>
                </div>

                <div className="mt-4 rounded-[18px] bg-white p-3.5">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Waktu pesanan</p>
                  <p className="mt-1 text-sm font-bold text-slate-900">{formatDateTime(activeOrder.createdAt)}</p>
                </div>

                <div className="mt-4 space-y-2.5">
                  {(activeOrder.items ?? []).map((item) => (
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
                  <div className="space-y-2 text-sm">
                    <div className="flex items-center justify-between gap-6 text-slate-500">
                      <span>Subtotal invoice</span>
                      <span>{formatCurrency(activeOrder.subtotal)}</span>
                    </div>
                    {activeOrder.discountAmount > 0 ? (
                      <div className="flex items-center justify-between gap-6 text-red-700">
                        <span>Voucher {activeOrder.voucherCode || ""}</span>
                        <span>-{formatCurrency(activeOrder.discountAmount)}</span>
                      </div>
                    ) : null}
                    {activeOrder.total > activeOrder.subtotal - activeOrder.discountAmount ? (
                      <div className="flex items-center justify-between gap-6 text-slate-500">
                        <span>Biaya layanan</span>
                        <span>{formatCurrency(activeOrder.total - (activeOrder.subtotal - activeOrder.discountAmount))}</span>
                      </div>
                    ) : null}
                    <div className="flex items-center justify-between gap-6 font-medium text-slate-500">
                      <span>Total invoice</span>
                      <span className="text-xl font-extrabold text-slate-950">
                        {formatCurrency(activeOrder.total)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {activeOrder.status === "success" &&
              ((activeOrder.deliveredAccounts?.length ?? 0) > 0 ||
                activeOrder.deliveredCredentials.length > 0) ? (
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
                    {(activeOrder.deliveredAccounts?.length ?? 0) > 0
                      ? activeOrder.deliveredAccounts.map((account, index) => (
                          <AccountAccessCard
                            key={`${account.productId}-${index}`}
                            productId={account.productId}
                            deliveredAccount={account}
                          />
                        ))
                      : activeOrder.deliveredCredentials.map((credential) => (
                          <AccountAccessCard
                            key={`${credential.productId}-${credential.email}`}
                            productId={credential.productId}
                            deliveredCredential={credential}
                          />
                        ))}
                  </div>
                </div>
              ) : null}

              {activeOrder.status === "success" ? (
                <OrderRatingPanel
                  order={activeOrder}
                  busyProductId={ratingProductId}
                  onRate={(productId, rating) => void handleSubmitRating(productId, rating)}
                />
              ) : null}

              {activeOrder.verificationMessage ? (
                <div className="rounded-[20px] bg-slate-50 p-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Catatan</p>
                  <p className="mt-1 font-medium text-slate-700">{formatCustomerVerificationMessage(activeOrder.verificationMessage)}</p>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-3">
                <Link
                  href={`${basePath}/cart` || "/cart"}
                  className="inline-flex items-center justify-center rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                >
                  Kembali ke Keranjang
                </Link>
              </div>
            </div>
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
              Pembayaran telah dikonfirmasi dan akses akun tersedia pada halaman ini.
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
