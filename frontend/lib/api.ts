import type {
  AdminCmsBootstrap,
  AdminFinanceBootstrap,
  AdminTransactionDetail,
  AdminTransactionSummary,
  AdminTransactionsBootstrap,
  AdminRevenueSummary,
  AdminStockBootstrap,
  AdminBootstrap,
  AuthenticatedUser,
  Cart,
  Category,
  CheckoutPaymentPreview,
  ExternalSupplierProduct,
  ExternalSupplierProvider,
  ExternalSupplierPublicConfig,
  HomeCmsConfig,
  InventoryAccount,
  Order,
  PaymentProof,
  PaymentSession,
  Product,
  ReviewQueueDetail,
  ReviewQueueItem,
  ReviewQueueSummaryItem,
  StockSnapshot,
  StoreMode,
  StorefrontBootstrap,
  UserRole,
  ViewerRole,
  Voucher,
  VoucherPreview,
  LeaderboardPeriod,
  LeaderboardResponse,
  LeaderboardEntry,
} from "@/lib/types";
import { getGuestCartKey } from "@/lib/utils";

const RAW_API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ?? "";

const STOREFRONT_BOOTSTRAP_CACHE_TTL_MS = 60_000;
const STOREFRONT_BOOTSTRAP_INVALIDATION_KEY = "nexora-storefront-bootstrap-invalidated-at";
const STOREFRONT_BOOTSTRAP_INVALIDATION_EVENT = "nexora:storefront-bootstrap-invalidated";
const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;
const PAYMENT_SESSION_REQUEST_TIMEOUT_MS = 45_000;
const ADMIN_REQUEST_TIMEOUT_MS = 30_000;
const ADMIN_MUTATION_REQUEST_TIMEOUT_MS = 120_000;
const ADMIN_IMPORT_REQUEST_TIMEOUT_MS = 180_000;
type StorefrontAudienceScope = "public" | "reseller";
const DEVELOPER_IMPERSONATION_STORAGE_KEY = "nexora-developer-impersonation-email";
const DEVELOPER_IMPERSONATION_EVENT = "nexora:developer-impersonation-change";
const storefrontBootstrapRequests = new Map<string, Promise<StorefrontBootstrap>>();

function normalizeConfiguredApiBaseUrl(rawValue: string) {
  const trimmedValue = rawValue.trim();
  if (!trimmedValue) {
    return "";
  }

  if (
    trimmedValue.startsWith("/") ||
    trimmedValue.startsWith("http://") ||
    trimmedValue.startsWith("https://")
  ) {
    return trimmedValue.replace(/\/$/, "");
  }

  const inferredProtocol =
    /^(localhost|127\.0\.0\.1|0\.0\.0\.0|192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/i.test(trimmedValue)
      ? "http://"
      : "https://";

  return `${inferredProtocol}${trimmedValue}`.replace(/\/$/, "");
}

const DEFAULT_HOME_CMS: HomeCmsConfig = {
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
    copy: "Aktifkan akses reseller untuk membuka katalog dan harga reseller selama masa aktif berlangsung.",
    price: null,
    durationDays: null,
  },
  updatedAt: null,
};

function getStorefrontAudienceScope() {
  if (typeof window === "undefined") {
    return "public" as StorefrontAudienceScope;
  }

  return window.location.pathname.startsWith("/reseller") ? "reseller" : "public";
}

function getStorefrontBootstrapCacheKey(mode: StoreMode, audience: StorefrontAudienceScope) {
  return `nexora-storefront-bootstrap-${mode}-${audience}`;
}

function shouldApplyDeveloperImpersonation(path: string) {
  if (typeof window === "undefined") {
    return false;
  }

  const pathname = window.location.pathname;
  if (
    pathname.startsWith("/admin") ||
    pathname.startsWith("/sandbox/admin") ||
    pathname.startsWith("/login")
  ) {
    return false;
  }

  return !path.startsWith("/admin");
}

export function getDeveloperImpersonationEmail() {
  if (typeof window === "undefined") {
    return null;
  }

  const value = window.localStorage.getItem(DEVELOPER_IMPERSONATION_STORAGE_KEY)?.trim().toLowerCase() ?? "";
  return value || null;
}

export function setDeveloperImpersonationEmail(email: string) {
  if (typeof window === "undefined") {
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) {
    window.localStorage.removeItem(DEVELOPER_IMPERSONATION_STORAGE_KEY);
  } else {
    window.localStorage.setItem(DEVELOPER_IMPERSONATION_STORAGE_KEY, normalizedEmail);
  }
  window.dispatchEvent(new CustomEvent(DEVELOPER_IMPERSONATION_EVENT));
}

export function clearDeveloperImpersonation() {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.removeItem(DEVELOPER_IMPERSONATION_STORAGE_KEY);
  window.dispatchEvent(new CustomEvent(DEVELOPER_IMPERSONATION_EVENT));
}

