import { AccountSettingsPage } from "@/components/account-settings-page";

export default function SandboxAccountRoute() {
  return (
    <AccountSettingsPage
      mode="sandbox"
      basePath="/sandbox"
      sandboxLabel="Mode sandbox aktif. Pengujian di sini tidak memengaruhi transaksi production."
    />
  );
}
