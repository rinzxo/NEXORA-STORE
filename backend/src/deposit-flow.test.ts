import assert from "node:assert/strict";
import { buildInitialCart, createCartItem } from "./data";
import { adjustUserDepositBalance, withUserDepositLock } from "./lib/deposit";
import { createOrderFromCart, finalizeSuccessfulOrder, type Runtime } from "./lib/helpers";
import { nowIso } from "./lib/utils";
import { buildRevenueSummaryFromOrders } from "./services/admin-finance";
import { createLocalDataStore } from "./services/local-store";
import { createOcrService } from "./services/ocr-service";
import type { Order, PaymentProof, PaymentSession } from "./types";

export async function runDepositFlowSelfCheck() {
  const store = createLocalDataStore("sandbox");
  const runtime: Runtime = {
    mode: "sandbox",
    dataStoreProvider: "local",
    accountReleaser: { async releaseAccount() { return { ok: false, message: "unused", reason: "out_of_stock" }; } },
    store,
    mailer: { async send() {} },
    ocrService: createOcrService(),
    paymentGateway: {
      provider: "kitapay",
      isEnabled: () => true,
      async createPayment() { throw new Error("unused"); },
    },
  };

  const uid = "reseller-test-1";
  await store.saveUserProfile({
    uid,
    email: "reseller@example.com",
    displayName: "Reseller Test",
    whatsappNumber: "08123456789",
    role: "reseller",
    resellerActivatedAt: nowIso(),
    resellerExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    depositBalance: 0,
    status: "active",
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });

  // 1. Deposit top-up credits once and is idempotent on duplicate webhook/poll
  const topUpSession: PaymentSession = {
    id: "sess-topup-1",
    cartId: `reseller-deposit-${uid}`,
    orderId: "ord-topup-1",
    qrisSourceId: "kitapay",
    paymentGateway: "kitapay",
    gatewayReference: "REF-TOPUP-1",
    voucherId: null,
    voucherCode: null,
    subtotalAmount: 50_000,
    discountAmount: 0,
    baseAmount: 50_000,
    serviceFee: 1_500,
    amount: 51_500,
    uniqueCode: 0,
    qrImageDataUrl: "",
    qrPayload: "",
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    status: "awaiting_payment",
    expectedAmount: 51_500,
    expectedMerchantPan: "",
    expectedMerchantName: "KitaPay",
    expectedMerchantCity: "",
    reviewStatus: "pending",
    createdAt: nowIso(),
    customerUserId: uid,
    mode: "sandbox",
  };
  const topUpOrder: Order = {
    ...createOrderFromCart(
      `reseller-deposit-${uid}`,
      [],
      { subtotal: 50_000, discountAmount: 0, total: 51_500, voucherId: null, voucherCode: null },
      { name: "Reseller Test", email: "reseller@example.com", whatsapp: "08123456789" },
    ),
    id: "ord-topup-1",
    paymentSessionId: topUpSession.id,
    customerUserId: uid,
    salesChannel: "reseller",
    orderType: "reseller_deposit",
    depositTopUpAmount: 50_000,
    mode: "sandbox",
  };
  const topUpProof: PaymentProof = {
    id: "proof-topup-1",
    orderId: topUpOrder.id,
    imageDataUrl: "",
    fileName: "callback.txt",
    extractedMerchantPan: null,
    extractedText: "paid",
    proofDetectedAmount: 51_500,
    proofDetectedMerchantName: "KitaPay",
    proofDetectedMerchantCity: null,
    proofDetectedTimestamp: nowIso(),
    proofDetectedReference: "REF-TOPUP-1",
    riskFlags: [],
    reviewStatus: "auto_verified",
    verificationResult: "matched",
    createdAt: nowIso(),
    verifiedAt: nowIso(),
  };

  await store.saveOrder(topUpOrder);
  await store.savePaymentSession(topUpSession);

  const firstCredit = await finalizeSuccessfulOrder(runtime, buildInitialCart(), topUpSession, topUpOrder, topUpProof);
  assert.equal(firstCredit.statusCode, 200);
  assert.equal((await store.getUserProfile(uid))?.depositBalance, 50_000);

  const secondCredit = await finalizeSuccessfulOrder(
    runtime,
    buildInitialCart(),
    topUpSession,
    firstCredit.body.order,
    topUpProof,
  );
  assert.equal(secondCredit.statusCode, 200);
  assert.equal((await store.getUserProfile(uid))?.depositBalance, 50_000, "Duplicate settlement must not double-credit deposit");

  // 2. Concurrent deposit deductions serialize and prevent double-spending
  const [attemptA, attemptB] = await Promise.all([
    withUserDepositLock(uid, () => adjustUserDepositBalance(runtime, uid, -30_000)),
    withUserDepositLock(uid, () => adjustUserDepositBalance(runtime, uid, -30_000)),
  ]);
  assert.notEqual(attemptA.ok, attemptB.ok, "Exactly one 30k deduction out of 50k balance must succeed");
  assert.equal((await store.getUserProfile(uid))?.depositBalance, 20_000);

  // 3. Finance summary excludes deposit top-ups and counts product purchases paid via deposit
  const products = await store.getProducts();
  const sampleProduct = { ...products[0], price: 20_000, costPrice: 12_000, modal: 12_000 };
  const productOrder: Order = {
    ...createOrderFromCart(
      `cart-${uid}`,
      [createCartItem(sampleProduct, 1)],
      { subtotal: 20_000, discountAmount: 0, total: 20_000, voucherId: null, voucherCode: null },
      { name: "Reseller Test", email: "reseller@example.com", whatsapp: "08123456789" },
    ),
    paymentMethod: "DEPOSIT",
    status: "success",
    verificationStatus: "payment_verified",
    deliveryStatus: "delivered",
    fulfillmentStatus: "delivered",
    salesChannel: "reseller",
    orderType: "product_purchase",
    depositDeductedAmount: 20_000,
    createdAt: "2026-11-26T00:00:00.000Z",
  };
  const summary = buildRevenueSummaryFromOrders([
    { ...firstCredit.body.order, createdAt: "2026-11-26T00:00:00.000Z" },
    productOrder,
  ]);
  assert.equal(summary.successfulOrderCount, 1);
  assert.equal(summary.grossRevenue, 20_000);
  assert.equal(summary.totalProductCost, 12_000);
  assert.equal(summary.grossProfit, 8_000);
}

if (require.main === module) {
  runDepositFlowSelfCheck()
    .then(() => {
      console.log("deposit-flow self-check passed");
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