export function subscribeDeveloperImpersonation(listener: () => void) {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === DEVELOPER_IMPERSONATION_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener(DEVELOPER_IMPERSONATION_EVENT, listener as EventListener);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(DEVELOPER_IMPERSONATION_EVENT, listener as EventListener);
    window.removeEventListener("storage", handleStorage);
  };
}

function buildModePath(path: string, mode: StoreMode = "production") {
  const browserPathname = typeof window !== "undefined" ? window.location.pathname : "";
  const resellerPrefix = browserPathname.startsWith("/reseller") ? "/reseller" : "";
  const shouldBypassResellerPrefix =
    path.startsWith("/auth/") || path === "/auth/me";

  return `${mode === "sandbox" ? "/sandbox" : shouldBypassResellerPrefix ? "" : resellerPrefix}${path}`;
}

function getApiBaseUrl() {
  const normalizedApiBaseUrl = normalizeConfiguredApiBaseUrl(RAW_API_BASE_URL);
  const browserWindow = typeof window !== "undefined" ? window : null;

  if (browserWindow) {
    if (!normalizedApiBaseUrl) {
      const browserHostname = browserWindow.location.hostname.toLowerCase();
      if (["localhost", "127.0.0.1", "0.0.0.0"].includes(browserHostname)) {
        return browserWindow.location.origin;
      }

      return "";
    }

    if (normalizedApiBaseUrl.startsWith("/")) {
      return normalizedApiBaseUrl;
    }

    try {
      const configuredUrl = new URL(normalizedApiBaseUrl);
      const configuredHostname = configuredUrl.hostname.toLowerCase();
      const isConfiguredLocalhost = ["localhost", "127.0.0.1", "0.0.0.0"].includes(configuredHostname);
      if (!isConfiguredLocalhost && browserWindow.location.protocol === "https:" && configuredUrl.protocol === "http:") {
        configuredUrl.protocol = "https:";
      }

      return configuredUrl.toString().replace(/\/$/, "");
    } catch {
      return "";
    }
  }

  if (!normalizedApiBaseUrl || normalizedApiBaseUrl.startsWith("/")) {
    return normalizedApiBaseUrl;
  }

  try {
    const configuredUrl = new URL(normalizedApiBaseUrl);
    return configuredUrl.toString().replace(/\/$/, "");
  } catch {
    return normalizedApiBaseUrl;
  }
}

export function clearStorefrontBootstrapCache() {
  if (typeof window === "undefined") {
    return;
  }

  for (const mode of ["production", "sandbox"] as const) {
    for (const audience of ["public", "reseller"] as const) {
      window.sessionStorage.removeItem(getStorefrontBootstrapCacheKey(mode, audience));
    }
  }

  window.localStorage.setItem(
    STOREFRONT_BOOTSTRAP_INVALIDATION_KEY,
    String(Date.now()),
  );
  window.dispatchEvent(new CustomEvent(STOREFRONT_BOOTSTRAP_INVALIDATION_EVENT));
}

function readStorefrontBootstrapCache(mode: StoreMode) {
  if (typeof window === "undefined") {
    return null as StorefrontBootstrap | null;
  }

  if (STOREFRONT_BOOTSTRAP_CACHE_TTL_MS <= 0) {
    return null as StorefrontBootstrap | null;
  }

  const rawValue = window.sessionStorage.getItem(
    getStorefrontBootstrapCacheKey(mode, getStorefrontAudienceScope()),
  );
  if (!rawValue) {
    return null as StorefrontBootstrap | null;
  }

  try {
    const parsed = JSON.parse(rawValue) as {
      expiresAt: number;
      invalidatedAt?: number;
      value: StorefrontBootstrap;
    };
    const invalidatedAt = Number(
      window.localStorage.getItem(STOREFRONT_BOOTSTRAP_INVALIDATION_KEY) ?? "0",
    );

    if (!parsed?.expiresAt || parsed.expiresAt < Date.now() || (parsed.invalidatedAt ?? 0) < invalidatedAt) {
      window.sessionStorage.removeItem(
        getStorefrontBootstrapCacheKey(mode, getStorefrontAudienceScope()),
      );
      return null as StorefrontBootstrap | null;
    }

    return parsed.value;
  } catch {
    window.sessionStorage.removeItem(
      getStorefrontBootstrapCacheKey(mode, getStorefrontAudienceScope()),
    );
    return null as StorefrontBootstrap | null;
  }
}

function writeStorefrontBootstrapCache(value: StorefrontBootstrap, mode: StoreMode) {
  if (typeof window === "undefined") {
    return;
  }

  if (STOREFRONT_BOOTSTRAP_CACHE_TTL_MS <= 0) {
    return;
  }

  window.sessionStorage.setItem(
    getStorefrontBootstrapCacheKey(mode, getStorefrontAudienceScope()),
    JSON.stringify({
      expiresAt: Date.now() + STOREFRONT_BOOTSTRAP_CACHE_TTL_MS,
      invalidatedAt: Number(
        window.localStorage.getItem(STOREFRONT_BOOTSTRAP_INVALIDATION_KEY) ?? "0",
      ),
      value,
    }),
  );
}

