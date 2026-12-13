"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

type AppErrorStateVariant = "not-found" | "error";

type AppErrorStateProps = {
  title?: string;
  description?: string;
  eyebrow?: string;
  error?: Error & { digest?: string };
  reset?: () => void;
  variant?: AppErrorStateVariant;
};

const CONNECTION_ERROR_PATTERNS = [
  "failed to fetch",
  "networkerror",
  "err_connection",
  "connection refused",
  "gagal terhubung",
  "terlalu lama",
  "timeout",
  "api",
  "server",
];

function isConnectionError(error?: Error | null) {
  if (!error) {
    return false;
  }

  const message = `${error.name ?? ""} ${error.message ?? ""}`.toLowerCase();
  return CONNECTION_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

export function AppErrorState({
  title,
  description,
  eyebrow,
  error,
  reset,
  variant = "error",
}: AppErrorStateProps) {
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    const updateOnlineState = () => setIsOffline(typeof navigator !== "undefined" && !navigator.onLine);
    updateOnlineState();
    window.addEventListener("online", updateOnlineState);
    window.addEventListener("offline", updateOnlineState);

    return () => {
      window.removeEventListener("online", updateOnlineState);
      window.removeEventListener("offline", updateOnlineState);
    };
  }, []);

  const connectionIssue = isOffline || isConnectionError(error);
  const copy = useMemo(() => {
    if (variant === "not-found") {
      return {
        eyebrow: eyebrow ?? "404 / Halaman tidak ditemukan",
        title: title ?? "Halaman ini lagi nyasar.",
        description:
          description ??
          "Link yang kamu buka tidak tersedia, sudah pindah, atau belum dibuat. Tenang, kita bisa balik ke jalur utama.",
      };
    }

    if (connectionIssue) {
      return {
        eyebrow: eyebrow ?? "Server tidak tersambung",
        title: title ?? "Koneksi ke server lagi putus.",
        description:
          description ??
          "Backend mungkin sedang restart, crash, atau koneksi internet terputus. Coba ulangi setelah beberapa detik.",
      };
    }

    return {
      eyebrow: eyebrow ?? "Terjadi kesalahan",
      title: title ?? "Ada bagian aplikasi yang gagal dimuat.",
      description:
        description ??
        "Kami sudah tahan error-nya supaya halaman tidak blank. Coba muat ulang, atau kembali ke beranda dulu.",
    };
  }, [connectionIssue, description, eyebrow, title, variant]);

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-12 text-slate-950">
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_18%_12%,rgba(239,68,68,0.24),transparent_28%),radial-gradient(circle_at_86%_18%,rgba(14,165,233,0.16),transparent_24%),linear-gradient(135deg,#f8fffb_0%,#fef2f2_48%,#f8fafc_100%)]" />
      <div className="absolute left-[-8rem] top-20 -z-10 h-72 w-72 rounded-full bg-red-200/50 blur-3xl" />
      <div className="absolute bottom-[-10rem] right-[-6rem] -z-10 h-96 w-96 rounded-full bg-teal-200/50 blur-3xl" />

      <section className="w-full max-w-3xl rounded-[36px] border border-white/70 bg-white/78 p-6 shadow-[0_30px_90px_rgba(15,23,42,0.14)] backdrop-blur-2xl sm:p-10">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-4 py-2 text-xs font-bold uppercase tracking-[0.2em] text-red-700">
            <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
            {copy.eyebrow}
          </div>
          <div className="rounded-full bg-slate-950 px-4 py-2 text-sm font-black tracking-tight text-white">
            Nexora Store
          </div>
        </div>

        <div className="grid gap-8 lg:grid-cols-[1fr_15rem] lg:items-end">
          <div>
            <p className="mb-4 text-7xl font-black tracking-[-0.08em] text-red-600 sm:text-8xl">
              {variant === "not-found" ? "404" : connectionIssue ? "503" : "ERR"}
            </p>
            <h1 className="max-w-2xl text-3xl font-black tracking-[-0.04em] text-slate-950 sm:text-5xl">
              {copy.title}
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-slate-600">
              {copy.description}
            </p>
          </div>

          <div className="rounded-[28px] border border-slate-200 bg-slate-950 p-4 text-white shadow-2xl">
            <div className="mb-4 flex gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-300" />
              <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
            </div>
            <div className="space-y-3 text-xs font-semibold text-slate-300">
              <p className="rounded-2xl bg-white/8 px-3 py-2">status: {connectionIssue ? "reconnecting" : variant}</p>
              <p className="rounded-2xl bg-white/8 px-3 py-2">theme: custom-error-page</p>
              <p className="rounded-2xl bg-red-400/15 px-3 py-2 text-red-200">
                action: retry-safe
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap gap-3">
          {reset ? (
            <button
              type="button"
              onClick={reset}
              className="rounded-full bg-red-600 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-red-600/20 transition hover:bg-red-700"
            >
              Coba lagi
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-800 transition hover:bg-slate-50"
          >
            Muat ulang halaman
          </button>
          <Link
            href="/"
            className="rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-800 transition hover:bg-slate-50"
          >
            Kembali ke beranda
          </Link>
        </div>

        {error?.digest ? (
          <p className="mt-6 text-xs font-medium text-slate-400">Kode error: {error.digest}</p>
        ) : null}
      </section>
    </main>
  );
}
