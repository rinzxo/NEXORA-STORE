"use client";

import { useEffect, useState } from "react";
import { Crown, User as UserRound, Trophy } from "@phosphor-icons/react";
import { fetchLeaderboard, getStorefrontBootstrap } from "@/lib/api";
import { LeaderboardResponse, LeaderboardPeriod, Cart } from "@/lib/types";
import { Badge } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/auth-provider";
import { StorefrontNav } from "@/components/storefront-nav";
import Link from "next/link";

export function LeaderboardPage({
  initialData
}: {
  initialData?: LeaderboardResponse | null;
}) {
  const { user } = useAuth();
  const [period, setPeriod] = useState<"monthly" | "last_month" | "alltime">("monthly");
  const [data, setData] = useState<LeaderboardResponse | null>(initialData ?? null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [loading, setLoading] = useState(!initialData);

  useEffect(() => {
    getStorefrontBootstrap({ includeCart: true }).then((res) => setCart(res.cart)).catch(() => {});
  }, []);

  useEffect(() => {
    let mounted = true;
    
    if (period === "monthly" && data === initialData && !loading) {
      return;
    }

    const fetchPeriod: LeaderboardPeriod = period === "alltime" ? "alltime" : "monthly";
    let month: number | undefined;
    let year: number | undefined;

    if (period === "last_month") {
      const d = new Date();
      d.setMonth(d.getMonth() - 1);
      month = d.getMonth() + 1;
      year = d.getFullYear();
    } else if (period === "monthly") {
      const d = new Date();
      month = d.getMonth() + 1;
      year = d.getFullYear();
    }

    setLoading(true);
    fetchLeaderboard({ period: fetchPeriod, month, year })
      .then((res) => {
        if (mounted) setData(res);
      })
      .catch((error) => {
        console.error("Failed to fetch leaderboard", error);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [period]);

  const top3 = data?.entries.slice(0, 3) || [];
  const others = data?.entries.slice(3) || [];

  return (
    <div className="min-h-screen pb-20 font-sans dark:bg-slate-950 dark:text-white">
      <StorefrontNav cartCount={cart?.items.reduce((acc, i) => acc + i.quantity, 0) ?? 0} basePath="" />

      <div className="absolute inset-x-0 top-0 h-[500px] bg-gradient-to-b from-red-500/10 dark:from-red-500/20 to-transparent pointer-events-none" />
      
      <div className="relative mx-auto max-w-4xl px-4 pt-28 md:pt-36">
        <div className="text-center mb-12">
          <h1 className="text-4xl md:text-5xl font-extrabold text-slate-900 dark:text-white mb-4 tracking-tight">
            Top Buyer <span className="text-red-600 dark:text-red-400 drop-shadow-sm">Leaderboard</span>
          </h1>
          <p className="text-slate-600 dark:text-slate-400 mt-4 text-base md:text-lg max-w-2xl mx-auto leading-relaxed">
            Peringkat 1-10 setiap bulannya akan mendapatkan reward eksklusif berupa voucher diskon dan akses App gratis.
          </p>
        </div>

        <div className="flex justify-center mb-16 md:mb-24">
          <div className="inline-flex rounded-full bg-slate-100 dark:bg-slate-900 p-1 border border-slate-200 dark:border-slate-800 flex-wrap justify-center gap-1 sm:gap-0">
            <button
              onClick={() => setPeriod("monthly")}
              className={cn(
                "px-4 sm:px-6 py-2 rounded-full text-xs sm:text-sm font-bold transition-all",
                period === "monthly" 
                  ? "bg-white dark:bg-slate-800 text-red-600 dark:text-red-400 shadow-sm dark:shadow-lg dark:shadow-black/20 border border-red-100 dark:border-transparent" 
                  : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              )}
            >
              Bulan Ini
            </button>
            <button
              onClick={() => setPeriod("last_month")}
              className={cn(
                "px-4 sm:px-6 py-2 rounded-full text-xs sm:text-sm font-bold transition-all",
                period === "last_month" 
                  ? "bg-white dark:bg-slate-800 text-red-600 dark:text-red-400 shadow-sm dark:shadow-lg dark:shadow-black/20 border border-red-100 dark:border-transparent" 
                  : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              )}
            >
              Bulan Lalu
            </button>
            <button
              onClick={() => setPeriod("alltime")}
              className={cn(
                "px-6 py-2 rounded-full text-sm font-bold transition-all",
                period === "alltime" 
                  ? "bg-white dark:bg-slate-800 text-red-600 dark:text-red-400 shadow-sm dark:shadow-lg dark:shadow-black/20 border border-red-100 dark:border-transparent" 
                  : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              )}
            >
              Semua Waktu
            </button>
          </div>
        </div>

        {/* Podium Section */}
        {loading ? (
          <div className="h-64 flex items-center justify-center">
            <div className="w-8 h-8 rounded-full border-2 border-red-600 dark:border-red-400 border-t-transparent animate-spin" />
          </div>
        ) : (
          <>
            <div className="flex items-end justify-center gap-1.5 sm:gap-3 md:gap-6 mb-20 h-96 md:h-[480px]">
              {/* Rank 2 */}
              {top3[1] && (
                <div className="flex-1 min-w-0 max-w-[112px] md:max-w-[144px] flex flex-col items-center">
                  <div className="relative mb-4">
                    <div className="w-16 h-16 md:w-20 md:h-20 rounded-full bg-white dark:bg-slate-900 border-4 border-slate-200 dark:border-slate-700 flex items-center justify-center z-10 relative shadow-sm">
                      <UserRound className="w-8 h-8 text-slate-400 dark:text-slate-500" />
                    </div>
                    <div className="absolute -bottom-3 -right-3 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 w-8 h-8 rounded-full flex items-center justify-center font-extrabold text-sm border-4 border-white dark:border-slate-900 z-20 shadow-md">
                      2
                    </div>
                  </div>
                  <div className="text-center z-10 mb-2 w-full">
                    <div className="font-bold text-slate-800 dark:text-slate-200 text-xs sm:text-base md:text-lg truncate w-full px-1 drop-shadow-sm dark:drop-shadow-md">{top3[1].displayName}</div>
                    <div className="text-[10px] sm:text-sm md:text-base text-slate-600 dark:text-slate-400 font-bold bg-white/80 dark:bg-slate-950/50 px-1 sm:px-2 py-0.5 rounded mt-1 border border-slate-200 dark:border-slate-800 truncate">Rp {top3[1].totalSpent.toLocaleString("id-ID")}</div>
                  </div>
                  <div className="w-full bg-gradient-to-t from-slate-100 to-slate-50 dark:from-slate-900 dark:to-slate-800 rounded-t-3xl h-32 md:h-40 border-t-2 border-l-2 border-r-2 border-slate-200 dark:border-slate-700 shadow-sm relative overflow-hidden">
                    <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.4)_0%,transparent_100%)] dark:bg-[linear-gradient(180deg,rgba(255,255,255,0.05)_0%,transparent_100%)]" />
                  </div>
                </div>
              )}

              {/* Rank 1 */}
              {top3[0] && (
                <div className="flex-[1.2] min-w-0 max-w-[128px] md:max-w-[176px] flex flex-col items-center z-20">
                  <div className="relative mb-4">
                    <div className="absolute -top-10 left-1/2 -translate-x-1/2 text-red-500 dark:text-red-400 animate-bounce drop-shadow-[0_0_10px_rgba(239,68,68,0.8)]">
                      <Crown className="w-10 h-10 fill-red-500 dark:fill-red-400" />
                    </div>
                    <div className="w-20 h-20 md:w-28 md:h-28 rounded-full bg-white dark:bg-slate-900 border-4 border-red-400 dark:border-red-600 flex items-center justify-center z-10 relative shadow-md shadow-red-500/20">
                      <UserRound className="w-10 h-10 text-red-500 dark:text-red-400" />
                    </div>
                    <div className="absolute -bottom-4 -right-2 bg-red-500 dark:bg-red-600 text-white w-10 h-10 rounded-full flex items-center justify-center font-black text-lg border-4 border-white dark:border-slate-900 z-20 shadow-lg">
                      1
                    </div>
                  </div>
                  <div className="text-center z-10 mb-3 w-full">
                    <div className="font-extrabold text-red-700 dark:text-red-400 text-sm sm:text-lg md:text-xl truncate w-full px-1 drop-shadow-sm dark:drop-shadow-lg">{top3[0].displayName}</div>
                    <div className="text-[11px] sm:text-base md:text-lg text-red-800 dark:text-red-200 font-bold bg-red-50 dark:bg-red-950/60 px-2 sm:px-3 py-1 rounded-lg mt-1 border border-red-200 dark:border-red-800/50 truncate">Rp {top3[0].totalSpent.toLocaleString("id-ID")}</div>
                  </div>
                  <div className="w-full bg-gradient-to-t from-red-100 via-red-50 to-white dark:from-red-950 dark:via-red-900 dark:to-red-800 rounded-t-3xl h-44 md:h-56 border-t-2 border-l-2 border-r-2 border-red-300 dark:border-red-700 shadow-lg shadow-red-500/10 relative overflow-hidden">
                    <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.5)_0%,transparent_100%)] dark:bg-[linear-gradient(180deg,rgba(255,255,255,0.05)_0%,transparent_100%)]" />
                  </div>
                </div>
              )}

              {/* Rank 3 */}
              {top3[2] && (
                <div className="flex-1 min-w-0 max-w-[112px] md:max-w-[144px] flex flex-col items-center">
                  <div className="relative mb-4">
                    <div className="w-16 h-16 md:w-20 md:h-20 rounded-full bg-white dark:bg-slate-900 border-4 border-slate-200 dark:border-slate-700 flex items-center justify-center z-10 relative shadow-sm">
                      <UserRound className="w-8 h-8 text-slate-400 dark:text-slate-500" />
                    </div>
                    <div className="absolute -bottom-3 -right-3 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 w-8 h-8 rounded-full flex items-center justify-center font-extrabold text-sm border-4 border-white dark:border-slate-900 z-20 shadow-md">
                      3
                    </div>
                  </div>
                  <div className="text-center z-10 mb-2 w-full">
                    <div className="font-bold text-slate-800 dark:text-slate-200 text-xs sm:text-base md:text-lg truncate w-full px-1 drop-shadow-sm dark:drop-shadow-md">{top3[2].displayName}</div>
                    <div className="text-[10px] sm:text-sm md:text-base text-slate-600 dark:text-slate-400 font-bold bg-white/80 dark:bg-slate-950/50 px-1 sm:px-2 py-0.5 rounded mt-1 border border-slate-200 dark:border-slate-800 truncate">Rp {top3[2].totalSpent.toLocaleString("id-ID")}</div>
                  </div>
                  <div className="w-full bg-gradient-to-t from-slate-100 to-slate-50 dark:from-slate-900 dark:to-slate-800 rounded-t-3xl h-24 md:h-32 border-t-2 border-l-2 border-r-2 border-slate-200 dark:border-slate-700 shadow-sm relative overflow-hidden">
                    <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.4)_0%,transparent_100%)] dark:bg-[linear-gradient(180deg,rgba(255,255,255,0.05)_0%,transparent_100%)]" />
                  </div>
                </div>
              )}
            </div>

            {/* Personal Status */}
            {/* Personal Status */}
            {data?.userStatus && user && (
              <div className="mb-10 bg-white dark:bg-gradient-to-r dark:from-slate-900 dark:via-slate-800 dark:to-slate-900 rounded-[28px] p-5 border border-red-100 dark:border-slate-700 shadow-xl shadow-red-900/5 dark:shadow-black/20">
                <div className="flex flex-col md:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-red-50 dark:bg-red-500/20 text-red-600 dark:text-red-400 flex items-center justify-center font-bold text-xl border border-red-200 dark:border-red-500/30 shrink-0">
                      {data.userStatus.rank ? `#${data.userStatus.rank}` : "-"}
                    </div>
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-200">Status Peringkat Anda</div>
                      <div className="text-sm text-slate-500 dark:text-slate-400">
                        Total transaksi: <span className="text-red-600 dark:text-red-400 font-bold">Rp {data.userStatus.totalSpent.toLocaleString("id-ID")}</span>
                      </div>
                    </div>
                  </div>
                  {data.userStatus.gapToTop3 > 0 ? (
                    <div className="text-sm text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 px-4 py-2 rounded-full border border-slate-200 dark:border-slate-800">
                      Kurang <strong className="text-red-600 dark:text-red-400">Rp {data.userStatus.gapToTop3.toLocaleString("id-ID")}</strong> untuk Top 3
                    </div>
                  ) : data.userStatus.rank && data.userStatus.rank <= 3 ? (
                    <div className="flex flex-col sm:flex-row items-center gap-3">
                      <Badge className="bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-400 border border-red-300 dark:border-red-500/30 px-3 py-1.5">
                        Peringkat Top 3 🎉
                      </Badge>
                      {period === "monthly" ? (
                        <button
                          disabled
                          className="bg-slate-300 dark:bg-slate-700 text-slate-500 dark:text-slate-400 font-bold py-2 px-4 rounded-full text-sm shadow-sm transition-all text-center w-full sm:w-auto whitespace-nowrap cursor-not-allowed"
                          title="Reward bulan ini baru bisa diklaim awal bulan depan"
                        >
                          ⏳ Belum bisa diklaim
                        </button>
                      ) : (
                        <Link href={`/leaderboard/claim?type=${period === "alltime" ? "alltime" : "monthly"}${period === "last_month" ? `&month=${new Date(new Date().setMonth(new Date().getMonth() - 1)).getMonth() + 1}&year=${new Date(new Date().setMonth(new Date().getMonth() - 1)).getFullYear()}` : ""}`}
                          className="bg-red-600 hover:bg-red-700 text-white font-bold py-2 px-4 rounded-full text-sm shadow-md transition-all active:scale-95 text-center w-full sm:w-auto whitespace-nowrap">
                          🎁 Klaim Reward {period === "alltime" ? "Sepanjang Masa" : "Bulan Lalu"}
                        </Link>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            )}

            {/* Rank 4-20 Table */}
            {others.length > 0 && (
              <div className="bg-white dark:bg-slate-900 rounded-[28px] p-2 border border-red-100 dark:border-slate-800 shadow-sm">
                <div className="px-4 py-3 flex items-center text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider border-b border-slate-100 dark:border-slate-800/50">
                  <div className="w-12 text-center">Rank</div>
                  <div className="flex-1">Pelanggan</div>
                  <div className="text-right">Total Transaksi</div>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800/50">
                  {others.map((entry) => (
                    <div key={entry.userId} className={cn(
                      "flex items-center px-4 py-4 rounded-[20px] transition-colors",
                      user?.uid === entry.userId ? "bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20" : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    )}>
                      <div className="w-12 text-center font-bold text-slate-400">
                        {entry.rank}
                      </div>
                      <div className="flex-1 font-medium text-slate-800 dark:text-slate-200 flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                          <UserRound className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                        </div>
                        <span className="truncate">{entry.displayName}</span>
                      </div>
                      <div className="text-right font-bold text-slate-600 dark:text-slate-300">
                        Rp {entry.totalSpent.toLocaleString("id-ID")}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            
            {data?.entries && data.entries.length === 0 && (
              <div className="text-center py-20 bg-white dark:bg-slate-900 rounded-[28px] border border-red-100 dark:border-slate-800 mt-10 shadow-sm">
                <Trophy className="w-12 h-12 text-slate-300 dark:text-slate-700 mx-auto mb-4" />
                <div className="font-bold text-slate-800 dark:text-slate-300 mb-2">Belum ada data</div>
                <div className="text-slate-500 text-sm">Jadilah yang pertama untuk meraih peringkat teratas!</div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
