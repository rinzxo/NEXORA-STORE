import {
  buildInitialCart,
  calculateCart,
  products as seedProducts,
} from "../data";
import { normalizeOrder } from "../lib/order-state";
import { createId, nowIso } from "../lib/utils";
import type {
  Cart,
  CartItem,
  ExternalSupplierConfig,
  HomeCmsConfig,
  InventoryAccount,
  Order,
  PaymentProof,
  PaymentSandboxConfig,
  PaymentSession,
  Product,
  QrisSource,
  RuntimeMode,
  StockSnapshot,
  UserProfile,
  UserRole,
  Voucher,
} from "../types";
import type { AppState, DataStore } from "./store";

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
  leaderboardReward: {
    rank1VoucherValue: 50000,
    rank2VoucherValue: 30000,
    rank3VoucherValue: 10000,
    rank4To10VoucherValue: 5000,
    rank1ProductId: null,
    rank2ProductId: null,
    rank3ProductId: null,
    rank4To10ProductId: null,
    allTimeRank1VoucherValue: 100000,
    allTimeRank2VoucherValue: 50000,
    allTimeRank3VoucherValue: 25000,
    allTimeRank4To10VoucherValue: 10000,
    allTimeRank1ProductId: null,
    allTimeRank2ProductId: null,
    allTimeRank3ProductId: null,
    allTimeRank4To10ProductId: null,
  },
  updatedAt: null,
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

function createStockSnapshot(productId: string, accounts: InventoryAccount[]): StockSnapshot {
  const productAccounts = accounts.filter((account) => account.productId === productId);
  const available = productAccounts.filter((account) => account.status === "available").length;
  const reserved = productAccounts.filter((account) => account.status === "reserved").length;
  const delivered = productAccounts.filter((account) => account.status === "delivered").length;

  return {
    productId,
    available,
    reserved,
    delivered,
    total: available + reserved + delivered,
    updatedAt: nowIso(),
  };
}

function applyStockToProducts(products: Product[], inventoryAccounts: InventoryAccount[]) {
  const hasInventoryAccounts = inventoryAccounts.length > 0;
  const snapshotsByProductId = new Map(
    products.map((product) => [
      product.id,
      createStockSnapshot(product.id, inventoryAccounts),
    ] as const),
  );

  return products.map((product) => {
    const isApiStock = product.stockSource === "api";
    const snapshot = snapshotsByProductId.get(product.id);
    const stockCount = isApiStock
      ? Math.max(999, Math.floor(Number(product.stockCount) || 0) || 999)
      : (hasInventoryAccounts
        ? snapshot?.available ?? 0
        : Math.max(0, Math.floor(Number(product.stockCount) || 0)));

    const stockStatus: Product["stockStatus"] = isApiStock || stockCount > 3 ? "ready" : "limited";

    return {
      ...product,
      active: product.active ?? true,
      stockSource: product.stockSource ?? "database",
      apiSupplierId: product.apiSupplierId ?? null,
      apiProductId: product.apiProductId ?? null,
      stockCount,
      stockStatus,
    };
  });
}