async function loadStorefrontBootstrapFromApi(mode: StoreMode) {
  const requestKey = getStorefrontBootstrapCacheKey(mode, getStorefrontAudienceScope());
  const existingRequest = storefrontBootstrapRequests.get(requestKey);
  if (existingRequest) {
    return existingRequest;
  }

  const nextRequest = request<StorefrontBootstrap>("/storefront/bootstrap?limit=20&page=1", undefined, mode)
    .then((bootstrap) => {
      writeStorefrontBootstrapCache(bootstrap, mode);
      return bootstrap;
    })
    .finally(() => {
      storefrontBootstrapRequests.delete(requestKey);
    });

  storefrontBootstrapRequests.set(requestKey, nextRequest);
  return nextRequest;
}

async function request<T>(path: string, init?: RequestInit, mode: StoreMode = "production"): Promise<T> {
  const { getCurrentIdToken } = await import("@/lib/supabase-auth-client");
  const idToken = await getCurrentIdToken();
  return requestWithToken<T>(path, idToken, init, mode);
}

async function requestWithToken<T>(
  path: string,
  idToken: string | null,
  init?: RequestInit,
  mode: StoreMode = "production",
): Promise<T> {
  const requestMethod = String(init?.method ?? "GET").toUpperCase();
  const canRetry =
    requestMethod === "GET" ||
    requestMethod === "HEAD" ||
    requestMethod === "OPTIONS";
  let hasRetried = false;

  function getRequestTimeoutMs() {
    if (path.includes("/payment-session")) {
      return PAYMENT_SESSION_REQUEST_TIMEOUT_MS;
    }

    if (path.includes("/admin/inventory/import")) {
      return ADMIN_IMPORT_REQUEST_TIMEOUT_MS;
    }

    if (path.startsWith("/admin") && !canRetry) {
      return ADMIN_MUTATION_REQUEST_TIMEOUT_MS;
    }

    return path.startsWith("/admin") ? ADMIN_REQUEST_TIMEOUT_MS : DEFAULT_REQUEST_TIMEOUT_MS;
  }

  async function runRequest(): Promise<T> {
  const guestCartKey = getGuestCartKey(mode);
  const timeoutMs = getRequestTimeoutMs();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const apiBaseUrl = getApiBaseUrl();

  if (!apiBaseUrl) {
    clearTimeout(timeoutId);
    throw new Error("NEXT_PUBLIC_API_BASE_URL belum terpasang dengan benar. Frontend tidak tahu harus request ke backend mana.");
  }

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${buildModePath(path, mode)}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        "x-guest-cart-key": guestCartKey,
        ...(shouldApplyDeveloperImpersonation(path) && getDeveloperImpersonationEmail()
          ? { "x-developer-impersonate-email": getDeveloperImpersonationEmail() as string }
          : {}),
        ...(init?.headers ?? {}),
      },
      cache: init?.cache ?? "no-store",
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timeoutId);
    if (error instanceof Error && error.name === "AbortError") {
      if (canRetry && !hasRetried) {
        hasRetried = true;
        return runRequest();
      }
      throw new Error("Permintaan ke server terlalu lama. Coba muat ulang halaman.");
    }
    if (error instanceof TypeError) {
      if (canRetry && !hasRetried) {
        hasRetried = true;
        return runRequest();
      }
      throw new Error(
        `Gagal terhubung ke server API (${getApiBaseUrl()}). Pastikan URL API benar dan backend bisa diakses.`,
      );
    }
    throw error;
  }
  clearTimeout(timeoutId);

  const contentType = response.headers.get("content-type") ?? "";
  const rawBody = await response.text();
  let body: (T & { message?: string }) | null = null;
  if (contentType.includes("application/json")) {
    try {
      body = (rawBody ? JSON.parse(rawBody) : null) as T & { message?: string } | null;
    } catch {
      body = null;
    }
  }

  if (!response.ok) {
    const looksLikeHtmlDocument =
      contentType.includes("text/html") ||
      /<!doctype html|<html|__next|_next\/static/i.test(rawBody);
    const fallbackMessage = rawBody
      ? rawBody.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180)
      : `API request failed: ${response.status}`;
    throw new Error(
      body?.message ??
      (looksLikeHtmlDocument
        ? `Backend API tidak merespons endpoint ${buildModePath(path, mode)}. Cek NEXT_PUBLIC_API_BASE_URL karena frontend kemungkinan menembak domain yang salah.`
        : fallbackMessage) ??
      `API request failed: ${response.status}`,
    );
  }

  if (!contentType.includes("application/json")) {
    throw new Error("Server returned a non-JSON response.");
  }

  return body as T;
  }

  return runRequest();
}

async function modeAdminRequest<T>(path: string, mode: StoreMode, init?: RequestInit): Promise<T> {
  return request<T>(path, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
    },
  }, mode);
}

export function getCategories(mode: StoreMode = "production") {
  return request<Category[]>("/categories", { cache: "force-cache" }, mode);
}

