import type {
  DeliveredAccount,
  DeliveredCredential,
  ExternalSupplierConfig,
  ExternalSupplierProduct,
  ExternalSupplierProvider,
  ExternalSupplierPublicConfig,
} from "../types";
import { nowIso } from "../lib/utils";

const DEFAULT_TIMEOUT_MS = 10_000;
const ORDER_TIMEOUT_MS = 30_000;
const SUPPLIER_CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;
const supplierCatalogCache = new Map<
  string,
  { fetchedAt: number; products: ExternalSupplierProduct[] }
>();

export function clearExternalSupplierCatalogCache(supplierId?: string) {
  if (!supplierId) {
    supplierCatalogCache.clear();
    return;
  }
  for (const key of supplierCatalogCache.keys()) {
    if (key.startsWith(`${supplierId}:`)) {
      supplierCatalogCache.delete(key);
    }
  }
}

export const DEFAULT_SUPPLIER_BASE_URLS: Record<ExternalSupplierProvider, string> = {
  rofers: "https://rofers.rinzgroup.web.id/v1/reseller",
  preflix: "https://h2h.preflix.my.id/app/",
  vipsupply: "https://vipsupply.my.id",
};

export type ExternalSupplierTestResult = {
  ok: boolean;
  message: string;
  balance?: number | null;
  productCount?: number | null;
};

export type ExternalSupplierOrderResult =
  | {
      ok: true;
      orderId: string;
      credentials: DeliveredCredential[];
      accounts: DeliveredAccount[];
    }
  | {
      ok: false;
      message: string;
    };

function trimTrailingSlash(url: string) {
  return url.trim().replace(/\/+$/, "");
}

export function maskSupplierApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function toPublicExternalSupplier(
  supplier: ExternalSupplierConfig,
): ExternalSupplierPublicConfig {
  return {
    id: supplier.id,
    name: supplier.name,
    provider: supplier.provider,
    baseUrl: supplier.baseUrl,
    userId: supplier.userId ?? null,
    enabled: supplier.enabled,
    hasApiKey: Boolean(supplier.apiKey?.trim()),
    apiKeyPreview: maskSupplierApiKey(supplier.apiKey ?? ""),
    updatedAt: supplier.updatedAt,
  };
}

function parseJsonSafe(rawText: string): unknown {
  try {
    return JSON.parse(rawText);
  } catch {
    return null;
  }
}

export function parseCredentialLine(
  productId: string,
  fallbackTitle: string,
  rawText: string,
  description: string,
): DeliveredCredential {
  const clean = rawText.trim();
  let email = fallbackTitle;
  let password = clean;
  const match = clean.match(/^([^:|,\s]+)[:|]([^\s]+)/);
  if (match) {
    email = match[1];
    password = match[2];
  }
  return {
    productId,
    email,
    password,
    description,
    soldAt: nowIso(),
  };
}

export function parsePreflixOrderData(rawData: unknown): {
  idStok: string;
  serialNumber: string;
} | null {
  const parsed = typeof rawData === "string" ? parseJsonSafe(rawData) : rawData;
  if (!parsed || typeof parsed !== "object") {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const serialNumber = String(record.serial_number ?? record.sn ?? "").trim();
  const idStok = String(record.id_stok ?? record.id ?? "").trim();
  if (!serialNumber) {
    return null;
  }
  return { idStok, serialNumber };
}

export function parsePreflixProductList(payload: unknown): ExternalSupplierProduct[] {
  const results: ExternalSupplierProduct[] = [];
  const root = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  const groups = Array.isArray(root?.data)
    ? root.data
    : Array.isArray(payload)
      ? payload
      : [];

  for (const group of groups) {
    if (!group || typeof group !== "object") continue;
    const g = group as Record<string, unknown>;
    const groupCategory = String(g.nama_kategori ?? g.kategori ?? "Umum").trim() || "Umum";
    const items = Array.isArray(g.produk) ? g.produk : [g];

    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const p = item as Record<string, unknown>;
      const id = String(p.id_produk ?? p.id ?? "").trim();
      const name = String(p.nama_produk ?? p.name ?? "").trim();
      if (!id || !name) continue;
      const price = Math.max(0, Math.round(Number(p.harga ?? p.price ?? 0) || 0));
      const stock = Math.max(0, Math.floor(Number(p.stok ?? p.stock ?? 0) || 0));
      const category = String(p.nama_kategori ?? groupCategory).trim() || "Umum";
      results.push({ id, name, category, price, stock });
    }
  }
  return results;
}

