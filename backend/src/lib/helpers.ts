import { calculateCart } from "../data";
import { adjustUserDepositBalance, withUserDepositLock } from "./deposit";
import { createId, normalizeComparableText, normalizeMerchantPan, nowIso } from "../lib/utils";
import type {
  AccountReleaser,
  DataStore,
  Mailer,
  OcrResult,
  OcrService,
  PaymentGateway,
} from "../services/store";
import type { DataStoreProvider } from "../services/firestore-toggle";
import type { VipSupplyService } from "../services/vipsupply-service";
import { createExternalSupplierOrder, fetchExternalSupplierProducts } from "../services/external-supplier-service";
import type {
  AuthenticatedUser,
  Cart,
  CartItem,
  DeliveredAccount,
  DeliveredCredential,
  InventoryAccount,
  Order,
  PaymentProof,
  PaymentSessionArchive,
  PaymentSession,
  PaymentGatewayProvider,
  Product,
  Voucher,
  ViewerRole,
} from "../types";
import {
  hasFinanceRelevantOrderChange,
  markAdminFinanceAnalyticsStale,
  scheduleAdminFinanceAnalyticsRebuild,
} from "../services/admin-finance";
import { normalizeOrder } from "./order-state";

export type Runtime = {
  mode: "production" | "sandbox";
  dataStoreProvider: DataStoreProvider;
  accountReleaser: AccountReleaser;
  vipsupplyService?: VipSupplyService;
  store: DataStore;
  mailer: Mailer;
  ocrService: OcrService;
  paymentGateway: PaymentGateway;
};

export function serializeError(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  return "Unknown server error";
}

export async function getState(runtime: Runtime) {
  return runtime.store.getState();
}

export function findProduct(products: Product[], productId: string) {
  return products.find((product) => product.id === productId);
}

export function applyViewerRoleToProduct(product: Product, viewerRole: ViewerRole) {
  if (viewerRole === "reseller" && Number.isFinite(product.resellerPrice) && (product.resellerPrice ?? 0) > 0) {
    return {
      ...product,
      price: Number((product.resellerPrice ?? product.price).toFixed(2)),
      compareAtPrice:
        product.compareAtPrice > (product.resellerPrice ?? product.price)
          ? product.compareAtPrice
          : Number((product.resellerPrice ?? product.price).toFixed(2)),
    };
  }

  return {
    ...product,
    resellerPrice: product.resellerPrice ?? null,
  };
}

export function applyViewerRoleToProducts(products: Product[], viewerRole: ViewerRole) {
  return products.map((product) => applyViewerRoleToProduct(product, viewerRole));
}

export function resolveStorefrontViewerRole(
  viewerRole: ViewerRole,
  audience: "public" | "reseller" = "public",
) {
  if (audience === "reseller") {
    return "reseller" as const;
  }

  if (viewerRole === "reseller") {
    return "reseller" as const;
  }

  return viewerRole;
}

export function getAvailableStock(product: Product) {
  if (product.stockSource === "api") {
    return Math.max(999, Math.floor(Number(product.stockCount) || 0) || 999);
  }
  return Math.max(0, Math.floor(Number(product.stockCount) || 0));
}

export function findStockIssue(items: Array<{ product: Product; quantity: number }>) {
  return items.find(({ product, quantity }) => {
    if (product.stockSource === "api") {
      return false;
    }
    const availableStock = getAvailableStock(product);
    return availableStock < 1 || quantity > availableStock;
  });
}

export async function validateApiProductsAvailability(
  runtime: Runtime,
  items: Array<{ product: Product; quantity: number }>,
  options?: { forceRefresh?: boolean },
): Promise<string | null> {
  const apiItems = items.filter(({ product }) => product.stockSource === "api");
  if (apiItems.length === 0) {
    return null;
  }

  const configuredSuppliers = await runtime.store.getExternalSuppliers();
  const enabledSuppliers = configuredSuppliers.filter((entry) => entry.enabled);
  const catalogBySupplierId = new Map<
    string,
    Awaited<ReturnType<typeof fetchExternalSupplierProducts>>
  >();

  for (const { product, quantity } of apiItems) {
    const matchedSupplier = product.apiSupplierId
      ? enabledSuppliers.find((entry) => entry.id === product.apiSupplierId) ?? null
      : enabledSuppliers[0] ?? null;

    if (!matchedSupplier) {
      if (runtime.vipsupplyService?.isEnabled()) {
        continue;
      }
      return `Produk ${product.name} sedang tidak tersedia saat ini.`;
    }

    if (matchedSupplier.provider !== "rofers" && matchedSupplier.provider !== "preflix") {
      continue;
    }

    let catalogResult = catalogBySupplierId.get(matchedSupplier.id);
    if (!catalogResult) {
      catalogResult = await fetchExternalSupplierProducts(matchedSupplier, "", {
        forceRefresh: options?.forceRefresh,
      });
      catalogBySupplierId.set(matchedSupplier.id, catalogResult);
    }

    if (!catalogResult.ok) {
      return `Produk ${product.name} sedang dalam gangguan layanan. Silakan coba beberapa saat lagi.`;
    }

    const apiSku = product.apiProductId?.trim() || product.id;
    const remoteProduct = catalogResult.products.find((entry) => entry.id === apiSku);
    const hasCompleteList = matchedSupplier.provider !== "rofers" || catalogResult.products.length < 50;

    if (!remoteProduct) {
      if (hasCompleteList) {
        return `Stok ${product.name} sedang tidak tersedia saat ini.`;
      }
      continue;
    }

    if (remoteProduct.stock < Math.max(1, quantity)) {
      return remoteProduct.stock < 1
        ? `Stok ${product.name} sedang habis.`
        : `Stok ${product.name} hanya tersisa ${remoteProduct.stock}.`;
    }
  }

  return null;
}

export function buildStockIssueMessage(product: Product, quantity: number) {
  const availableStock = getAvailableStock(product);

  if (availableStock < 1) {
    return `Produk ${product.name} stok habis dan tidak bisa di-checkout.`;
  }

  return `Produk ${product.name} hanya tersedia ${availableStock}, jadi jumlah ${quantity} tidak bisa di-checkout.`;
}

export function recalculateCartItems(items: CartItem[]) {
  return items.map((item) => ({
    ...item,
    lineTotal: Number(((item.product?.price ?? 0) * item.quantity).toFixed(2)),
  }));
}

