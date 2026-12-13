export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

export function isSafeRelativePath(value: string) {
  return value.startsWith("/") && !value.startsWith("//");
}

export function isSafeHttpUrl(value: string) {
  try {
    const parsedUrl = new URL(value);
    return parsedUrl.protocol === "https:" || parsedUrl.protocol === "http:";
  } catch {
    return false;
  }
}

export function sanitizeSafeHref(
  value: string | null | undefined,
  fallback: string,
  options?: {
    allowExternal?: boolean;
  },
) {
  const candidate = String(value ?? "").trim();
  if (!candidate) {
    return fallback;
  }

  if (isSafeRelativePath(candidate)) {
    return candidate;
  }

  if (options?.allowExternal !== false && isSafeHttpUrl(candidate)) {
    return candidate;
  }

  return fallback;
}

export function sanitizeImageUrl(value: string | null | undefined) {
  const candidate = String(value ?? "").trim();
  if (!candidate) {
    return null;
  }

  if (isSafeRelativePath(candidate) || isSafeHttpUrl(candidate)) {
    return candidate;
  }

  return null;
}

export function formatCurrency(value: number) {
  const safeValue = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safeValue);
}

export function formatDateTime(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(parsed);
}

function formatDateTimeForZone(value: string, timeZone: string, label: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return `${label}: -`;
  }

  const formatted = new Intl.DateTimeFormat("id-ID", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone,
  }).format(parsed);

  return `${label}: ${formatted}`;
}

export function isKitapayFeeChargedToCustomer() {
  const raw = String(process.env.NEXT_PUBLIC_KITAPAY_CHARGE_FEE_TO_CUSTOMER ?? "true")
    .trim()
    .toLowerCase();
  return !["false", "0", "no", "n", "off", "disabled"].includes(raw);
}

export function estimateKitapayServiceFee(baseAmount: number) {
  if (!isKitapayFeeChargedToCustomer()) {
    return 0;
  }

  const normalizedBase = Math.round(Math.max(0, Number.isFinite(baseAmount) ? baseAmount : 0) * 100) / 100;
  if (normalizedBase <= 0) {
    return 0;
  }

  // Tier 1 (Rp 1 - Rp 100.000): Flat Rp 1.500
  if (normalizedBase <= 100_000) {
    return 1500;
  }

  // Tier 2 (> Rp 100.000): 1.5% gross-up
  return Math.ceil(normalizedBase / 0.985) - normalizedBase;
}

export function formatDateTimeInIndonesianZones(value: string) {
  return [
    formatDateTimeForZone(value, "Asia/Jakarta", "WIB"),
    formatDateTimeForZone(value, "Asia/Makassar", "WITA"),
    formatDateTimeForZone(value, "Asia/Jayapura", "WIT"),
  ];
}

export function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

const CHECKOUT_SELECTION_KEY = "nexora-checkout-selection";
const DIRECT_CHECKOUT_DRAFT_KEY = "nexora-direct-checkout-draft";
const GUEST_CART_KEY = "nexora-guest-cart-key";

export type DirectCheckoutDraftItem = {
  productId: string;
  quantity: number;
  product?: {
    id: string;
    name: string;
    price: number;
  };
};

export function normalizeQuantity(value: number) {
  return Number.isFinite(value) && value >= 1 ? Math.floor(value) : 1;
}

function withScope(key: string, scope = "production") {
  return `${key}-${scope}`;
}

export function getGuestCartKey(scope = "production") {
  if (typeof window === "undefined") {
    return `guest-${scope}`;
  }

  const storageKey = withScope(GUEST_CART_KEY, scope);
  const existingKey = window.localStorage.getItem(storageKey);
  if (existingKey) {
    return existingKey;
  }

  const nextKey = `guest-${scope}-${Math.random().toString(36).slice(2, 12)}`;
  window.localStorage.setItem(storageKey, nextKey);
  return nextKey;
}

export function saveCheckoutSelection(itemIds: string[], scope = "production") {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(withScope(CHECKOUT_SELECTION_KEY, scope), JSON.stringify(itemIds));
}

export function getCheckoutSelection(scope = "production") {
  if (typeof window === "undefined") {
    return [] as string[];
  }

  const rawValue = window.localStorage.getItem(withScope(CHECKOUT_SELECTION_KEY, scope));
  if (!rawValue) {
    return [] as string[];
  }

  try {
    const parsed = JSON.parse(rawValue);
    return Array.isArray(parsed) ? parsed.map((value) => String(value)) : [];
  } catch {
    return [] as string[];
  }
}

export function clearCheckoutSelection(scope = "production") {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.removeItem(withScope(CHECKOUT_SELECTION_KEY, scope));
}

export function saveDirectCheckoutDraft(item: DirectCheckoutDraftItem, scope = "production") {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(withScope(DIRECT_CHECKOUT_DRAFT_KEY, scope), JSON.stringify(item));
}

export function getDirectCheckoutDraft(scope = "production") {
  if (typeof window === "undefined") {
    return null as DirectCheckoutDraftItem | null;
  }

  const rawValue = window.localStorage.getItem(withScope(DIRECT_CHECKOUT_DRAFT_KEY, scope));
  if (!rawValue) {
    return null as DirectCheckoutDraftItem | null;
  }

  try {
    const parsed = JSON.parse(rawValue) as DirectCheckoutDraftItem;
    return parsed;
  } catch {
    return null as DirectCheckoutDraftItem | null;
  }
}

export function clearDirectCheckoutDraft(scope = "production") {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.removeItem(withScope(DIRECT_CHECKOUT_DRAFT_KEY, scope));
}