export function parseRofersProductList(payload: unknown): ExternalSupplierProduct[] {
  const root = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  const dataObj = root?.data && typeof root.data === "object" && !Array.isArray(root.data)
    ? (root.data as Record<string, unknown>)
    : null;
  const rawItems = Array.isArray(root?.products)
    ? root.products
    : Array.isArray(dataObj?.products)
      ? dataObj.products
      : Array.isArray(dataObj?.items)
        ? dataObj.items
        : Array.isArray(root?.data)
          ? root.data
          : Array.isArray(root?.items)
            ? root.items
            : Array.isArray(payload)
              ? payload
              : [];

  const results: ExternalSupplierProduct[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const id = String(item.id ?? item.slug ?? item.productId ?? "").trim();
    const name = String(item.name ?? item.title ?? "").trim();
    if (!id || !name) continue;
    const category = String(item.category ?? item.categorySlug ?? "Digital").trim() || "Digital";
    const price = Math.max(
      0,
      Math.round(Number(item.resellerPrice ?? item.price ?? item.unitPrice ?? 0) || 0),
    );
    const stock = Math.max(
      0,
      Math.floor(Number(item.availableStock ?? item.stockCount ?? item.stock ?? 0) || 0),
    );
    results.push({ id, name, category, price, stock });
  }
  return results;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function postPreflix(
  supplier: ExternalSupplierConfig,
  params: Record<string, string>,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<{ ok: boolean; status: number; rawText: string; json: unknown }> {
  const endpoint = supplier.baseUrl.trim() || DEFAULT_SUPPLIER_BASE_URLS.preflix;
  const body = new URLSearchParams({
    id_user: String(supplier.userId ?? "").trim(),
    key_user: supplier.apiKey.trim(),
    ...params,
  });
  const response = await fetchWithTimeout(
    endpoint,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
    },
    timeoutMs,
  );
  const rawText = await response.text();
  return {
    ok: response.ok,
    status: response.status,
    rawText,
    json: parseJsonSafe(rawText),
  };
}

export async function testExternalSupplierConnection(
  supplier: ExternalSupplierConfig,
): Promise<ExternalSupplierTestResult> {
  try {
    if (supplier.provider === "rofers") {
      const base = trimTrailingSlash(supplier.baseUrl || DEFAULT_SUPPLIER_BASE_URLS.rofers);
      const response = await fetchWithTimeout(`${base}/profile`, {
        method: "GET",
        headers: {
          "x-api-key": supplier.apiKey.trim(),
          Authorization: `Bearer ${supplier.apiKey.trim()}`,
          Accept: "application/json",
        },
      });
      const rawText = await response.text();
      const json = parseJsonSafe(rawText) as Record<string, unknown> | null;
      if (!response.ok) {
        return {
          ok: false,
          message: String(json?.message ?? json?.error ?? `Rofers API merespons HTTP ${response.status}`),
        };
      }
      const data = (json?.data ?? json?.profile ?? json) as Record<string, unknown> | null;
      const balanceVal = Number(data?.depositBalance ?? data?.balance ?? data?.walletBalance ?? NaN);
      return {
        ok: true,
        message: "Koneksi Rofers Reseller API berhasil.",
        balance: Number.isFinite(balanceVal) ? balanceVal : null,
      };
    }

    if (supplier.provider === "preflix") {
      if (!supplier.userId?.trim()) {
        return { ok: false, message: "ID User (id_user) wajib diisi untuk API Preflix." };
      }
      const res = await postPreflix(supplier, { koneksi: "get_ready_product" });
      const json = res.json as Record<string, unknown> | null;
      if (!res.ok || json?.status === "error" || json?.status === "failed") {
        return {
          ok: false,
          message: String(json?.message ?? `Preflix API merespons HTTP ${res.status}`),
        };
      }
      const products = parsePreflixProductList(res.json);
      return {
        ok: true,
        message: `Koneksi Preflix H2H berhasil (${products.length} produk siap jual).`,
        productCount: products.length,
      };
    }

    // vipsupply
    const base = trimTrailingSlash(supplier.baseUrl || DEFAULT_SUPPLIER_BASE_URLS.vipsupply);
    const response = await fetchWithTimeout(`${base}/api/v1/merchant/me`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${supplier.apiKey.trim()}`,
        Accept: "application/json",
      },
    });
    const rawText = await response.text();
    const json = parseJsonSafe(rawText) as Record<string, unknown> | null;
    if (!response.ok || json?.success === false) {
      return {
        ok: false,
        message: String(json?.message ?? `VIP Supply merespons HTTP ${response.status}`),
      };
    }
    const data = (json?.data ?? json) as Record<string, unknown> | null;
    const balanceVal = Number(data?.balance ?? data?.wallet_balance ?? NaN);
    return {
      ok: true,
      message: "Koneksi VIP Supply API berhasil.",
      balance: Number.isFinite(balanceVal) ? balanceVal : null,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Gagal menghubungi server supplier.",
    };
  }
}

export async function fetchExternalSupplierProducts(
  supplier: ExternalSupplierConfig,
  query = "",
  options?: { forceRefresh?: boolean },
): Promise<
  | { ok: true; products: ExternalSupplierProduct[]; cached: boolean }
  | { ok: false; message: string }
> {
  const filterLocal = (items: ExternalSupplierProduct[]) => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q),
    );
  };

  const cacheKey = `${supplier.id}:${supplier.updatedAt}`;
  if (!options?.forceRefresh) {
    const cachedEntry = supplierCatalogCache.get(cacheKey);
    if (cachedEntry && Date.now() - cachedEntry.fetchedAt < SUPPLIER_CATALOG_CACHE_TTL_MS) {
      return { ok: true, products: filterLocal(cachedEntry.products), cached: true };
    }
  }

  try {
    if (supplier.provider === "rofers") {
      const base = trimTrailingSlash(supplier.baseUrl || DEFAULT_SUPPLIER_BASE_URLS.rofers);
      const response = await fetchWithTimeout(`${base}/products?page=1&limit=50`, {
        method: "GET",
        headers: {
          "x-api-key": supplier.apiKey.trim(),
          Authorization: `Bearer ${supplier.apiKey.trim()}`,
          Accept: "application/json",
        },
      });
      const rawText = await response.text();
      const json = parseJsonSafe(rawText) as Record<string, unknown> | null;
      if (!response.ok) {
        return {
          ok: false,
          message: String(json?.message ?? json?.error ?? `Gagal mengambil katalog Rofers (HTTP ${response.status}).`),
        };
      }
      const allProducts = parseRofersProductList(json);
      supplierCatalogCache.set(cacheKey, { fetchedAt: Date.now(), products: allProducts });
      return { ok: true, products: filterLocal(allProducts), cached: false };
    }

    if (supplier.provider === "preflix") {
      if (!supplier.userId?.trim()) {
        return { ok: false, message: "ID User (id_user) wajib diisi untuk API Preflix." };
      }
      const res = await postPreflix(supplier, { koneksi: "get_all_product" });
      const json = res.json as Record<string, unknown> | null;
      if (!res.ok || json?.status === "error" || json?.status === "failed") {
        return {
          ok: false,
          message: String(json?.message ?? `Gagal mengambil katalog Preflix (HTTP ${res.status}).`),
        };
      }
      const allProducts = parsePreflixProductList(res.json);
      supplierCatalogCache.set(cacheKey, { fetchedAt: Date.now(), products: allProducts });
      return { ok: true, products: filterLocal(allProducts), cached: false };
    }

    return {
      ok: false,
      message: "VIP Supply belum mendukung tarik katalog otomatis. Masukkan ID produk manual pada produk.",
    };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return {
        ok: false,
        message: `Timeout (${DEFAULT_TIMEOUT_MS / 1000}s) saat mengambil produk dari ${supplier.name}.`,
      };
    }
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Gagal mengambil daftar produk supplier.",
    };
  }
}

export async function createExternalSupplierOrder(
  supplier: ExternalSupplierConfig,
  payload: {
    localProductId: string;
    localProductName: string;
    outputDescription?: string | null;
    apiProductId: string;
    quantity: number;
    orderId: string;
    customerEmail?: string | null;
    customerWhatsapp?: string | null;
  },
): Promise<ExternalSupplierOrderResult> {
  const quantity = Math.max(1, Math.min(20, Math.floor(payload.quantity || 1)));

  try {
    if (supplier.provider === "rofers") {
      const base = trimTrailingSlash(supplier.baseUrl || DEFAULT_SUPPLIER_BASE_URLS.rofers);
      const response = await fetchWithTimeout(
        `${base}/orders`,
        {
          method: "POST",
          headers: {
            "x-api-key": supplier.apiKey.trim(),
            Authorization: `Bearer ${supplier.apiKey.trim()}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            productId: payload.apiProductId,
            quantity,
            idempotencyKey: `nexora-${payload.orderId}-${payload.localProductId}`,
            customerNote: `Nexora Order ${payload.orderId}`,
          }),
        },
        ORDER_TIMEOUT_MS,
      );
      const rawText = await response.text();
      const json = parseJsonSafe(rawText) as Record<string, unknown> | null;
      if (!response.ok) {
        return {
          ok: false,
          message: String(json?.message ?? json?.error ?? `Rofers API order gagal (HTTP ${response.status}).`),
        };
      }

      const data = (json?.data ?? json?.order ?? json) as Record<string, unknown>;
      const remoteOrderId = String(data?.orderId ?? data?.id ?? `ROFERS-${payload.orderId}`);
      const rawCreds = Array.isArray(data?.deliveredCredentials)
        ? data.deliveredCredentials
        : Array.isArray(json?.deliveredCredentials)
          ? json.deliveredCredentials
          : [];

      const credentials: DeliveredCredential[] = [];
      const accounts: DeliveredAccount[] = [];

      for (const entry of rawCreds) {
        if (!entry || typeof entry !== "object") continue;
        const c = entry as Record<string, unknown>;
        const email = String(c.email ?? payload.localProductName);
        const password = String(c.password ?? c.account ?? "");
        const inviteLink = c.inviteLink ? String(c.inviteLink) : null;
        const username = c.username ? String(c.username) : null;
        const description =
          payload.outputDescription ||
          (c.description ? String(c.description) : `Rofers Order ID: ${remoteOrderId}`);

        credentials.push({
          productId: payload.localProductId,
          email,
          password,
          inviteLink,
          username,
          description,
          soldAt: nowIso(),
        });
        accounts.push({
          productId: payload.localProductId,
          account: inviteLink ? inviteLink : password ? `${email}:${password}` : email,
        });
      }

      if (credentials.length === 0) {
        const fallbackRaw = Array.isArray(data?.deliveredAccounts)
          ? data.deliveredAccounts
          : [];
        for (const acc of fallbackRaw) {
          const text =
            typeof acc === "string"
              ? acc
              : acc && typeof acc === "object"
                ? String((acc as Record<string, unknown>).account ?? "")
                : "";
          if (!text.trim()) continue;
          credentials.push(
            parseCredentialLine(
              payload.localProductId,
              payload.localProductName,
              text,
              payload.outputDescription || `Rofers Order ID: ${remoteOrderId}`,
            ),
          );
          accounts.push({ productId: payload.localProductId, account: text.trim() });
        }
      }

      if (credentials.length === 0) {
        return {
          ok: false,
          message: `Order Rofers (${remoteOrderId}) berhasil tetapi tidak mengembalikan kredensial akun.`,
        };
      }

      return { ok: true, orderId: remoteOrderId, credentials, accounts };
    }

    if (supplier.provider === "preflix") {
      if (!supplier.userId?.trim()) {
        return { ok: false, message: "ID User (id_user) belum diisi pada konfigurasi Preflix." };
      }

      const credentials: DeliveredCredential[] = [];
      const accounts: DeliveredAccount[] = [];
      const stockIds: string[] = [];

      for (let i = 0; i < quantity; i += 1) {
        const res = await postPreflix(
          supplier,
          {
            koneksi: "order",
            id_produk: payload.apiProductId,
            email: payload.customerEmail || "",
            catatan: `Nexora ${payload.orderId} (${i + 1}/${quantity})`,
          },
          ORDER_TIMEOUT_MS,
        );
        const json = res.json as Record<string, unknown> | null;
        if (!res.ok || (json?.status !== "success" && json?.status !== "sukses")) {
          return {
            ok: false,
            message: String(
              json?.message ?? `Preflix order gagal pada unit ${i + 1} (HTTP ${res.status}).`,
            ),
          };
        }

        const parsed = parsePreflixOrderData(json?.data);
        if (!parsed) {
          return {
            ok: false,
            message: `Preflix merespons sukses namun serial_number kosong pada unit ${i + 1}.`,
          };
        }

        if (parsed.idStok) stockIds.push(parsed.idStok);
        credentials.push(
          parseCredentialLine(
            payload.localProductId,
            payload.localProductName,
            parsed.serialNumber,
            payload.outputDescription ||
              `Preflix ID Stok: ${parsed.idStok || "-"}`,
          ),
        );
        accounts.push({
          productId: payload.localProductId,
          account: parsed.serialNumber,
        });
      }

      return {
        ok: true,
        orderId: `PREFLIX-${stockIds.join(",") || payload.orderId}`,
        credentials,
        accounts,
      };
    }

    // vipsupply
    const base = trimTrailingSlash(supplier.baseUrl || DEFAULT_SUPPLIER_BASE_URLS.vipsupply);
    const response = await fetchWithTimeout(
      `${base}/api/v1/orders/create`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${supplier.apiKey.trim()}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          product_id: payload.apiProductId,
          target_number: payload.customerWhatsapp || payload.customerEmail || "081200000000",
          quantity,
        }),
      },
      ORDER_TIMEOUT_MS,
    );
    const rawText = await response.text();
    const json = parseJsonSafe(rawText) as Record<string, unknown> | null;
    if (!response.ok || (json?.success !== true && json?.status !== "SUCCESS")) {
      return {
        ok: false,
        message: String(json?.message ?? `VIP Supply order gagal (HTTP ${response.status}).`),
      };
    }
    const orderData = (json?.data ?? json) as Record<string, unknown>;
    const remoteOrderId = String(orderData?.order_id ?? orderData?.id ?? "VIPS-ORDER");
    const credText = String(orderData?.credentials ?? orderData?.account ?? json?.message ?? "").trim();
    if (!credText) {
      return { ok: false, message: "VIP Supply tidak mengembalikan kredensial." };
    }
    return {
      ok: true,
      orderId: remoteOrderId,
      credentials: [
        parseCredentialLine(
          payload.localProductId,
          payload.localProductName,
          credText,
          payload.outputDescription || `VIP Supply Order ID: ${remoteOrderId}`,
        ),
      ],
      accounts: [{ productId: payload.localProductId, account: credText }],
    };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { ok: false, message: `Timeout menghubungi API supplier (${supplier.name}).` };
    }
    return {
      ok: false,
      message: error instanceof Error ? error.message : `Gagal memproses order via ${supplier.name}.`,
    };
  }
}

