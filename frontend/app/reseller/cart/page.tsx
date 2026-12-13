import { CartPage } from "@/components/cart-page";
import { ResellerRouteGuard } from "@/components/reseller-route-guard";

export default function ResellerCartRoute() {
  return (
    <ResellerRouteGuard>
      <CartPage basePath="/reseller" />
    </ResellerRouteGuard>
  );
}
