import { randomUUID } from "node:crypto";

export function createId(prefix: string) {
  return `${prefix}-${randomUUID()}`;
}

export function nowIso() {
  return new Date().toISOString();
}

export function normalizePan(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  const normalized = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return normalized.length >= 6 ? normalized : null;
}

export function normalizeMerchantPan(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  const digitsOnly = value.replace(/\D/g, "");
  return /^\d{8,19}$/.test(digitsOnly) ? digitsOnly : null;
}

export function normalizeComparableText(value: string | null | undefined) {
  if (!value) {
    return "";
  }

  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function extractMerchantPanFromText(text: string) {
  const numericCandidates = text
    .match(/\d{8,19}/g)
    ?.map((item) => normalizeMerchantPan(item))
    .filter((item): item is string => Boolean(item));

  if (numericCandidates?.length) {
    return numericCandidates.sort((left, right) => right.length - left.length)[0];
  }

  const candidates = text
    .toUpperCase()
    .match(/[A-Z0-9-]{6,24}/g)
    ?.map((item) => normalizePan(item))
    .filter((item): item is string => Boolean(item));

  return candidates?.[0] ?? null;
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const CONTROL_CHARACTERS_REGEX = /[\u0000-\u001F\u007F]/g;

export function sanitizePlainText(
  value: unknown,
  options?: {
    fallback?: string;
    maxLength?: number;
    preserveNewlines?: boolean;
  },
) {
  const fallback = options?.fallback ?? "";
  const maxLength = options?.maxLength ?? 500;
  const preserveNewlines = options?.preserveNewlines ?? false;

  const normalizedValue = String(value ?? "")
    .replace(CONTROL_CHARACTERS_REGEX, preserveNewlines ? "\n" : " ")
    .replace(/[<>]/g, preserveNewlines ? "" : " ")
    .trim();

  const collapsedValue = preserveNewlines
    ? normalizedValue
        .split("\n")
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .join("\n")
    : normalizedValue.replace(/\s+/g, " ");

  const truncatedValue = collapsedValue.slice(0, maxLength).trim();
  return truncatedValue || fallback;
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
  value: unknown,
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

export function sanitizeImageUrl(value: unknown) {
  const candidate = String(value ?? "").trim();
  if (!candidate) {
    return null;
  }

  if (isSafeRelativePath(candidate) || isSafeHttpUrl(candidate)) {
    return candidate;
  }

  return null;
}