export async function getStorefrontBootstrap(options?: { includeCart?: boolean; forceFresh?: boolean; mode?: StoreMode }) {
  const mode = options?.mode ?? "production";
  const cachedValue = options?.forceFresh ? null : readStorefrontBootstrapCache(mode);
  if (cachedValue) {
    if (options?.includeCart === false) {
      return {
        ...cachedValue,
        cart: {
          id: cachedValue.cart.id,
          items: [],
          subtotal: 0,
          serviceFee: 0,
          total: 0,
        },
      };
    }

    return cachedValue;
  }

  try {
    const bootstrap = await loadStorefrontBootstrapFromApi(mode);
    if (options?.includeCart === false) {
      return {
        ...bootstrap,
        cart: {
          id: bootstrap.cart.id,
          items: [],
          subtotal: 0,
          serviceFee: 0,
          total: 0,
        },
      };
    }

    return bootstrap;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const isMissingBootstrapRoute =
      message.includes("Cannot GET /storefront/bootstrap") ||
      message.includes("404") ||
      message.includes("Not Found");

    if (!isMissingBootstrapRoute) {
      throw error;
    }

    const [categories, products, cart] = await Promise.all([
      getCategories(mode),
      getProducts(undefined, undefined, mode),
      options?.includeCart === false
        ? Promise.resolve<Cart>({
            id: "storefront-bootstrap-fallback",
            items: [],
            subtotal: 0,
            serviceFee: 0,
            total: 0,
          })
        : getCart(mode),
    ]);

    const fallbackBootstrap = {
      categories,
      products,
      cart,
      viewerRole: "guest" as const,
      stats: {
        orderCount: 0,
        productCount: products.length,
        activeCategoryCount: Math.max(categories.filter((category) => category.slug !== "all").length, 0),
        visitorCount: 0,
      },
      homeCms: DEFAULT_HOME_CMS,
    } satisfies StorefrontBootstrap;

    writeStorefrontBootstrapCache(fallbackBootstrap, mode);
    return fallbackBootstrap;
  }
}

export function getProducts(
  query?: string,
  category?: string,
  mode: StoreMode = "production",
  options?: {
    page?: number;
    limit?: number;
  },
) {
  const searchParams = new URLSearchParams();
  if (query) {
    searchParams.set("q", query);
  }
  if (category && category !== "all") {
    searchParams.set("category", category);
  }
  searchParams.set("page", String(Math.max(1, Math.floor(options?.page ?? 1))));
  searchParams.set("limit", String(Math.min(20, Math.max(1, Math.floor(options?.limit ?? 20)))));
  return request<Product[]>(`/products${searchParams.toString() ? `?${searchParams}` : ""}`, undefined, mode);
}

export function registerStorefrontVisit(mode: StoreMode = "production") {
  clearStorefrontBootstrapCache();
  return request<{ visitorCount: number }>("/storefront/visit", {
    method: "POST",
  }, mode);
}

export function getCart(mode: StoreMode = "production") {
  return request<Cart>("/cart", undefined, mode);
}

export function addCartItem(productId: string, quantity: number, mode: StoreMode = "production") {
  return request<Cart>("/cart/items", {
    method: "POST",
    body: JSON.stringify({ productId, quantity }),
  }, mode);
}

export function updateCartItem(itemId: string, quantity: number, mode: StoreMode = "production") {
  return request<Cart>(`/cart/items/${itemId}`, {
    method: "PATCH",
    body: JSON.stringify({ quantity }),
  }, mode);
}

export function deleteCartItem(itemId: string, mode: StoreMode = "production") {
  return request<Cart>(`/cart/items/${itemId}`, {
    method: "DELETE",
  }, mode);
}

export function getOrders(
  mode: StoreMode = "production",
  options?: {
    page?: number;
    limit?: number;
  },
) {
  const searchParams = new URLSearchParams();
  searchParams.set("page", String(Math.max(1, Math.floor(options?.page ?? 1))));
  searchParams.set("limit", String(Math.min(20, Math.max(1, Math.floor(options?.limit ?? 20)))));
  return request<Order[]>(`/orders?${searchParams.toString()}`, undefined, mode);
}

export function getCurrentUserProfile(mode: StoreMode = "production") {
  return request<{ user: AuthenticatedUser | null; viewerRole: ViewerRole }>("/auth/me", undefined, mode).then(
    (result) => result.user,
  );
}

export function getCurrentUserProfileWithToken(idToken: string, mode: StoreMode = "production") {
  return requestWithToken<{ user: AuthenticatedUser | null; viewerRole: ViewerRole }>(
    "/auth/me",
    idToken,
    undefined,
    mode,
  ).then((result) => result.user);
}

export function updateCurrentUserProfile(
  payload: {
    displayName?: string;
    whatsappNumber?: string;
  },
  mode: StoreMode = "production",
) {
  return request<{ user: AuthenticatedUser | null; viewerRole: ViewerRole }>("/auth/me", {
    method: "PATCH",
    body: JSON.stringify(payload),
  }, mode).then((result) => result.user);
}

