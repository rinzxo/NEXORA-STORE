import { MarketplacePage } from "@/components/marketplace-page";
import { ResellerRouteGuard } from "@/components/reseller-route-guard";

export default function ResellerCatalogRoute() {
  return (
    <ResellerRouteGuard>
      <MarketplacePage basePath="/reseller" />
    </ResellerRouteGuard>
  );
}
