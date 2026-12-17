import fs from "node:fs";
import path from "node:path";
import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import type { AppState, DataStore } from "./store";
import type {
  AuthenticatedUser,
  Cart,
  ExternalSupplierConfig,
  HomeCmsConfig,
  InventoryAccount,
  Order,
  PaymentSandboxConfig,
  PaymentProof,
  PaymentSession,
  Product,
  QrisSource,
  RuntimeMode,
  StockSnapshot,
  UserProfile,
  UserRole,
  Voucher,
} from "../types";
import {
  buildInitialCart,
  buildSeedInventory,
  buildSeedOrders,
  buildSeedProofs,
  buildSeedProducts,
  buildSeedQrisSources,
  buildSeedSessions,
} from "../data";
import {
  nowIso,
  sanitizeImageUrl,
  sanitizePlainText,
  sanitizeSafeHref,
} from "../lib/utils";
import { normalizeOrder } from "../lib/order-state";

const STOCK_CHECK_API_URL =
  process.env.ACCOUNT_STOCK_API_URL ?? "http://localhost:5000/api/v1/check-stocks";
const STOCK_CHECK_API_KEY =
  process.env.ACCOUNT_STOCK_API_KEY ?? "rinzsecure-081208019080-laksmana-giqusXsY";
const STOCK_CHECK_TIMEOUT_MS = Number(process.env.ACCOUNT_STOCK_TIMEOUT_MS ?? 1_500);
const ADMIN_FIRESTORE_TIMEOUT_MS = Number(process.env.ADMIN_FIRESTORE_TIMEOUT_MS ?? 3_000);

function normalizeHomeCmsConfig(config: HomeCmsConfig): HomeCmsConfig {
  const normalizedHeroImageUrls = Array.isArray(config.hero.imageUrls)
    ? config.hero.imageUrls
        .map((entry) => sanitizeImageUrl(entry))
        .filter((entry): entry is string => Boolean(entry))
    : [];

  const primaryHeroImageUrl = sanitizeImageUrl(config.hero.imageUrl);
  const heroImageUrls = primaryHeroImageUrl
    ? [primaryHeroImageUrl, ...normalizedHeroImageUrls.filter((entry) => entry !== primaryHeroImageUrl)]
    : normalizedHeroImageUrls;

  const promoBannerImageUrl = sanitizeImageUrl(config.promoBanner.imageUrl);

  return {
    ...config,
    hero: {
      ...config.hero,
      eyebrow: sanitizePlainText(config.hero.eyebrow, { maxLength: 120 }),
      title: sanitizePlainText(config.hero.title, { maxLength: 180 }),
      copy: sanitizePlainText(config.hero.copy, { maxLength: 600, preserveNewlines: true }),
      primaryCtaLabel: sanitizePlainText(config.hero.primaryCtaLabel, { maxLength: 80 }),
      primaryCtaHref: sanitizeSafeHref(config.hero.primaryCtaHref, "/catalog"),
      secondaryCtaLabel: sanitizePlainText(config.hero.secondaryCtaLabel, { maxLength: 80 }),
      secondaryCtaHref: sanitizeSafeHref(config.hero.secondaryCtaHref, "/checkout"),
      imageUrl: heroImageUrls[0] ?? null,
      imageUrls: heroImageUrls,
    },
    promoBanner: {
      ...config.promoBanner,
      title: sanitizePlainText(config.promoBanner.title, { maxLength: 140 }),
      imageUrl: promoBannerImageUrl,
      targetHref: sanitizeSafeHref(config.promoBanner.targetHref, "/catalog"),
    },
    support: {
      ...config.support,
      whatsappLabel: sanitizePlainText(config.support.whatsappLabel, { maxLength: 80 }),
      whatsappHref: sanitizeSafeHref(config.support.whatsappHref, "https://wa.me/6281234567890"),
      helpLabel: sanitizePlainText(config.support.helpLabel, { maxLength: 80 }),
      helpHref: sanitizeSafeHref(config.support.helpHref, "https://wa.me/6281234567890"),
      helpText: sanitizePlainText(config.support.helpText, { maxLength: 300, preserveNewlines: true }),
    },
    footer: {
      ...config.footer,
      copyrightText: sanitizePlainText(config.footer.copyrightText, { maxLength: 180 }),
      poweredByLabel: sanitizePlainText(config.footer.poweredByLabel, { maxLength: 80 }),
      poweredByHref: sanitizeSafeHref(config.footer.poweredByHref, "https://rinzgroup.web.id"),
      instagramUrl: sanitizeSafeHref(config.footer.instagramUrl, "", { allowExternal: true }),
      linkedinUrl: sanitizeSafeHref(config.footer.linkedinUrl, "", { allowExternal: true }),
      tiktokUrl: sanitizeSafeHref(config.footer.tiktokUrl, "", { allowExternal: true }),
      visitorLabel: sanitizePlainText(config.footer.visitorLabel, { maxLength: 80 }),
    },
    resellerUpgrade: {
      ...config.resellerUpgrade,
      title: sanitizePlainText(config.resellerUpgrade.title, { maxLength: 120 }),
      copy: sanitizePlainText(config.resellerUpgrade.copy, { maxLength: 300, preserveNewlines: true }),
    },
  };
}

type StockApiEntry = {
  productName?: string;
  name?: string;
  nama?: string;
  product?: string;
  title?: string;
  stock?: number | string;
  jumlah_stok?: number | string;
  total?: number | string;
  available?: number | string;
  qty?: number | string;
  count?: number | string;
  harga?: number | string;
  price?: number | string;
};

type StockApiResponse =
  | StockApiEntry[]
  | {
      data?: StockApiEntry[] | Record<string, number | string>;
      stocks?: StockApiEntry[] | Record<string, number | string>;
      result?: StockApiEntry[] | Record<string, number | string>;
    }
  | Record<string, number | string>;