export function getResellerUpgradeStatus(mode: StoreMode = "production") {
  return request<{
    config: HomeCmsConfig["resellerUpgrade"];
    membership: {
      role: UserRole;
      isActive: boolean;
      resellerActivatedAt: string | null;
      resellerExpiresAt: string | null;
    };
  }>("/auth/reseller-upgrade", undefined, mode);
}

export function createResellerUpgradePaymentSession(mode: StoreMode = "production") {
  return request<{
    order: Order;
    paymentSession: PaymentSession;
    config: HomeCmsConfig["resellerUpgrade"];
  }>("/auth/reseller-upgrade/payment-session", {
    method: "POST",
  }, mode);
}

export function createResellerDepositPaymentSession(amount: number, mode: StoreMode = "production") {
  return request<{
    order: Order;
    paymentSession: PaymentSession;
  }>("/auth/reseller-deposit/payment-session", {
    method: "POST",
    body: JSON.stringify({ amount }),
  }, mode);
}

export function mergeGuestCart(guestCartKey: string, mode: StoreMode = "production") {
  clearStorefrontBootstrapCache();
  return request<Cart>("/auth/merge-guest-cart", {
    method: "POST",
    body: JSON.stringify({ guestCartKey }),
  }, mode);
}

export function setUserRole(uid: string, role: UserRole, mode: StoreMode = "production") {
  return request<AuthenticatedUser>(`/auth/users/${uid}/role`, {
    method: "PATCH",
    body: JSON.stringify({ role }),
  }, mode);
}

export function setUserRoleByEmail(email: string, role: UserRole, mode: StoreMode = "production") {
  return modeAdminRequest<AuthenticatedUser>("/admin/users/role/by-email", mode, {
    method: "PATCH",
    body: JSON.stringify({ email, role }),
  });
}

export function resolveDeveloperImpersonationTarget(email: string, mode: StoreMode = "production") {
  return modeAdminRequest<{ user: AuthenticatedUser }>("/admin/developer/impersonation/resolve", mode, {
    method: "POST",
    body: JSON.stringify({ email }),
  }).then((result) => result.user);
}

export function getOrder(orderId: string, mode: StoreMode = "production") {
  return request<Order>(`/orders/${orderId}`, undefined, mode);
}

export function submitOrderProductRating(
  orderId: string,
  productId: string,
  rating: number,
  mode: StoreMode = "production",
) {
  clearStorefrontBootstrapCache();
  return request<{ order: Order; product: Product }>(`/orders/${orderId}/ratings`, {
    method: "POST",
    body: JSON.stringify({ productId, rating }),
  }, mode);
}

export function trackOrder(orderId: string, email: string, mode: StoreMode = "production") {
  return request<Order>("/orders/track", {
    method: "POST",
    body: JSON.stringify({ orderId, email }),
  }, mode);
}

export function createPaymentSession(
  cartId: string,
  customerInfo: {
    email: string;
    name?: string;
    whatsapp?: string;
  },
  selectedItemIds?: string[],
  options?: {
    checkoutSource?: "cart" | "direct_buy";
    checkoutItems?: Array<{ productId: string; quantity: number }>;
    voucherCode?: string | null;
    mode?: StoreMode;
  },
) {
  return request<{ order: Order; paymentSession: PaymentSession }>("/checkout/payment-session", {
    method: "POST",
    body: JSON.stringify({
      cartId,
      customerEmail: customerInfo.email,
      customerName: customerInfo.name,
      customerWhatsapp: customerInfo.whatsapp,
      selectedItemIds,
      checkoutSource: options?.checkoutSource,
      checkoutItems: options?.checkoutItems,
      voucherCode: options?.voucherCode,
    }),
  }, options?.mode ?? "production");
}

export function previewVoucher(
  payload: {
    selectedItemIds?: string[];
    checkoutSource?: "cart" | "direct_buy";
    checkoutItems?: Array<{ productId: string; quantity: number }>;
    voucherCode: string;
  },
  mode: StoreMode = "production",
) {
  return request<VoucherPreview>("/checkout/voucher-preview", {
    method: "POST",
    body: JSON.stringify(payload),
  }, mode);
}

export function previewCheckoutPayment(
  payload: {
    selectedItemIds?: string[];
    checkoutSource?: "cart" | "direct_buy";
    checkoutItems?: Array<{ productId: string; quantity: number }>;
    voucherCode?: string | null;
    customerEmail?: string | null;
  },
  mode: StoreMode = "production",
) {
  return request<CheckoutPaymentPreview>("/checkout/payment-preview", {
    method: "POST",
    body: JSON.stringify(payload),
  }, mode);
}

export function getPaymentSession(sessionId: string, mode: StoreMode = "production") {
  return request<{ paymentSession: PaymentSession; order: Order | null }>(
    `/payment-sessions/${sessionId}`,
    undefined,
    mode,
  );
}

