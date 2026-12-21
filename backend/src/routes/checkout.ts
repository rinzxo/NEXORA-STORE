import { Router } from "express";
import { calculateCart } from "../data";
import { isOwner, isReseller, resolveRequestAuth, type RequestAuthContext } from "../lib/auth";
import {
  adjustUserDepositBalance,
  normalizeDepositBalance,
  withUserDepositLock,
} from "../lib/deposit";
import {
  checkCheckoutRateLimit,
  getClientIp,
  validateCheckoutCustomerInput,
} from "../lib/checkout-guard";
import {
  getPersistableImageDataUrl,
  normalizeBoundedText,
  validateImageDataUrl,
} from "../lib/request-guards";
import { subscribePaymentSessionChanged } from "../lib/payment-events";
import { createId, nowIso } from "../lib/utils";
import {
  applyViewerRoleToProducts,
  archiveAndDeletePaymentSession,
  buildExternalGatewayPaymentAmount,
  buildStockIssueMessage,
  calculateVoucherDiscount,
  createCheckoutItemsFromRequest,
  createOrderFromCart,
  evaluatePaymentProof,
  finalizeGatewayPaidOrder,
  finalizeSuccessfulOrder,
  findStockIssue,
  validateApiProductsAvailability,
  getState,
  isRecoverableVerifiedOrder,
  normalizeVoucherCode,
  persistOrder,
  recalculateCartItems,
  restoreArchivedPaymentSession,
  resolveStorefrontViewerRole,
  serializeError,
  syncCartItemsWithProducts,
  type Runtime,
} from "../lib/helpers";
import type { Order, PaymentProof, PaymentSession, Product } from "../types";

const verifyingPaymentSessionIds = new Set<string>();
const LATE_PROOF_AFTER_EXPIRY_FLAG = "late_proof_after_expiry";
const EXPIRED_CONTACT_ADMIN_MESSAGE =
  "Waktu pembayaran sudah habis. Sesi pembayaran lama tidak berlaku lagi. Hubungi admin jika masih butuh bantuan.";
const EXPIRED_LATE_PROOF_MESSAGE =
  "Bukti bayar diunggah setelah waktu pembayaran habis. Pesanan masuk review manual admin.";
const EXTERNAL_GATEWAY_PROOF_DISABLED_MESSAGE =
  "Pembayaran ini diproses melalui payment gateway, jadi upload bukti dan OCR dinonaktifkan.";
const PAYMENT_PROOF_IMAGE_CACHE_TTL_MS = 10 * 60 * 1000;
const paymentProofImageCache = new Map<string, { imageDataUrl: string; expiresAt: number }>();
const GATEWAY_STATUS_CHECK_TTL_MS = 60 * 1000;
const gatewayStatusCheckCache = new Map<string, { checkedAt: number }>();

function rememberPaymentProofImage(proofId: string, imageDataUrl: string) {
  paymentProofImageCache.set(proofId, {
    imageDataUrl,
    expiresAt: Date.now() + PAYMENT_PROOF_IMAGE_CACHE_TTL_MS,
  });
}

function resolvePaymentProofImage(proof: PaymentProof) {
  if (proof.imageDataUrl) {
    return proof.imageDataUrl;
  }

  const cached = paymentProofImageCache.get(proof.id);
  if (!cached) {
    return "";
  }

  if (cached.expiresAt < Date.now()) {
    paymentProofImageCache.delete(proof.id);
    return "";
  }

  return cached.imageDataUrl;
}

