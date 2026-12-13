import { PaymentSessionRoutePage } from "@/components/payment-session-route-page";
import { ResellerRouteGuard } from "@/components/reseller-route-guard";

export default function ResellerCheckoutPaymentRoute() {
  return (
    <ResellerRouteGuard>
      <PaymentSessionRoutePage basePath="/reseller" />
    </ResellerRouteGuard>
  );
}