function normalizeProductName(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function slugifyProductName(value: string) {
  return normalizeProductName(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function titleCaseFromSlug(value: string) {
  return value
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function sortProductsAlphabetically(products: Product[]) {
  return [...products].sort((left, right) =>
    left.name.localeCompare(right.name, "id-ID", { sensitivity: "base" }),
  );
}

type BotStockItem = {
  name: string;
  stockCount: number;
  price: number | null;
};

function findStockFromBot(
  productName: string,
  botStockMap?: Map<string, number> | null,
) {
  if (!botStockMap || botStockMap.size === 0) {
    return null;
  }

  const normalizedProductName = normalizeProductName(productName);
  const exactMatch = botStockMap.get(normalizedProductName);
  if (exactMatch != null) {
    return exactMatch;
  }

  for (const [botName, stockCount] of botStockMap.entries()) {
    if (
      normalizedProductName.includes(botName) ||
      botName.includes(normalizedProductName)
    ) {
      return stockCount;
    }
  }

  return null;
}

function readNumericStock(value: unknown) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return null;
  }

  return Math.max(0, Math.floor(parsed));
}

function extractStockMap(payload: StockApiResponse | null | undefined) {
  const source =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload.data ?? payload.stocks ?? payload.result ?? payload
      : payload;
  const stockMap = new Map<string, number>();

  if (Array.isArray(source)) {
    for (const entry of source) {
      if (!entry || typeof entry !== "object") {
        continue;
      }

      const productName = String(
        entry.productName ?? entry.name ?? entry.nama ?? entry.product ?? entry.title ?? "",
      ).trim();
      const stockCount =
        readNumericStock(entry.stock) ??
        readNumericStock(entry.jumlah_stok) ??
        readNumericStock(entry.available) ??
        readNumericStock(entry.total) ??
        readNumericStock(entry.qty) ??
        readNumericStock(entry.count);

      if (!productName || stockCount == null) {
        continue;
      }

      stockMap.set(normalizeProductName(productName), stockCount);
    }

    return stockMap;
  }

  if (source && typeof source === "object") {
    for (const [key, value] of Object.entries(source)) {
      const stockCount = readNumericStock(value);
      if (!key || stockCount == null) {
        continue;
      }

      stockMap.set(normalizeProductName(key), stockCount);
    }
  }

  return stockMap;
}

async function fetchBotStockMap() {
  if (!STOCK_CHECK_API_URL || !STOCK_CHECK_API_KEY) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), STOCK_CHECK_TIMEOUT_MS);

  try {
    const response = await fetch(STOCK_CHECK_API_URL, {
      method: "GET",
      headers: {
        authorization: STOCK_CHECK_API_KEY,
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as StockApiResponse;
    const stockMap = extractStockMap(payload);
    return stockMap.size > 0 ? stockMap : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function extractBotStockItems(payload: StockApiResponse | null | undefined) {
  const source =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload.data ?? payload.stocks ?? payload.result ?? payload
      : payload;
  const items: BotStockItem[] = [];

  if (Array.isArray(source)) {
    for (const entry of source) {
      if (!entry || typeof entry !== "object") {
        continue;
      }

      const name = String(
        entry.productName ?? entry.name ?? entry.nama ?? entry.product ?? entry.title ?? "",
      ).trim();
      const stockCount =
        readNumericStock(entry.stock) ??
        readNumericStock(entry.jumlah_stok) ??
        readNumericStock(entry.available) ??
        readNumericStock(entry.total) ??
        readNumericStock(entry.qty) ??
        readNumericStock(entry.count);
      const price = readNumericStock(entry.harga) ?? readNumericStock(entry.price);

      if (!name || stockCount == null) {
        continue;
      }

      items.push({
        name,
        stockCount,
        price,
      });
    }

    return items;
  }

  if (source && typeof source === "object") {
    for (const [key, value] of Object.entries(source)) {
      const stockCount = readNumericStock(value);
      if (!key || stockCount == null) {
        continue;
      }

      items.push({
        name: key,
        stockCount,
        price: null,
      });
    }
  }

  return items;
}

async function fetchBotStocks() {
  if (!STOCK_CHECK_API_URL || !STOCK_CHECK_API_KEY) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), STOCK_CHECK_TIMEOUT_MS);

  try {
    const response = await fetch(STOCK_CHECK_API_URL, {
      method: "GET",
      headers: {
        authorization: STOCK_CHECK_API_KEY,
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as StockApiResponse;
    const items = extractBotStockItems(payload);
    return items.length > 0 ? items : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function inferCategory(productName: string): Product["category"] {
  const normalized = normalizeProductName(productName);

  if (normalized.includes("netflix") || normalized.includes("spotify") || normalized.includes("youtube")) {
    return "streaming";
  }

  if (normalized.includes("canva") || normalized.includes("alight") || normalized.includes("motion")) {
    return "productivity";
  }

  if (normalized.includes("chatgpt") || normalized.includes("gemini") || normalized.includes("capcut")) {
    return "productivity";
  }

  return "digital";
}

function inferIconKey(productName: string) {
  const normalized = normalizeProductName(productName);

  if (normalized.includes("youtube")) {
    return "play";
  }

  if (normalized.includes("spotify") || normalized.includes("music")) {
    return "headphones";
  }

  if (normalized.includes("canva") || normalized.includes("alight") || normalized.includes("design")) {
    return "sparkles";
  }

  return "store";
}

function findMatchingManualProduct(products: Product[], botName: string) {
  const normalizedBotName = normalizeProductName(botName);

  return products.find((product) => {
    const normalizedProductName = normalizeProductName(product.name);
    return (
      normalizedProductName === normalizedBotName ||
      normalizedProductName.includes(normalizedBotName) ||
      normalizedBotName.includes(normalizedProductName)
    );
  });
}

function createBotBackedProduct(botItem: BotStockItem, manualProduct?: Product): Product {
  const manualPrice = manualProduct?.price ?? 0;
  const price =
    botItem.price != null && botItem.price > 0
      ? botItem.price
      : manualPrice > 0
        ? manualPrice
        : 0;
  const compareAtPrice =
    manualProduct?.compareAtPrice && manualProduct.compareAtPrice > price
      ? manualProduct.compareAtPrice
      : price;

  return {
    id: manualProduct?.id ?? `bot-${slugifyProductName(botItem.name) || "item"}`,
    name: botItem.name,
    category: manualProduct?.category ?? inferCategory(botItem.name),
    sellerName: manualProduct?.sellerName ?? "Bot Auto",
    price,
    costPrice: manualProduct?.costPrice ?? manualProduct?.modal ?? null,
    modal: manualProduct?.costPrice ?? manualProduct?.modal ?? null,
    compareAtPrice,
    resellerPrice: manualProduct?.resellerPrice ?? null,
    billingPeriod: manualProduct?.billingPeriod ?? "account",
    deliverySpeed: manualProduct?.deliverySpeed ?? "instan",
    stockStatus: botItem.stockCount > 3 ? "ready" : "limited",
    stockCount: botItem.stockCount,
    rating: manualProduct?.rating ?? 4.8,
    reviewCount: manualProduct?.reviewCount ?? 0,
    purchaseCount: manualProduct?.purchaseCount ?? 0,
    featured: manualProduct?.featured ?? botItem.stockCount > 0,
    highlight:
      manualProduct?.highlight ??
      (botItem.stockCount > 0 ? "Sinkron Bot" : "Stok Bot Habis"),
    iconKey: manualProduct?.iconKey ?? inferIconKey(botItem.name),
    productLogoUrl: manualProduct?.productLogoUrl ?? null,
    description:
      manualProduct?.description ??
      `Produk ${botItem.name} tersinkron otomatis dari bot stok lokal.`,
    outputDescription: manualProduct?.outputDescription ?? null,
  };
}

export function getFirebaseApp() {
  return getFirebaseAuthApp();
}

type FirebaseCredentialSet = {
  projectId: string;
  clientEmail: string;
  privateKey: string;
};

type FirebaseAppKind = "auth" | "data" | "catalog" | "stock" | "sandbox";

function getFirebaseCredentialsDirectoryCandidates() {
  return [
    path.resolve(process.cwd(), "backend", "src", "firebase"),
    path.resolve(process.cwd(), "src", "firebase"),
    path.resolve(__dirname, "..", "..", "src", "firebase"),
    path.resolve(__dirname, "..", "firebase"),
  ];
}

function findFirebaseCredentialFile(kind: FirebaseAppKind) {
  const nameMatchers: Record<FirebaseAppKind, RegExp[]> = {
    auth: [/auth/i],
    data: [/product/i, /store/i, /prod/i],
    catalog: [/catalog/i],
    stock: [/stock/i, /payment/i],
    sandbox: [/sandbox/i],
  };

  for (const directory of getFirebaseCredentialsDirectoryCandidates()) {
    if (!fs.existsSync(directory)) {
      continue;
    }

    const files = fs
      .readdirSync(directory)
      .filter((fileName) => fileName.toLowerCase().endsWith(".json"));

    const matchedFile = files.find((fileName) =>
      nameMatchers[kind].some((matcher) => matcher.test(fileName)),
    );

    if (matchedFile) {
      return path.join(directory, matchedFile);
    }
  }

  return null;
}

function readFirebaseCredentialFile(kind: FirebaseAppKind) {
  const credentialFilePath = findFirebaseCredentialFile(kind);
  if (!credentialFilePath) {
    return null;
  }

  try {
    const rawCredential = JSON.parse(
      fs.readFileSync(credentialFilePath, "utf8"),
    ) as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };

    if (
      !rawCredential.project_id ||
      !rawCredential.client_email ||
      !rawCredential.private_key
    ) {
      return null;
    }

    return {
      projectId: rawCredential.project_id,
      clientEmail: rawCredential.client_email,
      privateKey: rawCredential.private_key.replace(/\\n/g, "\n"),
    } satisfies FirebaseCredentialSet;
  } catch {
    return null;
  }
}

function readFirebaseCredentialSet(prefixes: string[]) {
  for (const prefix of prefixes) {
    const projectId = process.env[`${prefix}PROJECT_ID`];
    const clientEmail = process.env[`${prefix}CLIENT_EMAIL`];
    const privateKey = process.env[`${prefix}PRIVATE_KEY`]?.replace(/\\n/g, "\n");

    if (projectId && clientEmail && privateKey) {
      return {
        projectId,
        clientEmail,
        privateKey,
      } satisfies FirebaseCredentialSet;
    }
  }

  return null;
}

function getOrCreateFirebaseApp(name: string, credentialSet: FirebaseCredentialSet) {
  if (getApps().some((app) => app.name === name)) {
    return getApp(name);
  }

  return initializeApp(
    {
      credential: cert({
        projectId: credentialSet.projectId,
        clientEmail: credentialSet.clientEmail,
        privateKey: credentialSet.privateKey,
      }),
      projectId: credentialSet.projectId,
    },
    name,
  );
}

function resolveFirebaseAuthCredentials() {
  return readFirebaseCredentialFile("auth") ?? readFirebaseCredentialSet(["FIREBASE_AUTH_"]);
}

function resolveFirebaseDataCredentials() {
  return readFirebaseCredentialFile("data") ?? readFirebaseCredentialSet(["FIREBASE_DATA_"]);
}

function resolveFirebaseCatalogCredentials() {
  return (
    readFirebaseCredentialFile("catalog") ??
    readFirebaseCredentialSet(["FIREBASE_CATALOG_"]) ??
    resolveFirebaseDataCredentials()
  );
}

function resolveFirebaseStockCredentials() {
  return (
    readFirebaseCredentialFile("stock") ??
    readFirebaseCredentialSet(["FIREBASE_STOCK_"]) ??
    resolveFirebaseDataCredentials()
  );
}

function resolveFirebaseSandboxDataCredentials() {
  return (
    readFirebaseCredentialFile("sandbox") ??
    readFirebaseCredentialSet(["FIREBASE_SANDBOX_DATA_"]) ??
    resolveFirebaseDataCredentials()
  );
}

function requireFirebaseCredentialSet(label: string, credentialSet: FirebaseCredentialSet | null) {
  if (!credentialSet) {
    throw new Error(`${label} Firebase credentials are not configured`);
  }

  return credentialSet;
}

export function getFirebaseAuthApp() {
  return getOrCreateFirebaseApp(
    "auth-app",
    requireFirebaseCredentialSet("Auth", resolveFirebaseAuthCredentials()),
  );
}

export function getFirebaseDataApp(mode: RuntimeMode = "production"): App {
  if (mode === "sandbox") {
    return getOrCreateFirebaseApp(
      "sandbox-data-app",
      requireFirebaseCredentialSet("Sandbox data", resolveFirebaseSandboxDataCredentials()),
    );
  }

  return getOrCreateFirebaseApp(
    "data-app",
    requireFirebaseCredentialSet("Data", resolveFirebaseDataCredentials()),
  );
}

export function getFirebaseCatalogApp(mode: RuntimeMode = "production"): App {
  if (mode === "sandbox") {
    return getFirebaseDataApp("sandbox");
  }

  return getOrCreateFirebaseApp(
    "catalog-app",
    requireFirebaseCredentialSet("Catalog", resolveFirebaseCatalogCredentials()),
  );
}

export function getFirebaseStockApp(mode: RuntimeMode = "production"): App {
  if (mode === "sandbox") {
    return getFirebaseDataApp("sandbox");
  }

  return getOrCreateFirebaseApp(
    "stock-app",
    requireFirebaseCredentialSet("Stock", resolveFirebaseStockCredentials()),
  );
}

function buildScopedCartDocId(scopeKey: string) {
  return `cart-${scopeKey}`;
}

const DEFAULT_PAYMENT_SANDBOX_CONFIG: PaymentSandboxConfig = {
  enabled: false,
  updatedAt: null,
};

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

export function createFirebaseStore(mode: RuntimeMode = "production"): DataStore {
  const coreDb = getFirestore(getFirebaseDataApp(mode));
  const catalogDb = getFirestore(getFirebaseCatalogApp(mode));
  const stockDb = getFirestore(getFirebaseStockApp(mode));
  const productionCoreDb = getFirestore(getFirebaseDataApp("production"));
  const sandboxCoreDb = getFirestore(getFirebaseDataApp("sandbox"));
  const PRODUCT_CACHE_TTL_MS = 60_000;
  const QRIS_CACHE_TTL_MS = 60_000;
  const ORDER_COUNT_CACHE_TTL_MS = 60_000;
  const ORDER_COUNT_TIMEOUT_MS = 3_000;
  const INVENTORY_CACHE_TTL_MS = 60_000;
  const STOCK_SNAPSHOT_CACHE_TTL_MS = 30_000;
  let productsCache: { value: Product[]; expiresAt: number } | null = null;
  let qrisSourcesCache: { value: QrisSource[]; expiresAt: number } | null = null;
  let orderCountCache: { value: number; expiresAt: number } | null = null;
  let inventoryCache: { value: InventoryAccount[]; expiresAt: number } | null = null;
  let stockSnapshotCache: { value: StockSnapshot[]; expiresAt: number } | null = null;
  let productsRefreshPromise: Promise<Product[]> | null = null;
  let qrisSourcesRefreshPromise: Promise<QrisSource[]> | null = null;
  let orderCountRefreshPromise: Promise<number> | null = null;
  let stockSnapshotRefreshPromise: Promise<StockSnapshot[]> | null = null;

  async function commitBatchOperations(
    operations: Array<(batch: FirebaseFirestore.WriteBatch) => void>,
  ) {
    const chunkSize = 450;
    for (let index = 0; index < operations.length; index += chunkSize) {
      const batch = stockDb.batch();
      for (const operation of operations.slice(index, index + chunkSize)) {
        operation(batch);
      }
      await batch.commit();
    }
  }

  function useSandboxNamespace() {
    return mode === "sandbox";
  }

  function scopedCollection(name: string) {
    return useSandboxNamespace() && ["orders", "paymentSessions", "paymentProofs", "system", "users"].includes(name)
      ? `sandbox_${name}`
      : name;
  }

  async function getUserProfileByUid(uid: string) {
    const snapshot = await coreDb.collection(scopedCollection("users")).doc(uid).get();
    return snapshot.exists ? (snapshot.data() as UserProfile) : null;
  }

  async function getUserProfileFromDb(
    db: FirebaseFirestore.Firestore,
    collectionName: string,
    uid: string,
  ) {
    const snapshot = await db.collection(collectionName).doc(uid).get();
    return snapshot.exists ? (snapshot.data() as UserProfile) : null;
  }

  async function getUserProfileByEmailFromDb(
    db: FirebaseFirestore.Firestore,
    collectionName: string,
    email: string,
  ) {
    const normalizedEmail = String(email ?? "").trim().toLowerCase();
    if (!normalizedEmail) {
      return null;
    }

    const snapshot = await db
      .collection(collectionName)
      .where("email", "==", normalizedEmail)
      .limit(1)
      .get();
    return snapshot.empty ? null : (snapshot.docs[0].data() as UserProfile);
  }

  function getDbForCollection(name: string) {
    if (name === "products") {
      return catalogDb;
    }
    if (name === "inventoryAccounts" || name === "stockSnapshots") {
      return stockDb;
    }

    return coreDb;
  }

  async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallbackValue: T, label: string) {
    let timeoutHandle: NodeJS.Timeout | null = null;

    const timeoutPromise = new Promise<T>((resolve) => {
      timeoutHandle = setTimeout(() => {
        console.warn(`[firebase-store] ${label} timed out after ${timeoutMs}ms. Falling back.`);
        resolve(fallbackValue);
      }, timeoutMs);
    });

    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }

  async function getCollection<T>(name: string) {
    const snapshot = await getDbForCollection(name).collection(scopedCollection(name)).get();
    return snapshot.docs.map((doc) => {
      const data = doc.data() as T;
      if (name === "orders") {
        return normalizeOrder(data as unknown as Order) as T;
      }

      return data;
    });
  }

  async function getQrisSourcesFromStore() {
    if (qrisSourcesCache && qrisSourcesCache.expiresAt > Date.now()) {
      return qrisSourcesCache.value;
    }

    if (qrisSourcesRefreshPromise) {
      return qrisSourcesRefreshPromise;
    }

    qrisSourcesRefreshPromise = withTimeout(
      getCollection<QrisSource>("qrisSources"),
      3_000,
      qrisSourcesCache?.value ?? [],
      "getQrisSources",
    )
      .then((qrisSources) => {
        qrisSourcesCache = {
          value: qrisSources,
          expiresAt: Date.now() + QRIS_CACHE_TTL_MS,
        };
        return qrisSources;
      })
      .finally(() => {
        qrisSourcesRefreshPromise = null;
      });

    return qrisSourcesRefreshPromise;
  }

  function applyInventoryStock(
    products: Product[],
    stockSnapshots: StockSnapshot[],
  ) {
    const hasStockSnapshots = stockSnapshots.length > 0;
    const snapshotByProductId = new Map(
      stockSnapshots.map((snapshot) => [snapshot.productId, snapshot] as const),
    );

    return products.map((product) => {
      const stockSnapshot = snapshotByProductId.get(product.id);
      const stockCount =
        hasStockSnapshots
          ? stockSnapshot?.available ?? 0
          : Math.max(0, Math.floor(Number(product.stockCount) || 0));
      const stockStatus: Product["stockStatus"] = stockCount > 3 ? "ready" : "limited";
      return {
        ...product,
        active: product.active ?? true,
        stockCount,
        stockStatus,
      };
    });
  }

  function mergeProductsWithStockSnapshots(
    products: Product[],
    stockSnapshots: StockSnapshot[],
  ) {
    return applyInventoryStock(products, stockSnapshots);
  }

  async function getInventoryAccountsFromStore() {
    if (inventoryCache && inventoryCache.expiresAt > Date.now()) {
      return inventoryCache.value;
    }

    const inventoryAccounts = await withTimeout(
      getCollection<InventoryAccount>("inventoryAccounts"),
      ADMIN_FIRESTORE_TIMEOUT_MS,
      inventoryCache?.value ?? [],
      "getInventoryAccounts",
    );
    const nextInventory = inventoryAccounts;
    inventoryCache = {
      value: nextInventory,
      expiresAt: Date.now() + INVENTORY_CACHE_TTL_MS,
    };
    return nextInventory;
  }

  async function getInventoryAccountsByIdsFromStore(ids: string[]) {
    const uniqueIds = [...new Set(ids.filter(Boolean))];
    if (uniqueIds.length === 0) {
      return [];
    }

    if (inventoryCache && inventoryCache.expiresAt > Date.now()) {
      const inventoryById = new Map(inventoryCache.value.map((account) => [account.id, account] as const));
      return uniqueIds
        .map((id) => inventoryById.get(id) ?? null)
        .filter((account): account is InventoryAccount => Boolean(account));
    }

    const inventoryCollection = stockDb.collection(scopedCollection("inventoryAccounts"));
    const references = uniqueIds.map((id) => inventoryCollection.doc(id));
    const snapshots = await stockDb.getAll(...references);
    return snapshots
      .filter((snapshot) => snapshot.exists)
      .map((snapshot) => snapshot.data() as InventoryAccount);
  }

  async function getPaymentSessionsByOrderIdsFromStore(orderIds: string[]) {
    const uniqueOrderIds = [...new Set(orderIds.filter(Boolean))];
    if (uniqueOrderIds.length === 0) {
      return [];
    }

    const paymentSessionsCollection = coreDb.collection(scopedCollection("paymentSessions"));
    const chunkSize = 10;
    const snapshots = await withTimeout(
      Promise.all(
        Array.from({ length: Math.ceil(uniqueOrderIds.length / chunkSize) }, (_, index) =>
          paymentSessionsCollection
            .where("orderId", "in", uniqueOrderIds.slice(index * chunkSize, (index + 1) * chunkSize))
            .get(),
        ),
      ),
      ADMIN_FIRESTORE_TIMEOUT_MS,
      [],
      "getPaymentSessionsByOrderIds",
    );

    return snapshots.flatMap((snapshot) => snapshot.docs.map((doc) => doc.data() as PaymentSession));
  }

  async function getOrdersByIdsFromStore(orderIds: string[]) {
    const normalizedIds = [...new Set(orderIds.map((entry) => String(entry).trim()).filter(Boolean))];
    if (normalizedIds.length === 0) {
      return [] as Order[];
    }

    const snapshots = await withTimeout(
      Promise.all(
        normalizedIds.map((orderId) => coreDb.collection(scopedCollection("orders")).doc(orderId).get()),
      ),
      ADMIN_FIRESTORE_TIMEOUT_MS,
      [],
      "getOrdersByIds",
    );

    return snapshots
      .filter((snapshot) => snapshot.exists)
      .map((snapshot) => normalizeOrder(snapshot.data() as Order));
  }

  async function refreshInventoryCacheFromStore() {
    const nextInventory = await getCollection<InventoryAccount>("inventoryAccounts");
    inventoryCache = {
      value: nextInventory,
      expiresAt: Date.now() + INVENTORY_CACHE_TTL_MS,
    };
    await writeStockSnapshots(nextInventory);
    invalidateProductsCache();
    return nextInventory;
  }

  function calculateStockSnapshots(inventoryAccounts: InventoryAccount[]) {
    const counts = inventoryAccounts.reduce<Map<string, StockSnapshot>>((accumulator, account) => {
      const current = accumulator.get(account.productId) ?? {
        productId: account.productId,
        available: 0,
        reserved: 0,
        delivered: 0,
        total: 0,
        updatedAt: nowIso(),
      };

      if (account.status === "available") {
        current.available += 1;
      } else if (account.status === "reserved") {
        current.reserved += 1;
      } else if (account.status === "delivered") {
        current.delivered += 1;
      }

      current.total += 1;
      current.updatedAt = nowIso();
      accumulator.set(account.productId, current);
      return accumulator;
    }, new Map());

    return [...counts.values()];
  }

  async function writeStockSnapshots(inventoryAccounts: InventoryAccount[]) {
    const nextSnapshots = calculateStockSnapshots(inventoryAccounts);
    const snapshotCollection = stockDb.collection(scopedCollection("stockSnapshots"));
    const existingSnapshotDocs = await snapshotCollection.get();
    const batch = stockDb.batch();
    const nextSnapshotIds = new Set(nextSnapshots.map((snapshot) => snapshot.productId));

    for (const existingDoc of existingSnapshotDocs.docs) {
      if (!nextSnapshotIds.has(existingDoc.id)) {
        batch.delete(existingDoc.ref);
      }
    }

    for (const snapshot of nextSnapshots) {
      batch.set(snapshotCollection.doc(snapshot.productId), snapshot);
    }

    await batch.commit();
    stockSnapshotCache = {
      value: nextSnapshots,
      expiresAt: Date.now() + STOCK_SNAPSHOT_CACHE_TTL_MS,
    };
    return nextSnapshots;
  }

  async function writeStockSnapshotUpdates(
    updates: Array<{
      previous: InventoryAccount | null;
      next: InventoryAccount;
    }>,
  ) {
    if (updates.length === 0) {
      return;
    }

    const affectedProductIds = [...new Set(updates.map((entry) => entry.next.productId))];
    const snapshotCollection = stockDb.collection(scopedCollection("stockSnapshots"));
    const snapshotRefs = affectedProductIds.map((productId) => snapshotCollection.doc(productId));
    const snapshotDocs = await stockDb.getAll(...snapshotRefs);
    const snapshotByProductId = new Map<string, StockSnapshot>();

    for (const snapshotDoc of snapshotDocs) {
      if (!snapshotDoc.exists) {
        continue;
      }
      snapshotByProductId.set(snapshotDoc.id, snapshotDoc.data() as StockSnapshot);
    }

    for (const productId of affectedProductIds) {
      if (!snapshotByProductId.has(productId)) {
        snapshotByProductId.set(productId, {
          productId,
          available: 0,
          reserved: 0,
          delivered: 0,
          total: 0,
          updatedAt: nowIso(),
        });
      }
    }

    for (const update of updates) {
      const snapshot = snapshotByProductId.get(update.next.productId);
      if (!snapshot) {
        continue;
      }

      if (update.previous) {
        snapshot.total = Math.max(0, snapshot.total - 1);
        if (update.previous.status === "available") {
          snapshot.available = Math.max(0, snapshot.available - 1);
        } else if (update.previous.status === "reserved") {
          snapshot.reserved = Math.max(0, snapshot.reserved - 1);
        } else if (update.previous.status === "delivered") {
          snapshot.delivered = Math.max(0, snapshot.delivered - 1);
        }
      }

      snapshot.total += 1;
      if (update.next.status === "available") {
        snapshot.available += 1;
      } else if (update.next.status === "reserved") {
        snapshot.reserved += 1;
      } else if (update.next.status === "delivered") {
        snapshot.delivered += 1;
      }
      snapshot.updatedAt = nowIso();
    }

    const batch = stockDb.batch();
    const nextSnapshots = stockSnapshotCache?.value
      ? stockSnapshotCache.value.filter((snapshot) => !snapshotByProductId.has(snapshot.productId))
      : [];

    for (const snapshot of snapshotByProductId.values()) {
      batch.set(snapshotCollection.doc(snapshot.productId), snapshot);
      nextSnapshots.push(snapshot);
    }

    await batch.commit();
    stockSnapshotCache = {
      value: nextSnapshots,
      expiresAt: Date.now() + STOCK_SNAPSHOT_CACHE_TTL_MS,
    };
    return nextSnapshots;
  }

  async function removeInventoryAccountsFromSnapshots(removedAccounts: InventoryAccount[]) {
    if (removedAccounts.length === 0) {
      return;
    }

    const affectedProductIds = [...new Set(removedAccounts.map((account) => account.productId))];
    const snapshotCollection = stockDb.collection(scopedCollection("stockSnapshots"));
    const snapshotRefs = affectedProductIds.map((productId) => snapshotCollection.doc(productId));
    const snapshotDocs = await stockDb.getAll(...snapshotRefs);
    const snapshotByProductId = new Map<string, StockSnapshot>();

    for (const snapshotDoc of snapshotDocs) {
      if (!snapshotDoc.exists) {
        continue;
      }
      snapshotByProductId.set(snapshotDoc.id, snapshotDoc.data() as StockSnapshot);
    }

    for (const productId of affectedProductIds) {
      if (!snapshotByProductId.has(productId)) {
        snapshotByProductId.set(productId, {
          productId,
          available: 0,
          reserved: 0,
          delivered: 0,
          total: 0,
          updatedAt: nowIso(),
        });
      }
    }

    for (const removedAccount of removedAccounts) {
      const snapshot = snapshotByProductId.get(removedAccount.productId);
      if (!snapshot) {
        continue;
      }

      snapshot.total = Math.max(0, snapshot.total - 1);
      if (removedAccount.status === "available") {
        snapshot.available = Math.max(0, snapshot.available - 1);
      } else if (removedAccount.status === "reserved") {
        snapshot.reserved = Math.max(0, snapshot.reserved - 1);
      } else if (removedAccount.status === "delivered") {
        snapshot.delivered = Math.max(0, snapshot.delivered - 1);
      }
      snapshot.updatedAt = nowIso();
    }

    const batch = stockDb.batch();
    const nextSnapshots = stockSnapshotCache?.value
      ? stockSnapshotCache.value.filter((snapshot) => !snapshotByProductId.has(snapshot.productId))
      : [];

    for (const snapshot of snapshotByProductId.values()) {
      const snapshotRef = snapshotCollection.doc(snapshot.productId);
      if (snapshot.total <= 0 && snapshot.available <= 0 && snapshot.reserved <= 0 && snapshot.delivered <= 0) {
        batch.delete(snapshotRef);
        continue;
      }

      batch.set(snapshotRef, snapshot);
      nextSnapshots.push(snapshot);
    }

    await batch.commit();
    stockSnapshotCache = {
      value: nextSnapshots,
      expiresAt: Date.now() + STOCK_SNAPSHOT_CACHE_TTL_MS,
    };
    return nextSnapshots;
  }

  async function getStockSnapshotsFromStore() {
    if (stockSnapshotCache && stockSnapshotCache.expiresAt > Date.now()) {
      return stockSnapshotCache.value;
    }

    if (stockSnapshotRefreshPromise) {
      return stockSnapshotRefreshPromise;
    }

    stockSnapshotRefreshPromise = (async () => {
      const snapshots = await withTimeout(
        getCollection<StockSnapshot>("stockSnapshots"),
        ADMIN_FIRESTORE_TIMEOUT_MS,
        stockSnapshotCache?.value ?? [],
        "getStockSnapshots",
      );
      let nextSnapshots = snapshots;
      if (nextSnapshots.length === 0 && !stockSnapshotCache?.value?.length) {
        const inventoryAccounts = await getInventoryAccountsFromStore();
        nextSnapshots = calculateStockSnapshots(inventoryAccounts);
      }
      stockSnapshotCache = {
        value: nextSnapshots,
        expiresAt: Date.now() + STOCK_SNAPSHOT_CACHE_TTL_MS,
      };
      stockSnapshotRefreshPromise = null;
      return nextSnapshots;
    })().catch((error) => {
      stockSnapshotRefreshPromise = null;
      if (stockSnapshotCache) {
        return stockSnapshotCache.value;
      }
      throw error;
    });

    return stockSnapshotRefreshPromise;
  }

  async function refreshProductsCache() {
    const [products, stockSnapshots] = await Promise.all([
      withTimeout(
        getCollection<Product>("products"),
        ADMIN_FIRESTORE_TIMEOUT_MS,
        productsCache?.value ?? [],
        "getProducts",
      ),
      getStockSnapshotsFromStore(),
    ]);
    const nextProducts = sortProductsAlphabetically(mergeProductsWithStockSnapshots(
      products,
      stockSnapshots,
    ));
    productsCache = {
      value: nextProducts,
      expiresAt: Date.now() + PRODUCT_CACHE_TTL_MS,
    };
    return nextProducts;
  }

  async function getProductsFromStore() {
    if (productsCache && productsCache.expiresAt > Date.now()) {
      return productsCache.value;
    }

    if (productsCache) {
      if (!productsRefreshPromise) {
        productsRefreshPromise = refreshProductsCache().finally(() => {
          productsRefreshPromise = null;
        });
      }
      return productsRefreshPromise;
    }

    if (productsRefreshPromise) {
      return productsRefreshPromise;
    }

    productsRefreshPromise = refreshProductsCache().finally(() => {
      productsRefreshPromise = null;
    });
    return productsRefreshPromise;
  }

  function invalidateProductsCache(nextProducts?: Product[]) {
    if (nextProducts) {
      productsCache = {
        value: sortProductsAlphabetically(nextProducts),
        expiresAt: Date.now() + PRODUCT_CACHE_TTL_MS,
      };
      return;
    }

    productsCache = null;
  }

  async function getOrderCountFromStore() {
    if (orderCountCache && orderCountCache.expiresAt > Date.now()) {
      return orderCountCache.value;
    }

    if (orderCountRefreshPromise) {
      return orderCountRefreshPromise;
    }

    orderCountRefreshPromise = (async () => {
      const fallbackCount = orderCountCache?.value ?? 0;
      let nextCount = fallbackCount;

      try {
        nextCount = await withTimeout(
          coreDb.collection(scopedCollection("orders")).count().get().then((snapshot) => {
            if (useSandboxNamespace()) {
              throw new Error("sandbox-count-fallback");
            }

            return Number(snapshot.data().count ?? 0);
          }),
          ORDER_COUNT_TIMEOUT_MS,
          fallbackCount,
          "getOrderCount",
        );
      } catch {
        nextCount = await withTimeout(
          getCollection<Order>("orders").then((orders) => orders.length),
          ORDER_COUNT_TIMEOUT_MS,
          fallbackCount,
          "getOrderCountFallback",
        );
      }

      orderCountCache = {
        value: nextCount,
        expiresAt: Date.now() + ORDER_COUNT_CACHE_TTL_MS,
      };

      return nextCount;
    })().finally(() => {
      orderCountRefreshPromise = null;
    });

    return orderCountRefreshPromise;
  }

  return {
    mode,
    async getState(): Promise<AppState> {
      const [cartDoc, products, qrisSources, inventoryAccounts, orders, paymentSessions, paymentProofs] =
        await Promise.all([
          coreDb.collection(scopedCollection("system")).doc("cart").get(),
          getProductsFromStore(),
          getQrisSourcesFromStore(),
          getCollection<InventoryAccount>("inventoryAccounts"),
          getCollection<Order>("orders"),
          getCollection<PaymentSession>("paymentSessions"),
          getCollection<PaymentProof>("paymentProofs"),
        ]);

      return {
        cart: (cartDoc.data() as Cart | undefined) ?? buildInitialCart(),
        products,
        qrisSources,
        inventoryAccounts,
        orders,
        paymentSessions,
        paymentProofs,
        vouchers: await getCollection<Voucher>("vouchers"),
      };
    },
    async getProducts() {
      return getProductsFromStore();
    },
    async getProductsByIds(ids: string[]) {
      const allProducts = await getProductsFromStore();
      const uniqueIds = [...new Set(ids)];
      return allProducts.filter(p => uniqueIds.includes(p.id));
    },
    async getQrisSources() {
      return getQrisSourcesFromStore();
    },
    async getCart() {
      const cartDoc = await coreDb.collection(scopedCollection("system")).doc("cart").get();
      return (cartDoc.data() as Cart | undefined) ?? buildInitialCart();
    },
    async getScopedCart(scopeKey: string) {
      const cartDoc = await coreDb.collection(scopedCollection("system")).doc(buildScopedCartDocId(scopeKey)).get();
      return (cartDoc.data() as Cart | undefined) ?? buildInitialCart(buildScopedCartDocId(scopeKey));
    },
    async getOrders() {
      const orders = await getCollection<Order>("orders");
      return orders;
    },
    async getRecentOrders(limitCount: number) {
      const normalizedLimit = Math.max(1, Math.min(100, Math.floor(limitCount) || 20));
      const orders = await withTimeout(
        coreDb
          .collection(scopedCollection("orders"))
          .orderBy("createdAt", "desc")
          .limit(normalizedLimit)
          .get()
          .then((snapshot) => snapshot.docs.map((doc) => normalizeOrder(doc.data() as Order))),
        ADMIN_FIRESTORE_TIMEOUT_MS,
        [],
        "getRecentOrders",
      );
      return orders;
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
      const all = await getCollection<Order>("orders");
      const normalizedStatus = String(options.status ?? "").trim().toLowerCase();
      const hideUnpaid = Boolean(options.hideUnpaid);
      const fromMs = options.dateFromIso ? new Date(options.dateFromIso).getTime() : Number.NaN;
      const toMs = options.dateToIso ? new Date(options.dateToIso).getTime() : Number.NaN;
      return all
        .filter((order) => {
          if (order.status === "cart_active") return false;
          if (hideUnpaid && order.status === "awaiting_payment") return false;
          const createdMs = new Date(order.createdAt).getTime();
          if (Number.isFinite(fromMs) && (!Number.isFinite(createdMs) || createdMs < fromMs)) return false;
          if (Number.isFinite(toMs) && (!Number.isFinite(createdMs) || createdMs > toMs)) return false;
          if (!normalizedStatus || normalizedStatus === "all") return true;
          return order.status === normalizedStatus;
        })
        .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
        .slice(offset, offset + limit);
    },
    async getPaymentSessions() {
      return getCollection<PaymentSession>("paymentSessions");
    },
    async getPaymentProofs() {
      return getCollection<PaymentProof>("paymentProofs");
    },
    async getPaymentProofsByReviewStatus(reviewStatus) {
      const snapshot = await coreDb
        .collection(scopedCollection("paymentProofs"))
        .where("reviewStatus", "==", reviewStatus)
        .get();
      return snapshot.docs.map((doc) => doc.data() as PaymentProof);
    },
    async getPaymentSessionByGatewayReference(gatewayReference: string) {
      const snapshot = await coreDb
        .collection(scopedCollection("paymentSessions"))
        .where("gatewayReference", "==", gatewayReference)
        .limit(1)
        .get();
      const doc = snapshot.docs[0];
      return doc ? (doc.data() as PaymentSession) : null;
    },
    async getPaymentSessionsByOrderIds(orderIds) {
      return getPaymentSessionsByOrderIdsFromStore(orderIds);
    },
    async getOrdersByIds(orderIds) {
      return getOrdersByIdsFromStore(orderIds);
    },
    async getOrdersByStatus(status) {
      const snapshot = await coreDb
        .collection(scopedCollection("orders"))
        .where("status", "==", status)
        .get();
      return snapshot.docs.map((doc) => normalizeOrder(doc.data() as Order));
    },
    async getOrdersByCustomerUserId(customerUserId: string) {
      const snapshot = await coreDb
        .collection(scopedCollection("orders"))
        .where("customerUserId", "==", customerUserId)
        .get();
      return snapshot.docs.map((doc) => normalizeOrder(doc.data() as Order));
    },
    async getOrdersByGuestKey(guestKey: string) {
      const snapshot = await coreDb
        .collection(scopedCollection("orders"))
        .where("guestCartKey", "==", guestKey)
        .get();
      return snapshot.docs.map((doc) => normalizeOrder(doc.data() as Order));
    },
    async getOrderById(id: string) {
      const snapshot = await coreDb.collection(scopedCollection("orders")).doc(id).get();
      return snapshot.exists ? normalizeOrder(snapshot.data() as Order) : null;
    },
    async getOrderByPaymentSessionId(paymentSessionId: string) {
      const snapshot = await coreDb
        .collection(scopedCollection("orders"))
        .where("paymentSessionId", "==", paymentSessionId)
        .limit(1)
        .get();
      const doc = snapshot.docs[0];
      return doc ? normalizeOrder(doc.data() as Order) : null;
    },
    async getOrderByArchivedGatewayReference(gatewayReference: string) {
      const snapshot = await coreDb
        .collection(scopedCollection("orders"))
        .where("paymentSessionArchive.gatewayReference", "==", gatewayReference)
        .limit(1)
        .get();
      const doc = snapshot.docs[0];
      return doc ? normalizeOrder(doc.data() as Order) : null;
    },
    async getPaymentSessionById(id: string) {
      const snapshot = await coreDb.collection(scopedCollection("paymentSessions")).doc(id).get();
      return snapshot.exists ? (snapshot.data() as PaymentSession) : null;
    },
    async getPaymentProofById(id: string) {
      const snapshot = await coreDb.collection(scopedCollection("paymentProofs")).doc(id).get();
      return snapshot.exists ? (snapshot.data() as PaymentProof) : null;
    },
    async getPaymentProofByOrderId(orderId: string) {
      const snapshot = await coreDb
        .collection(scopedCollection("paymentProofs"))
        .where("orderId", "==", orderId)
        .limit(1)
        .get();

      if (snapshot.empty) {
        return null;
      }

      return snapshot.docs[0].data() as PaymentProof;
    },
    async getOrderCount() {
      return getOrderCountFromStore();
    },
    async getOrderCountByStatus(status: Order["status"]) {
      const snapshot = await coreDb
        .collection(scopedCollection("orders"))
        .where("status", "==", status)
        .select("id")
        .get();
      return snapshot.size;
    },
    async getVisitorCount() {
      const snapshot = await catalogDb.collection(scopedCollection("system")).doc("siteMetrics").get();
      return Number(snapshot.data()?.visitorCount ?? 0);
    },
    async getPaymentSandboxConfig() {
      const snapshot = await withTimeout(
        coreDb.collection("systemConfig").doc("paymentSandbox").get(),
        ADMIN_FIRESTORE_TIMEOUT_MS,
        null,
        "getPaymentSandboxConfig",
      );
      return snapshot?.exists
        ? ((snapshot.data() as PaymentSandboxConfig) ?? DEFAULT_PAYMENT_SANDBOX_CONFIG)
        : DEFAULT_PAYMENT_SANDBOX_CONFIG;
    },
    async getHomeCmsConfig() {
      const snapshot = await withTimeout(
        catalogDb.collection("systemConfig").doc("homeCms").get(),
        ADMIN_FIRESTORE_TIMEOUT_MS,
        null,
        "getHomeCmsConfig",
      );
      if (!snapshot?.exists) {
        return DEFAULT_HOME_CMS_CONFIG;
      }

      const rawConfig = snapshot.data() as HomeCmsConfig;
      return normalizeHomeCmsConfig({
        ...DEFAULT_HOME_CMS_CONFIG,
        ...rawConfig,
        hero: {
          ...DEFAULT_HOME_CMS_CONFIG.hero,
          ...(rawConfig.hero ?? {}),
        },
        stats: {
          ...DEFAULT_HOME_CMS_CONFIG.stats,
          ...(rawConfig.stats ?? {}),
        },
        promoBanner: {
          ...DEFAULT_HOME_CMS_CONFIG.promoBanner,
          ...(rawConfig.promoBanner ?? {}),
        },
        support: {
          ...DEFAULT_HOME_CMS_CONFIG.support,
          ...(rawConfig.support ?? {}),
        },
        footer: {
          ...DEFAULT_HOME_CMS_CONFIG.footer,
          ...(rawConfig.footer ?? {}),
        },
        resellerUpgrade: {
          ...DEFAULT_HOME_CMS_CONFIG.resellerUpgrade,
          ...(rawConfig.resellerUpgrade ?? {}),
        },
      } satisfies HomeCmsConfig);
    },
    async getUserProfile(uid: string) {
      return getUserProfileByUid(uid);
    },
    async getUserProfileAnyMode(uid: string) {
      const currentProfilePromise = getUserProfileByUid(uid);
      const productionProfilePromise =
        mode === "production"
          ? Promise.resolve<UserProfile | null>(null)
          : getUserProfileFromDb(productionCoreDb, "users", uid);
      const sandboxProfilePromise =
        mode === "sandbox"
          ? Promise.resolve<UserProfile | null>(null)
          : getUserProfileFromDb(sandboxCoreDb, "sandbox_users", uid);
      const [currentProfile, productionProfile, sandboxProfile] = await Promise.all([
        currentProfilePromise,
        productionProfilePromise,
        sandboxProfilePromise,
      ]);
      return currentProfile ?? productionProfile ?? sandboxProfile;
    },
    async getUserProfileByEmail(email: string) {
      const normalizedEmail = String(email ?? "").trim().toLowerCase();
      const currentProfilePromise = getUserProfileByEmailFromDb(coreDb, scopedCollection("users"), normalizedEmail);
      const productionProfilePromise =
        mode === "production"
          ? Promise.resolve<UserProfile | null>(null)
          : getUserProfileByEmailFromDb(productionCoreDb, "users", normalizedEmail);
      const sandboxProfilePromise =
        mode === "sandbox"
          ? Promise.resolve<UserProfile | null>(null)
          : getUserProfileByEmailFromDb(sandboxCoreDb, "sandbox_users", normalizedEmail);
      const [currentProfile, productionProfile, sandboxProfile] = await Promise.all([
        currentProfilePromise,
        productionProfilePromise,
        sandboxProfilePromise,
      ]);
      return currentProfile ?? productionProfile ?? sandboxProfile;
    },
    async getStockSnapshots() {
      return getStockSnapshotsFromStore();
    },
    async getInventoryAccounts() {
      return getInventoryAccountsFromStore();
    },
    async getInventoryAccountsByIds(ids) {
      return getInventoryAccountsByIdsFromStore(ids);
    },
    async getReservedInventoryForOrder(orderId) {
      const snapshot = await stockDb
        .collection(scopedCollection("inventoryAccounts"))
        .where("reservedForOrderId", "==", orderId)
        .get();
      return snapshot.docs
        .map((doc) => doc.data() as InventoryAccount)
        .filter((account) => account.status === "reserved" || account.status === "delivered");
    },
    async getVouchers() {
      return withTimeout(
        getCollection<Voucher>("vouchers"),
        ADMIN_FIRESTORE_TIMEOUT_MS,
        [],
        "getVouchers",
      );
    },
    async setCart(cart: Cart) {
      await coreDb.collection(scopedCollection("system")).doc("cart").set(cart);
    },
    async setScopedCart(scopeKey: string, cart: Cart) {
      await coreDb.collection(scopedCollection("system")).doc(buildScopedCartDocId(scopeKey)).set(cart);
    },
    async saveProduct(product: Product) {
      await catalogDb.collection(scopedCollection("products")).doc(product.id).set(product);
      const cachedProducts = productsCache?.value ?? [];
      const hasExistingProduct = cachedProducts.some((entry) => entry.id === product.id);
      if (cachedProducts.length > 0) {
        const nextProducts = hasExistingProduct
          ? cachedProducts.map((entry) => (entry.id === product.id ? product : entry))
          : [...cachedProducts, product];
        invalidateProductsCache(nextProducts);
      } else {
        invalidateProductsCache();
      }
    },
    async deleteProduct(productId: string) {
      await catalogDb.collection(scopedCollection("products")).doc(productId).delete();
      const cachedProducts = productsCache?.value ?? [];
      if (cachedProducts.length > 0) {
        invalidateProductsCache(cachedProducts.filter((entry) => entry.id !== productId));
      } else {
        invalidateProductsCache();
      }
    },
    async saveQrisSource(qrisSource: QrisSource) {
      await coreDb.collection("qrisSources").doc(qrisSource.id).set(qrisSource);
      const cachedSources = qrisSourcesCache?.value ?? [];
      const nextSources = [...cachedSources.filter((entry) => entry.id !== qrisSource.id), qrisSource];
      qrisSourcesCache = {
        value: nextSources,
        expiresAt: Date.now() + QRIS_CACHE_TTL_MS,
      };
    },
    async saveInventoryAccount(account: InventoryAccount) {
      await stockDb.collection(scopedCollection("inventoryAccounts")).doc(account.id).set(account);
      const nextInventory = [
        ...(inventoryCache?.value ?? (await getInventoryAccountsFromStore()).filter((entry) => entry.id !== account.id)),
        account,
      ];
      inventoryCache = {
        value: nextInventory,
        expiresAt: Date.now() + INVENTORY_CACHE_TTL_MS,
      };
      await writeStockSnapshots(nextInventory);
      invalidateProductsCache();
    },
    async deleteInventoryAccountsByProductId(productId: string) {
      const inventoryCollection = stockDb.collection(scopedCollection("inventoryAccounts"));
      const snapshot = await inventoryCollection.where("productId", "==", productId).get();
      const batch = stockDb.batch();

      for (const doc of snapshot.docs) {
        batch.delete(doc.ref);
      }
      batch.delete(stockDb.collection(scopedCollection("stockSnapshots")).doc(productId));

      await batch.commit();

      if (inventoryCache?.value) {
        inventoryCache = {
          value: inventoryCache.value.filter((account) => account.productId !== productId),
          expiresAt: Date.now() + INVENTORY_CACHE_TTL_MS,
        };
      } else {
        inventoryCache = null;
      }

      if (stockSnapshotCache?.value) {
        stockSnapshotCache = {
          value: stockSnapshotCache.value.filter((snapshotEntry) => snapshotEntry.productId !== productId),
          expiresAt: Date.now() + STOCK_SNAPSHOT_CACHE_TTL_MS,
        };
      } else {
        stockSnapshotCache = null;
      }

      invalidateProductsCache();
    },
    async deleteInventoryAccountsByIds(ids: string[]) {
      const uniqueIds = [...new Set(ids.filter(Boolean))];
      if (uniqueIds.length === 0) {
        return;
      }

      const existingAccounts = await getInventoryAccountsByIdsFromStore(uniqueIds);
      if (existingAccounts.length === 0) {
        return;
      }

      const inventoryCollection = stockDb.collection(scopedCollection("inventoryAccounts"));
      await commitBatchOperations(
        existingAccounts.map((account) => (batch) => batch.delete(inventoryCollection.doc(account.id))),
      );

      if (inventoryCache?.value) {
        const removedIds = new Set(existingAccounts.map((account) => account.id));
        inventoryCache = {
          value: inventoryCache.value.filter((account) => !removedIds.has(account.id)),
          expiresAt: Date.now() + INVENTORY_CACHE_TTL_MS,
        };
      } else {
        inventoryCache = null;
      }

      await removeInventoryAccountsFromSnapshots(existingAccounts);
      invalidateProductsCache();
    },
    async removeAvailableInventoryAccounts(productId, options) {
      const requestedCount = Math.max(0, Math.floor(Number(options?.count ?? 0)));
      const inventoryCollection = stockDb.collection(scopedCollection("inventoryAccounts"));
      let query: FirebaseFirestore.Query<FirebaseFirestore.DocumentData> = inventoryCollection
        .where("productId", "==", productId)
        .where("status", "==", "available");

      if (requestedCount > 0) {
        query = query.limit(requestedCount);
      }

      const snapshot = await query.get();
      const removedAccounts = snapshot.docs.map((doc) => doc.data() as InventoryAccount);
      if (removedAccounts.length > 0) {
        await commitBatchOperations(snapshot.docs.map((doc) => (batch) => batch.delete(doc.ref)));
      }

      const nextSnapshots = await removeInventoryAccountsFromSnapshots(removedAccounts);
      const stockSnapshot = nextSnapshots?.find((entry) => entry.productId === productId) ?? {
        productId,
        available: 0,
        reserved: 0,
        delivered: 0,
        total: 0,
        updatedAt: nowIso(),
      };

      if (inventoryCache?.value) {
        const removedIds = new Set(removedAccounts.map((account) => account.id));
        inventoryCache = {
          value: inventoryCache.value.filter((account) => !removedIds.has(account.id)),
          expiresAt: Date.now() + INVENTORY_CACHE_TTL_MS,
        };
      } else {
        inventoryCache = null;
      }

      invalidateProductsCache();
      return {
        removedCount: removedAccounts.length,
        stockSnapshot,
      };
    },
    async saveOrder(order: Order) {
      await coreDb.collection(scopedCollection("orders")).doc(order.id).set(normalizeOrder(order));
      orderCountCache = null;
    },
    async deleteOrder(orderId: string) {
      await coreDb.collection(scopedCollection("orders")).doc(orderId).delete();
      orderCountCache = null;
    },
    async savePaymentSession(session: PaymentSession) {
      await coreDb.collection(scopedCollection("paymentSessions")).doc(session.id).set(session);
    },
    async deletePaymentSession(sessionId: string) {
      await coreDb.collection(scopedCollection("paymentSessions")).doc(sessionId).delete();
    },
    async savePaymentProof(proof: PaymentProof) {
      await coreDb.collection(scopedCollection("paymentProofs")).doc(proof.id).set(proof);
    },
    async saveInventoryAccounts(accounts: InventoryAccount[]) {
      const inventoryCollection = stockDb.collection(scopedCollection("inventoryAccounts"));
      const existingInventoryDocs = await inventoryCollection.get();
      const batch = stockDb.batch();
      const nextInventoryIds = new Set(accounts.map((account) => account.id));
      for (const existingDoc of existingInventoryDocs.docs) {
        if (!nextInventoryIds.has(existingDoc.id)) {
          batch.delete(existingDoc.ref);
        }
      }
      for (const account of accounts) {
        batch.set(inventoryCollection.doc(account.id), account);
      }
      await batch.commit();
      inventoryCache = {
        value: accounts,
        expiresAt: Date.now() + INVENTORY_CACHE_TTL_MS,
      };
      await writeStockSnapshots(accounts);
      invalidateProductsCache();
    },
    async upsertInventoryAccounts(accounts: InventoryAccount[]) {
      if (accounts.length === 0) {
        return;
      }

      const existingAccounts = await getInventoryAccountsByIdsFromStore(accounts.map((account) => account.id));
      const existingById = new Map(existingAccounts.map((account) => [account.id, account] as const));
      const inventoryCollection = stockDb.collection(scopedCollection("inventoryAccounts"));
      const operations: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];

      for (const account of accounts) {
        operations.push((batch) => batch.set(inventoryCollection.doc(account.id), account));
      }

      await commitBatchOperations(operations);

      if (inventoryCache && inventoryCache.expiresAt > Date.now()) {
        const inventoryById = new Map(inventoryCache.value.map((account) => [account.id, account] as const));
        for (const account of accounts) {
          inventoryById.set(account.id, account);
        }
        inventoryCache = {
          value: [...inventoryById.values()],
          expiresAt: Date.now() + INVENTORY_CACHE_TTL_MS,
        };
      } else {
        inventoryCache = null;
      }

      await writeStockSnapshotUpdates(
        accounts.map((account) => ({
          previous: existingById.get(account.id) ?? null,
          next: account,
        })),
      );
      invalidateProductsCache();
    },
    async reserveInventoryForOrder(orderId, items) {
      const reservedAccounts: InventoryAccount[] = [];
      const inventoryCollection = stockDb.collection(scopedCollection("inventoryAccounts"));

      try {
        await stockDb.runTransaction(async (transaction) => {
          const existingReservedSnapshot = await transaction.get(
            inventoryCollection.where("reservedForOrderId", "==", orderId),
          );
          const existingReservedAccounts = existingReservedSnapshot.docs
            .map((doc) => doc.data() as InventoryAccount)
            .filter((account) => account.status === "reserved" || account.status === "delivered");
          const selectedById = new Map(existingReservedAccounts.map((account) => [account.id, account] as const));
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
            const existingForProduct = [...selectedById.values()].filter((account) => account.productId === productId);
            const missingCount = Math.max(0, requirement.quantity - existingForProduct.length);

            if (missingCount > 0) {
              const availableSnapshot = await transaction.get(
                inventoryCollection
                  .where("productId", "==", productId)
                  .where("status", "==", "available")
                  .limit(missingCount),
              );

              if (availableSnapshot.docs.length < missingCount) {
                throw new Error(`OUT_OF_STOCK:${requirement.productName}`);
              }

              for (const doc of availableSnapshot.docs) {
                const nextAccount: InventoryAccount = {
                  ...(doc.data() as InventoryAccount),
                  status: "reserved",
                  reservedForOrderId: orderId,
                };
                transaction.set(doc.ref, nextAccount);
                selectedById.set(nextAccount.id, nextAccount);
              }
            }
          }

          reservedAccounts.length = 0;
          reservedAccounts.push(
            ...[...requiredByProduct.entries()].flatMap(([productId, requirement]) =>
              [...selectedById.values()]
                .filter((account) => account.productId === productId)
                .slice(0, requirement.quantity),
            ),
          );
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "OUT_OF_STOCK";
        if (message.startsWith("OUT_OF_STOCK:")) {
          const productName = message.slice("OUT_OF_STOCK:".length) || "produk ini";
          return {
            ok: false as const,
            message: `Pembayaran terverifikasi, tetapi stok akun untuk ${productName} sedang habis.`,
          };
        }

        return {
          ok: false as const,
          message: "Akun belum bisa dikirim karena stok internal sedang tidak merespons.",
        };
      }

      await refreshInventoryCacheFromStore();
      return {
        ok: true as const,
        accounts: reservedAccounts,
      };
    },
    async commitReservedInventoryForOrder(orderId) {
      const inventoryCollection = stockDb.collection(scopedCollection("inventoryAccounts"));
      const deliveredAccounts: InventoryAccount[] = [];

      await stockDb.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(
          inventoryCollection.where("reservedForOrderId", "==", orderId),
        );

        for (const doc of snapshot.docs) {
          const account = doc.data() as InventoryAccount;
          if (account.status !== "reserved" && account.status !== "delivered") {
            continue;
          }

          const nextAccount: InventoryAccount = {
            ...account,
            status: "delivered",
            reservedForOrderId: orderId,
            soldAt: account.soldAt ?? nowIso(),
          };
          transaction.set(doc.ref, nextAccount);
          deliveredAccounts.push(nextAccount);
        }
      });

      await refreshInventoryCacheFromStore();
      return deliveredAccounts;
    },
    async releaseReservedInventoryForOrder(orderId) {
      const inventoryCollection = stockDb.collection(scopedCollection("inventoryAccounts"));
      const snapshot = await inventoryCollection.where("reservedForOrderId", "==", orderId).get();
      const batch = stockDb.batch();

      for (const doc of snapshot.docs) {
        const account = doc.data() as InventoryAccount;
        if (account.status !== "reserved") {
          continue;
        }

        batch.set(doc.ref, {
          ...account,
          status: "available",
          reservedForOrderId: null,
        } satisfies InventoryAccount);
      }

      await batch.commit();
      await refreshInventoryCacheFromStore();
    },
    async savePaymentSandboxConfig(config: PaymentSandboxConfig) {
      await coreDb.collection("systemConfig").doc("paymentSandbox").set(config);
    },
    async saveHomeCmsConfig(config: HomeCmsConfig) {
      await catalogDb.collection("systemConfig").doc("homeCms").set(normalizeHomeCmsConfig(config));
    },
    async getExternalSuppliers(): Promise<ExternalSupplierConfig[]> {
      return [];
    },
    async saveExternalSuppliers(_suppliers: ExternalSupplierConfig[]) {
      return;
    },
    async saveVoucher(voucher: Voucher) {
      await coreDb.collection(scopedCollection("vouchers")).doc(voucher.id).set(voucher);
    },
    async deleteVoucher(voucherId: string) {
      await coreDb.collection(scopedCollection("vouchers")).doc(voucherId).delete();
    },
    async incrementVisitorCount() {
      const metricsRef = catalogDb.collection(scopedCollection("system")).doc("siteMetrics");
      await metricsRef.set(
        {
          visitorCount: FieldValue.increment(1),
          updatedAt: nowIso(),
        },
        { merge: true },
      );
      const snapshot = await metricsRef.get();
      return Number(snapshot.data()?.visitorCount ?? 0);
    },
    async saveUserProfile(profile: UserProfile) {
      await coreDb.collection(scopedCollection("users")).doc(profile.uid).set(profile);
    },
    async setUserRole(uid: string, role: UserRole, options) {
      const auth = getAuth(getFirebaseAuthApp());
      const [existingProfile, productionProfile, sandboxProfile] = await Promise.all([
        getUserProfileByUid(uid),
        getUserProfileFromDb(productionCoreDb, "users", uid),
        getUserProfileFromDb(sandboxCoreDb, "sandbox_users", uid),
      ]);
      const baseProfile = existingProfile ?? productionProfile ?? sandboxProfile;
      const userRecord = await auth.getUser(uid);
      await auth.setCustomUserClaims(uid, {
        ...(userRecord.customClaims ?? {}),
        role,
      });
      const profile: UserProfile = {
        uid,
        email: userRecord.email ?? baseProfile?.email ?? "",
        displayName: userRecord.displayName ?? baseProfile?.displayName ?? null,
        whatsappNumber: baseProfile?.whatsappNumber ?? null,
        role,
        resellerActivatedAt:
          options && "resellerActivatedAt" in options
            ? options.resellerActivatedAt ?? null
            : baseProfile?.resellerActivatedAt ?? null,
        resellerExpiresAt:
          options && "resellerExpiresAt" in options
            ? options.resellerExpiresAt ?? null
            : baseProfile?.resellerExpiresAt ?? null,
        status: baseProfile?.status ?? "active",
        createdAt: baseProfile?.createdAt ?? nowIso(),
        updatedAt: nowIso(),
      };
      await Promise.all([
        productionCoreDb.collection("users").doc(uid).set(profile),
        sandboxCoreDb.collection("sandbox_users").doc(uid).set(profile),
      ]);
      return profile;
    },
    async setUserRoleByEmail(email: string, role: UserRole, options) {
      const normalizedEmail = String(email ?? "").trim().toLowerCase();
      if (!normalizedEmail) {
        throw new Error("Email is required.");
      }

      const auth = getAuth(getFirebaseAuthApp());
      try {
        const userRecord = await auth.getUserByEmail(normalizedEmail);
        return this.setUserRole(userRecord.uid, role, options);
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "auth/user-not-found"
        ) {
          throw new Error("Akun dengan email tersebut belum ditemukan. Pastikan user sudah pernah login.");
        }
        throw error;
      }
    },
    async claimInventoryForOrder(orderId, items) {
      const reservation = await this.reserveInventoryForOrder(orderId, items);
      if (!reservation.ok) {
        return reservation;
      }

      await this.commitReservedInventoryForOrder(orderId);

      return {
        ok: true as const,
        credentials: reservation.accounts.map((account) => ({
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
}
