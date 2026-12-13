import { Router } from "express";
import type { Runtime } from "../lib/helpers";


export function createHealthRouter(runtime?: Runtime) {
  const router = Router();

  router.get("/health", (_request, response) => {
    response.json({
      ok: true,
      mode: runtime?.dataStoreProvider ?? "unknown",
      firestoreEnabled: false,
      paymentGateway: runtime
        ? {
            provider: runtime.paymentGateway.provider,
            enabled: runtime.paymentGateway.isEnabled(),
            configuredGateway: String(process.env.PAYMENT_GATEWAY ?? "").trim() || null,
            sayabayarEnabled: String(process.env.SAYABAYAR_ENABLED ?? "").trim() || null,
            sayabayarApiKeyConfigured: Boolean(String(process.env.SAYABAYAR_API_KEY ?? "").trim()),
            pakasirEnabled: String(process.env.PAKASIR_ENABLED ?? "").trim() || null,
            pakasirProjectConfigured: Boolean(String(process.env.PAKASIR_PROJECT_SLUG ?? process.env.PAKASIR_PROJECT ?? "").trim()),
            pakasirApiKeyConfigured: Boolean(String(process.env.PAKASIR_API_KEY ?? "").trim()),
            kitapayEnabled: String(process.env.KITAPAY_ENABLED ?? "").trim() || null,
            kitapayMerchantConfigured: Boolean(String(process.env.KITAPAY_MERCHANT_ID ?? "").trim()),
            kitapaySecretKeyConfigured: Boolean(String(process.env.KITAPAY_SECRET_KEY ?? "").trim()),
          }
        : undefined,
    });
  });

  return router;
}
