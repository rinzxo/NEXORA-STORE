"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Crown,
  CreditCard,
  Download,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  MessageCircleMore,
  Plus,
  ReceiptText,
  ShieldCheck,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import { SkeletonBlock } from "@/components/loading-ui";
import { StorefrontNav } from "@/components/storefront-nav";
import { useAuth } from "@/components/auth-provider";
import {
  createResellerDepositPaymentSession,
  createResellerUpgradePaymentSession,
  getPaymentSession,
  getResellerUpgradeStatus,
  uploadPaymentProof,
  verifyPaymentSession,
} from "@/lib/api";
import { getSupabaseProviderIds } from "@/lib/supabase-auth-client";
import type { HomeCmsConfig, Order, PaymentSession, StoreMode } from "@/lib/types";
import { cn, formatCurrency, formatDateTime, readFileAsDataUrl } from "@/lib/utils";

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

const DEPOSIT_PRESET_AMOUNTS = [10_000, 25_000, 50_000, 100_000, 250_000, 500_000] as const;
const MIN_DEPOSIT_TOPUP_AMOUNT = 10_000;

function isExternalGatewayPayment(session: PaymentSession | null) {
  return Boolean(
    session?.paymentGateway &&
      session.paymentGateway !== "manual_qris" &&
      session.paymentGateway !== "deposit",
  );
}

