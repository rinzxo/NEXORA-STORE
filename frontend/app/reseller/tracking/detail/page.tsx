import { ResellerRouteGuard } from "@/components/reseller-route-guard";
import { TrackingOrderDetailRoutePage } from "@/components/tracking-order-detail-route-page";

export default function ResellerTrackingOrderDetailRoute() {
  return (
    <ResellerRouteGuard>
      <TrackingOrderDetailRoutePage basePath="/reseller" />
    </ResellerRouteGuard>
  );
}
