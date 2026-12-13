import { Metadata } from "next";
import { LeaderboardClaimPage } from "@/components/leaderboard-claim-page";

export const metadata: Metadata = {
  title: "Klaim Reward Leaderboard | Nexora Store",
  description: "Klaim hadiah eksklusif Anda sebagai Top Buyer di Nexora Store.",
};

export default function Page() {
  return <LeaderboardClaimPage />;
}
