"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { SkeletonBlock } from "@/components/loading-ui";
import { Eye, EyeOff } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import nexoraLogoTypo from "@/assets/logo/Nexora Logo + Typograph.png";
import { PRODUCT_LOGO_PRESETS } from "@/lib/product-logos";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/auth-provider";

const OAUTH_RETURN_TO_STORAGE_KEY = "nexora.oauth.returnTo";
const GOOGLE_LOGO_URL = "https://svgl.app/library/google.svg";

function normalizeReturnTo(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return null;
  }

  return value;
}

function normalizeAuthError(error: unknown) {
  const message = error instanceof Error ? error.message : "Permintaan autentikasi tidak dapat diproses.";

  if (message.includes("auth/network-request-failed")) {
    return "Koneksi ke layanan autentikasi sedang bermasalah. Periksa koneksi Anda lalu coba kembali.";
  }

  if (message.includes("unauthorized") || message.includes("redirect")) {
    return "Domain aplikasi ini belum diizinkan pada pengaturan autentikasi Supabase.";
  }

  if (message.includes("provider") || message.includes("not enabled")) {
    return "Metode masuk ini belum diaktifkan pada pengaturan Supabase.";
  }

  return message;
}

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, loginWithGoogle, register, isConfigured, user, isLoading } = useAuth();
  const [hasMounted, setHasMounted] = useState(false);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasAcceptedRegisterTerms, setHasAcceptedRegisterTerms] = useState(false);

  const getStoredOauthReturnTo = useCallback(() => {
    if (typeof window === "undefined") {
      return null;
    }

    const storedReturnTo = normalizeReturnTo(window.localStorage.getItem(OAUTH_RETURN_TO_STORAGE_KEY));
    window.localStorage.removeItem(OAUTH_RETURN_TO_STORAGE_KEY);
    return storedReturnTo;
  }, []);

  const getReturnToDestination = useCallback(() => {
    return normalizeReturnTo(searchParams.get("returnTo")) ?? getStoredOauthReturnTo();
  }, [getStoredOauthReturnTo, searchParams]);

  useEffect(() => {
    setHasMounted(true);
  }, []);

  function getPostLoginDestination(role: "owner" | "developer" | "stocker" | "reseller" | "customer", returnTo: string | null) {
    if (returnTo) {
      if (role === "reseller") {
        if (returnTo === "/" || returnTo === "/catalog") {
          return "/reseller/catalog";
        }
        if (returnTo === "/cart") {
          return "/reseller/cart";
        }
        if (returnTo === "/checkout") {
          return "/reseller/checkout";
        }
        if (returnTo === "/tracking") {
          return "/reseller/tracking";
        }
      }

      return returnTo;
    }

    if (role === "reseller") {
      return "/reseller/catalog";
    }

    if (role === "owner" || role === "developer" || role === "stocker") {
      return "/admin";
    }

    return "/";
  }

  useEffect(() => {
    if (isLoading) {
      return;
    }

    if (!user) {
      return;
    }

    const returnTo = getReturnToDestination();
    const destination = getPostLoginDestination(user.role, returnTo);
    router.replace(destination);
  }, [getReturnToDestination, isLoading, user, router]);

  async function handleSubmit() {
    if (mode === "register" && !hasAcceptedRegisterTerms) {
      setError("Anda perlu menyetujui Syarat & Ketentuan serta Kebijakan Privasi sebelum membuat akun.");
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);
      if (mode === "login") {
        await login(email, password);
      } else {
        await register(email, password, displayName);
      }
    } catch (submissionError) {
      setError(normalizeAuthError(submissionError));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleGoogleLogin() {
    try {
      setIsSubmitting(true);
      setError(null);
      const returnTo = normalizeReturnTo(searchParams.get("returnTo"));
      if (typeof window !== "undefined" && returnTo) {
        window.localStorage.setItem(OAUTH_RETURN_TO_STORAGE_KEY, returnTo);
      }
      await loginWithGoogle();
    } catch (submissionError) {
      setError(normalizeAuthError(submissionError));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="auth-page-shell flex min-h-screen items-center justify-center px-4 py-6 lg:block lg:p-0">
      <div className="w-full max-w-md overflow-hidden rounded-[24px] border border-white/15 bg-[#0e0e12] shadow-[0_24px_64px_rgba(0,0,0,0.55)] lg:grid lg:min-h-screen lg:max-w-none lg:grid-cols-2 lg:rounded-none lg:border-0 lg:bg-[#09090b] lg:shadow-none">
        {/* Desktop Full-Height Left Brand Half */}
        <div className="relative hidden flex-col justify-between overflow-hidden border-r border-white/10 bg-[radial-gradient(ellipse_at_top_left,rgba(220,38,38,0.28),#12080a_56%,#09090b_100%)] p-10 xl:p-14 lg:flex">
          <Link href="/" className="inline-block w-fit transition opacity-95 hover:opacity-100" aria-label="Beranda Nexora Store">
            <Image src={nexoraLogoTypo} alt="Nexora Store" className="h-10 w-auto" priority />
          </Link>

          <div className="my-auto py-8 flex flex-col items-start">
            <div className="mb-7 flex flex-wrap items-center gap-3">
              {PRODUCT_LOGO_PRESETS.map((preset) => (
                <div
                  key={preset.key}
                  title={preset.label}
                  className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/15 bg-black/55 p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={preset.url}
                    alt={preset.label}
                    width={28}
                    height={28}
                    className={`h-7 w-7 object-contain ${preset.key === "chatgpt" ? "invert" : ""}`}
                  />
                </div>
              ))}
            </div>
            <h2 className="max-w-md text-3xl font-black leading-tight tracking-tight text-white xl:text-4xl">
              Belanja akun premium lebih cepat dan terstruktur.
            </h2>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-zinc-300">
              Kelola riwayat pesanan, lacak status pembayaran QRIS otomatis, dan akses produk digital Anda di satu tempat.
            </p>
          </div>

          <div className="flex items-center justify-between border-t border-white/10 pt-5 text-xs text-zinc-400">
            <Link href="/" className="font-semibold text-zinc-300 transition hover:text-white">
              ← Kembali ke Beranda
            </Link>
            <span>© {new Date().getFullYear()} Nexora Store</span>
          </div>
        </div>

        {/* Form Panel (Mobile Card / Desktop Full-Height Right Half) */}
        <div className="flex items-center justify-center p-5 sm:p-6 lg:bg-[#09090b] lg:p-10 xl:p-14">
          <div className="w-full max-w-md">
          <div className="mb-5 flex justify-center lg:hidden">
            <Link href="/" className="inline-block" aria-label="Beranda Nexora Store">
              <Image src={nexoraLogoTypo} alt="Nexora Store" className="h-9 w-auto" priority />
            </Link>
          </div>

          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-red-400">Akses Akun</p>
          <h1 className="mt-1.5 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            {mode === "login" ? "Masuk ke akun Anda" : "Buat akun baru"}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-400 sm:text-sm">
            Simpan riwayat pembelian, lanjutkan checkout lebih cepat, dan akses fitur sesuai peran akun Anda.
          </p>

        {hasMounted && !isConfigured ? (
          <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
            Layanan autentikasi belum dikonfigurasi dengan benar pada aplikasi ini.
          </div>
        ) : null}

        {error ? (
          <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            {error}
          </div>
        ) : null}

        <div className="auth-mode-tabs mt-4 flex gap-2 rounded-full p-1">
          {(["login", "register"] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              onClick={() => setMode(entry)}
              className={`flex-1 rounded-full px-4 py-2 text-sm font-bold transition ${mode === entry ? "auth-mode-tab-active" : "auth-mode-tab-idle"}`}
            >
              {entry === "login" ? "Masuk" : "Daftar"}
            </button>
          ))}
        </div>

        <div className="mt-4 space-y-3">
          {mode === "login" ? (
            <button
              type="button"
              disabled={!hasMounted || !isConfigured || isSubmitting}
              onClick={() => void handleGoogleLogin()}
              className="auth-secondary-button inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-2xl px-4 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={GOOGLE_LOGO_URL} alt="" className="h-5 w-5 shrink-0" />
              Lanjutkan dengan Google
            </button>
          ) : null}

          {mode === "login" ? (
            <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.18em] text-zinc-400">
              <span className="h-px flex-1 bg-white/10" />
              atau gunakan email
              <span className="h-px flex-1 bg-white/10" />
            </div>
          ) : null}

          {mode === "register" ? (
            <label className="block">
              <span className="auth-field-label mb-2 block text-sm font-semibold">Nama</span>
              <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} className="auth-input h-11 w-full rounded-2xl px-4 text-sm outline-none" />
            </label>
          ) : null}
          <label className="block">
            <span className="auth-field-label mb-2 block text-sm font-semibold">Email</span>
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="auth-input h-11 w-full rounded-2xl px-4 text-sm outline-none" />
          </label>
          <label className="block">
            <span className="auth-field-label mb-2 block text-sm font-semibold">Password</span>
            <div className="relative">
              <input
                type={isPasswordVisible ? "text" : "password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="auth-input h-11 w-full rounded-2xl px-4 pr-12 text-sm outline-none"
              />
              <button
                type="button"
                onClick={() => setIsPasswordVisible((current) => !current)}
                className="auth-password-toggle absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full transition"
                aria-label={isPasswordVisible ? "Sembunyikan password" : "Tampilkan password"}
                title={isPasswordVisible ? "Sembunyikan password" : "Tampilkan password"}
              >
                {isPasswordVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </label>
        </div>

        {mode === "register" ? (
          <label className="auth-legal-consent mt-5 flex cursor-pointer items-start gap-3 rounded-[22px] px-4 py-3 text-xs font-medium leading-5">
            <input
              type="checkbox"
              checked={hasAcceptedRegisterTerms}
              onChange={(event) => setHasAcceptedRegisterTerms(event.target.checked)}
              className="auth-legal-checkbox mt-0.5 h-4 w-4 shrink-0 rounded"
            />
            <span>
              Saya menyetujui{" "}
              <Link href="/terms-of-service" className="auth-legal-link font-bold underline underline-offset-2">
                Syarat & Ketentuan
              </Link>{" "}
              dan memahami{" "}
              <Link href="/privacy-policy" className="auth-legal-link font-bold underline underline-offset-2">
                Kebijakan Privasi
              </Link>
              .
            </span>
          </label>
        ) : (
          <p className="auth-legal-note mt-5 text-xs font-medium leading-5">
            Dengan masuk, Anda tetap terikat pada{" "}
            <Link href="/terms-of-service" className="auth-legal-link font-bold underline underline-offset-2">
              Syarat & Ketentuan
            </Link>{" "}
            dan{" "}
            <Link href="/privacy-policy" className="auth-legal-link font-bold underline underline-offset-2">
              Kebijakan Privasi
            </Link>
            .
          </p>
        )}

        <button
          type="button"
          disabled={!hasMounted || !isConfigured || isSubmitting || (mode === "register" && !hasAcceptedRegisterTerms)}
          onClick={() => void handleSubmit()}
          className="auth-primary-button mt-4 inline-flex w-full items-center justify-center rounded-full px-5 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? "Memproses..." : mode === "login" ? "Masuk" : "Buat Akun"}
        </button>
          </div>
        </div>
      </div>
    </main>
  );
}

export function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="auth-page-shell min-h-screen px-4 py-8">
          <div className="auth-card mx-auto max-w-md rounded-[28px] p-6">
            <SkeletonBlock className="h-3 w-24" />
            <SkeletonBlock className="mt-4 h-10 w-52 max-w-full" />
            <SkeletonBlock className="mt-3 h-4 w-36" />
            <div className="mt-6 space-y-4">
              <SkeletonBlock className="h-12 w-full rounded-2xl" />
              <SkeletonBlock className="h-12 w-full rounded-2xl" />
              <SkeletonBlock className="h-12 w-full rounded-full" />
            </div>
          </div>
        </main>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
