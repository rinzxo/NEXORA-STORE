import { TrackingPage } from "@/components/tracking-page";
import { ResellerRouteGuard } from "@/components/reseller-route-guard";

export default function ResellerTrackingRoute() {
  return (
    <ResellerRouteGuard>
      <TrackingPage basePath="/reseller" />
    </ResellerRouteGuard>
  );
}