export function syncCartItemsWithProducts(items: CartItem[], products: Product[]) {
  return items.flatMap((item) => {
    const latestProduct = findProduct(products, item.productId);
    if (!latestProduct) {
      return [];
    }

    return [
      {
        ...item,
        product: latestProduct,
        lineTotal: Number((latestProduct.price * item.quantity).toFixed(2)),
      },
    ];
  });
}

export function hasSuspiciousEditingMarkers(text: string) {
  const normalized = normalizeComparableText(text);
  const markers = [
    "EDIT", "CANVA", "PHOTOSHOP", "CAPCUT", "SNAPSEED", "MANUAL",
    "PICSART", "INSHOT", "LIGHTROOM", "PHONTO", "POLISH", "RETOUCH",
    "WATERMARK", "IBISPAINT", "IBIS PAINT", "PIXELLAB", "RETOUCH",
    "REMOVE BG", "TEMPLATE"
  ];
  return markers.some((marker) => normalized.includes(marker));
}

export function parseProofTimestamp(value: string | null) {
  if (!value) {
    return null;
  }

  // OCR timestamps often come without a timezone marker. Treat them as a local
  // wall-clock reading and only use them when they are parseable, not as a
  // strict window gate for verification.
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function buildComparableTokens(value: string) {
  return value
    .toUpperCase()
    .split(/[^A-Z0-9]+/g)
    .map((part) => part.trim())
    .filter((part) => part.length >= 3);
}

export function evaluatePaymentProof(
  paymentSession: PaymentSession,
  proof: PaymentProof,
  ocr: OcrResult,
  options?: {
    verificationStartedAt?: string | null;
  },
) {
  const normalizedProofText = normalizeComparableText(ocr.extractedText);
  const normalizedExpectedMerchantName = normalizeComparableText(
    paymentSession.expectedMerchantName,
  );
  const normalizedExpectedMerchantCity = normalizeComparableText(
    paymentSession.expectedMerchantCity,
  );
  const normalizedDetectedMerchantName = normalizeComparableText(ocr.detectedMerchantName);
  const normalizedDetectedMerchantCity = normalizeComparableText(ocr.detectedMerchantCity);
  const detectedTimestamp = parseProofTimestamp(ocr.detectedTimestamp);
  const riskFlags: string[] = [];
  const uploadRecordedAt = parseProofTimestamp(proof.createdAt);
  const verificationStartedAt = parseProofTimestamp(options?.verificationStartedAt ?? null);
  const sessionCreatedAt = parseProofTimestamp(paymentSession.createdAt);
  const expectedMerchantTokens = buildComparableTokens(paymentSession.expectedMerchantName);
  const detectedMerchantTokens = buildComparableTokens(ocr.detectedMerchantName ?? "");
  const proofTextTokens = buildComparableTokens(ocr.extractedText);
  const sharedMerchantTokenCount = expectedMerchantTokens.filter((token) =>
    detectedMerchantTokens.includes(token),
  ).length;
  const sharedMerchantProofTokenCount = expectedMerchantTokens.filter((token) =>
    proofTextTokens.includes(token),
  ).length;
  const merchantTokenOverlapMatched =
    expectedMerchantTokens.length > 0 &&
    sharedMerchantTokenCount >= Math.max(1, Math.ceil(expectedMerchantTokens.length / 2));
  const merchantProofTokenOverlapMatched =
    expectedMerchantTokens.length > 0 &&
    sharedMerchantProofTokenCount >= Math.max(1, Math.ceil(expectedMerchantTokens.length / 2));
  const expectedMerchantPan = normalizeMerchantPan(paymentSession.expectedMerchantPan);
  const detectedMerchantPan = normalizeMerchantPan(ocr.extractedMerchantPan);
  const merchantPanMatched =
    Boolean(expectedMerchantPan) &&
    Boolean(detectedMerchantPan) &&
    expectedMerchantPan === detectedMerchantPan;

  const amountMatched = ocr.detectedAmount === paymentSession.expectedAmount;
  const merchantNameMatched =
    normalizedExpectedMerchantName.length === 0 ||
    normalizedDetectedMerchantName === normalizedExpectedMerchantName ||
    normalizedProofText.includes(normalizedExpectedMerchantName) ||
    normalizedExpectedMerchantName.includes(normalizedDetectedMerchantName) ||
    normalizedDetectedMerchantName.includes(normalizedExpectedMerchantName) ||
    merchantTokenOverlapMatched ||
    merchantProofTokenOverlapMatched ||
    merchantPanMatched;

  const merchantCityMatched =
    normalizedExpectedMerchantCity.length === 0 ||
    normalizedDetectedMerchantCity === normalizedExpectedMerchantCity ||
    normalizedProofText.includes(normalizedExpectedMerchantCity);

  console.log("Evaluating Payment Proof:", {
    orderId: paymentSession.id,
    expectedAmount: paymentSession.expectedAmount,
    detectedAmount: ocr.detectedAmount,
    amountMatched,
    expectedMerchant: normalizedExpectedMerchantName,
    detectedMerchant: normalizedDetectedMerchantName,
    merchantNameMatched,
    expectedMerchantTokens,
    detectedMerchantTokens,
    proofTextTokens,
    merchantPanMatched,
    expectedCity: normalizedExpectedMerchantCity,
    detectedCity: normalizedDetectedMerchantCity,
    merchantCityMatched,
    detectedTimestamp: detectedTimestamp?.toISOString(),
    uploadRecordedAt: uploadRecordedAt?.toISOString(),
    verificationStartedAt: verificationStartedAt?.toISOString(),
  });

  if (ocr.detectedAmount == null) {
    riskFlags.push("amount_not_found");
  } else if (!amountMatched) {
    riskFlags.push("amount_mismatch");
  }

  if (!merchantNameMatched) {
    riskFlags.push("merchant_name_mismatch");
  }

  if (normalizedExpectedMerchantCity.length > 0 && !merchantCityMatched) {
    riskFlags.push("merchant_city_mismatch");
  }

  if (!ocr.detectedTimestamp) {
    riskFlags.push("timestamp_not_found");
  } else if (!detectedTimestamp) {
    riskFlags.push("timestamp_unreadable");
  } else {
    if (
      sessionCreatedAt &&
      detectedTimestamp.getTime() < sessionCreatedAt.getTime() - (2 * 60 * 60 * 1000)
    ) {
      riskFlags.push("timestamp_far_before_session");
    }
  }

  if (proof.fileName.toLowerCase().includes("edit")) {
    riskFlags.push("suspicious_filename");
  }

  if (hasSuspiciousEditingMarkers(ocr.extractedText)) {
    riskFlags.push("suspicious_edit_markers");
  }

  if (normalizedProofText.length < 15) { // Reduced from 30
    riskFlags.push("ocr_text_too_short");
  }

  const strongMerchantEvidence =
    merchantNameMatched || merchantPanMatched || merchantProofTokenOverlapMatched;
  const allCoreSignalsMatched = amountMatched && strongMerchantEvidence;
  const autoVerifyBlockingFlags = riskFlags.filter(
    (flag) =>
      ![
        "merchant_city_mismatch",
        "timestamp_not_found",
        "timestamp_unreadable",
        "timestamp_far_before_session",
        "ocr_text_too_short",
      ].includes(flag),
  );

  // Lenient auto verification: exact amount plus strong merchant evidence is enough,
  // while timestamp/city remain supporting signals.
  const amountFieldConfidence = ocr.diagnostics?.fieldSources.amount?.confidence ?? null;
  const detectedReference = ocr.detectedReference?.trim() ?? "";
  const clearlyWrongHighConfidenceAmount =
    ocr.detectedAmount != null &&
    !amountMatched &&
    amountFieldConfidence === "high" &&
    normalizedProofText.length >= 15;
  const reviewStatus: "auto_verified" | "needs_review" | "rejected" =
    allCoreSignalsMatched && autoVerifyBlockingFlags.length === 0
      ? "auto_verified"
      : clearlyWrongHighConfidenceAmount || detectedReference === "DUPLICATE_REFERENCE"
        ? "rejected"
        : "needs_review";

  const verificationResult: "matched" | "needs_review" | "mismatched" | "pending" =
    reviewStatus === "auto_verified"
      ? "matched"
      : reviewStatus === "needs_review"
        ? "needs_review"
        : "mismatched";

  return {
    amountMatched,
    merchantNameMatched,
    merchantCityMatched,
    riskFlags,
    reviewStatus,
    verificationResult,
  };
}

export function isRecoverableVerifiedOrder(
  paymentSession: PaymentSession,
  proof: PaymentProof | null,
  order: Order,
) {
  if (!proof) {
    return false;
  }

  if (["refund", "needs_review", "rejected_proof", "failed_verification", "expired"].includes(order.status)) {
    return false;
  }

  if (["needs_review", "rejected_proof", "failed_verification", "expired"].includes(paymentSession.status)) {
    return false;
  }

  if (order.status === "payment_verified" || order.status === "delivery_in_progress") {
    return true;
  }

  return (
    (paymentSession.reviewStatus === "auto_verified" || paymentSession.reviewStatus === "approved") &&
    (proof.verificationResult === "matched" || proof.verificationResult === "approved")
  );
}

export function isReservedPaymentSession(session: PaymentSession) {
  if (["payment_verified", "rejected_proof", "failed_verification", "expired"].includes(session.status)) {
    return false;
  }

  return new Date(session.expiresAt).getTime() >= Date.now();
}

function roundMoney(value: number) {
  return Math.max(1, Math.round(value));
}

export function buildUniquePaymentAmount(paymentSessions: PaymentSession[], baseAmount: number) {
  const normalizedBaseAmount = roundMoney(Math.max(1, baseAmount));
  const reservedCodes = new Set(
    paymentSessions
      .filter(
        (session) =>
          Math.round(session.baseAmount) === normalizedBaseAmount && isReservedPaymentSession(session),
      )
      .map((session) => session.uniqueCode)
      .filter((code) => typeof code === "number" && Number.isInteger(code) && code > 0),
  );

  const availableCodes: number[] = [];

  for (let uniqueCode = 1; uniqueCode <= 99; uniqueCode += 1) {
    if (!reservedCodes.has(uniqueCode)) {
      availableCodes.push(uniqueCode);
    }
  }

  let finalUniqueCode: number;
  if (availableCodes.length > 0) {
    const randomIndex = Math.floor(Math.random() * availableCodes.length);
    finalUniqueCode = availableCodes[randomIndex];
  } else {
    finalUniqueCode = 99;
  }

  return {
    baseAmount: normalizedBaseAmount,
    serviceFee: 0,
    uniqueCode: finalUniqueCode,
    payableAmount: roundMoney(normalizedBaseAmount + finalUniqueCode),
  };
}

export function calculatePakasirServiceFee(baseAmount: number) {
  const normalizedBaseAmount = roundMoney(Math.max(1, baseAmount));

  if (normalizedBaseAmount > 105_000) {
    return Math.ceil(normalizedBaseAmount * 0.01) + 2;
  }

  return Math.ceil(normalizedBaseAmount * 0.007 + 310) + 2;
}

export function isKitapayChargeFeeToCustomerEnabled() {
  const raw = String(process.env.KITAPAY_CHARGE_FEE_TO_CUSTOMER ?? "true").trim().toLowerCase();
  return !["false", "0", "no", "n", "off", "disabled"].includes(raw);
}

export function calculateKitapayServiceFee(baseAmount: number) {
  if (!isKitapayChargeFeeToCustomerEnabled()) {
    return 0;
  }

  const normalizedBaseAmount = roundMoney(Math.max(0, baseAmount));
  if (normalizedBaseAmount === 0) {
    return 0;
  }

  // Tier 1 (Mikro & Standar): Rp 1 - Rp 100.000 (Flat Rp 1.500)
  if (normalizedBaseAmount <= 100_000) {
    return 1500;
  }

  // Tier 2 (Reguler): Di atas Rp 100.000 (1.5% Gross-up)
  const total = Math.ceil(normalizedBaseAmount / 0.985);
  return total - normalizedBaseAmount;
}

export function buildExternalGatewayPaymentAmount(provider: PaymentGatewayProvider, baseAmount: number) {
  const normalizedBaseAmount = roundMoney(Math.max(1, baseAmount));
  let serviceFee = 0;
  if (provider === "pakasir") {
    serviceFee = calculatePakasirServiceFee(normalizedBaseAmount);
  } else if (provider === "kitapay") {
    serviceFee = calculateKitapayServiceFee(normalizedBaseAmount);
  }

  return {
    baseAmount: normalizedBaseAmount,
    serviceFee,
    uniqueCode: serviceFee,
    payableAmount: roundMoney(normalizedBaseAmount + serviceFee),
  };
}

export function createOrderFromCart(
  cartId: string,
  items: CartItem[],
  pricing: {
    subtotal: number;
    discountAmount: number;
    total: number;
    voucherId?: string | null;
    voucherCode?: string | null;
  },
  customerProfile: {
    name?: string | null;
    email: string;
    whatsapp?: string | null;
  },
): Order {
  return {
    id: createId("order"),
    cartId,
    createdAt: nowIso(),
    customerName: customerProfile.name?.trim() || null,
    customerEmail: customerProfile.email,
    customerWhatsapp: customerProfile.whatsapp?.trim() || null,
    paymentMethod: "QRIS",
    paymentSessionId: null,
    qrisSourceId: null,
    proofId: null,
    voucherId: pricing.voucherId ?? null,
    voucherCode: pricing.voucherCode ?? null,
    subtotal: pricing.subtotal,
    discountAmount: pricing.discountAmount,
    total: pricing.total,
    items,
    status: "awaiting_payment",
    verificationStatus: "pending_payment",
    deliveryStatus: "queued",
    deliveryEmail: customerProfile.email,
    deliveredAccounts: [],
    deliveredCredentials: [],
    productRatings: [],
    emailSentAt: null,
    verificationMessage: null,
    fulfillmentStatus: "pending",
    claimedInventoryIds: [],
    recoveryAttemptCount: 0,
    lastRecoveryError: null,
    lastRecoveryAt: null,
    voucherUsageRecordedAt: null,
    purchaseCountRecordedAt: null,
    orderType: "product_purchase",
    resellerDurationDays: null,
  };
}

function roundVoucherMoney(value: number) {
  return Math.max(0, Number(value.toFixed(2)));
}

export function normalizeVoucherCode(value: string) {
  return value.trim().toUpperCase();
}

export function calculateVoucherDiscount(voucher: Voucher, subtotal: number) {
  if (!voucher.active) {
    throw new Error("Voucher sedang tidak aktif.");
  }

  if (voucher.usageLimit != null && voucher.usedCount >= voucher.usageLimit) {
    throw new Error("Voucher sudah mencapai batas penggunaan.");
  }

  if (subtotal < voucher.minSubtotal) {
    throw new Error(`Voucher hanya berlaku minimal belanja ${voucher.minSubtotal.toLocaleString("id-ID")}.`);
  }

  const rawDiscount =
    voucher.type === "percentage"
      ? (subtotal * voucher.value) / 100
      : voucher.value;
  const cappedDiscount =
    voucher.maxDiscount != null ? Math.min(rawDiscount, voucher.maxDiscount) : rawDiscount;
  const discountAmount = roundVoucherMoney(Math.min(subtotal, Math.max(0, cappedDiscount)));

  if (discountAmount <= 0) {
    throw new Error("Voucher tidak menghasilkan potongan untuk transaksi ini.");
  }

  return discountAmount;
}

function roundProductRating(value: number) {
  return Math.round(value * 10) / 10;
}

export async function incrementSuccessfulProductPurchases(runtime: Runtime, order: Order) {
  if (runtime.mode === "sandbox") {
    return;
  }

  const products = await runtime.store.getProducts();
  const quantityByProductId = order.items.reduce<Map<string, number>>((accumulator, item) => {
    accumulator.set(item.productId, (accumulator.get(item.productId) ?? 0) + item.quantity);
    return accumulator;
  }, new Map());

  await Promise.all(
    [...quantityByProductId.entries()].map(async ([productId, quantity]) => {
      const product = products.find((entry) => entry.id === productId);
      if (!product) {
        return;
      }

      await runtime.store.saveProduct({
        ...product,
        purchaseCount: Math.max(0, Math.floor(product.purchaseCount ?? 0) + quantity),
      });
    }),
  );
}

export async function applyProductRating(
  runtime: Runtime,
  order: Order,
  productId: string,
  rating: number,
) {
  if (runtime.mode === "sandbox") {
    throw new Error("Sandbox orders cannot submit live product ratings.");
  }

  const product = (await runtime.store.getProducts()).find((entry) => entry.id === productId);
  if (!product) {
    throw new Error("Product not found.");
  }

  const currentReviewCount = Math.max(0, Math.floor(product.reviewCount ?? 0));
  const nextReviewCount = currentReviewCount + 1;
  const currentRatingTotal = Number(product.rating ?? 0) * currentReviewCount;
  const nextRating = roundProductRating((currentRatingTotal + rating) / nextReviewCount);

  const nextProduct = {
    ...product,
    rating: nextRating,
    reviewCount: nextReviewCount,
  };
  const nextOrder: Order = {
    ...order,
    productRatings: [
      ...(order.productRatings ?? []),
      {
        productId,
        rating,
        createdAt: nowIso(),
      },
    ],
  };

  await Promise.all([
    runtime.store.saveProduct(nextProduct),
    runtime.store.saveOrder(nextOrder),
  ]);

  return {
    product: nextProduct,
    order: nextOrder,
  };
}

export function createCheckoutItemsFromRequest(
  products: Product[],
  checkoutItems: Array<{ productId: string; quantity: number }>,
) {
  return checkoutItems.flatMap((entry) => {
    const product = findProduct(products, entry.productId);
    if (!product) {
      return [];
    }

    return [
      {
        id: `checkout-${product.id}`,
        productId: product.id,
        quantity: Math.max(1, Math.floor(entry.quantity)),
        lineTotal: Number((product.price * Math.max(1, Math.floor(entry.quantity))).toFixed(2)),
        product,
      },
    ];
  });
}

export function removeOrderedItemsFromCart(cartItems: CartItem[], orderedItems: CartItem[]) {
  const orderedByProduct = new Map<string, number>();

  for (const item of orderedItems) {
    orderedByProduct.set(item.productId, (orderedByProduct.get(item.productId) ?? 0) + item.quantity);
  }

  return cartItems.flatMap((item) => {
    const orderedQuantity = orderedByProduct.get(item.productId) ?? 0;
    if (orderedQuantity <= 0) {
      return [item];
    }

    const remainingQuantity = item.quantity - orderedQuantity;
    if (remainingQuantity <= 0) {
      return [];
    }

    return [
      {
        ...item,
        quantity: remainingQuantity,
        lineTotal: Number(((item.product?.price ?? 0) * remainingQuantity).toFixed(2)),
      },
    ];
  });
}

function getRequiredQuantitiesByProduct(items: CartItem[]) {
  const requiredByProduct = new Map<string, number>();

  for (const item of items) {
    requiredByProduct.set(
      item.productId,
      (requiredByProduct.get(item.productId) ?? 0) + Math.max(1, Math.floor(item.quantity)),
    );
  }

  return requiredByProduct;
}

function hasReservedAccountsForItems(accounts: InventoryAccount[], items: CartItem[]) {
  const reservedByProduct = new Map<string, number>();

  for (const account of accounts) {
    reservedByProduct.set(account.productId, (reservedByProduct.get(account.productId) ?? 0) + 1);
  }

  for (const [productId, requiredQuantity] of getRequiredQuantitiesByProduct(items)) {
    if ((reservedByProduct.get(productId) ?? 0) < requiredQuantity) {
      return false;
    }
  }

  return true;
}

export async function persistOrder(runtime: Runtime, order: Order) {
  const previousOrder = await runtime.store.getOrderById(order.id);
  const nextOrder = normalizeOrder(order);
  await runtime.store.saveOrder(nextOrder);

  if (hasFinanceRelevantOrderChange(previousOrder, nextOrder)) {
    void scheduleAdminFinanceAnalyticsRebuild(runtime.mode).catch(async (error) => {
      console.error("[admin-finance] Failed to rebuild analytics after order save:", error);
      await markAdminFinanceAnalyticsStale(runtime.mode, serializeError(error));
    });
  }

  return nextOrder;
}

export function archivePaymentSession(session: PaymentSession): PaymentSessionArchive {
  const {
    gatewayPaymentUrl: _gatewayPaymentUrl,
    gatewayStatusUrl: _gatewayStatusUrl,
    qrImageDataUrl: _qrImageDataUrl,
    qrPayload: _qrPayload,
    ...compactSession
  } = session;

  return {
    ...compactSession,
    archivedAt: nowIso(),
  };
}

export function restoreArchivedPaymentSession(order: Order): PaymentSession | null {
  const archive = order.paymentSessionArchive;
  if (!archive) {
    return null;
  }

  return {
    ...archive,
    gatewayPaymentUrl: null,
    gatewayStatusUrl: null,
    qrImageDataUrl: "",
    qrPayload: "",
    mode: archive.mode ?? order.mode,
  };
}

export async function archiveAndDeletePaymentSession(runtime: Runtime, session: PaymentSession, order: Order) {
  const archivedOrder = await persistOrder(runtime, {
    ...order,
    paymentSessionArchive: archivePaymentSession(session),
  });
  await runtime.store.deletePaymentSession(session.id);
  return archivedOrder;
}

export async function finalizeSuccessfulOrder(
  runtime: Runtime,
  currentCart: Cart,
  paymentSession: PaymentSession,
  order: Order,
  proof: PaymentProof,
) {
  const normalizedOrder = normalizeOrder(order);

  async function saveRecoveryOrder(nextOrder: Order) {
    return persistOrder(runtime, {
      ...normalizeOrder(nextOrder),
      recoveryAttemptCount: Math.max(0, Number(normalizedOrder.recoveryAttemptCount ?? 0)) + 1,
      lastRecoveryAt: nowIso(),
    });
  }

  async function incrementVoucherUsageIfNeeded(targetOrder: Order) {
    const nextOrder = normalizeOrder(targetOrder);
    if (!nextOrder.voucherId || nextOrder.voucherUsageRecordedAt) {
      return nextOrder;
    }

    const vouchers = await runtime.store.getVouchers();
    const currentVoucher = vouchers.find((entry) => entry.id === nextOrder.voucherId);
    if (!currentVoucher) {
      return nextOrder;
    }

    await runtime.store.saveVoucher({
      ...currentVoucher,
      usedCount: Math.max(0, currentVoucher.usedCount) + 1,
      updatedAt: nowIso(),
    });

    return persistOrder(runtime, {
      ...nextOrder,
      voucherUsageRecordedAt: nowIso(),
    });
  }

  async function incrementPurchaseCountIfNeeded(targetOrder: Order) {
    const nextOrder = normalizeOrder(targetOrder);
    if (nextOrder.mode === "sandbox" || nextOrder.purchaseCountRecordedAt) {
      return nextOrder;
    }

    await incrementSuccessfulProductPurchases(runtime, nextOrder);
    return persistOrder(runtime, {
      ...nextOrder,
      purchaseCountRecordedAt: nowIso(),
    });
  }

  async function sendOrderEmailIfNeeded(targetOrder: Order, html: string, subject: string) {
    const nextOrder = normalizeOrder(targetOrder);
    if (nextOrder.emailSentAt) {
      return nextOrder;
    }

    await runtime.mailer.send({
      to: nextOrder.customerEmail,
      subject,
      html,
    });

    return persistOrder(runtime, {
      ...nextOrder,
      emailSentAt: nowIso(),
    });
  }

  function buildDeliveredAccountText(credential: DeliveredCredential) {
    const lines: string[] = [];
    const normalizedUsername = credential.username?.trim() ?? "";
    const normalizedEmail = credential.email.trim();
    const normalizedPassword = credential.password.trim();
    const normalizedInviteLink = credential.inviteLink?.trim() ?? "";
    const normalizedDescription = credential.description?.trim() ?? "";
    const normalizedSoldAt = credential.soldAt?.trim() ?? "";

    if (normalizedUsername) {
      lines.push(`Username: ${normalizedUsername}`);
    }

    if (normalizedEmail && normalizedEmail !== normalizedUsername) {
      lines.push(`Email: ${normalizedEmail}`);
    } else if (!normalizedUsername && normalizedEmail) {
      lines.push(`Email / Username: ${normalizedEmail}`);
    }

    if (normalizedPassword) {
      lines.push(`Password: ${normalizedPassword}`);
    }

    if (normalizedInviteLink) {
      lines.push(`Link Invite: ${normalizedInviteLink}`);
    }

    if (normalizedDescription) {
      lines.push(`Deskripsi: ${normalizedDescription}`);
    }

    if (normalizedSoldAt) {
      lines.push(`Tanggal referensi: ${normalizedSoldAt}`);
    }

    return lines.join("\n");
  }

  async function buildDeliveredPayload(accounts: {
    productId: string;
    email: string;
    password: string;
    inviteLink?: string | null;
    username?: string | null;
    description?: string | null;
    soldAt?: string | null;
  }[]) {
    const products = await runtime.store.getProducts();
    const productById = new Map(products.map((product) => [product.id, product] as const));

    const deliveredCredentials: DeliveredCredential[] = accounts.map((account) => {
      const productOutputDescription = productById.get(account.productId)?.outputDescription?.trim() ?? "";
      return {
        ...account,
        description: productOutputDescription || account.description || null,
      };
    });

    const deliveredAccounts: DeliveredAccount[] = deliveredCredentials.map((credential) => ({
      productId: credential.productId,
      account: buildDeliveredAccountText(credential),
    }));

    return {
      deliveredCredentials,
      deliveredAccounts,
    };
  }

  async function finalizeSuccessState(targetOrder: Order, targetSession: PaymentSession, targetProof: PaymentProof) {
    const nextOrder = normalizeOrder(targetOrder);
    const successfulSession: PaymentSession = {
      ...targetSession,
      status: "payment_verified",
      reviewStatus: targetProof.reviewStatus === "approved" ? "approved" : "auto_verified",
    };

    await Promise.all([
      runtime.store.savePaymentProof(targetProof),
      runtime.store.savePaymentSession(successfulSession),
      persistOrder(runtime, nextOrder),
    ]);

    let settledOrder = await incrementVoucherUsageIfNeeded(nextOrder);
    settledOrder = await incrementPurchaseCountIfNeeded(settledOrder);

    const nextCart =
      settledOrder.cartId === currentCart.id
        ? calculateCart(removeOrderedItemsFromCart(currentCart.items, settledOrder.items), currentCart.id)
        : currentCart;
    const nextCartSavePromise =
      settledOrder.cartId.startsWith("cart-")
        ? runtime.store.setScopedCart(settledOrder.cartId.slice(5), nextCart)
        : runtime.store.setCart(nextCart);
    await nextCartSavePromise;

    const emailedOrder = await sendOrderEmailIfNeeded(
      settledOrder,
      (settledOrder.deliveredAccounts ?? [])
        .map((account) => `${account.productId}: ${account.account}`)
        .join("<br/>"),
      `Nexora access delivery for ${settledOrder.id}`,
    );
    const archivedOrder = await archiveAndDeletePaymentSession(runtime, successfulSession, emailedOrder);

    return {
      paymentProof: targetProof,
      paymentSession: successfulSession,
      order: archivedOrder,
    };
  }

  if (normalizedOrder.orderType === "reseller_upgrade") {
    const existingProfile = normalizedOrder.customerUserId
      ? await runtime.store.getUserProfile(normalizedOrder.customerUserId)
      : null;
    const durationDays = Math.max(1, Math.floor(Number(normalizedOrder.resellerDurationDays ?? 0) || 0));
    const activationStartTime =
      existingProfile?.role === "reseller" &&
        existingProfile.resellerExpiresAt &&
        new Date(existingProfile.resellerExpiresAt).getTime() > Date.now()
        ? new Date(existingProfile.resellerExpiresAt).getTime()
        : Date.now();
    const activatedAt = nowIso();
    const expiresAt = new Date(activationStartTime + durationDays * 24 * 60 * 60 * 1000).toISOString();

    if (normalizedOrder.customerUserId) {
      await runtime.store.setUserRole(normalizedOrder.customerUserId, "reseller", {
        resellerActivatedAt: activatedAt,
        resellerExpiresAt: expiresAt,
      });
    }

    const successfulSession: PaymentSession = {
      ...paymentSession,
      status: "payment_verified",
      reviewStatus: proof.reviewStatus === "approved" ? "approved" : "auto_verified",
    };
    const successfulOrder: Order = {
      ...normalizedOrder,
      status: "success",
      verificationStatus: "payment_verified",
      deliveryStatus: "delivered",
      fulfillmentStatus: "delivered",
      lastRecoveryError: null,
      verificationMessage: `Akses reseller aktif hingga ${expiresAt}.`,
    };

    await Promise.all([
      runtime.store.savePaymentProof(proof),
      runtime.store.savePaymentSession(successfulSession),
      persistOrder(runtime, successfulOrder),
    ]);

    let settledOrder = await incrementVoucherUsageIfNeeded(successfulOrder);
    settledOrder = await sendOrderEmailIfNeeded(
      settledOrder,
      `Akun reseller Anda aktif hingga ${expiresAt}.`,
      `Akses reseller aktif untuk ${settledOrder.id}`,
    );
    settledOrder = await archiveAndDeletePaymentSession(runtime, successfulSession, settledOrder);

    return {
      statusCode: 200,
      body: {
        paymentProof: proof,
        paymentSession: successfulSession,
        order: settledOrder,
      },
    };
  }

  if (normalizedOrder.orderType === "reseller_deposit") {
    const creditAmount = Math.max(
      0,
      Math.round(Number(normalizedOrder.depositTopUpAmount ?? normalizedOrder.subtotal ?? 0) || 0),
    );
    let updatedBalance = 0;
    let creditedAt = normalizedOrder.depositCreditedAt ?? null;

    if (normalizedOrder.customerUserId && creditAmount > 0) {
      await withUserDepositLock(normalizedOrder.customerUserId, async () => {
        const latestStoredOrder = await runtime.store.getOrderById(normalizedOrder.id);
        if (latestStoredOrder?.depositCreditedAt) {
          creditedAt = latestStoredOrder.depositCreditedAt;
          const profile = await runtime.store.getUserProfile(normalizedOrder.customerUserId!);
          updatedBalance = Math.max(0, Math.round(Number(profile?.depositBalance ?? 0) || 0));
          return;
        }

        const adjustment = await adjustUserDepositBalance(
          runtime,
          normalizedOrder.customerUserId!,
          creditAmount,
          normalizedOrder.customerEmail,
        );
        if (adjustment.ok) {
          updatedBalance = adjustment.balance;
          creditedAt = nowIso();
        }
      });
    }

    const formattedTopUp = `Rp${creditAmount.toLocaleString("id-ID")}`;
    const formattedBalance = `Rp${updatedBalance.toLocaleString("id-ID")}`;
    const successfulSession: PaymentSession = {
      ...paymentSession,
      status: "payment_verified",
      reviewStatus: proof.reviewStatus === "approved" ? "approved" : "auto_verified",
    };
    const successfulOrder: Order = {
      ...normalizedOrder,
      status: "success",
      verificationStatus: "payment_verified",
      deliveryStatus: "delivered",
      fulfillmentStatus: "delivered",
      depositTopUpAmount: creditAmount,
      depositCreditedAt: creditedAt ?? nowIso(),
      lastRecoveryError: null,
      verificationMessage: `Top up deposit ${formattedTopUp} berhasil masuk. Saldo deposit aktif: ${formattedBalance}.`,
    };

    await Promise.all([
      runtime.store.savePaymentProof(proof),
      runtime.store.savePaymentSession(successfulSession),
      persistOrder(runtime, successfulOrder),
    ]);

    let settledOrder = await sendOrderEmailIfNeeded(
      successfulOrder,
      `Top up saldo deposit reseller sebesar ${formattedTopUp} berhasil ditambahkan. Saldo saat ini: ${formattedBalance}.`,
      `Top up deposit reseller berhasil untuk ${successfulOrder.id}`,
    );
    settledOrder = await archiveAndDeletePaymentSession(runtime, successfulSession, settledOrder);

    return {
      statusCode: 200,
      body: {
        paymentProof: proof,
        paymentSession: successfulSession,
        order: settledOrder,
      },
    };
  }

  if (
    normalizedOrder.status === "success" &&
    ((normalizedOrder.deliveredAccounts?.length ?? 0) > 0 || normalizedOrder.deliveredCredentials.length > 0)
  ) {
    return {
      statusCode: 200,
      body: await finalizeSuccessState(normalizedOrder, paymentSession, proof),
    };
  }

  const verifyingSession: PaymentSession = {
    ...paymentSession,
    status: "payment_verified",
    reviewStatus: proof.reviewStatus === "approved" ? "approved" : "auto_verified",
  };
  await Promise.all([
    runtime.store.savePaymentProof(proof),
    runtime.store.savePaymentSession(verifyingSession),
  ]);

  const reservingOrder = await saveRecoveryOrder({
    ...normalizedOrder,
    status: "payment_verified",
    verificationStatus: "payment_verified",
    deliveryStatus: normalizedOrder.deliveryStatus === "unavailable" ? "queued" : normalizedOrder.deliveryStatus,
    fulfillmentStatus: "reserving_stock",
    lastRecoveryError: null,
  });

  const allProducts = await runtime.store.getProducts();
  const productMap = new Map(allProducts.map((p) => [p.id, p] as const));

  const apiItems = reservingOrder.items.filter((item) => productMap.get(item.productId)?.stockSource === "api");
  const databaseItems = reservingOrder.items.filter((item) => productMap.get(item.productId)?.stockSource !== "api");

  let reservedAccounts: InventoryAccount[] = [];
  if (databaseItems.length > 0) {
    reservedAccounts = (await runtime.store.getReservedInventoryForOrder(reservingOrder.id))
      .filter((account) => databaseItems.some((item) => item.productId === account.productId));
    if (!hasReservedAccountsForItems(reservedAccounts, databaseItems)) {
      const reservation = await runtime.store.reserveInventoryForOrder(reservingOrder.id, databaseItems);
      if (!reservation.ok) {
        const unavailableOrder = await saveRecoveryOrder({
          ...reservingOrder,
          status: "payment_verified",
          verificationStatus: "payment_verified",
          deliveryStatus: "unavailable",
          fulfillmentStatus: "failed",
          lastRecoveryError: reservation.message,
          verificationMessage: reservation.message,
        });
        return {
          statusCode: 409,
          body: {
            message: reservation.message,
            paymentProof: proof,
            paymentSession: verifyingSession,
            order: unavailableOrder,
          },
        };
      }

      // Add a small random delay and re-verify the reservation to catch race condition overwrites
      await new Promise((resolve) => setTimeout(resolve, 300 + Math.random() * 400));
      reservedAccounts = (await runtime.store.getReservedInventoryForOrder(reservingOrder.id))
        .filter((account) => databaseItems.some((item) => item.productId === account.productId));

      if (!hasReservedAccountsForItems(reservedAccounts, databaseItems)) {
        const unavailableOrder = await saveRecoveryOrder({
          ...reservingOrder,
          status: "payment_verified",
          verificationStatus: "payment_verified",
          deliveryStatus: "unavailable",
          fulfillmentStatus: "failed",
          lastRecoveryError: "Stok habis direbut oleh transaksi lain pada waktu bersamaan.",
          verificationMessage: "Stok habis direbut oleh transaksi lain pada waktu bersamaan.",
        });
        return {
          statusCode: 409,
          body: {
            message: "Stok habis direbut oleh transaksi lain pada waktu bersamaan.",
            paymentProof: proof,
            paymentSession: verifyingSession,
            order: unavailableOrder,
          },
        };
      }
    }
  }

  // Fulfill API items via configured External Supplier API (Rofers / Preflix / VIP Supply)
  const apiDeliveredCredentials: DeliveredCredential[] = [];
  const apiDeliveredAccounts: DeliveredAccount[] = [];
  let apiFailureMessage: string | null = null;

  if (apiItems.length > 0) {
    const targetNumber = reservingOrder.customerWhatsapp || reservingOrder.customerEmail || "081200000000";
    const configuredSuppliers = await runtime.store.getExternalSuppliers();
    const enabledSuppliers = configuredSuppliers.filter((entry) => entry.enabled);

    for (const item of apiItems) {
      const product = productMap.get(item.productId);
      const apiSku = product?.apiProductId?.trim() || product?.id || item.productId;
      const quantity = Math.max(1, item.quantity);

      const matchedSupplier = product?.apiSupplierId
        ? enabledSuppliers.find((entry) => entry.id === product.apiSupplierId) ?? null
        : enabledSuppliers[0] ?? null;

      if (matchedSupplier) {
        const result = await createExternalSupplierOrder(matchedSupplier, {
          localProductId: item.productId,
          localProductName: product?.name ?? "Akun Digital",
          outputDescription: product?.outputDescription ?? null,
          apiProductId: apiSku,
          quantity,
          orderId: reservingOrder.id,
          customerEmail: reservingOrder.customerEmail ?? null,
          customerWhatsapp: targetNumber,
        });

        if (!result.ok) {
          apiFailureMessage = `Gagal order ke ${matchedSupplier.name} (${product?.name ?? item.productId}): ${result.message}`;
          break;
        }

        apiDeliveredCredentials.push(...result.credentials);
        apiDeliveredAccounts.push(...result.accounts);
        continue;
      }

      if (!runtime.vipsupplyService || !runtime.vipsupplyService.isEnabled()) {
        apiFailureMessage = product?.apiSupplierId
          ? `Supplier API (${product.apiSupplierId}) tidak aktif atau tidak ditemukan.`
          : "Belum ada Supplier API aktif di Panel Admin (atau VIP Supply belum dikonfigurasi).";
        break;
      }

      const result = await runtime.vipsupplyService.createOrder({
        productId: apiSku,
        targetNumber,
        quantity,
      });

      if (!result.ok) {
        apiFailureMessage = `Gagal order ke VIP Supply (${product?.name ?? item.productId}): ${result.message}`;
        break;
      }

      const credText = result.credentials || "Pesanan diproses otomatis via VIP Supply.";
      let email = product?.name ?? "Akun Digital";
      let password = credText;
      const delimiterMatch = credText.match(/^([^:|,\s]+)[:|]([^\s]+)/);
      if (delimiterMatch) {
        email = delimiterMatch[1];
        password = delimiterMatch[2];
      }

      apiDeliveredCredentials.push({
        productId: item.productId,
        email,
        password,
        description: product?.outputDescription || `VIP Supply Order ID: ${result.orderId}`,
        soldAt: nowIso(),
      });
      apiDeliveredAccounts.push({
        productId: item.productId,
        account: credText,
      });
    }
  }

  if (apiFailureMessage) {
    const unavailableOrder = await saveRecoveryOrder({
      ...reservingOrder,
      status: "payment_verified",
      verificationStatus: "payment_verified",
      deliveryStatus: "unavailable",
      fulfillmentStatus: "failed",
      lastRecoveryError: apiFailureMessage,
      verificationMessage:
        "Pembayaran sudah diterima dan terverifikasi. Pesanan sedang diproses oleh admin.",
    });
    return {
      statusCode: 409,
      body: {
        message: apiFailureMessage,
        paymentProof: proof,
        paymentSession: verifyingSession,
        order: unavailableOrder,
      },
    };
  }

  const reservedInventoryIds = reservedAccounts.map((account) => account.id);
  const dbDeliveredPayload = await buildDeliveredPayload(
    reservedAccounts.map((account) => ({
      productId: account.productId,
      email: account.email,
      password: account.password,
      inviteLink: account.inviteLink ?? null,
      username: account.username ?? null,
      description: account.description ?? null,
      soldAt: account.soldAt ?? null,
    })),
  );

  const combinedDeliveredCredentials = [
    ...dbDeliveredPayload.deliveredCredentials,
    ...apiDeliveredCredentials,
  ];
  const combinedDeliveredAccounts = [
    ...dbDeliveredPayload.deliveredAccounts,
    ...apiDeliveredAccounts,
  ];

  const deliveryInProgressOrder = await saveRecoveryOrder({
    ...reservingOrder,
    status: "delivery_in_progress",
    verificationStatus: "payment_verified",
    deliveryStatus: "delivery_in_progress",
    fulfillmentStatus: "delivering",
    claimedInventoryIds: reservedInventoryIds,
    deliveredCredentials: combinedDeliveredCredentials,
    deliveredAccounts: combinedDeliveredAccounts,
    verificationMessage:
      proof.reviewStatus === "approved"
        ? "Pembayaran telah dikonfirmasi oleh admin. Pesanan Anda sedang disiapkan."
        : "Pembayaran berhasil dikonfirmasi. Pesanan Anda sedang disiapkan.",
  });

  if (databaseItems.length > 0) {
    await runtime.store.commitReservedInventoryForOrder(deliveryInProgressOrder.id);
  }

  const successfulOrder: Order = {
    ...deliveryInProgressOrder,
    status: "success",
    deliveryStatus: "delivered",
    fulfillmentStatus: "delivered",
    lastRecoveryError: null,
    verificationMessage:
      proof.reviewStatus === "approved"
        ? "Pembayaran telah dikonfirmasi oleh admin. Detail pesanan dan akses akun sudah tersedia."
        : "Pembayaran berhasil dikonfirmasi. Detail pesanan dan akses akun sudah tersedia.",
  };

  return {
    statusCode: 200,
    body: await finalizeSuccessState(successfulOrder, verifyingSession, proof),
  };
}

export async function finalizeGatewayPaidOrder(
  runtime: Runtime,
  paymentSession: PaymentSession,
  order: Order,
  options?: {
    status?: string | null;
    reference?: string | null;
  },
) {
  const proof: PaymentProof = {
    id: order.proofId ?? createId("gateway-proof"),
    orderId: order.id,
    imageDataUrl: "",
    fileName: `${paymentSession.paymentGateway ?? "gateway"}-callback.txt`,
    extractedMerchantPan: paymentSession.expectedMerchantPan || null,
    extractedText: `Payment confirmed by ${paymentSession.paymentGateway ?? "payment gateway"}.`,
    proofDetectedAmount: paymentSession.expectedAmount,
    proofDetectedMerchantName: paymentSession.expectedMerchantName || null,
    proofDetectedMerchantCity: paymentSession.expectedMerchantCity || null,
    proofDetectedTimestamp: nowIso(),
    proofDetectedReference: options?.reference ?? paymentSession.gatewayReference,
    riskFlags: [`gateway_${paymentSession.paymentGateway ?? "unknown"}_paid`],
    reviewStatus: "approved",
    verificationResult: "approved",
    createdAt: nowIso(),
    verifiedAt: nowIso(),
  };
  const verifiedSession: PaymentSession = {
    ...paymentSession,
    status: "payment_verified",
    reviewStatus: "approved",
    gatewayStatus: options?.status ?? "paid",
  };
  const currentCart = order.cartId.startsWith("cart-")
    ? await runtime.store.getScopedCart(order.cartId.slice(5))
    : await runtime.store.getCart();

  return finalizeSuccessfulOrder(
    runtime,
    currentCart,
    verifiedSession,
    {
      ...order,
      proofId: proof.id,
      status: "payment_verified",
      verificationStatus: "payment_verified",
      verificationMessage: "Pembayaran dikonfirmasi otomatis oleh payment gateway.",
    },
    proof,
  );
}
