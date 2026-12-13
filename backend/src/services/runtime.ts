import { createAccountReleaser } from "./account-releaser";
import { getDataStoreProvider } from "./firestore-toggle";
import { createLocalDataStore } from "./local-store";
import { createConsoleMailer } from "./mailer";
import { createOcrService } from "./ocr-service";
import { createPaymentGateway } from "./payment-gateway";
import { createSupabaseDataStore } from "./supabase-store";
import { createVipSupplyService } from "./vipsupply-service";
import type { RuntimeMode } from "../types";

export function hasCompleteFirebaseConfig() {
  return false;
}

export function createRuntime(mode: RuntimeMode = "production") {
  const dataStoreProvider = getDataStoreProvider();
  const store =
    dataStoreProvider === "supabase"
        ? createSupabaseDataStore(mode)
        : createLocalDataStore(mode);

  return {
    mode,
    dataStoreProvider,
    accountReleaser: createAccountReleaser(),
    vipsupplyService: createVipSupplyService(),
    store,
    mailer: createConsoleMailer(),
    ocrService: createOcrService(),
    paymentGateway: createPaymentGateway(),
  };
}
