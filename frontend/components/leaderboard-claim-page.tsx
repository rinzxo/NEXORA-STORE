"use client";

import { useState, Suspense } from "react";
import { claimLeaderboardReward } from "@/lib/api";
import { Voucher } from "@/lib/types";
import { StorefrontNav } from "@/components/storefront-nav";
import { ArrowLeft, Gift, Copy, CheckCircle2, AlertCircle, Sparkles } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";

function ClaimContent() {
  const searchParams = useSearchParams();
  const yearStr = searchParams.get("year");
  const monthStr = searchParams.get("month");
  const claimType = (searchParams.get("type") as "monthly" | "alltime") || "monthly";
  
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string; voucher?: Voucher; rank?: number; deliveredApp?: { productId: string; email: string; password?: string; } } | null>(null);

  const handleClaim = async () => {
    setLoading(true);
    try {
      const res = await claimLeaderboardReward({
        year: yearStr ? parseInt(yearStr, 10) : undefined,
        month: monthStr ? parseInt(monthStr, 10) : undefined,
        type: claimType,
      });
      setResult(res);
      if (res.ok) {
        toast.success("Reward berhasil diklaim!");
      }
    } catch (error: unknown) {
      const err = error as Error;
      setResult({ ok: false, message: err.message || "Gagal mengklaim reward. Silakan coba lagi." });
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success("Kode voucher disalin!");
  };

  return (
    <div className="max-w-xl mx-auto px-4 pt-28 md:pt-36 relative z-10">
      <Link href="/leaderboard" className="inline-flex items-center text-sm font-bold text-slate-500 hover:text-red-600 transition-colors mb-6">
        <ArrowLeft className="w-4 h-4 mr-1.5" />
        Kembali ke Leaderboard
      </Link>
      
      <div className="bg-white dark:bg-slate-900 rounded-[32px] p-8 md:p-12 shadow-xl shadow-slate-200/50 dark:shadow-black/20 border border-slate-100 dark:border-slate-800 text-center relative overflow-hidden">
        {/* Background Decorative */}
        <div className="absolute top-0 inset-x-0 h-32 bg-gradient-to-b from-red-500/10 to-transparent pointer-events-none" />
        
        <div className="w-24 h-24 mx-auto bg-red-100 dark:bg-red-900/50 rounded-full flex items-center justify-center mb-6 relative z-10 shadow-sm border border-red-200 dark:border-red-800">
          <Gift className="w-12 h-12 text-red-600 dark:text-red-400" />
        </div>
        
        <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight mb-3">
          Klaim Reward Top Buyer {claimType === "alltime" ? "Sepanjang Masa!" : "Bulanan!"}
        </h1>
        
        {!result?.ok && (
          <p className="text-slate-600 dark:text-slate-400 leading-relaxed mb-8">
            Terima kasih telah menjadi pelanggan setia Nexora Store. Sebagai apresiasi, Anda berhak mendapatkan akses <strong>Aplikasi Premium (Reseller)</strong> gratis selama 30 hari dan <strong>Voucher Diskon</strong> eksklusif!
          </p>
        )}

        {result && !result.ok && (
          <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 p-4 rounded-2xl mb-8 flex items-start text-left gap-3">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="text-sm font-medium">{result.message}</div>
          </div>
        )}

        {result?.ok && result.voucher ? (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="inline-flex items-center justify-center bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-500/20 px-4 py-2 rounded-full font-bold text-sm mb-2">
              <Sparkles className="w-4 h-4 mr-2" />
              Peringkat {result.rank}
            </div>
            
            <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 relative">
              <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full">
                KODE VOUCHER ANDA
              </div>
              <div className="mt-2 flex items-center justify-center gap-3">
                <span className="text-2xl md:text-3xl font-black text-slate-800 dark:text-slate-200 tracking-wider font-mono">
                  {result.voucher.code}
                </span>
                <button 
                  onClick={() => copyToClipboard(result.voucher!.code)}
                  className="p-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg transition-colors"
                >
                  <Copy className="w-5 h-5" />
                </button>
              </div>
              <p className="text-sm text-slate-500 mt-4">
                Voucher diskon senilai <strong>Rp {result.voucher.value.toLocaleString("id-ID")}</strong> telah ditambahkan ke akun Anda.
              </p>
            </div>
            
            <div className="bg-red-600 text-white rounded-2xl p-6 text-left shadow-lg shadow-red-600/20">
              <div className="flex items-start gap-4">
                <CheckCircle2 className="w-8 h-8 shrink-0 text-red-200" />
                <div>
                  <h3 className="font-bold text-lg mb-1">Akses Premium Aktif!</h3>
                  <p className="text-red-100 text-sm leading-relaxed">
                    Status akun Anda telah di-upgrade menjadi <strong>Reseller (Premium)</strong>. Nikmati harga khusus untuk semua produk selama 30 hari ke depan.
                  </p>
                </div>
              </div>
            </div>

            {result.deliveredApp && (
              <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-2xl p-6 text-left shadow-sm">
                <div className="flex items-center gap-3 mb-4">
                  <div className="bg-blue-100 dark:bg-blue-800 text-blue-600 dark:text-blue-300 w-10 h-10 rounded-full flex items-center justify-center">
                    <Gift className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-blue-900 dark:text-blue-100">Hadiah Aplikasi Ekstra!</h3>
                    <p className="text-xs text-blue-700 dark:text-blue-300">Detail akun untuk app gratis Anda:</p>
                  </div>
                </div>
                
                <div className="space-y-3 bg-white dark:bg-slate-900 rounded-xl p-4 border border-blue-100 dark:border-slate-700">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 font-medium">Email / Username:</span>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-800 dark:text-slate-200">{result.deliveredApp.email}</span>
                      <button onClick={() => copyToClipboard(result.deliveredApp!.email)} className="text-slate-400 hover:text-blue-600">
                        <Copy className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  
                  {result.deliveredApp.password && (
                    <div className="flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                      <span className="text-xs text-slate-500 font-medium">Password:</span>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-800 dark:text-slate-200 font-mono">{result.deliveredApp.password}</span>
                        <button onClick={() => copyToClipboard(result.deliveredApp!.password!)} className="text-slate-400 hover:text-blue-600">
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <p className="text-xs text-blue-600 dark:text-blue-400 mt-3 text-center">
                  Pesanan hadiah ini juga bisa Anda lihat di riwayat transaksi.
                </p>
              </div>
            )}
            
            <Link href="/catalog" className="block w-full py-4 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 dark:text-slate-900 text-white font-bold rounded-xl transition-all active:scale-[0.98]">
              Mulai Belanja Sekarang
            </Link>
          </div>
        ) : (
          <button
            onClick={handleClaim}
            disabled={loading}
            className="w-full py-4 bg-red-600 hover:bg-red-700 disabled:opacity-70 disabled:cursor-not-allowed text-white font-bold rounded-xl shadow-lg shadow-red-600/20 transition-all active:scale-[0.98] flex items-center justify-center relative overflow-hidden group"
          >
            {loading ? (
              <div className="w-6 h-6 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <>
                <span className="relative z-10">Klaim Hadiah Sekarang</span>
                <div className="absolute inset-0 bg-gradient-to-r from-red-500 to-red-400 opacity-0 group-hover:opacity-100 transition-opacity" />
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

export function LeaderboardClaimPage() {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 font-sans pb-20">
      <StorefrontNav basePath="" cartCount={0} />
      <Suspense fallback={<div className="min-h-screen" />}>
        <ClaimContent />
      </Suspense>
    </div>
  );
}
