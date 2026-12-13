import { AccountSettingsPage } from "@/components/account-settings-page";
import { ResellerRouteGuard } from "@/components/reseller-route-guard";

export default function ResellerAccountRoute() {
  return (
    <ResellerRouteGuard>
      <AccountSettingsPage basePath="/reseller" />
    </ResellerRouteGuard>
  );
}
