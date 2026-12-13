import { Metadata } from "next";
import { LeaderboardPage } from "@/components/leaderboard-page";

export const metadata: Metadata = {
  title: "Leaderboard Pembeli Teratas | Nexora Store",
  description: "Daftar pelanggan setia Nexora Store dengan transaksi terbanyak.",
};

export default function Page() {
  return <LeaderboardPage />;
}
