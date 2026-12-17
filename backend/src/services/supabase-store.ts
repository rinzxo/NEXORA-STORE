import {
  buildInitialCart,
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
import { createSupabaseRestClient } from "./supabase-rest-client";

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

function normalizeEmail(value?: string | null) {
  return String(value || "").trim().toLowerCase();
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

function applyStockSnapshotsToProducts(products: Product[], snapshots: StockSnapshot[]) {
  const hasManagedInventory = snapshots.length > 0;
  const snapshotsByProductId = new Map(snapshots.map((snapshot) => [snapshot.productId, snapshot] as const));

  return products.map((product) => {
    const isApiStock = product.stockSource === "api";
    const snapshot = snapshotsByProductId.get(product.id);
    const stockCount = isApiStock
      ? Math.max(999, Math.floor(Number(product.stockCount) || 0) || 999)
      : (hasManagedInventory
        ? Math.max(0, Math.floor(Number(snapshot?.available ?? 0)))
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

export function createSupabaseDataStore(mode: RuntimeMode = "production"): DataStore {
  const client = createSupabaseRestClient(mode);

  async function listCollection<T>(collection: string, options?: { limit?: number; order?: string }) {
    return (await client.listDocuments<T>(collection, options)).map((entry) => entry.data);
  }

  async function listCollectionByJsonText<T>(collection: string, field: string, value: string, options?: { limit?: number; order?: string }) {
    return (await client.listDocuments<T>(collection, {
      filters: {
        [`data->>${field}`]: `eq.${value}`,
      },
      limit: options?.limit,
      order: options?.order,
    })).map((entry) => entry.data);
  }

  function uniqueFilterValues(values: string[]) {
    return [...new Set(values.map((value) => String(value).trim()).filter(Boolean))];
  }

  function inFilter(values: string[]) {
    return `in.(${values.join(",")})`;
  }

  async function listCollectionByDocumentIds<T>(collection: string, ids: string[]) {
    const uniqueIds = uniqueFilterValues(ids);
    if (uniqueIds.length === 0) {
      return [];
    }

    const chunks: string[][] = [];
    for (let index = 0; index < uniqueIds.length; index += 100) {
      chunks.push(uniqueIds.slice(index, index + 100));
    }

    const results = await Promise.all(
      chunks.map((chunk) =>
        client.listDocuments<T>(collection, {
          filters: {
            doc_id: inFilter(chunk),
          },
        }),
      ),
    );
    return results.flatMap((entries) => entries.map((entry) => entry.data));
  }

  async function listCollectionByJsonTextIn<T>(collection: string, field: string, values: string[]) {
    const uniqueValues = uniqueFilterValues(values);
    if (uniqueValues.length === 0) {
      return [];
    }

    const chunks: string[][] = [];
    for (let index = 0; index < uniqueValues.length; index += 100) {
      chunks.push(uniqueValues.slice(index, index + 100));
    }

    const results = await Promise.all(
      chunks.map((chunk) =>
        client.listDocuments<T>(collection, {
          filters: {
            [`data->>${field}`]: inFilter(chunk),
          },
        }),
      ),
    );
    return results.flatMap((entries) => entries.map((entry) => entry.data));
  }

  async function saveCollectionDocument<T extends { id: string }>(collection: string, document: T) {
    await client.upsertDocument(collection, document.id, document);
  }

  async function saveStockSnapshotDocument(snapshot: StockSnapshot) {
    await client.upsertDocument("stockSnapshots", snapshot.productId, snapshot);
  }

  async function ensureSeedProducts() {
    const products = await listCollection<Product>("products");
    if (products.length > 0) {
      return products;
    }

    await Promise.all(seedProducts.map((product) => saveCollectionDocument("products", product)));
    return clone(seedProducts);
  }

  async function getProductsRaw() {
    return ensureSeedProducts();
  }

  async function getProductsByIdsRaw(ids: string[]) {
    const uniqueIds = uniqueFilterValues(ids);
    if (uniqueIds.length === 0) return [];
    
    // Check if we already have them loaded in memory
    if (seedProducts.length > 0) {
       const matched = seedProducts.filter((product) => uniqueIds.includes(product.id));
       if (matched.length === uniqueIds.length) {
         return clone(matched);
       }
    }

    return listCollectionByDocumentIds<Product>("products", uniqueIds);
  }

  async function getInventoryAccountsRaw() {
    return listCollection<InventoryAccount>("inventoryAccounts");
  }

  async function getInventoryAccountsByProductIdRaw(productId: string) {
    return listCollectionByJsonText<InventoryAccount>("inventoryAccounts", "productId", productId);
  }

  async function getPaymentSandboxConfigRaw(): Promise<PaymentSandboxConfig> {
    return (await client.getDocument<PaymentSandboxConfig>("system", "paymentSandboxConfig")) ?? {
      enabled: false,
      updatedAt: null,
    };
  }

  async function getHomeCmsConfigRaw(): Promise<HomeCmsConfig> {
    return (await client.getDocument<HomeCmsConfig>("system", "homeCmsConfig")) ?? clone(DEFAULT_HOME_CMS_CONFIG);
  }

  async function getVisitorCountRaw() {
    const document = await client.getDocument<{ value: number }>("system", "visitorCount");
    return Math.max(0, Math.floor(Number(document?.value ?? 0)));
  }

  async function getScopedCartDocument(scopeKey: string) {
    const normalizedScopeKey = scopeKey.trim() || "guest-default";
    return (await client.getDocument<Cart>("carts", `scope:${normalizedScopeKey}`)) ?? buildInitialCart(`cart-${normalizedScopeKey}`);
  }

  async function rebuildStockSnapshotsFromInventory(products: Product[]) {
    const inventoryAccounts = await getInventoryAccountsRaw();
    const snapshots = products.map((product) => createStockSnapshot(product.id, inventoryAccounts));
    if (inventoryAccounts.length > 0) {
      await Promise.all(snapshots.map((snapshot) => saveStockSnapshotDocument(snapshot)));
    }
    return snapshots;
  }

  async function getCatalogStockSnapshotsRaw(products: Product[]) {
    const storedSnapshots = await listCollection<StockSnapshot>("stockSnapshots");
    const productIds = new Set(products.map((product) => product.id));
    if (storedSnapshots.length > 0 && products.every((product) => storedSnapshots.some((snapshot) => snapshot.productId === product.id))) {
      return storedSnapshots.filter((snapshot) => productIds.has(snapshot.productId));
    }

    const inventoryAccounts = await getInventoryAccountsRaw();
    if (inventoryAccounts.length === 0) {
      return [];
    }

    const snapshots = products.map((product) => createStockSnapshot(product.id, inventoryAccounts));
    await Promise.all(snapshots.map((snapshot) => saveStockSnapshotDocument(snapshot)));
    return snapshots;
  }

  async function getStockSnapshotsRaw() {
    const products = await getProductsRaw();
    const storedSnapshots = await listCollection<StockSnapshot>("stockSnapshots");
    const productIds = new Set(products.map((product) => product.id));
    if (storedSnapshots.length > 0 && products.every((product) => storedSnapshots.some((snapshot) => snapshot.productId === product.id))) {
      return products.map((product) =>
        storedSnapshots.find((snapshot) => snapshot.productId === product.id) ?? createStockSnapshot(product.id, []),
      );
    }

    const snapshots = await rebuildStockSnapshotsFromInventory(products);
    return snapshots.filter((snapshot) => productIds.has(snapshot.productId));
  }

  async function rebuildStockSnapshotForProduct(productId: string) {
    const accounts = await getInventoryAccountsByProductIdRaw(productId);
    const snapshot = createStockSnapshot(productId, accounts);
    await saveStockSnapshotDocument(snapshot);
    return snapshot;
  }

  async function rebuildStockSnapshotsForProducts(productIds: string[]) {
    const uniqueProductIds = uniqueFilterValues(productIds);
    await Promise.all(uniqueProductIds.map((productId) => rebuildStockSnapshotForProduct(productId)));
  }

  const store: DataStore = {
    mode,

    async getState(): Promise<AppState> {
      const [
        cart,
        products,
        qrisSources,
        inventoryAccounts,
        orders,
        paymentSessions,
        paymentProofs,
        vouchers,
      ] = await Promise.all([
        store.getCart(),
        store.getProducts(),
        store.getQrisSources(),
        store.getInventoryAccounts(),
        store.getOrders(),
        store.getPaymentSessions(),
        store.getPaymentProofs(),
        store.getVouchers(),
      ]);

      return {
        cart,
        products,
        qrisSources,
        inventoryAccounts,
        orders,
        paymentSessions,
        paymentProofs,
        vouchers,
      };
    },

    async getProducts() {
      const products = await getProductsRaw();
      const stockSnapshots = await getCatalogStockSnapshotsRaw(products);
      return clone(applyStockSnapshotsToProducts(products, stockSnapshots));
    },

    async getProductsByIds(ids: string[]) {
      const products = await getProductsByIdsRaw(ids);
      if (products.length === 0) return [];
      const snapshots = await listCollectionByJsonTextIn<StockSnapshot>("stockSnapshots", "productId", products.map(p => p.id));
      return applyStockSnapshotsToProducts(products, snapshots);
    },

    async getQrisSources() {
      return clone(await listCollection<QrisSource>("qrisSources"));
    },

    async getCart() {
      return clone((await client.getDocument<Cart>("carts", "default")) ?? buildInitialCart());
    },

    async getScopedCart(scopeKey: string) {
      return clone(await getScopedCartDocument(scopeKey));
    },

    async getOrders() {
      return clone((await listCollection<Order>("orders")).map((order) => normalizeOrder(order)));
    },

    async getRecentOrders(limit: number) {
      const normalizedLimit = Math.max(1, Math.min(100, Math.floor(limit) || 20));
      return clone(
        (await listCollection<Order>("orders", {
          order: "data->>createdAt.desc",
          limit: normalizedLimit,
        }))
          .map((order) => normalizeOrder(order))
          .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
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

      const filters: Record<string, string> = {};
      if (
        ["success", "refund", "needs_review", "expired", "rejected_proof", "failed_verification", "awaiting_payment"].includes(
          normalizedStatus,
        )
      ) {
        if (hideUnpaid && normalizedStatus === "awaiting_payment") {
          return [];
        }
        filters["data->>status"] = `eq.${normalizedStatus}`;
      } else if (normalizedStatus === "pending_payment") {
        filters["data->>status"] = hideUnpaid
          ? "in.(proof_uploaded,ocr_checking)"
          : "in.(awaiting_payment,proof_uploaded,ocr_checking)";
      } else if (normalizedStatus === "failed") {
        filters["data->>status"] = "in.(rejected_proof,failed_verification,expired)";
      } else {
        filters["data->>status"] = hideUnpaid
          ? "not.in.(cart_active,awaiting_payment)"
          : "neq.cart_active";
      }

      const extraFilters: Array<[string, string]> = [];
      if (options.dateFromIso) {
        extraFilters.push(["data->>createdAt", `gte.${options.dateFromIso}`]);
      }
      if (options.dateToIso) {
        extraFilters.push(["data->>createdAt", `lte.${options.dateToIso}`]);
      }

      const rows = await client.listDocuments<Order>("orders", {
        filters,
        extraFilters,
        order: "data->>createdAt.desc",
        limit,
        offset,
      });

      return clone(
        rows
          .map((entry) => normalizeOrder(entry.data))
          .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()),
      );
    },

    async getPaymentSessions() {
      return clone(await listCollection<PaymentSession>("paymentSessions"));
    },

    async getPaymentProofs() {
      return clone(await listCollection<PaymentProof>("paymentProofs"));
    },

    async getPaymentProofsByReviewStatus(reviewStatus: PaymentProof["reviewStatus"]) {
      return clone(
        await listCollectionByJsonText<PaymentProof>("paymentProofs", "reviewStatus", reviewStatus),
      );
    },

    async getPaymentSessionByGatewayReference(gatewayReference: string) {
      return clone(
        (await listCollectionByJsonText<PaymentSession>("paymentSessions", "gatewayReference", gatewayReference, { limit: 1 }))[0] ?? null,
      );
    },

    async getPaymentSessionsByOrderIds(orderIds: string[]) {
      return clone(await listCollectionByJsonTextIn<PaymentSession>("paymentSessions", "orderId", orderIds));
    },

    async getOrdersByIds(orderIds: string[]) {
      return clone((await listCollectionByDocumentIds<Order>("orders", orderIds)).map((order) => normalizeOrder(order)));
    },

    async getOrdersByStatus(status: Order["status"]) {
      return clone(
        (await listCollectionByJsonText<Order>("orders", "status", status)).map((order) => normalizeOrder(order)),
      );
    },

    async getOrdersByCustomerUserId(customerUserId: string) {
      return clone(
        (await listCollectionByJsonText<Order>("orders", "customerUserId", customerUserId)).map((order) => normalizeOrder(order)),
      );
    },

    async getOrdersByGuestKey(guestKey: string) {
      return clone(
        (await listCollectionByJsonText<Order>("orders", "guestCartKey", guestKey)).map((order) => normalizeOrder(order)),
      );
    },

    async getOrderById(id: string) {
      const order = await client.getDocument<Order>("orders", id);
      return order ? clone(normalizeOrder(order)) : null;
    },

    async getOrderByPaymentSessionId(paymentSessionId: string) {
      return clone(
        (await listCollectionByJsonText<Order>("orders", "paymentSessionId", paymentSessionId, { limit: 1 }))
          .map((order) => normalizeOrder(order))[0] ?? null,
      );
    },

    async getOrderByArchivedGatewayReference(gatewayReference: string) {
      return clone(
        (await client.listDocuments<Order>("orders", {
          filters: {
            "data->paymentSessionArchive->>gatewayReference": `eq.${gatewayReference}`,
          },
          limit: 1,
        }))
          .map((entry) => normalizeOrder(entry.data))[0] ?? null,
      );
    },

    async getPaymentSessionById(id: string) {
      return clone(await client.getDocument<PaymentSession>("paymentSessions", id));
    },

    async getPaymentProofById(id: string) {
      return clone(await client.getDocument<PaymentProof>("paymentProofs", id));
    },

    async getPaymentProofByOrderId(orderId: string) {
      return clone(
        (await listCollectionByJsonText<PaymentProof>("paymentProofs", "orderId", orderId, { limit: 1 }))[0] ?? null,
      );
    },

    async getOrderCount() {
      return client.countDocuments("orders", {
        filters: {
          "data->>status": "neq.cart_active",
        },
      });
    },

    async getOrderCountByStatus(status: Order["status"]) {
      return client.countDocuments("orders", {
        filters: {
          "data->>status": `eq.${status}`,
        },
      });
    },

    async getVisitorCount() {
      return getVisitorCountRaw();
    },

    async getPaymentSandboxConfig() {
      return clone(await getPaymentSandboxConfigRaw());
    },

    async getHomeCmsConfig() {
      return clone(await getHomeCmsConfigRaw());
    },

    async getExternalSuppliers() {
      const doc = await client.getDocument<{ items?: ExternalSupplierConfig[] }>("system", "externalSuppliers");
      return clone(Array.isArray(doc?.items) ? doc.items : []);
    },

    async getUserProfile(uid: string) {
      return clone(await client.getDocument<UserProfile>("users", uid));
    },

    async getUserProfileAnyMode(uid: string) {
      return store.getUserProfile(uid);
    },

    async getUserProfileByEmail(email: string) {
      const normalizedEmail = normalizeEmail(email);
      return clone(
        (await listCollection<UserProfile>("users"))
          .find((profile) => normalizeEmail(profile.email) === normalizedEmail) ?? null,
      );
    },

    async getStockSnapshots() {
      return clone(await getStockSnapshotsRaw());
    },

    async getInventoryAccounts() {
      return clone(await getInventoryAccountsRaw());
    },

    async getInventoryAccountsByIds(ids: string[]) {
      return clone(await listCollectionByDocumentIds<InventoryAccount>("inventoryAccounts", ids));
    },

    async getReservedInventoryForOrder(orderId: string) {
      return clone(await listCollectionByJsonText<InventoryAccount>("inventoryAccounts", "reservedForOrderId", orderId));
    },

    async getVouchers() {
      return clone(await listCollection<Voucher>("vouchers"));
    },

    async setCart(cart: Cart) {
      await client.upsertDocument("carts", "default", cart);
    },

    async setScopedCart(scopeKey: string, cart: Cart) {
      await client.upsertDocument("carts", `scope:${scopeKey.trim() || "guest-default"}`, cart);
    },

    async saveProduct(product: Product) {
      await saveCollectionDocument("products", product);
    },

    async deleteProduct(productId: string) {
      await client.deleteDocument("products", productId);
      await client.deleteDocument("stockSnapshots", productId);
    },

    async saveQrisSource(qrisSource: QrisSource) {
      await saveCollectionDocument("qrisSources", qrisSource);
    },

    async saveInventoryAccount(account: InventoryAccount) {
      await saveCollectionDocument("inventoryAccounts", account);
      await rebuildStockSnapshotForProduct(account.productId);
    },

    async deleteInventoryAccountsByProductId(productId: string) {
      const ids = (await getInventoryAccountsByProductIdRaw(productId)).map((account) => account.id);
      await client.deleteDocuments("inventoryAccounts", ids);
      await rebuildStockSnapshotForProduct(productId);
    },

    async deleteInventoryAccountsByIds(ids: string[]) {
      const accounts = await listCollectionByDocumentIds<InventoryAccount>("inventoryAccounts", ids);
      await client.deleteDocuments("inventoryAccounts", ids);
      await rebuildStockSnapshotsForProducts(accounts.map((account) => account.productId));
    },

    async removeAvailableInventoryAccounts(productId: string, options?: { count?: number }) {
      const requestedCount = Math.max(0, Math.floor(Number(options?.count ?? Number.POSITIVE_INFINITY)));
      const removableAccounts = (await getInventoryAccountsByProductIdRaw(productId))
        .filter((account) => account.productId === productId && account.status === "available")
        .slice(0, requestedCount);
      await client.deleteDocuments("inventoryAccounts", removableAccounts.map((account) => account.id));
      const stockSnapshot = await rebuildStockSnapshotForProduct(productId);

      return {
        removedCount: removableAccounts.length,
        stockSnapshot,
      };
    },

    async saveOrder(order: Order) {
      await saveCollectionDocument("orders", normalizeOrder(order));
    },

    async deleteOrder(orderId: string) {
      await client.deleteDocument("orders", orderId);
    },

    async savePaymentSession(session: PaymentSession) {
      await saveCollectionDocument("paymentSessions", session);
    },

    async deletePaymentSession(sessionId: string) {
      await client.deleteDocument("paymentSessions", sessionId);
    },

    async savePaymentProof(proof: PaymentProof) {
      await saveCollectionDocument("paymentProofs", proof);
    },

    async saveInventoryAccounts(accounts: InventoryAccount[]) {
      await Promise.all(accounts.map((account) => saveCollectionDocument("inventoryAccounts", account)));
      await rebuildStockSnapshotsForProducts(accounts.map((account) => account.productId));
    },

    async upsertInventoryAccounts(accounts: InventoryAccount[]) {
      await store.saveInventoryAccounts(accounts);
    },

    async reserveInventoryForOrder(orderId: string, items: CartItem[]) {
      const requiredByProduct = new Map<string, { quantity: number; productName: string }>();

      for (const item of items) {
        const quantity = Math.max(1, Math.floor(item.quantity));
        const currentRequirement = requiredByProduct.get(item.productId);
        requiredByProduct.set(item.productId, {
          quantity: (currentRequirement?.quantity ?? 0) + quantity,
          productName: item.product?.name ?? "Produk",
        });
      }

      const productIds = Array.from(requiredByProduct.keys());
      const fetchedAccounts = await Promise.all(
        productIds.map(productId => getInventoryAccountsByProductIdRaw(productId))
      );
      
      const previouslyReserved = await store.getReservedInventoryForOrder(orderId);
      
      const accountsMap = new Map<string, InventoryAccount>();
      for (const acc of previouslyReserved) {
        accountsMap.set(acc.id, acc);
      }
      for (const productAccounts of fetchedAccounts) {
        for (const acc of productAccounts) {
          accountsMap.set(acc.id, acc);
        }
      }
      const nextInventoryAccounts = Array.from(accountsMap.values());

      const selectedById = new Map(
        nextInventoryAccounts
          .filter((account) => account.reservedForOrderId === orderId && (account.status === "reserved" || account.status === "delivered"))
          .map((account) => [account.id, account] as const),
      );

      for (const [productId, requirement] of requiredByProduct) {
        const alreadySelected = [...selectedById.values()].filter((account) => account.productId === productId).length;
        const missingQuantity = Math.max(0, requirement.quantity - alreadySelected);

        if (missingQuantity <= 0) {
          continue;
        }

        const allAvailable = nextInventoryAccounts
          .filter((account) => account.productId === productId && account.status === "available");

        for (let i = allAvailable.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [allAvailable[i], allAvailable[j]] = [allAvailable[j], allAvailable[i]];
        }

        const available = allAvailable.slice(0, missingQuantity);

        if (available.length < missingQuantity) {
          return {
            ok: false as const,
            message: `Stok ${requirement.productName} tidak tersedia untuk pesanan ini.`,
          };
        }

        for (const account of available) {
          const reservedAccount = {
            ...account,
            status: "reserved" as const,
            reservedForOrderId: orderId,
          };
          const accountIndex = nextInventoryAccounts.findIndex((entry) => entry.id === account.id);
          if (accountIndex >= 0) {
            nextInventoryAccounts[accountIndex] = reservedAccount;
          }
          selectedById.set(reservedAccount.id, reservedAccount);
        }
      }

      const reservedAccounts = [...requiredByProduct.entries()].flatMap(([productId, requirement]) =>
        [...selectedById.values()]
          .filter((account) => account.productId === productId)
          .slice(0, requirement.quantity),
      );

      const reservedAccountIds = new Set(reservedAccounts.map((a) => a.id));
      const releasedAccounts = previouslyReserved
        .filter((a: InventoryAccount) => !reservedAccountIds.has(a.id) && a.status === "reserved")
        .map((a: InventoryAccount) => ({
          ...a,
          status: "available" as const,
          reservedForOrderId: null,
        }));

      const accountsToSave = [...reservedAccounts, ...releasedAccounts];
      if (accountsToSave.length > 0) {
        await store.saveInventoryAccounts(accountsToSave);
      }

      return { ok: true as const, accounts: clone(reservedAccounts) };
    },

    async commitReservedInventoryForOrder(orderId: string) {
      const committedAccounts = (await getInventoryAccountsRaw())
        .filter((account) => account.reservedForOrderId === orderId)
        .map((account) => ({
          ...account,
          status: "delivered" as const,
          soldAt: account.soldAt ?? nowIso(),
          reservedForOrderId: null,
        }));
      await store.saveInventoryAccounts(committedAccounts);
      return clone(committedAccounts);
    },

    async releaseReservedInventoryForOrder(orderId: string) {
      const releasedAccounts = (await getInventoryAccountsRaw())
        .filter((account) => account.reservedForOrderId === orderId)
        .map((account) => ({
          ...account,
          status: "available" as const,
          reservedForOrderId: null,
        }));
      await store.saveInventoryAccounts(releasedAccounts);
    },

    async savePaymentSandboxConfig(config: PaymentSandboxConfig) {
      await client.upsertDocument("system", "paymentSandboxConfig", config);
    },

    async saveHomeCmsConfig(config: HomeCmsConfig) {
      await client.upsertDocument("system", "homeCmsConfig", config);
    },

    async saveExternalSuppliers(suppliers: ExternalSupplierConfig[]) {
      await client.upsertDocument("system", "externalSuppliers", { items: clone(suppliers) });
    },

    async saveVoucher(voucher: Voucher) {
      await saveCollectionDocument("vouchers", voucher);
    },

    async deleteVoucher(voucherId: string) {
      await client.deleteDocument("vouchers", voucherId);
    },

    async incrementVisitorCount() {
      const nextCount = (await getVisitorCountRaw()) + 1;
      await client.upsertDocument("system", "visitorCount", { value: nextCount });
      return nextCount;
    },

    async saveUserProfile(profile: UserProfile) {
      await client.upsertDocument("users", profile.uid, profile);
    },

    async setUserRole(uid: string, role: UserRole, options?: { resellerActivatedAt?: string | null; resellerExpiresAt?: string | null }) {
      const existingProfile = await store.getUserProfile(uid);
      const nextProfile: UserProfile = {
        ...(existingProfile ?? buildNewProfile(uid, role)),
        role,
        resellerActivatedAt: options?.resellerActivatedAt ?? (role === "reseller" ? existingProfile?.resellerActivatedAt ?? null : null),
        resellerExpiresAt: options?.resellerExpiresAt ?? (role === "reseller" ? existingProfile?.resellerExpiresAt ?? null : null),
        updatedAt: nowIso(),
      };
      await store.saveUserProfile(nextProfile);
      return clone(nextProfile);
    },

    async setUserRoleByEmail(email: string, role: UserRole, options?: { resellerActivatedAt?: string | null; resellerExpiresAt?: string | null }) {
      const normalizedEmail = normalizeEmail(email);
      const existingProfile = (await listCollection<UserProfile>("users"))
        .find((profile) => normalizeEmail(profile.email) === normalizedEmail);
      const nextProfile: UserProfile = {
        ...(existingProfile ?? buildNewProfile(createId("supabase-user"), role, normalizedEmail)),
        email: normalizedEmail,
        role,
        resellerActivatedAt: options?.resellerActivatedAt ?? (role === "reseller" ? existingProfile?.resellerActivatedAt ?? null : null),
        resellerExpiresAt: options?.resellerExpiresAt ?? (role === "reseller" ? existingProfile?.resellerExpiresAt ?? null : null),
        updatedAt: nowIso(),
      };
      await store.saveUserProfile(nextProfile);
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