export function getPaymentSessionEventsUrl(sessionId: string, mode: StoreMode = "production") {
  const apiBaseUrl = getApiBaseUrl();
  if (!apiBaseUrl) {
    return null;
  }

  return `${apiBaseUrl}${buildModePath(`/payment-sessions/${encodeURIComponent(sessionId)}/events`, mode)}`;
}

export function uploadPaymentProof(sessionId: string, imageDataUrl: string, fileName: string, mode: StoreMode = "production") {
  return request<{ paymentProof: PaymentProof; paymentSession: PaymentSession; order: Order }>(
    `/payment-sessions/${sessionId}/proof`,
    {
      method: "POST",
      body: JSON.stringify({ imageDataUrl, fileName }),
    },
    mode,
  );
}

export function verifyPaymentSession(sessionId: string, mode: StoreMode = "production") {
  return request<{ paymentProof: PaymentProof; paymentSession: PaymentSession; order: Order }>(
    `/payment-sessions/${sessionId}/verify`,
    {
      method: "POST",
    },
    mode,
  );
}

export function getAdminBootstrap(
  mode: StoreMode = "production",
  options?: {
    lite?: boolean;
    view?: "finance" | "stock" | "transactions" | "cms";
  },
) {
  const searchParams = new URLSearchParams();
  if (options?.lite) {
    searchParams.set("lite", "1");
  }
  if (options?.view) {
    searchParams.set("view", options.view);
  }
  const suffix = searchParams.toString() ? `?${searchParams.toString()}` : "";
  return modeAdminRequest<AdminBootstrap>(`/admin/bootstrap${suffix}`, mode);
}

export function getAdminFinanceBootstrap(mode: StoreMode = "production") {
  return modeAdminRequest<AdminFinanceBootstrap>("/admin/bootstrap?view=finance", mode);
}

export function getAdminStockBootstrap(mode: StoreMode = "production") {
  return modeAdminRequest<AdminStockBootstrap>("/admin/bootstrap?view=stock", mode);
}

export function getAdminTransactionsBootstrap(mode: StoreMode = "production") {
  return modeAdminRequest<AdminTransactionsBootstrap>("/admin/bootstrap?view=transactions", mode);
}

export function getAdminCmsBootstrap(mode: StoreMode = "production") {
  return modeAdminRequest<AdminCmsBootstrap>("/admin/bootstrap?view=cms", mode);
}

export function getAdminTransactions(
  mode: StoreMode = "production",
  options?: {
    view?: "summary";
    limit?: number;
    offset?: number;
    q?: string;
    status?: string;
    hideUnpaid?: boolean;
    dateFrom?: string;
    dateTo?: string;
  },
) {
  const searchParams = new URLSearchParams();
  if (options?.view) {
    searchParams.set("view", options.view);
  }
  if (typeof options?.limit === "number" && Number.isFinite(options.limit)) {
    searchParams.set("limit", String(Math.max(1, Math.floor(options.limit))));
  }
  if (typeof options?.offset === "number" && Number.isFinite(options.offset) && options.offset > 0) {
    searchParams.set("offset", String(Math.floor(options.offset)));
  }
  if (options?.q?.trim()) {
    searchParams.set("q", options.q.trim());
  }
  if (options?.status && options.status !== "all") {
    searchParams.set("status", options.status);
  }
  if (options?.hideUnpaid) {
    searchParams.set("hideUnpaid", "1");
  }
  if (options?.dateFrom?.trim()) {
    searchParams.set("dateFrom", options.dateFrom.trim());
  }
  if (options?.dateTo?.trim()) {
    searchParams.set("dateTo", options.dateTo.trim());
  }
  const suffix = searchParams.toString() ? `?${searchParams.toString()}` : "";
  return modeAdminRequest<Order[] | AdminTransactionSummary[]>(`/admin/transactions${suffix}`, mode);
}

export function getAdminTransactionDetail(orderId: string, mode: StoreMode = "production") {
  return modeAdminRequest<AdminTransactionDetail>(`/admin/transactions/${orderId}`, mode);
}

export function getAdminRevenueSummary(
  mode: StoreMode = "production",
  options?: {
    period?: "overall" | "month" | "fortnight";
    key?: string;
  },
) {
  const searchParams = new URLSearchParams();
  if (options?.period) {
    searchParams.set("period", options.period);
  }
  if (options?.key) {
    searchParams.set("key", options.key);
  }
  const suffix = searchParams.toString() ? `?${searchParams.toString()}` : "";
  return modeAdminRequest<AdminRevenueSummary>(`/admin/revenue-summary${suffix}`, mode);
}

export function rebuildAdminRevenueSummary(mode: StoreMode = "production") {
  return modeAdminRequest<AdminRevenueSummary>("/admin/revenue-summary/rebuild", mode, {
    method: "POST",
  });
}

export function setAdminTransactionStatus(
  orderId: string,
  status: "success" | "refund",
  mode: StoreMode = "production",
) {
  return modeAdminRequest<{ order: Order; paymentSession: PaymentSession | null }>(
    `/admin/transactions/${orderId}/status`,
    mode,
    {
      method: "POST",
      body: JSON.stringify({ status }),
    },
  );
}

