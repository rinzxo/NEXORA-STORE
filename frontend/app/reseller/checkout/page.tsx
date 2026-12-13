import { CheckoutPage } from "@/components/checkout-page";
import { ResellerRouteGuard } from "@/components/reseller-route-guard";

export default function ResellerCheckoutRoute() {
  return (
    <ResellerRouteGuard>
      <CheckoutPage basePath="/reseller" />
    </ResellerRouteGuard>
  );
}
