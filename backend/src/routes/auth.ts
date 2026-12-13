import { Router } from "express";
import { asyncHandler } from "../lib/async-handler";
import { GUEST_CART_HEADER, isDeveloper, isOwner, isReseller, requireSignedInUser, resolveRequestAuth } from "../lib/auth";
import {
  MAX_RESELLER_DEPOSIT_AMOUNT,
  MIN_RESELLER_DEPOSIT_AMOUNT,
  normalizeDepositBalance,
} from "../lib/deposit";
import { calculateCart, createCartItem } from "../data";
import { buildStockIssueMessage, findProduct, findStockIssue, recalculateCartItems, syncCartItemsWithProducts, type Runtime } from "../lib/helpers";
import { buildExternalGatewayPaymentAmount, createOrderFromCart, persistOrder } from "../lib/helpers";
import { createId, nowIso } from "../lib/utils";
import type { HomeCmsConfig, Order, PaymentSession, Product } from "../types";

export function createAuthRouter(runtime: Runtime) {
  const router = Router();
  const DEFAULT_HOME_CMS_CONFIG: HomeCmsConfig = {
    hero: {
      eyebrow: "Layanan Instan",
      title: "Langganan digital premium dengan pembayaran cepat dan pengiriman otomatis.",
      copy:
        "Nexora Store menghadirkan pengalaman belanja yang ringkas, mulai dari katalog terkurasi, pembayaran gateway yang cepat, hingga pengiriman akun yang terstruktur.",
      primaryCtaLabel: "Lihat Katalog",
      primaryCtaHref: "/catalog",
      secondaryCtaLabel: "Mulai Belanja",
      secondaryCtaHref: "/checkout",
      imageUrl: null,
      imageUrls: [],
    },
    stats: {
      orderCount: null,
      productCount: null,
      activeCategoryCount: null,
    },
    promoBanner: {
      enabled: false,
      title: "Promo spesial Nexora Store",
      imageUrl: null,
      targetHref: "/catalog",
    },
    support: {
      whatsappEnabled: true,
      whatsappLabel: "WhatsApp Admin",
      whatsappHref: "https://wa.me/6281234567890",
      helpLabel: "Bantuan Admin",
      helpHref: "https://wa.me/6281234567890",
      helpText: "Butuh bantuan order, verifikasi, atau pertanyaan produk? Hubungi admin kami.",
    },
    footer: {
      copyrightText: `Copyright ${new Date().getFullYear()} Nexora Store. All rights reserved.`,
      poweredByLabel: "Rinz Group",
      poweredByHref: "https://rinzgroup.web.id",
      instagramUrl: "",
      linkedinUrl: "",
      tiktokUrl: "",
      visitorLabel: "Pengunjung website",
    },
    resellerUpgrade: {
      enabled: false,
      title: "Upgrade ke Reseller",
      copy: "Aktifkan akun reseller untuk membuka akses katalog khusus reseller selama masa aktif masih berjalan.",
      price: null,
      durationDays: null,
    },
    updatedAt: null,
  };

  router.get("/auth/me", asyncHandler(async (request, response) => {
    const auth = await resolveRequestAuth(runtime, request);

    if (!auth.user) {
      response.json({ user: null, viewerRole: auth.viewerRole });
      return;
    }

    response.json({ user: auth.user, viewerRole: auth.viewerRole });
  }));

  router.patch("/auth/me", asyncHandler(async (request, response) => {
    const auth = await resolveRequestAuth(runtime, request);
    if (!requireSignedInUser(auth) || !auth.user) {
      response.status(401).json({ message: "Login required." });
      return;
    }

    const currentProfile = await runtime.store.getUserProfile(auth.user.uid);
    const displayName = String(request.body.displayName ?? currentProfile?.displayName ?? auth.user.displayName ?? "").trim();
    const whatsappNumber = String(request.body.whatsappNumber ?? currentProfile?.whatsappNumber ?? auth.user.whatsappNumber ?? "").trim();

    const nextProfile = {
      ...(currentProfile ?? {}),
      uid: auth.user.uid,
      email: auth.user.email,
      displayName: displayName || null,
      whatsappNumber: whatsappNumber || null,
      role: currentProfile?.role ?? auth.user.role,
      resellerActivatedAt: currentProfile?.resellerActivatedAt ?? auth.user.resellerActivatedAt ?? null,
      resellerExpiresAt: currentProfile?.resellerExpiresAt ?? auth.user.resellerExpiresAt ?? null,
      depositBalance: normalizeDepositBalance(currentProfile?.depositBalance ?? auth.user.depositBalance),
      status: currentProfile?.status ?? auth.user.status,
      createdAt: currentProfile?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } satisfies import("../types").UserProfile;

    await runtime.store.saveUserProfile(nextProfile);
    response.json({
      user: {
        uid: nextProfile.uid,
        email: nextProfile.email,
        displayName: nextProfile.displayName,
        whatsappNumber: nextProfile.whatsappNumber,
        role: nextProfile.role,
        resellerActivatedAt: nextProfile.resellerActivatedAt ?? null,
        resellerExpiresAt: nextProfile.resellerExpiresAt ?? null,
        depositBalance: nextProfile.depositBalance,
        status: nextProfile.status,
      },
      viewerRole: nextProfile.role,
    });
  }));

  router.get("/auth/reseller-upgrade", asyncHandler(async (request, response) => {
    const auth = await resolveRequestAuth(runtime, request);
    if (!requireSignedInUser(auth) || !auth.user) {
      response.status(401).json({ message: "Login required." });
      return;
    }

    const homeCms = await runtime.store.getHomeCmsConfig();
    const resellerUpgrade = {
      ...DEFAULT_HOME_CMS_CONFIG.resellerUpgrade,
      ...(homeCms.resellerUpgrade ?? {}),
    };
    const isActiveReseller =
      auth.user.role === "reseller" &&
      (!auth.user.resellerExpiresAt || new Date(auth.user.resellerExpiresAt).getTime() > Date.now());

    response.json({
      config: resellerUpgrade,
      membership: {
        role: auth.user.role,
        isActive: isActiveReseller,
        resellerActivatedAt: auth.user.resellerActivatedAt ?? null,
        resellerExpiresAt: auth.user.resellerExpiresAt ?? null,
      },
    });
  }));

  router.post("/auth/reseller-upgrade/payment-session", asyncHandler(async (request, response) => {
    const auth = await resolveRequestAuth(runtime, request);
    if (!requireSignedInUser(auth) || !auth.user) {
      response.status(401).json({ message: "Login required." });
      return;
    }

    if (auth.user.role === "owner" || auth.user.role === "developer") {
      response.status(409).json({ message: "Admin-level account does not require reseller upgrade." });
      return;
    }

    const homeCms = await runtime.store.getHomeCmsConfig();
    const resellerUpgrade = {
      ...DEFAULT_HOME_CMS_CONFIG.resellerUpgrade,
      ...(homeCms.resellerUpgrade ?? {}),
    };

    if (!resellerUpgrade.enabled) {
      response.status(409).json({ message: "Paket upgrade reseller sedang tidak tersedia." });
      return;
    }

    const durationDays = Math.max(1, Math.floor(Number(resellerUpgrade.durationDays ?? 0)));
    const basePrice = Math.max(1, Math.round(Number(resellerUpgrade.price ?? 0)));
    if (!Number.isFinite(basePrice) || basePrice <= 0 || !Number.isFinite(durationDays) || durationDays <= 0) {
      response.status(409).json({ message: "Paket reseller belum dikonfigurasi dengan benar oleh owner." });
      return;
    }

    const isActiveReseller =
      auth.user.role === "reseller" &&
      (!auth.user.resellerExpiresAt || new Date(auth.user.resellerExpiresAt).getTime() > Date.now());
    if (isActiveReseller) {
      response.status(409).json({ message: "Akun reseller Anda masih aktif. Upgrade akan tersedia lagi setelah masa aktif habis." });
      return;
    }

    if (!runtime.paymentGateway.isEnabled()) {
      response.status(400).json({
        message: "Payment gateway aktif belum tersedia. Owner perlu menyiapkan konfigurasi pembayaran terlebih dahulu.",
      });
      return;
    }

    const membershipProduct: Product = {
      id: "reseller-upgrade-membership",
      name: resellerUpgrade.title || "Upgrade ke Reseller",
      category: "membership",
      sellerName: "Nexora Store",
      price: basePrice,
      costPrice: 0,
      modal: 0,
      compareAtPrice: basePrice,
      billingPeriod: `${durationDays} hari`,
      deliverySpeed: "Aktivasi otomatis",
      stockStatus: "ready",
      stockCount: 9999,
      rating: 5,
      reviewCount: 0,
      purchaseCount: 0,
      resellerPrice: null,
      featured: true,
      highlight: `Akses reseller ${durationDays} hari`,
      iconKey: "sparkles",
      description:
        resellerUpgrade.copy ||
        "Aktifkan akses reseller untuk melihat katalog dan harga reseller selama masa aktif berlangsung.",
      productLogoUrl: null,
      outputDescription: null,
    };

    const orderItem = createCartItem(membershipProduct, 1);
    const pricing = buildExternalGatewayPaymentAmount(runtime.paymentGateway.provider, basePrice);
    const order = createOrderFromCart(
      `reseller-upgrade-${auth.user.uid}`,
      [
        {
          ...orderItem,
          lineTotal: basePrice,
          product: membershipProduct,
        },
      ],
      {
        subtotal: basePrice,
        discountAmount: 0,
        total: pricing.payableAmount,
        voucherId: null,
        voucherCode: null,
      },
      {
        name: auth.user.displayName,
        email: auth.user.email,
        whatsapp: auth.user.whatsappNumber,
      },
    );
    const payment = await runtime.paymentGateway.createPayment({
      orderId: order.id,
      amount: pricing.payableAmount,
      baseAmount: pricing.baseAmount,
      customerName: auth.user.displayName,
      customerEmail: auth.user.email,
      customerWhatsapp: auth.user.whatsappNumber,
      description: `Nexora Store reseller upgrade ${order.id}`,
      mode: runtime.mode,
    });
    const payableAmount = payment.amount;
    const serviceFee = Math.max(0, Number((payableAmount - pricing.baseAmount).toFixed(2)));
    const uniqueCode = payment.uniqueCode;

    const session: PaymentSession = {
      id: createId("payment-session"),
      cartId: `reseller-upgrade-${auth.user.uid}`,
      orderId: order.id,
      qrisSourceId: runtime.paymentGateway.provider,
      paymentGateway: runtime.paymentGateway.provider,
      gatewayReference: payment.gatewayReference,
      gatewayStatus: null,
      gatewayPaymentUrl: payment.paymentUrl ?? null,
      gatewayStatusUrl: payment.statusUrl ?? null,
      voucherId: null,
      voucherCode: null,
      subtotalAmount: basePrice,
      discountAmount: 0,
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
      expectedMerchantName: runtime.paymentGateway.provider === "pakasir" ? "Pakasir" : "Sayabayar",
      expectedMerchantCity: "",
      reviewStatus: "pending",
      createdAt: nowIso(),
      customerUserId: auth.user.uid,
      guestCartKey: null,
      mode: runtime.mode,
    };

    const nextOrder: Order = {
      ...order,
      paymentSessionId: session.id,
      qrisSourceId: null,
      total: pricing.payableAmount,
      customerUserId: auth.user.uid,
      guestCartKey: null,
      mode: runtime.mode,
      orderType: "reseller_upgrade",
      resellerDurationDays: durationDays,
      verificationMessage: "Selesaikan pembayaran untuk mengaktifkan akses reseller.",
    };

    await Promise.all([
      persistOrder(runtime, nextOrder),
      runtime.store.savePaymentSession(session),
    ]);

    response.status(201).json({
      order: nextOrder,
      paymentSession: session,
      config: resellerUpgrade,
    });
  }));

  router.post("/auth/reseller-deposit/payment-session", asyncHandler(async (request, response) => {
    const auth = await resolveRequestAuth(runtime, request);
    if (!requireSignedInUser(auth) || !auth.user) {
      response.status(401).json({ message: "Silakan login terlebih dahulu." });
      return;
    }

    if (!isReseller(auth) && !isOwner(auth) && !isDeveloper(auth)) {
      response.status(403).json({ message: "Top up deposit hanya tersedia untuk akun reseller aktif." });
      return;
    }

    const rawAmount = Number(request.body?.amount ?? 0);
    const basePrice = Math.round(rawAmount);
    if (!Number.isFinite(rawAmount) || basePrice < MIN_RESELLER_DEPOSIT_AMOUNT) {
      response.status(400).json({
        message: `Nominal top up minimal Rp${MIN_RESELLER_DEPOSIT_AMOUNT.toLocaleString("id-ID")}.`,
      });
      return;
    }
    if (basePrice > MAX_RESELLER_DEPOSIT_AMOUNT) {
      response.status(400).json({
        message: `Nominal top up maksimal Rp${MAX_RESELLER_DEPOSIT_AMOUNT.toLocaleString("id-ID")} per transaksi.`,
      });
      return;
    }

    if (!runtime.paymentGateway.isEnabled()) {
      response.status(409).json({
        message: "Payment gateway aktif belum tersedia untuk top up deposit.",
      });
      return;
    }

    const depositProduct: Product = {
      id: "reseller-deposit-topup",
      name: `Top Up Saldo Deposit Reseller`,
      category: "deposit",
      sellerName: "Nexora Store",
      price: basePrice,
      costPrice: 0,
      modal: 0,
      compareAtPrice: basePrice,
      billingPeriod: "Saldo Deposit",
      deliverySpeed: "Otomatis setelah bayar",
      stockStatus: "ready",
      stockCount: 9999,
      rating: 5,
      reviewCount: 0,
      purchaseCount: 0,
      resellerPrice: basePrice,
      featured: false,
      highlight: "Top Up Saldo Reseller",
      iconKey: "sparkles",
      description: `Pengisian saldo deposit reseller sebesar Rp${basePrice.toLocaleString("id-ID")}.`,
      productLogoUrl: null,
      outputDescription: null,
    };

    const orderItem = createCartItem(depositProduct, 1);
    const pricing = buildExternalGatewayPaymentAmount(runtime.paymentGateway.provider, basePrice);
    const order = createOrderFromCart(
      `reseller-deposit-${auth.user.uid}`,
      [
        {
          ...orderItem,
          lineTotal: basePrice,
          product: depositProduct,
        },
      ],
      {
        subtotal: basePrice,
        discountAmount: 0,
        total: pricing.payableAmount,
        voucherId: null,
        voucherCode: null,
      },
      {
        name: auth.user.displayName,
        email: auth.user.email,
        whatsapp: auth.user.whatsappNumber,
      },
    );

    const payment = await runtime.paymentGateway.createPayment({
      orderId: order.id,
      amount: pricing.payableAmount,
      baseAmount: pricing.baseAmount,
      customerName: auth.user.displayName,
      customerEmail: auth.user.email,
      customerWhatsapp: auth.user.whatsappNumber,
      description: `Nexora Store deposit topup ${order.id}`,
      mode: runtime.mode,
    });
    const payableAmount = payment.amount;
    const serviceFee = Math.max(0, Number((payableAmount - pricing.baseAmount).toFixed(2)));
    const expectedMerchantName =
      runtime.paymentGateway.provider === "pakasir"
        ? "Pakasir"
        : runtime.paymentGateway.provider === "kitapay"
          ? "KitaPay"
          : "Sayabayar";

    const session: PaymentSession = {
      id: createId("payment-session"),
      cartId: `reseller-deposit-${auth.user.uid}`,
      orderId: order.id,
      qrisSourceId: runtime.paymentGateway.provider,
      paymentGateway: runtime.paymentGateway.provider,
      gatewayReference: payment.gatewayReference,
      gatewayStatus: null,
      gatewayPaymentUrl: payment.paymentUrl ?? null,
      gatewayStatusUrl: payment.statusUrl ?? null,
      voucherId: null,
      voucherCode: null,
      subtotalAmount: basePrice,
      discountAmount: 0,
      baseAmount: pricing.baseAmount,
      serviceFee,
      amount: payableAmount,
      ...("gatewayAmount" in payment && typeof payment.gatewayAmount === "number"
        ? { gatewayAmount: payment.gatewayAmount }
        : {}),
      uniqueCode: payment.uniqueCode,
      qrImageDataUrl: payment.qrImageDataUrl,
      qrPayload: payment.qrPayload,
      expiresAt: payment.expiresAt,
      status: "awaiting_payment",
      expectedAmount: payableAmount,
      expectedMerchantPan: "",
      expectedMerchantName,
      expectedMerchantCity: "",
      reviewStatus: "pending",
      createdAt: nowIso(),
      customerUserId: auth.user.uid,
      guestCartKey: null,
      mode: runtime.mode,
    };

    const nextOrder: Order = {
      ...order,
      paymentSessionId: session.id,
      qrisSourceId: null,
      total: pricing.payableAmount,
      customerUserId: auth.user.uid,
      guestCartKey: null,
      salesChannel: "reseller",
      mode: runtime.mode,
      orderType: "reseller_deposit",
      depositTopUpAmount: basePrice,
      depositCreditedAt: null,
      verificationMessage: "Selesaikan pembayaran untuk menambahkan saldo deposit reseller.",
    };

    await Promise.all([
      persistOrder(runtime, nextOrder),
      runtime.store.savePaymentSession(session),
    ]);

    response.status(201).json({
      order: nextOrder,
      paymentSession: session,
    });
  }));

  router.post("/auth/merge-guest-cart", asyncHandler(async (request, response) => {
    const auth = await resolveRequestAuth(runtime, request);
    if (!requireSignedInUser(auth)) {
      response.status(401).json({ message: "Login required." });
      return;
    }
    const currentUser = auth.user;
    if (!currentUser) {
      response.status(401).json({ message: "Login required." });
      return;
    }

    const rawGuestHeader = request.headers[GUEST_CART_HEADER];
    const guestCartKey = String(
      request.body.guestCartKey ??
        (Array.isArray(rawGuestHeader) ? rawGuestHeader[0] : rawGuestHeader ?? ""),
    ).trim();
    if (!guestCartKey) {
      response.status(400).json({ message: "guestCartKey is required" });
      return;
    }

    const [guestCart, userCart, products] = await Promise.all([
      runtime.store.getScopedCart(guestCartKey),
      runtime.store.getScopedCart(currentUser.uid),
      runtime.store.getProducts(),
    ]);
    const syncedGuestItems = syncCartItemsWithProducts(guestCart.items, products);
    const syncedUserItems = syncCartItemsWithProducts(userCart.items, products);
    const mergedByProduct = new Map<string, number>();

    for (const item of syncedUserItems) {
      mergedByProduct.set(item.productId, (mergedByProduct.get(item.productId) ?? 0) + item.quantity);
    }
    for (const item of syncedGuestItems) {
      mergedByProduct.set(item.productId, (mergedByProduct.get(item.productId) ?? 0) + item.quantity);
    }

    const mergedItems = [...mergedByProduct.entries()].flatMap(([productId, quantity]) => {
      const product = findProduct(products, productId);
      if (!product) {
        return [];
      }
      return [createCartItem(product, quantity)];
    });

    const stockIssue = findStockIssue(mergedItems.map((item) => ({ product: item.product, quantity: item.quantity })));
    if (stockIssue) {
      response.status(409).json({ message: buildStockIssueMessage(stockIssue.product, stockIssue.quantity) });
      return;
    }

    const nextUserCart = calculateCart(recalculateCartItems(mergedItems), `cart-${currentUser.uid}`);
    const clearedGuestCart = calculateCart([], `cart-${guestCartKey}`);
    await Promise.all([
      runtime.store.setScopedCart(currentUser.uid, nextUserCart),
      runtime.store.setScopedCart(guestCartKey, clearedGuestCart),
    ]);

    response.json(nextUserCart);
  }));

  router.patch("/auth/users/:uid/role", asyncHandler(async (request, response) => {
    const auth = await resolveRequestAuth(runtime, request);
    if (!isOwner(auth) && !isDeveloper(auth)) {
      response.status(403).json({ message: "Owner access required." });
      return;
    }

    const nextRole = String(request.body.role ?? "").trim();
    if (!["owner", "developer", "stocker", "reseller", "customer"].includes(nextRole)) {
      response.status(400).json({ message: "Valid role is required." });
      return;
    }

    const profile = await runtime.store.setUserRole(
      String(request.params.uid ?? ""),
      nextRole as "owner" | "developer" | "stocker" | "reseller" | "customer",
    );
    response.json(profile);
  }));

  router.patch("/auth/users/role/by-email", asyncHandler(async (request, response) => {
    const adminKey = process.env.ADMIN_PANEL_KEY;
    const providedKey = request.headers["x-admin-key"];
    const hasAdminKeyAccess = Boolean(
      adminKey &&
      typeof providedKey === "string" &&
      providedKey === adminKey,
    );
    const auth = hasAdminKeyAccess ? null : await resolveRequestAuth(runtime, request);
    if (!hasAdminKeyAccess && (!auth || (!isOwner(auth) && !isDeveloper(auth)))) {
      response.status(403).json({ message: "Owner access required." });
      return;
    }

    const email = String(request.body.email ?? "").trim().toLowerCase();
    const nextRole = String(request.body.role ?? "").trim();
    if (!email) {
      response.status(400).json({ message: "Valid email is required." });
      return;
    }
    if (!["owner", "developer", "stocker", "reseller", "customer"].includes(nextRole)) {
      response.status(400).json({ message: "Valid role is required." });
      return;
    }

    const profile = await runtime.store.setUserRoleByEmail(
      email,
      nextRole as "owner" | "developer" | "stocker" | "reseller" | "customer",
    );
    response.json(profile);
  }));

  return router;
}