export function createLocalDataStore(mode: RuntimeMode = "production"): DataStore {
  let cart = buildInitialCart();
  const scopedCarts = new Map<string, Cart>();
  let products = clone(seedProducts);
  let qrisSources: QrisSource[] = [];
  let inventoryAccounts: InventoryAccount[] = [];
  let orders: Order[] = [];
  let paymentSessions: PaymentSession[] = [];
  let paymentProofs: PaymentProof[] = [];
  let vouchers: Voucher[] = [];
  let paymentSandboxConfig: PaymentSandboxConfig = {
    enabled: false,
    updatedAt: null,
  };
  let homeCmsConfig = clone(DEFAULT_HOME_CMS_CONFIG);
  let externalSuppliers: ExternalSupplierConfig[] = [];
  let visitorCount = 0;
  const users = new Map<string, UserProfile>();

  function getScopedCartByKey(scopeKey: string) {
    const normalizedScopeKey = scopeKey.trim() || "guest-default";
    const existingCart = scopedCarts.get(normalizedScopeKey);
    if (existingCart) {
      return existingCart;
    }

    const nextCart = buildInitialCart(`cart-${normalizedScopeKey}`);
    scopedCarts.set(normalizedScopeKey, nextCart);
    return nextCart;
  }

  function saveUserProfileValue(profile: UserProfile) {
    users.set(profile.uid, clone(profile));
  }

  function getProfileByEmail(email: string) {
    const normalizedEmail = normalizeEmail(email);
    return [...users.values()].find((profile) => normalizeEmail(profile.email) === normalizedEmail) ?? null;
  }

  function buildNewProfile(uid: string, role: UserRole, email = ""): UserProfile {
    return {
      uid,
      email,
      displayName: null,
      whatsappNumber: null,
      role,
      resellerActivatedAt: null,
      resellerExpiresAt: null,
      status: "active",
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
  }

  async function getStockSnapshots() {
    return products.map((product) => createStockSnapshot(product.id, inventoryAccounts));
  }

  const store: DataStore = {
    mode,

    async getState(): Promise<AppState> {
      return clone({
        cart,
        products: applyStockToProducts(products, inventoryAccounts),
        qrisSources,
        inventoryAccounts,
        orders,
        paymentSessions,
        paymentProofs,
        vouchers,
      });
    },

    async getProducts() {
      return clone(applyStockToProducts(products, inventoryAccounts));
    },

    async getProductsByIds(ids: string[]) {
      const uniqueIds = [...new Set(ids)];
      const filteredProducts = products.filter(p => uniqueIds.includes(p.id));
      return clone(applyStockToProducts(filteredProducts, inventoryAccounts));
    },

    async getQrisSources() {
      return clone(qrisSources);
    },

    async getCart() {
      return clone(cart);
    },

    async getScopedCart(scopeKey: string) {
      return clone(getScopedCartByKey(scopeKey));
    },

    async getOrders() {
      return clone(orders.map((order) => normalizeOrder(order)));
    },

    async getRecentOrders(limit: number) {
      return clone(
        orders
          .map((order) => normalizeOrder(order))
          .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
          .slice(0, Math.max(0, Math.floor(limit))),
      );
    },

    async getOrdersPage(options: {
      offset?: number;
      limit?: number;
      status?: string;
      hideUnpaid?: boolean;
      dateFromIso?: string | null;
      dateToIso?: string | null;
    }) {
      const offset = Math.max(0, Math.floor(options.offset ?? 0));
      const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 50)));
      const normalizedStatus = String(options.status ?? "").trim().toLowerCase();
      const hideUnpaid = Boolean(options.hideUnpaid);
      const fromMs = options.dateFromIso ? new Date(options.dateFromIso).getTime() : Number.NaN;
      const toMs = options.dateToIso ? new Date(options.dateToIso).getTime() : Number.NaN;

      return clone(
        orders
          .map((order) => normalizeOrder(order))
          .filter((order) => {
            if (order.status === "cart_active") return false;
            if (hideUnpaid && order.status === "awaiting_payment") return false;
            const createdMs = new Date(order.createdAt).getTime();
            if (Number.isFinite(fromMs) && (!Number.isFinite(createdMs) || createdMs < fromMs)) return false;
            if (Number.isFinite(toMs) && (!Number.isFinite(createdMs) || createdMs > toMs)) return false;
            if (!normalizedStatus || normalizedStatus === "all") return true;
            if (normalizedStatus === "pending_payment") {
              return ["awaiting_payment", "proof_uploaded", "ocr_checking"].includes(order.status);
            }
            if (normalizedStatus === "failed") {
              return ["rejected_proof", "failed_verification", "expired"].includes(order.status);
            }
            return order.status === normalizedStatus;
          })
          .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
          .slice(offset, offset + limit),
      );
    },

    async getPaymentSessions() {
      return clone(paymentSessions);
    },

    async getPaymentProofs() {
      return clone(paymentProofs);
    },

    async getPaymentProofsByReviewStatus(reviewStatus: PaymentProof["reviewStatus"]) {
      return clone(paymentProofs.filter((proof) => proof.reviewStatus === reviewStatus));
    },

    async getPaymentSessionByGatewayReference(gatewayReference: string) {
      return clone(paymentSessions.find((session) => session.gatewayReference === gatewayReference) ?? null);
    },

    async getPaymentSessionsByOrderIds(orderIds: string[]) {
      const ids = new Set(orderIds);
      return clone(paymentSessions.filter((session) => ids.has(session.orderId)));
    },

    async getOrdersByIds(orderIds: string[]) {
      const ids = new Set(orderIds);
      return clone(orders.filter((order) => ids.has(order.id)).map((order) => normalizeOrder(order)));
    },

    async getOrdersByStatus(status: Order["status"]) {
      return clone(orders.filter((order) => order.status === status).map((order) => normalizeOrder(order)));
    },

    async getOrdersByCustomerUserId(customerUserId: string) {
      return clone(
        orders
          .filter((order) => order.customerUserId === customerUserId)
          .map((order) => normalizeOrder(order)),
      );
    },

    async getOrdersByGuestKey(guestKey: string) {
      return clone(
        orders
          .filter((order) => order.guestCartKey === guestKey)
          .map((order) => normalizeOrder(order)),
      );
    },

    async getOrderById(id: string) {
      const order = orders.find((entry) => entry.id === id);
      return order ? clone(normalizeOrder(order)) : null;
    },

    async getOrderByPaymentSessionId(paymentSessionId: string) {
      const order = orders.find((entry) => entry.paymentSessionId === paymentSessionId);
      return order ? clone(normalizeOrder(order)) : null;
    },

    async getOrderByArchivedGatewayReference(gatewayReference: string) {
      const order = orders.find((entry) => entry.paymentSessionArchive?.gatewayReference === gatewayReference);
      return order ? clone(normalizeOrder(order)) : null;
    },

    async getPaymentSessionById(id: string) {
      return clone(paymentSessions.find((session) => session.id === id) ?? null);
    },

    async getPaymentProofById(id: string) {
      return clone(paymentProofs.find((proof) => proof.id === id) ?? null);
    },

    async getPaymentProofByOrderId(orderId: string) {
      return clone(paymentProofs.find((proof) => proof.orderId === orderId) ?? null);
    },

    async getOrderCount() {
      return orders.filter((order) => order.status !== "cart_active").length;
    },

    async getOrderCountByStatus(status: Order["status"]) {
      return orders.filter((order) => order.status === status).length;
    },

    async getVisitorCount() {
      return visitorCount;
    },

    async getPaymentSandboxConfig() {
      return clone(paymentSandboxConfig);
    },

    async getHomeCmsConfig() {
      return clone(homeCmsConfig);
    },

    async getExternalSuppliers() {
      return clone(externalSuppliers);
    },

    async getUserProfile(uid: string) {
      return clone(users.get(uid) ?? null);
    },

    async getUserProfileAnyMode(uid: string) {
      return clone(users.get(uid) ?? null);
    },

    async getUserProfileByEmail(email: string) {
      return clone(getProfileByEmail(email));
    },

    getStockSnapshots,

    async getInventoryAccounts() {
      return clone(inventoryAccounts);
    },

    async getInventoryAccountsByIds(ids: string[]) {
      const idSet = new Set(ids);
      return clone(inventoryAccounts.filter((account) => idSet.has(account.id)));
    },

    async getReservedInventoryForOrder(orderId: string) {
      return clone(inventoryAccounts.filter((account) => account.reservedForOrderId === orderId));
    },

    async getVouchers() {
      return clone(vouchers);
    },

    async setCart(nextCart: Cart) {
      cart = clone(nextCart);
    },

    async setScopedCart(scopeKey: string, nextCart: Cart) {
      scopedCarts.set(scopeKey.trim() || "guest-default", clone(nextCart));
    },

    async saveProduct(product: Product) {
      const index = products.findIndex((entry) => entry.id === product.id);
      if (index >= 0) {
        products[index] = clone(product);
      } else {
        products.push(clone(product));
      }
    },

    async deleteProduct(productId: string) {
      products = products.filter((product) => product.id !== productId);
    },

    async saveQrisSource(qrisSource: QrisSource) {
      const index = qrisSources.findIndex((entry) => entry.id === qrisSource.id);
      if (index >= 0) {
        qrisSources[index] = clone(qrisSource);
      } else {
        qrisSources.push(clone(qrisSource));
      }
    },

    async saveInventoryAccount(account: InventoryAccount) {
      const index = inventoryAccounts.findIndex((entry) => entry.id === account.id);
      if (index >= 0) {
        inventoryAccounts[index] = clone(account);
      } else {
        inventoryAccounts.push(clone(account));
      }
    },

    async deleteInventoryAccountsByProductId(productId: string) {
      inventoryAccounts = inventoryAccounts.filter((account) => account.productId !== productId);
    },

    async deleteInventoryAccountsByIds(ids: string[]) {
      const idSet = new Set(ids);
      inventoryAccounts = inventoryAccounts.filter((account) => !idSet.has(account.id));
    },

    async removeAvailableInventoryAccounts(productId: string, options?: { count?: number }) {
      const requestedCount = Math.max(0, Math.floor(Number(options?.count ?? Number.POSITIVE_INFINITY)));
      let removedCount = 0;
      inventoryAccounts = inventoryAccounts.filter((account) => {
        if (account.productId !== productId || account.status !== "available" || removedCount >= requestedCount) {
          return true;
        }

        removedCount += 1;
        return false;
      });

      return {
        removedCount,
        stockSnapshot: createStockSnapshot(productId, inventoryAccounts),
      };
    },

    async saveOrder(order: Order) {
      const normalizedOrder = normalizeOrder(order);
      const index = orders.findIndex((entry) => entry.id === normalizedOrder.id);
      if (index >= 0) {
        orders[index] = clone(normalizedOrder);
      } else {
        orders.push(clone(normalizedOrder));
      }
    },

    async deleteOrder(orderId: string) {
      orders = orders.filter((entry) => entry.id !== orderId);
    },

    async savePaymentSession(session: PaymentSession) {
      const index = paymentSessions.findIndex((entry) => entry.id === session.id);
      if (index >= 0) {
        paymentSessions[index] = clone(session);
      } else {
        paymentSessions.push(clone(session));
      }
    },

    async deletePaymentSession(sessionId: string) {
      paymentSessions = paymentSessions.filter((entry) => entry.id !== sessionId);
    },

    async savePaymentProof(proof: PaymentProof) {
      const index = paymentProofs.findIndex((entry) => entry.id === proof.id);
      if (index >= 0) {
        paymentProofs[index] = clone(proof);
      } else {
        paymentProofs.push(clone(proof));
      }
    },

    async saveInventoryAccounts(accounts: InventoryAccount[]) {
      for (const account of accounts) {
        await store.saveInventoryAccount(account);
      }
    },

    async upsertInventoryAccounts(accounts: InventoryAccount[]) {
      for (const account of accounts) {
        await store.saveInventoryAccount(account);
      }
    },

    async reserveInventoryForOrder(orderId: string, items: CartItem[]) {
      const nextInventoryAccounts = clone(inventoryAccounts);
      const selectedById = new Map(
        nextInventoryAccounts
          .filter((account) => account.reservedForOrderId === orderId && (account.status === "reserved" || account.status === "delivered"))
          .map((account) => [account.id, account] as const),
      );
      const requiredByProduct = new Map<string, { quantity: number; productName: string }>();

      for (const item of items) {
        const quantity = Math.max(1, Math.floor(item.quantity));
        const currentRequirement = requiredByProduct.get(item.productId);
        requiredByProduct.set(item.productId, {
          quantity: (currentRequirement?.quantity ?? 0) + quantity,
          productName: item.product?.name ?? "Produk",
        });
      }

      for (const [productId, requirement] of requiredByProduct) {
        const alreadySelected = [...selectedById.values()].filter((account) => account.productId === productId).length;
        const missingQuantity = Math.max(0, requirement.quantity - alreadySelected);

        if (missingQuantity <= 0) {
          continue;
        }

        const available = nextInventoryAccounts
          .filter((account) => account.productId === productId && account.status === "available")
          .slice(0, missingQuantity);

        if (available.length < missingQuantity) {
          return {
            ok: false as const,
            message: `Stok ${requirement.productName} tidak tersedia untuk pesanan ini.`,
          };
        }

        for (const account of available) {
          account.status = "reserved";
          account.reservedForOrderId = orderId;
          selectedById.set(account.id, account);
        }
      }

      const reservedAccounts = [...requiredByProduct.entries()].flatMap(([productId, requirement]) =>
        [...selectedById.values()]
          .filter((account) => account.productId === productId)
          .slice(0, requirement.quantity),
      );

      inventoryAccounts = nextInventoryAccounts;
      return { ok: true as const, accounts: clone(reservedAccounts) };
    },

    async commitReservedInventoryForOrder(orderId: string) {
      const committedAccounts: InventoryAccount[] = [];
      inventoryAccounts = inventoryAccounts.map((account) => {
        if (account.reservedForOrderId !== orderId) {
          return account;
        }

        const nextAccount: InventoryAccount = {
          ...account,
          status: "delivered",
          soldAt: account.soldAt ?? nowIso(),
          reservedForOrderId: null,
        };
        committedAccounts.push(nextAccount);
        return nextAccount;
      });
      return clone(committedAccounts);
    },

    async releaseReservedInventoryForOrder(orderId: string) {
      inventoryAccounts = inventoryAccounts.map((account) => (
        account.reservedForOrderId === orderId
          ? {
              ...account,
              status: "available",
              reservedForOrderId: null,
            }
          : account
      ));
    },

    async savePaymentSandboxConfig(config: PaymentSandboxConfig) {
      paymentSandboxConfig = clone(config);
    },

    async saveHomeCmsConfig(config: HomeCmsConfig) {
      homeCmsConfig = clone(config);
    },

    async saveExternalSuppliers(suppliers: ExternalSupplierConfig[]) {
      externalSuppliers = clone(suppliers);
    },

    async saveVoucher(voucher: Voucher) {
      const index = vouchers.findIndex((entry) => entry.id === voucher.id);
      if (index >= 0) {
        vouchers[index] = clone(voucher);
      } else {
        vouchers.push(clone(voucher));
      }
    },

    async deleteVoucher(voucherId: string) {
      vouchers = vouchers.filter((voucher) => voucher.id !== voucherId);
    },

    async incrementVisitorCount() {
      visitorCount += 1;
      return visitorCount;
    },

    async saveUserProfile(profile: UserProfile) {
      saveUserProfileValue(profile);
    },

    async setUserRole(uid: string, role: UserRole, options?: { resellerActivatedAt?: string | null; resellerExpiresAt?: string | null }) {
      const existingProfile = users.get(uid) ?? buildNewProfile(uid, role);
      const nextProfile: UserProfile = {
        ...existingProfile,
        role,
        resellerActivatedAt: options?.resellerActivatedAt ?? (role === "reseller" ? existingProfile.resellerActivatedAt ?? null : null),
        resellerExpiresAt: options?.resellerExpiresAt ?? (role === "reseller" ? existingProfile.resellerExpiresAt ?? null : null),
        updatedAt: nowIso(),
      };
      saveUserProfileValue(nextProfile);
      return clone(nextProfile);
    },

    async setUserRoleByEmail(email: string, role: UserRole, options?: { resellerActivatedAt?: string | null; resellerExpiresAt?: string | null }) {
      const normalizedEmail = normalizeEmail(email);
      const existingProfile = getProfileByEmail(normalizedEmail);
      const nextProfile: UserProfile = {
        ...(existingProfile ?? buildNewProfile(createId("local-user"), role, normalizedEmail)),
        email: normalizedEmail,
        role,
        resellerActivatedAt: options?.resellerActivatedAt ?? (role === "reseller" ? existingProfile?.resellerActivatedAt ?? null : null),
        resellerExpiresAt: options?.resellerExpiresAt ?? (role === "reseller" ? existingProfile?.resellerExpiresAt ?? null : null),
        updatedAt: nowIso(),
      };
      saveUserProfileValue(nextProfile);
      return clone(nextProfile);
    },

    async claimInventoryForOrder(orderId: string, items: CartItem[]) {
      const reservation = await store.reserveInventoryForOrder(orderId, items);
      if (!reservation.ok) {
        return reservation;
      }

      const committedAccounts = await store.commitReservedInventoryForOrder(orderId);
      return {
        ok: true as const,
        credentials: committedAccounts.map((account) => ({
          productId: account.productId,
          email: account.email,
          password: account.password,
          inviteLink: account.inviteLink ?? null,
          username: account.username ?? null,
          description: account.description ?? null,
          soldAt: account.soldAt ?? null,
        })),
      };
    },
  };

  return store;
}