function getPaymentGatewayLabel(session: PaymentSession | null) {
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

function SayabayarInlinePayment({ paymentUrl }: { paymentUrl: string }) {
  return (
    <div className="sayabayar-scroll mx-auto mt-4 w-full max-w-[560px] overflow-hidden rounded-2xl border border-white/10 bg-[#05070a]">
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

export function AccountSettingsPage({
  mode = "production",
  basePath = "",
  sandboxLabel,
}: {
  mode?: StoreMode;
  basePath?: string;
  sandboxLabel?: string;
}) {
  const { user, firebaseUser, isLoading, updateAccountProfile, sendResetPassword, refreshProfile, logout } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [resellerUpgradeConfig, setResellerUpgradeConfig] = useState<HomeCmsConfig["resellerUpgrade"] | null>(null);
  const [isLoadingUpgradeConfig, setIsLoadingUpgradeConfig] = useState(true);
  const [upgradeOrder, setUpgradeOrder] = useState<Order | null>(null);
  const [paymentSession, setPaymentSession] = useState<PaymentSession | null>(null);
  const [proofFileName, setProofFileName] = useState<string | null>(null);
  const [proofDataUrl, setProofDataUrl] = useState<string | null>(null);
  const [isUpgradeMutating, setIsUpgradeMutating] = useState(false);
  const [hasAcceptedUpgradeTerms, setHasAcceptedUpgradeTerms] = useState(false);
  const [depositAmountInput, setDepositAmountInput] = useState("50000");
  const [isDepositMutating, setIsDepositMutating] = useState(false);
  const [now, setNow] = useState(Date.now());
  const autoVerifyInFlightRef = useRef<string | null>(null);

  useEffect(() => {
    setDisplayName(user?.displayName ?? "");
    setWhatsappNumber(user?.whatsappNumber ?? "");
  }, [user?.displayName, user?.uid, user?.whatsappNumber]);

  useEffect(() => {
    if (!user?.uid) {
      setResellerUpgradeConfig(null);
      setIsLoadingUpgradeConfig(false);
      return;
    }

    void (async () => {
      try {
        setIsLoadingUpgradeConfig(true);
        const result = await getResellerUpgradeStatus(mode);
        setResellerUpgradeConfig(result.config);
      } catch {
        setResellerUpgradeConfig(null);
      } finally {
        setIsLoadingUpgradeConfig(false);
      }
    })();
  }, [mode, user?.uid]);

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
    if (!paymentSession?.id || !upgradeOrder || isUpgradeMutating) {
      return;
    }

    if (!shouldPollPaymentStatus(upgradeOrder, paymentSession)) {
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
          setUpgradeOrder(result.order);

          if (result.order.status === "success") {
            await refreshProfile();
            setFeedback({
              tone: "success",
              text:
                result.order.verificationMessage ??
                "Pembayaran berhasil. Akses reseller telah aktif di akun Anda.",
            });
          }
        } catch {
          // Keep silent during polling.
        }
      })();
    }, 10_000);

    return () => window.clearInterval(poller);
  }, [isUpgradeMutating, mode, paymentSession, refreshProfile, upgradeOrder]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      try {
        const data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (data && data.type === "KITAPAY_SNAP_SUCCESS" && paymentSession?.id) {
          void getPaymentSession(paymentSession.id, mode)
            .then(async (result) => {
              if (result.order) {
                setPaymentSession(result.paymentSession);
                setUpgradeOrder(result.order);
                if (result.order.status === "success") {
                  await refreshProfile();
                  setFeedback({
                    tone: "success",
                    text:
                      result.order.verificationMessage ??
                      "Pembayaran berhasil. Akses reseller telah aktif di akun Anda.",
                  });
                }
              }
            })
            .catch(() => {});
        }
      } catch {
        // Ignore non-JSON postMessage events.
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [paymentSession?.id, mode, refreshProfile]);

  useEffect(() => {
    if (!paymentSession || !upgradeOrder) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        void closeUpgradePayment();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentSession, upgradeOrder]);

  const avatarLabel = useMemo(() => {
    const source = user?.displayName?.trim() || user?.email?.trim() || "NX";
    return source
      .split(" ")
      .slice(0, 2)
      .map((word) => word.charAt(0))
      .join("")
      .toUpperCase()
      .substring(0, 2);
  }, [user?.displayName, user?.email]);

  const passwordLabel = useMemo(() => {
    const providers = getSupabaseProviderIds(firebaseUser);
    return providers.includes("email") ? "Terlindungi dengan kata sandi" : "Terhubung via akun sosial (Google)";
  }, [firebaseUser]);

  const isResellerActive = useMemo(() => {
    if (!user || user.role !== "reseller") {
      return false;
    }

    if (!user.resellerExpiresAt) {
      return true;
    }

    return new Date(user.resellerExpiresAt).getTime() > now;
  }, [now, user]);

  const isAdminRole = user?.role === "owner" || user?.role === "developer" || user?.role === "stocker";

  const roleBadge = useMemo(() => {
    if (isResellerActive) {
      return { label: "Reseller Aktif", className: "border-red-500/40 bg-red-600/20 text-red-300" };
    }
    if (user?.role === "owner") {
      return { label: "Owner", className: "border-amber-400/40 bg-amber-500/20 text-amber-200" };
    }
    if (user?.role === "developer") {
      return { label: "Developer", className: "border-cyan-400/40 bg-cyan-500/20 text-cyan-200" };
    }
    if (user?.role === "stocker") {
      return { label: "Stocker", className: "border-zinc-500/40 bg-zinc-700/40 text-zinc-200" };
    }
    return { label: "Customer", className: "border-white/15 bg-white/10 text-zinc-200" };
  }, [isResellerActive, user?.role]);

  const canShowUpgradeCard = Boolean(
    user &&
      user.role !== "owner" &&
      user.role !== "developer" &&
      !isResellerActive &&
      resellerUpgradeConfig?.enabled &&
      Number(resellerUpgradeConfig.price ?? 0) > 0 &&
      Number(resellerUpgradeConfig.durationDays ?? 0) > 0,
  );
  const shouldShowUpgradeSection = Boolean(user && user.role !== "owner" && user.role !== "developer");

  const isPaymentExpired = Boolean(
    paymentSession &&
      (paymentSession.status === "expired" || new Date(paymentSession.expiresAt).getTime() < now),
  );
  const remainingPaymentMs = paymentSession
    ? Math.max(new Date(paymentSession.expiresAt).getTime() - now, 0)
    : 0;
  const displayedServiceFee = getDisplayedServiceFee(paymentSession);
  const isSayabayarSession = paymentSession?.paymentGateway === "sayabayar";
  const isExternalGatewaySession = isExternalGatewayPayment(paymentSession);
  const paymentGatewayLabel = getPaymentGatewayLabel(paymentSession);

  async function handleSave() {
    try {
      setIsSaving(true);
      setFeedback(null);
      await updateAccountProfile({
        displayName,
        whatsappNumber,
      });
      setFeedback({ tone: "success", text: "Profil akun berhasil diperbarui." });
    } catch (error) {
      setFeedback({
        tone: "error",
        text: error instanceof Error ? error.message : "Gagal menyimpan detail akun.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleResetPassword() {
    try {
      setFeedback(null);
      await sendResetPassword();
      setFeedback({
        tone: "success",
        text: "Tautan pengaturan ulang kata sandi telah dikirim ke email Anda.",
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        text: error instanceof Error ? error.message : "Gagal mengirim reset password.",
      });
    }
  }

  async function handleCreateResellerUpgradePayment() {
    if (!hasAcceptedUpgradeTerms) {
      setFeedback({
        tone: "error",
        text: "Anda perlu menyetujui Syarat & Ketentuan serta Kebijakan Privasi sebelum upgrade reseller.",
      });
      return;
    }

    try {
      setIsUpgradeMutating(true);
      setFeedback(null);
      const result = await createResellerUpgradePaymentSession(mode);
      setUpgradeOrder(result.order);
      setPaymentSession(result.paymentSession);
      setProofFileName(null);
      setProofDataUrl(null);
    } catch (error) {
      setFeedback({
        tone: "error",
        text: error instanceof Error ? error.message : "Gagal menyiapkan pembayaran upgrade reseller.",
      });
    } finally {
      setIsUpgradeMutating(false);
    }
  }

  async function handleCreateResellerDepositPayment() {
    const numericAmount = Math.round(Number(depositAmountInput.replace(/[^\d]/g, "")) || 0);
    if (numericAmount < MIN_DEPOSIT_TOPUP_AMOUNT) {
      setFeedback({
        tone: "error",
        text: `Nominal top up minimal ${formatCurrency(MIN_DEPOSIT_TOPUP_AMOUNT)}.`,
      });
      return;
    }

    try {
      setIsDepositMutating(true);
      setFeedback(null);
      const result = await createResellerDepositPaymentSession(numericAmount, mode);
      setUpgradeOrder(result.order);
      setPaymentSession(result.paymentSession);
      setProofFileName(null);
      setProofDataUrl(null);
    } catch (error) {
      setFeedback({
        tone: "error",
        text: error instanceof Error ? error.message : "Gagal menyiapkan pembayaran top up deposit.",
      });
    } finally {
      setIsDepositMutating(false);
    }
  }

  async function handleProofUpload(file: File | null) {
    if (!file || !paymentSession || isUpgradeMutating) {
      return;
    }

    if (autoVerifyInFlightRef.current === paymentSession.id) {
      return;
    }

    try {
      autoVerifyInFlightRef.current = paymentSession.id;
      setIsUpgradeMutating(true);
      setFeedback(null);
      const dataUrl = await readFileAsDataUrl(file);
      const uploaded = await uploadPaymentProof(paymentSession.id, dataUrl, file.name, mode);
      setProofDataUrl(dataUrl);
      setProofFileName(file.name);
      setPaymentSession(uploaded.paymentSession);
      setUpgradeOrder(uploaded.order);
      if (uploaded.order.status === "needs_review" || uploaded.paymentSession.status === "expired") {
        return;
      }

      const verified = await verifyPaymentSession(uploaded.paymentSession.id, mode);
      setPaymentSession(verified.paymentSession);
      setUpgradeOrder(verified.order);
      if (!isTerminalOrderStatus(verified.order.status)) {
        void getPaymentSession(uploaded.paymentSession.id, mode)
          .then(async (latest) => {
            if (!latest.order) {
              return;
            }

            setPaymentSession(latest.paymentSession);
            setUpgradeOrder(latest.order);
            if (latest.order.status === "success") {
              await refreshProfile();
              setFeedback({
                tone: "success",
                text:
                  latest.order.verificationMessage ??
                  "Pembayaran berhasil. Akses reseller telah aktif di akun Anda.",
              });
            }
          })
          .catch(() => {});
      }
      if (verified.order.status === "success") {
        await refreshProfile();
        setFeedback({
          tone: "success",
          text:
            verified.order.verificationMessage ??
            "Pembayaran berhasil. Akses reseller telah aktif di akun Anda.",
        });
      }
    } catch (error) {
      setFeedback({
        tone: "error",
        text: error instanceof Error ? error.message : "Gagal mengunggah bukti pembayaran.",
      });
    } finally {
      autoVerifyInFlightRef.current = null;
      setIsUpgradeMutating(false);
    }
  }

  async function closeUpgradePayment() {
    setUpgradeOrder(null);
    setPaymentSession(null);
    setProofFileName(null);
    setProofDataUrl(null);
    await refreshProfile();
  }

  if (!isLoading && !user) {
    return (
      <main className="storefront-mobile-shell min-h-screen bg-[#09090b] pb-24 text-zinc-100">
        <StorefrontNav basePath={basePath} sandboxLabel={sandboxLabel} />
        <div className="mx-auto max-w-md px-4 py-16 text-center">
          <div className="rounded-3xl border border-white/10 bg-[#121216] p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-600/15 text-red-400">
              <UserRound aria-hidden="true" className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-lg font-extrabold text-white">Masuk untuk mengelola akun</h1>
            <p className="mt-1.5 text-xs text-zinc-400">
              Lihat informasi profil, keamanan akun, dan status reseller Anda di sini.
            </p>
            <Link
              href={`${basePath}/login` || "/login"}
              className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-full bg-red-600 px-6 text-sm font-bold text-white transition hover:bg-red-500"
            >
              Masuk ke Akun
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="storefront-mobile-shell min-h-screen overflow-x-clip bg-[#09090b] pb-28 text-zinc-100 lg:pb-14">
      <StorefrontNav basePath={basePath} sandboxLabel={sandboxLabel} />

      <section className="mx-auto max-w-6xl px-4 pt-4 sm:px-6 lg:px-8 lg:pt-6">
        <div className="grid gap-5 lg:grid-cols-[310px_1fr] lg:items-start lg:gap-6">
          {/* ==================== LEFT SIDEBAR: IDENTITY & QUICK ACTIONS ==================== */}
          <aside className="space-y-4 lg:sticky lg:top-24">
            <div className="overflow-hidden rounded-3xl border border-white/10 bg-[#121216]">
              {/* Top Brand Banner Strip */}
              <div className="h-16 bg-[radial-gradient(ellipse_at_top_left,rgba(220,38,38,0.34),#160b0d_65%,#121216_100%)]" />

              <div className="-mt-8 px-5 pb-5">
                <div className="flex items-end justify-between gap-3">
                  <div
                    className={cn(
                      "flex h-16 w-16 items-center justify-center rounded-2xl border-4 border-[#121216] text-lg font-black text-white shadow-lg",
                      user?.role === "owner"
                        ? "bg-amber-500 text-black"
                        : user?.role === "developer"
                          ? "bg-cyan-600 text-white"
                          : "bg-red-600 text-white",
                    )}
                  >
                    {avatarLabel}
                  </div>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-wider",
                      roleBadge.className,
                    )}
                  >
                    <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
                    {roleBadge.label}
                  </span>
                </div>

                <h1 className="mt-3.5 truncate text-lg font-extrabold text-white">
                  {user?.displayName?.trim() || "Pengguna Nexora"}
                </h1>
                <p className="mt-0.5 truncate text-xs text-zinc-400">{user?.email ?? "-"}</p>

                <p className="mt-3 rounded-xl border border-white/10 bg-[#0d0d11] px-3 py-2.5 text-xs leading-relaxed text-zinc-400">
                  {isResellerActive
                    ? `Akses reseller aktif hingga ${formatDateTime(user?.resellerExpiresAt ?? new Date().toISOString())}.`
                    : isAdminRole
                      ? "Akun admin memiliki akses langsung ke panel manajemen Nexora."
                      : "Akun customer standar. Lengkapi WhatsApp agar checkout lebih cepat."}
                </p>

                {isResellerActive ? (
                  <div className="mt-3 rounded-xl border border-red-500/25 bg-red-600/10 px-3.5 py-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-red-300">
                      Saldo Deposit Aktif
                    </p>
                    <p className="mt-1 text-xl font-black text-white">
                      {formatCurrency(user?.depositBalance ?? 0)}
                    </p>
                  </div>
                ) : null}

                {/* Quick Actions */}
                <div className="mt-4 space-y-2 border-t border-white/10 pt-4">
                  <Link
                    href={`${basePath}/tracking` || "/tracking"}
                    className="flex min-h-[42px] items-center justify-between rounded-xl border border-white/10 bg-[#17171d] px-3.5 text-xs font-bold text-zinc-200 transition hover:border-red-500/40 hover:text-white"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ReceiptText aria-hidden="true" className="h-4 w-4 text-red-400" />
                      Pesanan Saya
                    </span>
                    <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 text-zinc-500" />
                  </Link>

                  {isAdminRole && !sandboxLabel ? (
                    <Link
                      href="/admin"
                      className="flex min-h-[42px] items-center justify-between rounded-xl border border-white/10 bg-[#17171d] px-3.5 text-xs font-bold text-zinc-200 transition hover:border-red-500/40 hover:text-white"
                    >
                      <span className="inline-flex items-center gap-2">
                        <ShieldCheck aria-hidden="true" className="h-4 w-4 text-red-400" />
                        Buka Panel Admin
                      </span>
                      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 text-zinc-500" />
                    </Link>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-red-500/25 bg-red-600/10 px-3.5 text-xs font-bold text-red-300 transition hover:bg-red-600/20 hover:text-white"
                  >
                    <LogOut aria-hidden="true" className="h-4 w-4" />
                    Keluar dari Akun
                  </button>
                </div>
              </div>
            </div>
          </aside>

          {/* ==================== RIGHT COLUMN: SETTINGS & MEMBERSHIP ==================== */}
          <div className="space-y-5">
            {feedback && !paymentSession ? (
              <div
                role="alert"
                className={cn(
                  "flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-xs font-semibold sm:text-sm",
                  feedback.tone === "success"
                    ? "border-green-500/35 bg-green-600/15 text-green-300"
                    : "border-red-500/35 bg-red-600/15 text-red-200",
                )}
              >
                {feedback.tone === "success" ? (
                  <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-green-400" />
                ) : null}
                <span>{feedback.text}</span>
              </div>
            ) : null}

            {/* Card 1: Profile & Contact */}
            <div className="rounded-3xl border border-white/10 bg-[#121216] p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-red-400">
                    Pengaturan Akun
                  </p>
                  <h2 className="mt-1 text-xl font-extrabold tracking-tight text-white">
                    Informasi Profil &amp; Kontak
                  </h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    Dipakai otomatis untuk melengkapi detail pelanggan saat checkout dan invoice.
                  </p>
                </div>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-400">
                    <UserRound aria-hidden="true" className="h-3.5 w-3.5" />
                    Nama Lengkap
                  </span>
                  <input
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    placeholder="Nama tampilan Anda"
                    className="h-11 w-full rounded-xl border border-white/10 bg-[#0c0c10] px-3.5 text-sm font-medium text-white placeholder:text-zinc-500 focus:border-red-500/60"
                  />
                </label>

                <label className="block">
                  <span className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-400">
                    <MessageCircleMore aria-hidden="true" className="h-3.5 w-3.5" />
                    No WhatsApp
                  </span>
                  <input
                    value={whatsappNumber}
                    onChange={(event) => setWhatsappNumber(event.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="h-11 w-full rounded-xl border border-white/10 bg-[#0c0c10] px-3.5 text-sm font-medium text-white placeholder:text-zinc-500 focus:border-red-500/60"
                  />
                </label>
              </div>

              <div className="mt-4 rounded-2xl border border-white/10 bg-[#0d0d11] px-4 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                      <Mail aria-hidden="true" className="h-3.5 w-3.5" />
                      Email Terdaftar
                    </p>
                    <p className="mt-1 break-all text-sm font-semibold text-white">
                      {user?.email ?? "-"}
                    </p>
                  </div>
                  <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Utama
                  </span>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-white/10 pt-4">
                <Link
                  href={`${basePath}/` || "/"}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/10 bg-[#17171d] px-4 text-xs font-bold text-zinc-200 transition hover:border-white/25 hover:text-white"
                >
                  Kembali ke Beranda
                </Link>
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  disabled={isSaving}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-red-600 px-5 text-xs font-extrabold text-white shadow-[0_8px_22px_rgba(220,38,38,0.32)] transition hover:bg-red-500 disabled:opacity-60"
                >
                  {isSaving ? "Menyimpan..." : "Simpan Perubahan"}
                </button>
              </div>
            </div>

            {/* Card 2: Security & Password */}
            <div className="rounded-3xl border border-white/10 bg-[#121216] p-5 sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#19191f] text-red-400">
                    <KeyRound aria-hidden="true" className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold text-white">Keamanan &amp; Kata Sandi</h2>
                    <p className="mt-0.5 text-xs text-zinc-400">{passwordLabel}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleResetPassword()}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl border border-red-500/35 bg-red-600/15 px-4 text-xs font-bold text-red-300 transition hover:bg-red-600/25 hover:text-white"
                >
                  Atur Ulang Kata Sandi
                </button>
              </div>
            </div>

            {/* Card 3: Reseller Deposit Wallet */}
            {isResellerActive ? (
              <div
                id="deposit"
                className="scroll-mt-24 rounded-3xl border border-red-500/25 bg-[#121216] p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
                      <Wallet aria-hidden="true" className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-red-400">
                        Dompet Reseller
                      </p>
                      <h2 className="mt-0.5 text-lg font-extrabold text-white">Top Up Saldo Deposit</h2>
                      <p className="mt-1 text-xs text-zinc-400">
                        Pembelian produk oleh reseller dipotong otomatis dari saldo deposit tanpa biaya layanan tambahan.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                    Pilih Nominal Cepat
                  </p>
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {DEPOSIT_PRESET_AMOUNTS.map((preset) => {
                      const numericCurrent = Math.round(Number(depositAmountInput.replace(/[^\d]/g, "")) || 0);
                      const isSelected = numericCurrent === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setDepositAmountInput(String(preset))}
                          className={cn(
                            "min-h-[44px] rounded-xl border px-3 py-2.5 text-xs font-bold transition sm:text-sm",
                            isSelected
                              ? "border-red-500 bg-red-600 text-white"
                              : "border-white/10 bg-[#17171d] text-zinc-200 hover:border-red-500/40 hover:text-white",
                          )}
                        >
                          {formatCurrency(preset)}
                        </button>
                      );
                    })}
                  </div>

                  <label className="mt-4 block">
                    <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-zinc-400">
                      Nominal Lain (Min. {formatCurrency(MIN_DEPOSIT_TOPUP_AMOUNT)})
                    </span>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-zinc-400">
                        Rp
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={
                          depositAmountInput
                            ? Number(depositAmountInput.replace(/[^\d]/g, "") || "0").toLocaleString("id-ID")
                            : ""
                        }
                        onChange={(event) => {
                          const digits = event.target.value.replace(/[^\d]/g, "");
                          setDepositAmountInput(digits);
                        }}
                        placeholder="50.000"
                        className="h-11 w-full rounded-xl border border-white/10 bg-[#0c0c10] pl-11 pr-4 text-sm font-bold text-white placeholder:text-zinc-500 focus:border-red-500/60"
                      />
                    </div>
                  </label>

                  <p className="mt-2.5 text-xs leading-relaxed text-zinc-400">
                    Saldo masuk utuh sesuai nominal top up dan bebas biaya layanan saat dipakai berbelanja.
                  </p>

                  <button
                    type="button"
                    onClick={() => void handleCreateResellerDepositPayment()}
                    disabled={
                      isDepositMutating ||
                      Math.round(Number(depositAmountInput.replace(/[^\d]/g, "")) || 0) < MIN_DEPOSIT_TOPUP_AMOUNT
                    }
                    className="mt-4 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-red-600 px-5 text-sm font-extrabold text-white transition hover:bg-red-500 disabled:bg-zinc-800 disabled:text-zinc-500"
                  >
                    {isDepositMutating ? (
                      <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus aria-hidden="true" className="h-4 w-4" />
                    )}
                    {isDepositMutating ? "Menyiapkan QR Top Up..." : "Top Up Saldo Deposit"}
                  </button>
                </div>
              </div>
            ) : null}

            {/* Card 4: Reseller Upgrade (for Customer) */}
            {shouldShowUpgradeSection && isLoadingUpgradeConfig ? (
              <div className="rounded-3xl border border-white/10 bg-[#121216] p-5 sm:p-6">
                <SkeletonBlock className="h-5 w-40 bg-white/5" />
                <SkeletonBlock className="mt-3 h-4 w-full bg-white/5" />
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <SkeletonBlock className="h-20 w-full rounded-xl bg-white/5" />
                  <SkeletonBlock className="h-20 w-full rounded-xl bg-white/5" />
                </div>
              </div>
            ) : shouldShowUpgradeSection && canShowUpgradeCard ? (
              <div className="rounded-3xl border border-red-500/25 bg-[linear-gradient(145deg,#190d10_0%,#121216_55%)] p-5 sm:p-6">
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
                    <Crown aria-hidden="true" className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-red-400">
                      Upgrade Reseller
                    </p>
                    <h2 className="mt-0.5 text-lg font-extrabold text-white">
                      {resellerUpgradeConfig?.title || "Upgrade ke Reseller"}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                      {resellerUpgradeConfig?.copy}
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-white/10 bg-[#0d0d11] px-4 py-3.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                      Harga upgrade
                    </p>
                    <p className="mt-1 text-2xl font-black text-white">
                      {formatCurrency(Number(resellerUpgradeConfig?.price ?? 0))}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#0d0d11] px-4 py-3.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                      Masa aktif
                    </p>
                    <p className="mt-1 text-2xl font-black text-white">
                      {resellerUpgradeConfig?.durationDays ?? 0} hari
                    </p>
                  </div>
                </div>

                <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border border-white/10 bg-[#0d0d11] px-4 py-3 text-xs leading-5 text-zinc-300">
                  <input
                    type="checkbox"
                    checked={hasAcceptedUpgradeTerms}
                    onChange={(event) => setHasAcceptedUpgradeTerms(event.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded accent-red-600"
                  />
                  <span>
                    Saya menyetujui{" "}
                    <Link href="/terms-of-service" className="font-bold text-red-400 underline underline-offset-2">
                      Syarat &amp; Ketentuan
                    </Link>{" "}
                    dan memahami{" "}
                    <Link href="/privacy-policy" className="font-bold text-red-400 underline underline-offset-2">
                      Kebijakan Privasi
                    </Link>
                    .
                  </span>
                </label>

                <button
                  type="button"
                  onClick={() => void handleCreateResellerUpgradePayment()}
                  disabled={isUpgradeMutating || !hasAcceptedUpgradeTerms}
                  className="mt-5 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-red-600 px-5 text-sm font-extrabold text-white transition hover:bg-red-500 disabled:bg-zinc-800 disabled:text-zinc-500"
                >
                  <CreditCard aria-hidden="true" className="h-4 w-4" />
                  {isUpgradeMutating ? "Menyiapkan pembayaran..." : "Upgrade ke Reseller"}
                </button>
              </div>
            ) : shouldShowUpgradeSection && !isResellerActive ? (
              <div className="rounded-3xl border border-white/10 bg-[#121216] p-5 sm:p-6">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#19191f] text-zinc-400">
                    <Crown aria-hidden="true" className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-zinc-400">
                      Upgrade Reseller
                    </p>
                    <h2 className="mt-0.5 text-base font-extrabold text-white">
                      Paket reseller belum tersedia
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                      Penawaran upgrade reseller belum diaktifkan oleh owner. Setelah aktif dari CMS, paket akan muncul otomatis di sini.
                    </p>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* ==================== PAYMENT MODAL (UPGRADE / TOP UP) ==================== */}
      {paymentSession && upgradeOrder ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sesi pembayaran akun"
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/80 px-3 py-3 sm:items-center sm:px-4 sm:py-8"
        >
          <div
            className={cn(
              "max-h-[calc(100vh-1.5rem)] w-full overflow-y-auto rounded-3xl border border-white/15 bg-[#131317] p-5 shadow-[0_24px_60px_rgba(0,0,0,0.75)] sm:max-h-[calc(100vh-4rem)]",
              isSayabayarSession ? "sayabayar-scroll max-w-2xl" : "max-w-lg",
            )}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">
                  {upgradeOrder.orderType === "reseller_deposit" ? "Top Up Saldo Deposit" : "Upgrade Reseller"}
                </p>
                <h2 className="mt-1 break-all text-lg font-extrabold tracking-tight text-white sm:text-xl">
                  {upgradeOrder.id}
                </h2>
                <p className="mt-0.5 break-all text-xs text-zinc-400">{upgradeOrder.customerEmail}</p>
              </div>
              <button
                type="button"
                onClick={() => void closeUpgradePayment()}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#1c1c22] text-zinc-300 hover:text-white"
                aria-label="Tutup pembayaran"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {upgradeOrder.status === "success" ? (
                <div className="rounded-2xl border border-green-500/35 bg-green-600/15 p-4">
                  <p className="text-sm font-bold text-white">
                    {upgradeOrder.orderType === "reseller_deposit"
                      ? "Top up saldo deposit berhasil"
                      : "Akses reseller berhasil diaktifkan"}
                  </p>
                  <p className="mt-1 text-xs text-green-200">
                    {upgradeOrder.verificationMessage ??
                      (upgradeOrder.orderType === "reseller_deposit"
                        ? "Pembayaran berhasil. Saldo deposit reseller Anda telah diperbarui."
                        : "Pembayaran berhasil. Akses reseller sudah aktif di akun Anda.")}
                  </p>
                  {upgradeOrder.orderType === "reseller_deposit" ? (
                    <p className="mt-3 text-xs font-bold uppercase tracking-wider text-green-300">
                      Saldo Deposit Saat Ini: {formatCurrency(user?.depositBalance ?? 0)}
                    </p>
                  ) : user?.resellerExpiresAt ? (
                    <p className="mt-3 text-xs font-bold uppercase tracking-wider text-green-300">
                      Berlaku sampai {formatDateTime(user.resellerExpiresAt)}
                    </p>
                  ) : null}
                </div>
              ) : upgradeOrder.status === "refund" ? (
                <div className="rounded-2xl border border-red-500/35 bg-red-600/15 p-4">
                  <p className="text-sm font-bold text-white">Pembayaran di-refund</p>
                  <p className="mt-1 text-xs text-red-200">
                    Sesi pembayaran ini sudah ditutup dan transaksi tidak diproses.
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl border border-white/10 bg-[#0d0d11] p-4 text-center">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-red-600/15 text-red-400">
                    <CreditCard aria-hidden="true" className="h-5 w-5" />
                  </div>
                  <p className="mt-3 text-xs font-bold uppercase tracking-[0.14em] text-red-400">
                    Selesaikan pembayaran
                  </p>
                  <p className="mt-1.5 text-3xl font-black tracking-tight text-white">
                    {formatCurrency(paymentSession.amount)}
                  </p>
                  <p className="mt-1.5 text-xs font-bold text-amber-300">
                    Sisa waktu {formatCountdown(remainingPaymentMs)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    Berlaku sampai {formatDateTime(paymentSession.expiresAt)}
                  </p>

                  <div className="mt-4 space-y-2 rounded-xl border border-white/10 bg-[#141418] p-3.5 text-left text-xs">
                    <div className="flex items-center justify-between gap-3 text-zinc-400">
                      <span>{upgradeOrder.orderType === "reseller_deposit" ? "Saldo masuk" : "Harga upgrade"}</span>
                      <span className="font-semibold text-zinc-200">{formatCurrency(paymentSession.baseAmount)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-zinc-400">
                      <span>Biaya layanan</span>
                      <span className="font-semibold text-zinc-200">{formatCurrency(displayedServiceFee)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-2.5 text-sm font-extrabold text-white">
                      <span>Total bayar</span>
                      <span>{formatCurrency(paymentSession.amount)}</span>
                    </div>
                  </div>

                  {isExternalGatewaySession ? (
                    <div className="mt-3 rounded-xl border border-sky-500/30 bg-sky-600/15 px-3.5 py-2.5 text-left text-xs font-medium text-sky-200">
                      Pembayaran diproses melalui {paymentGatewayLabel} dan dikonfirmasi otomatis setelah berhasil.
                    </div>
                  ) : null}

                  {isSayabayarSession && paymentSession.gatewayPaymentUrl ? (
                    <SayabayarInlinePayment paymentUrl={paymentSession.gatewayPaymentUrl} />
                  ) : null}

                  {paymentSession.gatewayPaymentUrl && !isSayabayarSession ? (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.preventDefault();
                        if (paymentSession.paymentGateway === "kitapay") {
                          window.open(paymentSession.gatewayPaymentUrl!, "KitaPaySnap", "width=400,height=650");
                        } else {
                          window.open(paymentSession.gatewayPaymentUrl!, "_blank");
                        }
                      }}
                      className="mt-4 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-red-600 px-5 text-sm font-bold text-white transition hover:bg-red-500"
                    >
                      Buka pembayaran {paymentGatewayLabel}
                      <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </button>
                  ) : null}

                  {!isSayabayarSession && paymentSession.qrImageDataUrl ? (
                    <div className="mx-auto mt-4 w-full max-w-[220px]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={paymentSession.qrImageDataUrl}
                        alt="Dynamic QRIS"
                        width={220}
                        height={220}
                        className="w-full rounded-2xl bg-white p-3"
                      />
                      <button
                        type="button"
                        onClick={(event) => {
                          event.preventDefault();
                          const link = document.createElement("a");
                          link.href = paymentSession.qrImageDataUrl!;
                          link.download = `QRIS-${paymentSession.orderId || "nexora"}.png`;
                          document.body.appendChild(link);
                          link.click();
                          document.body.removeChild(link);
                        }}
                        className="mt-3 flex min-h-[40px] w-full items-center justify-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 text-xs font-bold text-white transition hover:bg-white/15"
                      >
                        <Download aria-hidden="true" className="h-4 w-4" />
                        Unduh QR
                      </button>
                    </div>
                  ) : null}

                  {!isPaymentExpired && !isExternalGatewaySession ? (
                    <label className="mt-4 block cursor-pointer rounded-2xl border border-dashed border-white/20 bg-[#141418] p-4 text-center transition hover:border-red-500/40">
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(event) => void handleProofUpload(event.target.files?.[0] ?? null)}
                      />
                      <p className="text-sm font-bold text-white">
                        {proofFileName ?? "Unggah bukti pembayaran"}
                      </p>
                      <p className="mt-1 text-xs text-zinc-400">
                        Setelah diunggah, pembayaran upgrade reseller akan diperiksa otomatis.
                      </p>
                    </label>
                  ) : isPaymentExpired ? (
                    <div className="mt-4 rounded-xl border border-amber-500/35 bg-amber-600/15 px-4 py-3 text-left text-xs font-medium text-amber-200">
                      Waktu pembayaran sudah habis. Silakan buat sesi pembayaran baru dari kartu upgrade reseller.
                    </div>
                  ) : null}

                  {proofDataUrl ? (
                    <div className="mt-4 rounded-2xl border border-white/10 bg-[#141418] p-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={proofDataUrl}
                        alt="Payment proof"
                        className="mx-auto h-auto max-h-64 w-full rounded-xl object-contain"
                      />
                    </div>
                  ) : null}

                  {proofDataUrl && !isTerminalOrderStatus(upgradeOrder.status) ? (
                    <div className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-white/10 px-5 py-3 text-xs font-bold text-white">
                      {isUpgradeMutating ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : null}
                      {isUpgradeMutating
                        ? "Memeriksa pembayaran..."
                        : getProofProcessingMessage(upgradeOrder)}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