export function deleteAdminTransaction(orderId: string, mode: StoreMode = "production") {
  return modeAdminRequest<{ ok: boolean; deletedOrderId: string }>(
    `/admin/transactions/${encodeURIComponent(orderId)}`,
    mode,
    {
      method: "DELETE",
    },
  );
}

export function cleanupUnpaidAdminTransactions(minAgeMinutes = 0, mode: StoreMode = "production") {
  return modeAdminRequest<{ ok: boolean; deletedCount: number; deletedOrderIds: string[] }>(
    "/admin/transactions/cleanup-unpaid",
    mode,
    {
      method: "POST",
      body: JSON.stringify({ minAgeMinutes }),
    },
  );
}

export function getInventoryAccounts(mode: StoreMode = "production") {
  return modeAdminRequest<InventoryAccount[]>("/admin/inventory", mode);
}

export function getAdminProducts(mode: StoreMode = "production") {
  return modeAdminRequest<Product[]>("/admin/products", mode);
}

export function getVouchers(mode: StoreMode = "production") {
  return modeAdminRequest<Voucher[]>("/admin/vouchers", mode);
}

export function createVoucher(
  payload: {
    code: string;
    description?: string | null;
    type: Voucher["type"];
    value: number;
    minSubtotal?: number;
    maxDiscount?: number | null;
    usageLimit?: number | null;
  },
  mode: StoreMode = "production",
) {
  return modeAdminRequest<Voucher>("/admin/vouchers", mode, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateVoucher(
  voucherId: string,
  payload: {
    active?: boolean;
    description?: string | null;
    usageLimit?: number | null;
  },
  mode: StoreMode = "production",
) {
  return modeAdminRequest<Voucher>(`/admin/vouchers/${voucherId}`, mode, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteVoucher(voucherId: string, mode: StoreMode = "production") {
  return modeAdminRequest<{ ok: boolean }>(`/admin/vouchers/${voucherId}`, mode, {
    method: "DELETE",
  });
}

export function updateAdminProduct(
  productId: string,
  payload: {
    price?: number;
    costPrice?: number | null;
    compareAtPrice?: number;
    resellerPrice?: number | null;
    name?: string;
    category?: string;
    sellerName?: string;
    billingPeriod?: string;
    deliverySpeed?: string;
    highlight?: string;
    iconKey?: string;
    productLogoUrl?: string | null;
    description?: string;
    outputDescription?: string | null;
    stockSource?: "database" | "api";
    apiSupplierId?: string | null;
    apiProductId?: string | null;
    active?: boolean;
    featured?: boolean;
  },
  mode: StoreMode = "production",
) {
  clearStorefrontBootstrapCache();
  return modeAdminRequest<Product>(`/admin/products/${productId}`, mode, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteAdminProduct(productId: string, mode: StoreMode = "production") {
  clearStorefrontBootstrapCache();
  return modeAdminRequest<{ ok: boolean }>(`/admin/products/${productId}`, mode, {
    method: "DELETE",
  });
}

export function getReviewQueue(
  mode: StoreMode = "production",
  options?: {
    includeImage?: boolean;
  },
) {
  const includeImage = options?.includeImage !== false;
  const suffix = includeImage ? "" : "?includeImage=0";
  return modeAdminRequest<ReviewQueueItem[] | ReviewQueueSummaryItem[]>(`/admin/review-queue${suffix}`, mode);
}

export function getReviewQueueDetail(orderId: string, mode: StoreMode = "production") {
  return modeAdminRequest<ReviewQueueDetail>(`/admin/review-queue/${orderId}`, mode);
}

export function approveReviewQueueItem(orderId: string, mode: StoreMode = "production") {
  return modeAdminRequest<{ paymentProof: PaymentProof; paymentSession: PaymentSession; order: Order }>(
    `/admin/review-queue/${orderId}/approve`,
    mode,
    {
      method: "POST",
    },
  );
}

export function rejectReviewQueueItem(orderId: string, mode: StoreMode = "production") {
  return modeAdminRequest<{ paymentProof: PaymentProof; paymentSession: PaymentSession; order: Order }>(
    `/admin/review-queue/${orderId}/reject`,
    mode,
    {
      method: "POST",
    },
  );
}

export function createInventoryAccount(payload: {
  productId: string;
  email?: string;
  password?: string;
  inviteLink?: string;
}, mode: StoreMode = "production") {
  clearStorefrontBootstrapCache();
  return modeAdminRequest<InventoryAccount>("/admin/inventory", mode, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function importInventoryAccounts(
  items: unknown,
  mode: StoreMode = "production",
) {
  return modeAdminRequest<{
    importedProductCount: number;
    importedAccountCount: number;
    skippedProducts: string[];
    invalidAccounts: string[];
    totalInventoryCount: number;
    createdProductCount: number;
    message: string;
  }>("/admin/inventory/import", mode, {
    method: "POST",
    body: JSON.stringify({ items }),
  });
}

export function updateInventoryAccountStatus(
  accountId: string,
  status: InventoryAccount["status"],
  mode: StoreMode = "production",
) {
  clearStorefrontBootstrapCache();
  return modeAdminRequest<InventoryAccount>(`/admin/inventory/${accountId}`, mode, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export function deleteInventoryAccount(accountId: string, mode: StoreMode = "production") {
  clearStorefrontBootstrapCache();
  return modeAdminRequest<{ ok: boolean }>(`/admin/inventory/${accountId}`, mode, {
    method: "DELETE",
  });
}

export function adjustAvailableInventory(
  payload: {
    productId: string;
    action: "clear" | "reduce";
    count?: number;
  },
  mode: StoreMode = "production",
) {
  clearStorefrontBootstrapCache();
  return modeAdminRequest<{
    ok: boolean;
    removedCount: number;
    remainingAvailable: number;
    stockSnapshot: StockSnapshot;
  }>("/admin/inventory/available-adjust", mode, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateHomeCmsConfig(payload: HomeCmsConfig, mode: StoreMode = "production") {
  clearStorefrontBootstrapCache();
  return modeAdminRequest<HomeCmsConfig>("/admin/home-cms", mode, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function fetchLeaderboard(
  params?: {
    period?: LeaderboardPeriod;
    year?: number;
    month?: number;
    limit?: number;
  },
  mode: StoreMode = "production",
) {
  const qs = new URLSearchParams();
  if (params?.period) qs.set("period", params.period);
  if (params?.year) qs.set("year", params.year.toString());
  if (params?.month) qs.set("month", params.month.toString());
  if (params?.limit) qs.set("limit", params.limit.toString());
  const qStr = qs.toString();

  return request<LeaderboardResponse>(
    `/leaderboard${qStr ? `?${qStr}` : ""}`,
    { method: "GET" },
    mode
  );
}

export function claimLeaderboardReward(
  { year, month, type }: { year?: number; month?: number; type?: "monthly" | "alltime" } = {},
  mode: StoreMode = "production"
) {
  return request<{ ok: boolean; message: string; voucher?: Voucher; rank?: number; deliveredApp?: { productId: string; email: string; password?: string; } }>(
    `/leaderboard/claim`,
    {
      method: "POST",
      body: JSON.stringify({ year, month, type }),
    },
    mode,
  );
}

export function fetchAdminLeaderboardSummary(mode: StoreMode = "production") {
  return modeAdminRequest<{ ok: boolean; summary: LeaderboardEntry[] }>(
    `/leaderboard/admin/summary`,
    mode,
    { method: "GET" }
  );
}

export function getExternalSuppliers(mode: StoreMode = "production") {
  return modeAdminRequest<{ suppliers: ExternalSupplierPublicConfig[] }>(
    "/admin/suppliers",
    mode,
    { method: "GET" },
  );
}

export function saveExternalSupplier(
  payload: {
    id?: string;
    name: string;
    provider: ExternalSupplierProvider;
    baseUrl: string;
    apiKey?: string;
    userId?: string | null;
    enabled?: boolean;
  },
  mode: StoreMode = "production",
) {
  return modeAdminRequest<{
    supplier: ExternalSupplierPublicConfig;
    suppliers: ExternalSupplierPublicConfig[];
  }>("/admin/suppliers", mode, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteExternalSupplier(supplierId: string, mode: StoreMode = "production") {
  return modeAdminRequest<{ ok: boolean; suppliers: ExternalSupplierPublicConfig[] }>(
    `/admin/suppliers/${encodeURIComponent(supplierId)}`,
    mode,
    { method: "DELETE" },
  );
}

export function testExternalSupplier(supplierId: string, mode: StoreMode = "production") {
  return modeAdminRequest<{
    ok: boolean;
    message: string;
    balance?: number | null;
    productCount?: number | null;
  }>(`/admin/suppliers/${encodeURIComponent(supplierId)}/test`, mode, {
    method: "POST",
  });
}

export function getExternalSupplierProducts(
  supplierId: string,
  query = "",
  mode: StoreMode = "production",
  options?: { refresh?: boolean },
) {
  const params = new URLSearchParams();
  if (query.trim()) params.set("q", query.trim());
  if (options?.refresh) params.set("refresh", "1");
  const qs = params.toString() ? `?${params.toString()}` : "";
  return modeAdminRequest<{ products: ExternalSupplierProduct[]; cached?: boolean }>(
    `/admin/suppliers/${encodeURIComponent(supplierId)}/products${qs}`,
    mode,
    { method: "GET" },
  );
}

export function importExternalSupplierProduct(
  supplierId: string,
  payload: {
    apiProductId: string;
    name: string;
    category: string;
    costPrice: number;
    price: number;
    stock: number;
  },
  mode: StoreMode = "production",
) {
  clearStorefrontBootstrapCache();
  return modeAdminRequest<{ ok: boolean; updated: boolean; product: Product }>(
    `/admin/suppliers/${encodeURIComponent(supplierId)}/import-product`,
    mode,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}