export function createCheckoutRouter(runtime: Runtime, audience: "public" | "reseller" = "public") {
  const router = Router();

  function shouldUseExternalPaymentGateway() {
    return runtime.paymentGateway.isEnabled();
  }

  function isResellerDepositCheckout(auth: RequestAuthContext) {
    return isReseller(auth) || audience === "reseller";
  }

  function isExternalGatewaySession(paymentSession: PaymentSession) {
    return Boolean(
      paymentSession.paymentGateway &&
      paymentSession.paymentGateway !== "manual_qris" &&
      paymentSession.paymentGateway !== "deposit",
    );
  }

  function getGatewayLabel(paymentSession?: PaymentSession | null) {
    const provider = paymentSession?.paymentGateway ?? runtime.paymentGateway.provider;
    if (provider === "deposit") {
      return "Saldo Deposit Reseller";
    }
    if (provider === "pakasir") {
      return "Pakasir";
    }
    if (provider === "kitapay") {
      return "KitaPay";
    }
    if (provider === "sayabayar") {
      return "Sayabayar";
    }
    return "payment gateway";
  }

  function shouldCheckGatewayStatus(paymentSession: PaymentSession) {
    if (runtime.mode === "sandbox") {
      return false;
    }

    const cached = gatewayStatusCheckCache.get(paymentSession.id);
    if (cached && Date.now() - cached.checkedAt < GATEWAY_STATUS_CHECK_TTL_MS) {
      return false;
    }

    gatewayStatusCheckCache.set(paymentSession.id, { checkedAt: Date.now() });
    return true;
  }

  async function assertVoucherEligibleForActor(
    voucherCode: string | null,
    customerEmail: string,
    auth: Awaited<ReturnType<typeof resolveRequestAuth>>,
  ) {
    const normalizedVoucherCode = normalizeVoucherCode(voucherCode ?? "");
    if (!normalizedVoucherCode) {
      return;
    }

    const actorOrders = auth.user?.uid
      ? await runtime.store.getOrdersByCustomerUserId(auth.user.uid)
      : auth.guestCartKey
        ? await runtime.store.getOrdersByGuestKey(auth.guestCartKey)
        : [];
    const normalizedCustomerEmail = customerEmail.trim().toLowerCase();
    const hasUsedSameVoucher = actorOrders.some((entry) => {
      const sameVoucher = normalizeVoucherCode(entry.voucherCode ?? "") === normalizedVoucherCode;
      if (!sameVoucher) {
        return false;
      }

      const sameIdentity =
        (auth.user?.uid != null && entry.customerUserId === auth.user.uid) ||
        (!auth.user?.uid && auth.guestCartKey != null && entry.guestCartKey === auth.guestCartKey) ||
        entry.customerEmail.trim().toLowerCase() === normalizedCustomerEmail;
      if (!sameIdentity) {
        return false;
      }

      return !["expired", "rejected_proof", "failed_verification"].includes(entry.status);
    });

    if (hasUsedSameVoucher) {
      throw new Error("Voucher yang sama hanya bisa dipakai satu kali untuk akun ini.");
    }
  }

  function resolveCheckoutItemsFromRequestBody(
    body: Record<string, unknown>,
    syncedCartItems: ReturnType<typeof syncCartItemsWithProducts>,
    pricedProducts: ReturnType<typeof applyViewerRoleToProducts>,
  ) {
    const checkoutSource = String(body.checkoutSource ?? "cart");
    const selectedItemIds = Array.isArray(body.selectedItemIds)
      ? body.selectedItemIds.map((value: unknown) => String(value))
      : [];
    const requestCheckoutItems = Array.isArray(body.checkoutItems)
      ? body.checkoutItems.map((entry: unknown) => {
          if (typeof entry !== "object" || entry == null) {
            return null;
          }

          const record = entry as { productId?: unknown; quantity?: unknown };
          return {
            productId: String(record.productId ?? ""),
            quantity: Number(record.quantity ?? 1),
          };
        }).filter(
          (entry: { productId: string; quantity: number } | null): entry is { productId: string; quantity: number } =>
            entry != null,
        )
      : [];

    const selectedItems =
      requestCheckoutItems.length > 0
        ? createCheckoutItemsFromRequest(pricedProducts, requestCheckoutItems)
        : checkoutSource === "direct_buy"
          ? createCheckoutItemsFromRequest(pricedProducts, requestCheckoutItems)
          : selectedItemIds.length > 0
            ? syncedCartItems.filter((item) => selectedItemIds.includes(item.id))
            : syncedCartItems;

    return {
      checkoutSource,
      selectedItemIds,
      requestCheckoutItems,
      selectedItems,
    };
  }

  function resolveVoucherPreview(state: Awaited<ReturnType<typeof getState>>, subtotal: number, rawVoucherCode: unknown) {
    const voucherCode = normalizeVoucherCode(String(rawVoucherCode ?? ""));
    if (!voucherCode) {
      return {
        voucher: null,
        voucherCode: null,
        discountAmount: 0,
        discountedSubtotal: subtotal,
      };
    }

    const voucher = state.vouchers.find((entry) => normalizeVoucherCode(entry.code) === voucherCode);
    if (!voucher) {
      throw new Error("Voucher tidak ditemukan.");
    }

    const discountAmount = calculateVoucherDiscount(voucher, subtotal);
    return {
      voucher,
      voucherCode,
      discountAmount,
      discountedSubtotal: Math.max(0, subtotal - discountAmount),
    };
  }

  async function loadPaymentSessionContext(sessionId: string) {
    const paymentSession = await runtime.store.getPaymentSessionById(sessionId);
    if (!paymentSession) {
      const archivedOrder = await runtime.store.getOrderByPaymentSessionId(sessionId);
      const archivedSession = archivedOrder ? restoreArchivedPaymentSession(archivedOrder) : null;
      if (archivedSession) {
        return {
          paymentSession: archivedSession,
          order: archivedOrder,
        };
      }

      return {
        paymentSession: null,
        order: null,
      };
    }

    const order = await runtime.store.getOrderById(paymentSession.orderId);
    return {
      paymentSession,
      order,
    };
  }

  router.post("/checkout/voucher-preview", async (request, response) => {
    try {
      const auth = await resolveRequestAuth(runtime, request);
      if (audience === "reseller" && !isReseller(auth) && !isOwner(auth)) {
        response.status(403).json({ message: "Reseller access required" });
        return;
      }

      const [products, vouchers, scopedCart] = await Promise.all([
        runtime.store.getProducts(),
        runtime.store.getVouchers(),
        runtime.store.getScopedCart(auth.cartScopeKey),
      ]);
      const viewerRole = resolveStorefrontViewerRole(auth.viewerRole, audience);
      const pricedProducts = applyViewerRoleToProducts(products, viewerRole);
      const syncedCartItems = syncCartItemsWithProducts(scopedCart.items, pricedProducts);
      const { selectedItems } = resolveCheckoutItemsFromRequestBody(
        request.body as Record<string, unknown>,
        syncedCartItems,
        pricedProducts,
      );

      if (selectedItems.length === 0) {
        response.status(400).json({ message: "Cart is empty" });
        return;
      }

      const subtotal = calculateCart(selectedItems, "voucher-preview").subtotal;
      const voucherPreview = resolveVoucherPreview({ vouchers } as Awaited<ReturnType<typeof getState>>, subtotal, request.body?.voucherCode);
      await assertVoucherEligibleForActor(
        voucherPreview.voucherCode,
        String(request.body?.customerEmail ?? auth.user?.email ?? ""),
        auth,
      );

      if (!voucherPreview.voucher) {
        response.status(400).json({ message: "Kode voucher wajib diisi." });
        return;
      }

      response.json({
        voucher: voucherPreview.voucher,
        subtotal,
        discountAmount: voucherPreview.discountAmount,
        discountedSubtotal: voucherPreview.discountedSubtotal,
      });
    } catch (error) {
      console.error("[checkout/payment-session] failed:", serializeError(error));
      response.status(400).json({ message: serializeError(error) });
    }
  });

  router.post("/checkout/payment-preview", async (request, response) => {
    try {
      const auth = await resolveRequestAuth(runtime, request);
      if (audience === "reseller" && !isReseller(auth) && !isOwner(auth)) {
        response.status(403).json({ message: "Reseller access required" });
        return;
      }

      const useDepositPayment = isResellerDepositCheckout(auth);
      if (!useDepositPayment && !shouldUseExternalPaymentGateway()) {
        response.status(409).json({ message: "Payment gateway aktif belum tersedia." });
        return;
      }

      const [products, vouchers, scopedCart] = await Promise.all([
        runtime.store.getProducts(),
        runtime.store.getVouchers(),
        runtime.store.getScopedCart(auth.cartScopeKey),
      ]);
      const viewerRole = resolveStorefrontViewerRole(auth.viewerRole, audience);
      const pricedProducts = applyViewerRoleToProducts(products, viewerRole);
      const syncedCartItems = syncCartItemsWithProducts(scopedCart.items, pricedProducts);
      const { selectedItems } = resolveCheckoutItemsFromRequestBody(
        request.body as Record<string, unknown>,
        syncedCartItems,
        pricedProducts,
      );

      if (selectedItems.length === 0) {
        response.status(400).json({ message: "Cart is empty" });
        return;
      }

      const stockIssue = findStockIssue(selectedItems);
      if (stockIssue) {
        response.status(409).json({
          message: buildStockIssueMessage(stockIssue.product, stockIssue.quantity),
        });
        return;
      }

      const selectedCart = calculateCart(selectedItems, "payment-preview");
      const voucherPreview = resolveVoucherPreview(
        { vouchers } as Awaited<ReturnType<typeof getState>>,
        selectedCart.subtotal,
        request.body?.voucherCode,
      );
      await assertVoucherEligibleForActor(
        voucherPreview.voucherCode,
        String(request.body?.customerEmail ?? auth.user?.email ?? ""),
        auth,
      );

      if (useDepositPayment) {
        const depositBalance = normalizeDepositBalance(auth.user?.depositBalance);
        const payableTotal = Math.max(0, Math.round(voucherPreview.discountedSubtotal));
        response.json({
          paymentGateway: "deposit",
          paymentMethod: "DEPOSIT",
          depositBalance,
          sufficientDeposit: depositBalance >= payableTotal,
          voucher: voucherPreview.voucher,
          voucherCode: voucherPreview.voucherCode,
          subtotal: selectedCart.subtotal,
          discountAmount: voucherPreview.discountAmount,
          discountedSubtotal: voucherPreview.discountedSubtotal,
          baseAmount: payableTotal,
          serviceFee: 0,
          uniqueCode: 0,
          total: payableTotal,
        });
        return;
      }

      let pricing = buildExternalGatewayPaymentAmount(runtime.paymentGateway.provider, voucherPreview.discountedSubtotal);
      if (runtime.paymentGateway.estimateFee) {
        try {
          const liveEstimate = await runtime.paymentGateway.estimateFee(voucherPreview.discountedSubtotal);
          pricing = {
            baseAmount: liveEstimate.baseAmount,
            serviceFee: liveEstimate.serviceFee,
            uniqueCode: liveEstimate.serviceFee,
            payableAmount: liveEstimate.payableAmount,
          };
        } catch {
          // Fallback ke perhitungan lokal jika endpoint fee-estimate belum tersedia/timeout
        }
      }

      response.json({
        paymentGateway: runtime.paymentGateway.provider,
        paymentMethod: "QRIS",
        voucher: voucherPreview.voucher,
        voucherCode: voucherPreview.voucherCode,
        subtotal: selectedCart.subtotal,
        discountAmount: voucherPreview.discountAmount,
        discountedSubtotal: voucherPreview.discountedSubtotal,
        baseAmount: pricing.baseAmount,
        serviceFee: pricing.serviceFee,
        uniqueCode: pricing.uniqueCode,
        total: pricing.payableAmount,
      });
    } catch (error) {
      response.status(400).json({ message: serializeError(error) });
    }
  });

  router.post("/checkout/payment-session", async (request, response) => {
    try {
      const auth = await resolveRequestAuth(runtime, request);
      if (audience === "reseller" && !isReseller(auth) && !isOwner(auth)) {
        response.status(403).json({ message: "Reseller access required" });
        return;
      }
      const useDepositPayment = isResellerDepositCheckout(auth);
      if (useDepositPayment && !auth.user) {
        response.status(401).json({ message: "Silakan login akun reseller terlebih dahulu." });
        return;
      }
      if (!useDepositPayment && !shouldUseExternalPaymentGateway()) {
        response.status(409).json({ message: "Payment gateway aktif belum tersedia." });
        return;
      }

      const customerEmail = String(request.body.customerEmail ?? "").trim();
      const customerName = String(request.body.customerName ?? "").trim();
      const customerWhatsapp = String(request.body.customerWhatsapp ?? "").trim();

      const customerInputCheck = validateCheckoutCustomerInput({
        customerName,
        customerEmail,
        customerWhatsapp,
      });
      if (!customerInputCheck.ok) {
        response.status(400).json({ message: customerInputCheck.message });
        return;
      }

      const rateLimitCheck = checkCheckoutRateLimit({
        ip: getClientIp(request),
        guestCartKey: auth.guestCartKey,
        email: customerEmail,
        userId: auth.user?.uid ?? null,
      });
      if (!rateLimitCheck.ok) {
        response.setHeader("Retry-After", String(rateLimitCheck.retryAfterSeconds));
        response.status(429).json({ message: rateLimitCheck.message });
        return;
      }

      const [products, vouchers, scopedCart] = await Promise.all([
        runtime.store.getProducts(),
        runtime.store.getVouchers(),
        runtime.store.getScopedCart(auth.cartScopeKey),
      ]);
      const viewerRole = resolveStorefrontViewerRole(auth.viewerRole, audience);
      const pricedProducts = applyViewerRoleToProducts(products, viewerRole);
      const syncedCartItems = syncCartItemsWithProducts(scopedCart.items, pricedProducts);
      const { checkoutSource, selectedItems } = resolveCheckoutItemsFromRequestBody(
        request.body as Record<string, unknown>,
        syncedCartItems,
        pricedProducts,
      );
      const checkoutCartId = checkoutSource === "direct_buy" ? `direct-buy-${createId("cart")}` : scopedCart.id;

      if (!customerEmail) {
        response.status(400).json({ message: "customerEmail is required" });
        return;
      }

      if (selectedItems.length === 0) {
        response.status(400).json({ message: "Cart is empty" });
        return;
      }

      const stockIssue = findStockIssue(selectedItems);
      if (stockIssue) {
        response.status(409).json({
          message: buildStockIssueMessage(stockIssue.product, stockIssue.quantity),
        });
        return;
      }

      const apiStockIssue = await validateApiProductsAvailability(runtime, selectedItems, {
        forceRefresh: true,
      });
      if (apiStockIssue) {
        response.status(409).json({ message: apiStockIssue });
        return;
      }

      const selectedCart = calculateCart(selectedItems, checkoutCartId);
      const voucherPreview = resolveVoucherPreview({ vouchers } as Awaited<ReturnType<typeof getState>>, selectedCart.subtotal, request.body?.voucherCode);
      await assertVoucherEligibleForActor(voucherPreview.voucherCode, customerEmail, auth);
      const discountedSubtotal = voucherPreview.discountedSubtotal;

      if (useDepositPayment && auth.user) {
        const payableAmount = Math.max(0, Math.round(discountedSubtotal));
        const syncedCart = calculateCart(recalculateCartItems(syncedCartItems), scopedCart.id);
        await runtime.store.setScopedCart(auth.cartScopeKey, syncedCart);

        const depositOutcome = await withUserDepositLock(auth.user.uid, async () => {
          const deduction = await adjustUserDepositBalance(
            runtime,
            auth.user!.uid,
            -payableAmount,
            auth.user!.email,
          );
          if (!deduction.ok) {
            return {
              statusCode: 409 as const,
              body: {
                message: `Saldo deposit tidak mencukupi (Saldo: Rp${deduction.balance.toLocaleString("id-ID")}, Total belanja: Rp${payableAmount.toLocaleString("id-ID")}). Silakan top up deposit terlebih dahulu.`,
              },
            };
          }

          const order = createOrderFromCart(
            checkoutCartId,
            selectedItems,
            {
              subtotal: selectedCart.subtotal,
              discountAmount: voucherPreview.discountAmount,
              total: payableAmount,
              voucherId: voucherPreview.voucher?.id ?? null,
              voucherCode: voucherPreview.voucherCode,
            },
            {
              name: customerName || auth.user!.displayName || null,
              email: customerEmail,
              whatsapp: customerWhatsapp || auth.user!.whatsappNumber || null,
            },
          );

          const sessionId = createId("payment-session");
          const proofId = createId("deposit-proof");
          const createdAt = nowIso();
          const session: PaymentSession = {
            id: sessionId,
            cartId: checkoutCartId,
            orderId: order.id,
            qrisSourceId: "deposit",
            paymentGateway: "deposit",
            gatewayReference: `DEPOSIT-${order.id}`,
            gatewayStatus: "paid",
            gatewayPaymentUrl: null,
            gatewayStatusUrl: null,
            voucherId: voucherPreview.voucher?.id ?? null,
            voucherCode: voucherPreview.voucherCode,
            subtotalAmount: selectedCart.subtotal,
            discountAmount: voucherPreview.discountAmount,
            baseAmount: payableAmount,
            serviceFee: 0,
            amount: payableAmount,
            uniqueCode: 0,
            qrImageDataUrl: "",
            qrPayload: "",
            expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            status: "payment_verified",
            expectedAmount: payableAmount,
            expectedMerchantPan: "",
            expectedMerchantName: "Saldo Deposit Reseller",
            expectedMerchantCity: "",
            reviewStatus: "auto_verified",
            createdAt,
            customerUserId: auth.user!.uid,
            guestCartKey: null,
            mode: runtime.mode,
          };
          const proof: PaymentProof = {
            id: proofId,
            orderId: order.id,
            imageDataUrl: "",
            fileName: "reseller-deposit-payment.txt",
            extractedMerchantPan: null,
            extractedText: `Paid automatically from reseller deposit balance (remaining: Rp${deduction.balance.toLocaleString("id-ID")}).`,
            proofDetectedAmount: payableAmount,
            proofDetectedMerchantName: "Saldo Deposit Reseller",
            proofDetectedMerchantCity: null,
            proofDetectedTimestamp: createdAt,
            proofDetectedReference: session.gatewayReference,
            riskFlags: [],
            reviewStatus: "auto_verified",
            verificationResult: "matched",
            ocrDiagnostics: null,
            createdAt,
            verifiedAt: createdAt,
          };
          const nextOrder: Order = {
            ...order,
            paymentMethod: "DEPOSIT",
            paymentSessionId: session.id,
            proofId: proof.id,
            qrisSourceId: null,
            total: payableAmount,
            customerUserId: auth.user!.uid,
            guestCartKey: null,
            salesChannel: "reseller",
            depositDeductedAmount: payableAmount,
            depositRefundedAt: null,
            mode: runtime.mode,
          };

          await Promise.all([
            persistOrder(runtime, nextOrder),
            runtime.store.savePaymentSession(session),
            runtime.store.savePaymentProof(proof),
          ]);

          const fulfillment = await finalizeSuccessfulOrder(
            runtime,
            syncedCart,
            session,
            nextOrder,
            proof,
          );

          if (fulfillment.statusCode !== 200) {
            await adjustUserDepositBalance(
              runtime,
              auth.user!.uid,
              payableAmount,
              auth.user!.email,
            );
            const failureMessage =
              "message" in fulfillment.body && typeof fulfillment.body.message === "string"
                ? fulfillment.body.message
                : "Stok produk sedang tidak tersedia.";
            const refundedMessage = `${failureMessage} Saldo deposit sebesar Rp${payableAmount.toLocaleString("id-ID")} telah dikembalikan otomatis.`;
            const refundedOrder: Order = {
              ...fulfillment.body.order,
              status: "refund",
              verificationStatus: "refunded",
              deliveryStatus: "unavailable",
              fulfillmentStatus: "failed",
              depositRefundedAt: nowIso(),
              verificationMessage: refundedMessage,
            };
            await archiveAndDeletePaymentSession(
              runtime,
              { ...session, status: "expired" },
              refundedOrder,
            );
            return {
              statusCode: 409 as const,
              body: {
                message: refundedMessage,
              },
            };
          }

          return {
            statusCode: 201 as const,
            body: {
              order: fulfillment.body.order,
              paymentSession: {
                ...fulfillment.body.paymentSession,
                mode: runtime.mode,
              },
            },
          };
        });

        response.status(depositOutcome.statusCode).json(depositOutcome.body);
        return;
      }

      const pricing = buildExternalGatewayPaymentAmount(runtime.paymentGateway.provider, discountedSubtotal);
      const order = createOrderFromCart(
        checkoutCartId,
        selectedItems,
        {
          subtotal: selectedCart.subtotal,
          discountAmount: voucherPreview.discountAmount,
          total: pricing.payableAmount,
          voucherId: voucherPreview.voucher?.id ?? null,
          voucherCode: voucherPreview.voucherCode,
        },
        {
          name: customerName || auth.user?.displayName || null,
          email: customerEmail,
          whatsapp: customerWhatsapp || auth.user?.whatsappNumber || null,
        },
      );
      const payment = await runtime.paymentGateway.createPayment({
        orderId: order.id,
        amount: pricing.payableAmount,
        baseAmount: pricing.baseAmount,
        customerName: customerName || auth.user?.displayName || null,
        customerEmail,
        customerWhatsapp: customerWhatsapp || auth.user?.whatsappNumber || null,
        description: `Nexora Store order ${order.id}`,
        mode: runtime.mode,
      });
      const payableAmount = payment.amount;
      const serviceFee = Math.max(0, Number((payableAmount - pricing.baseAmount).toFixed(2)));
      const uniqueCode = payment.uniqueCode;

      const session: PaymentSession = {
        id: createId("payment-session"),
        cartId: checkoutCartId,
        orderId: order.id,
        qrisSourceId: runtime.paymentGateway.provider,
        paymentGateway: runtime.paymentGateway.provider,
        gatewayReference: payment.gatewayReference,
        gatewayStatus: null,
        gatewayPaymentUrl: payment.paymentUrl ?? null,
        gatewayStatusUrl: payment.statusUrl ?? null,
        voucherId: voucherPreview.voucher?.id ?? null,
        voucherCode: voucherPreview.voucherCode,
        subtotalAmount: selectedCart.subtotal,
        discountAmount: voucherPreview.discountAmount,
        baseAmount: pricing.baseAmount,
        serviceFee,
        amount: payableAmount,
        ...("gatewayAmount" in payment && typeof payment.gatewayAmount === "number"
          ? { gatewayAmount: payment.gatewayAmount }
          : {}),
        uniqueCode,
        qrImageDataUrl: payment.qrImageDataUrl,
        qrPayload: payment.qrPayload,
        expiresAt: payment.expiresAt,
        status: "awaiting_payment",
        expectedAmount: payableAmount,
        expectedMerchantPan: "",
        expectedMerchantName: getGatewayLabel(),
        expectedMerchantCity: "",
        reviewStatus: "pending",
        createdAt: nowIso(),
      };

      const nextOrder: Order = {
        ...order,
        paymentSessionId: session.id,
        qrisSourceId: null,
        total: pricing.payableAmount,
        customerUserId: auth.user?.uid ?? null,
        guestCartKey: auth.user ? null : auth.guestCartKey,
        salesChannel: audience,
        mode: runtime.mode,
      };

      const syncedCart = calculateCart(recalculateCartItems(syncedCartItems), scopedCart.id);

      await Promise.all([
        runtime.store.setScopedCart(auth.cartScopeKey, syncedCart),
        persistOrder(runtime, nextOrder),
        runtime.store.savePaymentSession({
          ...session,
          customerUserId: auth.user?.uid ?? null,
          guestCartKey: auth.user ? null : auth.guestCartKey,
          mode: runtime.mode,
        }),
      ]);
      response.status(201).json({
        order: nextOrder,
        paymentSession: {
          ...session,
          mode: runtime.mode,
        },
      });
    } catch (error) {
      response.status(400).json({ message: serializeError(error) });
    }
  });

  router.get("/payment-sessions/:id", async (request, response) => {
    const auth = await resolveRequestAuth(runtime, request);
    const { paymentSession, order } = await loadPaymentSessionContext(request.params.id);

    if (!paymentSession) {
      response.status(404).json({ message: "Payment session not found" });
      return;
    }

    if (
      order &&
      isExternalGatewaySession(paymentSession) &&
      ["awaiting_payment", "proof_uploaded", "ocr_checking"].includes(paymentSession.status) &&
      runtime.paymentGateway.checkStatus &&
      shouldCheckGatewayStatus(paymentSession)
    ) {
      try {
        const gatewayStatus = await runtime.paymentGateway.checkStatus(paymentSession);
        if (gatewayStatus?.paid) {
          const result = await finalizeGatewayPaidOrder(runtime, paymentSession, order, {
            status: gatewayStatus.status,
            reference: gatewayStatus.gatewayReference,
          });
          response.status(result.statusCode === 409 ? 200 : result.statusCode).json(result.body);
          return;
        }
        if (gatewayStatus?.expired) {
          const expiredSession: PaymentSession = {
            ...paymentSession,
            status: "expired",
            gatewayStatus: gatewayStatus.status,
          };
          const expiredOrder: Order = {
            ...order,
            status: "expired",
            verificationStatus: "failed_verification",
            verificationMessage: EXPIRED_CONTACT_ADMIN_MESSAGE,
          };
          const archivedExpiredOrder = await archiveAndDeletePaymentSession(runtime, expiredSession, expiredOrder);
          response.json({
            paymentSession: { ...expiredSession, mode: paymentSession.mode ?? runtime.mode },
            order: { ...archivedExpiredOrder, mode: order.mode ?? runtime.mode },
          });
          return;
        }

        const productIds = order.items.map((item) => item.productId);
        const products = await runtime.store.getProductsByIds(productIds);
        const mappedItems = order.items
          .map((item) => {
            const product = products.find((p) => p.id === item.productId);
            return product ? { product, quantity: item.quantity } : null;
          })
          .filter(Boolean) as Array<{ product: Product; quantity: number }>;
        
        const stockIssue = findStockIssue(mappedItems);
        if (stockIssue && paymentSession.status === "awaiting_payment") {
          const expiredSession: PaymentSession = {
            ...paymentSession,
            status: "expired",
          };
          const expiredOrder: Order = {
            ...order,
            status: "expired",
            verificationStatus: "failed_verification",
            verificationMessage: `Stok ${stockIssue.product.name} telah habis terjual. Pesanan ini dibatalkan otomatis.`,
            fulfillmentStatus: "failed",
          };
          const archivedExpiredOrder = await archiveAndDeletePaymentSession(runtime, expiredSession, expiredOrder);
          response.json({
            paymentSession: { ...expiredSession, mode: paymentSession.mode ?? runtime.mode },
            order: { ...archivedExpiredOrder, mode: order.mode ?? runtime.mode },
          });
          return;
        }
      } catch (error) {
        console.warn(`${getGatewayLabel(paymentSession)} status check failed:`, error);
      }
    }

    const shouldLoadProof =
      Boolean(order) &&
      (
        order!.status === "payment_verified" ||
        order!.status === "delivery_in_progress" ||
        paymentSession.reviewStatus === "auto_verified" ||
        paymentSession.reviewStatus === "approved"
      );
    const proof = shouldLoadProof && order
      ? order.proofId
        ? await runtime.store.getPaymentProofById(order.proofId)
        : await runtime.store.getPaymentProofByOrderId(order.id)
      : null;

    if (order && proof && isRecoverableVerifiedOrder(paymentSession, proof, order)) {
      const currentCart = order.cartId.startsWith("cart-")
        ? await runtime.store.getScopedCart(order.cartId.slice(5))
        : await runtime.store.getCart();
      const result = await finalizeSuccessfulOrder(
        runtime,
        currentCart,
        paymentSession,
        order,
        proof,
      );
      response.status(result.statusCode === 409 ? 200 : result.statusCode).json(result.body);
      return;
    }

    if (
      order &&
      new Date(paymentSession.expiresAt).getTime() < Date.now() &&
      !["payment_verified", "needs_review", "rejected_proof", "failed_verification", "expired"].includes(
        paymentSession.status,
      ) &&
      !["success", "refund", "needs_review", "rejected_proof", "expired"].includes(order.status)
    ) {
      const expiredSession: PaymentSession = {
        ...paymentSession,
        status: "expired",
      };
      const expiredOrder: Order = {
        ...order,
        status: "expired",
        verificationStatus: "failed_verification",
        verificationMessage: EXPIRED_CONTACT_ADMIN_MESSAGE,
      };

      const archivedExpiredOrder = await archiveAndDeletePaymentSession(runtime, expiredSession, expiredOrder);

      response.json({
        paymentSession: { ...expiredSession, mode: paymentSession.mode ?? runtime.mode },
        order: { ...archivedExpiredOrder, mode: order.mode ?? runtime.mode },
      });
      return;
    }

    response.json({
      paymentSession: { ...paymentSession, mode: paymentSession.mode ?? runtime.mode },
      order: order ? { ...order, mode: order.mode ?? runtime.mode } : null,
    });
  });

  router.get("/payment-sessions/:id/events", async (request, response) => {
    const sessionId = String(request.params.id ?? "").trim();
    if (!sessionId) {
      response.status(400).json({ message: "Payment session id is required" });
      return;
    }

    const { paymentSession } = await loadPaymentSessionContext(sessionId);
    if (!paymentSession) {
      response.status(404).json({ message: "Payment session not found" });
      return;
    }

    response.setHeader("Content-Type", "text/event-stream");
    response.setHeader("Cache-Control", "no-cache, no-transform");
    response.setHeader("Connection", "keep-alive");
    response.flushHeaders?.();
    response.write(`event: ready\ndata: ${JSON.stringify({ changedAt: nowIso() })}\n\n`);

    const unsubscribe = subscribePaymentSessionChanged(sessionId, (event) => {
      response.write(`event: payment-session\ndata: ${JSON.stringify(event)}\n\n`);
    });
    const heartbeat = setInterval(() => {
      response.write(": heartbeat\n\n");
    }, 25_000);

    request.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
      response.end();
    });
  });

  router.post("/payment-sessions/:id/proof", async (request, response) => {
    const auth = await resolveRequestAuth(runtime, request);
    if (runtime.mode === "sandbox") {
      response.status(409).json({
        message: "Sandbox payment session tidak membutuhkan upload bukti. Gunakan simulasi sukses.",
      });
      return;
    }

    const { paymentSession, order } = await loadPaymentSessionContext(request.params.id);

    if (!paymentSession) {
      response.status(404).json({ message: "Payment session not found" });
      return;
    }
    if (isExternalGatewaySession(paymentSession) || paymentSession.paymentGateway === "deposit") {
      response.status(409).json({ message: EXTERNAL_GATEWAY_PROOF_DISABLED_MESSAGE });
      return;
    }

    const imageInput = validateImageDataUrl(request.body.imageDataUrl);
    const fileNameInput = normalizeBoundedText(request.body.fileName ?? "proof-upload.png", "fileName", 120);
    if (!imageInput.ok || !fileNameInput.ok) {
      response.status(400).json({ message: imageInput.ok ? fileNameInput.message : imageInput.message });
      return;
    }

    const imageDataUrl = imageInput.value;
    const fileName = fileNameInput.value || "proof-upload.png";
    const existingProof = await runtime.store.getPaymentProofByOrderId(paymentSession.orderId);
    const baseRiskFlags = existingProof ? ["proof_reuploaded"] : [];
    const proof: PaymentProof = {
      id: existingProof?.id ?? createId("payment-proof"),
      orderId: paymentSession.orderId,
      imageDataUrl: getPersistableImageDataUrl(imageDataUrl),
      fileName,
      extractedMerchantPan: null,
      extractedText: "",
      proofDetectedAmount: null,
      proofDetectedMerchantName: null,
      proofDetectedMerchantCity: null,
      proofDetectedTimestamp: null,
      proofDetectedReference: null,
      riskFlags: baseRiskFlags,
      reviewStatus: "pending",
      verificationResult: "pending",
      ocrDiagnostics: null,
      createdAt: nowIso(),
      verifiedAt: null,
    };

    if (!order) {
      response.status(404).json({ message: "Order not found" });
      return;
    }
    if (order.customerUserId && order.customerUserId !== auth.user?.uid) {
      response.status(404).json({ message: "Order not found" });
      return;
    }
    if (!order.customerUserId && order.guestCartKey && order.guestCartKey !== auth.guestCartKey) {
      response.status(404).json({ message: "Order not found" });
      return;
    }

    const isExpired = new Date(paymentSession.expiresAt).getTime() < Date.now();
    if (isExpired) {
      const lateProof: PaymentProof = {
        ...proof,
        riskFlags: [...new Set([...baseRiskFlags, LATE_PROOF_AFTER_EXPIRY_FLAG])],
        reviewStatus: "needs_review",
        verificationResult: "needs_review",
      };
      const expiredSession: PaymentSession = {
        ...paymentSession,
        status: "expired",
        reviewStatus: "needs_review",
      };
      const reviewOrder: Order = {
        ...order,
        proofId: lateProof.id,
        status: "needs_review",
        verificationStatus: "needs_review",
        verificationMessage: EXPIRED_LATE_PROOF_MESSAGE,
      };

      rememberPaymentProofImage(lateProof.id, imageDataUrl);
      await Promise.all([
        runtime.store.savePaymentProof(lateProof),
        runtime.store.savePaymentSession(expiredSession),
        persistOrder(runtime, reviewOrder),
      ]);

      response.status(201).json({
        paymentProof: lateProof,
        paymentSession: expiredSession,
        order: reviewOrder,
      });
      return;
    }

    if (
      order.status === "success" ||
      ["payment_verified", "failed_verification", "expired"].includes(paymentSession.status)
    ) {
      response.status(409).json({
        message: "Bukti pembayaran tidak dapat diperbarui lagi untuk pesanan ini.",
      });
      return;
    }

    // A fresh upload must supersede any in-flight OCR attempt for the same session.
    verifyingPaymentSessionIds.delete(paymentSession.id);

    const nextSession: PaymentSession = {
      ...paymentSession,
      status: "proof_uploaded",
      reviewStatus: "pending",
    };
    const nextOrder: Order = {
      ...order,
      proofId: proof.id,
      status: "proof_uploaded",
      verificationStatus: "proof_uploaded",
      verificationMessage: null,
    };

    rememberPaymentProofImage(proof.id, imageDataUrl);
    await Promise.all([
      runtime.store.savePaymentProof(proof),
      runtime.store.savePaymentSession(nextSession),
      persistOrder(runtime, nextOrder),
    ]);

    response.status(201).json({ paymentProof: proof, paymentSession: nextSession, order: nextOrder });
  });

  router.post("/payment-sessions/:id/verify", async (request, response) => {
    const auth = await resolveRequestAuth(runtime, request);
    if (runtime.mode === "sandbox") {
      response.status(409).json({
        message: "Sandbox payment session tidak memakai verifikasi live. Gunakan simulasi sukses.",
      });
      return;
    }

    const sessionId = request.params.id;
    let activePaymentSession: PaymentSession | null = null;
    let activeOrder: Order | null = null;
    let activeProof: PaymentProof | null = null;
    let enteredCheckingState = false;
    let verificationStartedAt: string | null = null;

    try {
      const paymentSession = await runtime.store.getPaymentSessionById(sessionId);
      activePaymentSession = paymentSession;

      if (!paymentSession) {
        response.status(404).json({ message: "Payment session not found" });
        return;
      }
      const order = await runtime.store.getOrderById(paymentSession.orderId);
      const proof = order?.proofId
        ? await runtime.store.getPaymentProofById(order.proofId)
        : await runtime.store.getPaymentProofByOrderId(paymentSession.orderId);
      activeOrder = order;
      activeProof = proof;

      if (!order) {
        response.status(404).json({ message: "Bukti pembayaran atau pesanan tidak ditemukan." });
        return;
      }
      if (order.customerUserId && order.customerUserId !== auth.user?.uid) {
        response.status(404).json({ message: "Bukti pembayaran atau pesanan tidak ditemukan." });
        return;
      }
      if (!order.customerUserId && order.guestCartKey && order.guestCartKey !== auth.guestCartKey) {
        response.status(404).json({ message: "Bukti pembayaran atau pesanan tidak ditemukan." });
        return;
      }
      if (isExternalGatewaySession(paymentSession)) {
        if (!runtime.paymentGateway.checkStatus) {
          response.status(202).json({
            message: `Menunggu konfirmasi pembayaran dari ${getGatewayLabel(paymentSession)}.`,
            paymentProof: proof,
            paymentSession,
            order,
          });
          return;
        }

        const gatewayStatus = await runtime.paymentGateway.checkStatus(paymentSession);
        if (gatewayStatus?.paid) {
          const result = await finalizeGatewayPaidOrder(runtime, paymentSession, order, {
            status: gatewayStatus.status,
            reference: gatewayStatus.gatewayReference,
          });
          response.status(result.statusCode).json(result.body);
          return;
        }
        if (gatewayStatus?.expired) {
          const expiredSession: PaymentSession = {
            ...paymentSession,
            status: "expired",
            gatewayStatus: gatewayStatus.status,
          };
          const expiredOrder: Order = {
            ...order,
            status: "expired",
            verificationStatus: "failed_verification",
            verificationMessage: `Pembayaran ${getGatewayLabel(paymentSession)} kedaluwarsa sebelum dikonfirmasi.`,
          };
          const archivedExpiredOrder = await archiveAndDeletePaymentSession(runtime, expiredSession, expiredOrder);
          response.json({ paymentProof: proof, paymentSession: expiredSession, order: archivedExpiredOrder });
          return;
        }
        response.status(202).json({
          message: `Menunggu konfirmasi pembayaran dari ${getGatewayLabel(paymentSession)}.`,
          paymentProof: proof,
          paymentSession: {
            ...paymentSession,
            gatewayStatus: gatewayStatus?.status ?? paymentSession.gatewayStatus ?? null,
          },
          order,
        });
        return;
      }

      if (!proof) {
        response.status(404).json({ message: "Bukti pembayaran atau pesanan tidak ditemukan." });
        return;
      }

      const canRetryDelivery = isRecoverableVerifiedOrder(paymentSession, proof, order);

      if (canRetryDelivery) {
        const currentCart = order.cartId.startsWith("cart-")
          ? await runtime.store.getScopedCart(order.cartId.slice(5))
          : await runtime.store.getCart();
        const result = await finalizeSuccessfulOrder(
          runtime,
          currentCart,
          paymentSession,
          order,
          proof,
        );
        response.status(result.statusCode).json(result.body);
        return;
      }

      if (
        ["payment_verified", "needs_review", "rejected_proof", "expired", "failed_verification"].includes(
          paymentSession.status,
        ) || ["success", "refund", "needs_review", "rejected_proof", "expired"].includes(order.status)
      ) {
        response.json({ paymentProof: proof, paymentSession, order });
        return;
      }

      if (
        order.status === "success" ||
        ((order.deliveredAccounts?.length ?? 0) > 0 || order.deliveredCredentials.length > 0)
      ) {
        response.json({ paymentProof: proof, paymentSession, order });
        return;
      }

      if (new Date(paymentSession.expiresAt).getTime() < Date.now()) {
        const expiredSession: PaymentSession = { ...paymentSession, status: "expired" };
        await archiveAndDeletePaymentSession(runtime, expiredSession, {
          ...order,
          status: "expired",
          verificationStatus: "failed_verification",
          verificationMessage: EXPIRED_CONTACT_ADMIN_MESSAGE,
        });
        response.status(400).json({ message: EXPIRED_CONTACT_ADMIN_MESSAGE });
        return;
      }

      const proofImageDataUrl = resolvePaymentProofImage(proof);
      if (!proofImageDataUrl) {
        response.status(409).json({
          message:
            "Bukti pembayaran tidak tersimpan di database untuk menghemat egress. Upload ulang bukti agar bisa diverifikasi.",
          paymentProof: proof,
          paymentSession,
          order,
        });
        return;
      }

      if (verifyingPaymentSessionIds.has(sessionId)) {
        response.status(202).json({ paymentProof: proof, paymentSession, order });
        return;
      }

      verifyingPaymentSessionIds.add(sessionId);

      const checkingSession: PaymentSession = {
        ...paymentSession,
        status: "ocr_checking",
        reviewStatus: "pending",
      };
      const checkingOrder: Order = {
        ...order,
        status: "ocr_checking",
        verificationStatus: "ocr_checking",
        verificationMessage: "Pembayaran sedang diperiksa. Mohon tunggu beberapa saat.",
      };

      await Promise.all([
        runtime.store.savePaymentSession(checkingSession),
        persistOrder(runtime, checkingOrder),
      ]);
      activePaymentSession = checkingSession;
      activeOrder = checkingOrder;
      enteredCheckingState = true;
      verificationStartedAt = nowIso();

      const existingPaymentProofs = await runtime.store.getPaymentProofs();
      const ocr = await runtime.ocrService.extractFromProof(proofImageDataUrl, proof.fileName, {
        expectedAmount: paymentSession.expectedAmount,
        expectedMerchantName: paymentSession.expectedMerchantName,
        expectedMerchantCity: paymentSession.expectedMerchantCity,
        expectedMerchantPan: paymentSession.expectedMerchantPan,
      });
      
      // Solusi 2: Cek Duplikat ID Transaksi (Reuse Protection)
      if (ocr.detectedReference) {
        const isDuplicate = existingPaymentProofs.some(
          (p) => 
            p.id !== proof.id &&
            p.orderId !== proof.orderId &&
            p.proofDetectedReference === ocr.detectedReference &&
            (p.reviewStatus === "auto_verified" || p.reviewStatus === "approved")
        );
        
        if (isDuplicate) {
          console.warn(`DUPLICATE DETECTED: Reference ${ocr.detectedReference} already used!`);
          ocr.detectedAmount = -1; // Force mismatch to trigger rejection
        }
      }

      const review = evaluatePaymentProof(paymentSession, proof, ocr, {
        verificationStartedAt,
      });
      if (ocr.detectedAmount === -1) {
          review.reviewStatus = "rejected";
          review.verificationResult = "mismatched";
          review.riskFlags.push("duplicate_reference_id");
      }

      const nextProof: PaymentProof = {
        ...proof,
        extractedMerchantPan: ocr.extractedMerchantPan,
        extractedText: ocr.extractedText,
        proofDetectedAmount: ocr.detectedAmount,
        proofDetectedMerchantName: ocr.detectedMerchantName,
        proofDetectedMerchantCity: ocr.detectedMerchantCity,
        proofDetectedTimestamp: ocr.detectedTimestamp,
        proofDetectedReference: ocr.detectedReference,
        riskFlags: review.riskFlags,
        reviewStatus: review.reviewStatus,
        verificationResult: review.verificationResult,
        ocrDiagnostics: ocr.diagnostics ?? null,
        verifiedAt: verificationStartedAt,
      };

      if (review.reviewStatus === "rejected") {
        const failedSession: PaymentSession = {
          ...paymentSession,
          status: "rejected_proof",
          reviewStatus: "rejected",
        };
        const failedOrder: Order = {
          ...order,
          status: "rejected_proof",
          verificationStatus: "rejected_proof",
          verificationMessage: "Pembayaran belum dapat dikonfirmasi karena detail transaksi tidak sesuai.",
        };

        await Promise.all([
          runtime.store.savePaymentProof(nextProof),
          runtime.store.savePaymentSession(failedSession),
          persistOrder(runtime, failedOrder),
        ]);

        response.json({ paymentProof: nextProof, paymentSession: failedSession, order: failedOrder });
        return;
      }

      if (review.reviewStatus === "needs_review") {
        const pendingSession: PaymentSession = {
          ...paymentSession,
          status: "needs_review",
          reviewStatus: "needs_review",
        };
        const pendingOrder: Order = {
          ...order,
          status: "needs_review",
          verificationStatus: "needs_review",
          verificationMessage:
            "Pembayaran sedang ditinjau oleh admin sebelum akses akun dikirim.",
        };

        await Promise.all([
          runtime.store.savePaymentProof(nextProof),
          runtime.store.savePaymentSession(pendingSession),
          persistOrder(runtime, pendingOrder),
        ]);

        response.json({ paymentProof: nextProof, paymentSession: pendingSession, order: pendingOrder });
        return;
      }

      const verifiedSession: PaymentSession = {
        ...checkingSession,
        status: "payment_verified",
        reviewStatus: "auto_verified",
      };
      const result = await finalizeSuccessfulOrder(
        runtime,
        order.cartId.startsWith("cart-")
          ? await runtime.store.getScopedCart(order.cartId.slice(5))
          : await runtime.store.getCart(),
        verifiedSession,
        checkingOrder,
        nextProof,
      );
      response.status(result.statusCode).json(result.body);
    } catch (error) {
      if (enteredCheckingState && activePaymentSession && activeOrder && activeProof) {
        const isExpired = new Date(activePaymentSession.expiresAt).getTime() < Date.now();

        if (!isExpired) {
          const fallbackSession: PaymentSession = {
            ...activePaymentSession,
            status: "needs_review",
            reviewStatus: "needs_review",
          };
          const fallbackProof: PaymentProof = {
            ...activeProof,
            riskFlags: [...new Set([...(activeProof.riskFlags ?? []), "auto_verification_failed"])],
            reviewStatus: "needs_review",
            verificationResult: "needs_review",
            verifiedAt: verificationStartedAt,
          };
          const fallbackOrder: Order = {
            ...activeOrder,
            status: "needs_review",
            verificationStatus: "needs_review",
            verificationMessage:
              "Verifikasi otomatis gagal, jadi bukti pembayaran diteruskan ke review manual admin.",
          };

          await Promise.all([
            runtime.store.savePaymentProof(fallbackProof),
            runtime.store.savePaymentSession(fallbackSession),
            persistOrder(runtime, fallbackOrder),
          ]);

          response.status(202).json({
            message: "Verifikasi otomatis gagal dan bukti pembayaran sudah diteruskan ke review manual admin.",
            paymentProof: fallbackProof,
            paymentSession: fallbackSession,
            order: fallbackOrder,
          });
          return;
        }
      }

      console.error("Critical error during payment verification:", error);
      response.status(400).json({
        message:
          enteredCheckingState && activePaymentSession && new Date(activePaymentSession.expiresAt).getTime() >= Date.now()
            ? "Verifikasi otomatis gagal dan bukti pembayaran sudah diteruskan ke review manual admin."
            : serializeError(error),
      });
    } finally {
      verifyingPaymentSessionIds.delete(sessionId);
    }
  });

  router.post("/payment-sessions/:id/simulate-success", async (request, response) => {
    await resolveRequestAuth(runtime, request);
    response.status(410).json({ message: "Simulasi pembayaran sandbox sudah dinonaktifkan. Gunakan payment gateway aktif." });
  });

  return router;
}
