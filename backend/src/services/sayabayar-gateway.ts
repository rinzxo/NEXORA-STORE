import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  PaymentGateway,
  PaymentGatewayCreatePayload,
  PaymentGatewayCreateResult,
  PaymentGatewayStatusResult,
} from "./store";

const SAYABAYAR_TIMEOUT_MS = Number(process.env.SAYABAYAR_TIMEOUT_MS ?? 8_000);

type JsonRecord = Record<string, unknown>;

function readEnv(name: string, fallback = "") {
  return String(process.env[name] ?? fallback).trim();
}

function isTruthyEnv(value: string) {
  return ["true", "1", "yes", "y", "on", "enabled"].includes(value.trim().toLowerCase());
}

function isFalseyEnv(value: string) {
  return ["false", "0", "no", "n", "off", "disabled"].includes(value.trim().toLowerCase());
}

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, "");
}

function trimLeadingSlash(value: string) {
  return value.replace(/^\/+/, "");
}

function joinUrl(baseUrl: string, path: string) {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  return `${trimTrailingSlash(baseUrl)}/${trimLeadingSlash(path)}`;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value != null && !Array.isArray(value);
}

function firstString(source: unknown, keys: string[]): string | null {
  if (!isRecord(source)) {
    return null;
  }

  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }

  for (const value of Object.values(source)) {
    if (isRecord(value)) {
      const nested = firstString(value, keys);
      if (nested) {
        return nested;
      }
    }
  }

  return null;
}

function firstNumber(source: unknown, keys: string[]): number | null {
  if (!isRecord(source)) {
    return null;
  }

  for (const key of keys) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value.replace(/[^\d.-]/g, ""));
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }

  for (const value of Object.values(source)) {
    if (isRecord(value)) {
      const nested = firstNumber(value, keys);
      if (nested != null) {
        return nested;
      }
    }
  }

  return null;
}

function extractOrderIdFromText(value: string | null) {
  return value?.match(/\border-[0-9a-f-]{36}\b/i)?.[0] ?? null;
}

function unwrapData(source: unknown) {
  return isRecord(source) && isRecord(source.data) ? source.data : source;
}

function normalizeStatus(value: string | null) {
  return (value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function summarizeGatewayErrorBody(body: unknown) {
  if (typeof body === "string") {
    return body.replace(/\s+/g, " ").trim().slice(0, 500);
  }
  if (!isRecord(body)) {
    return "";
  }

  const directMessage = firstString(body, ["message", "error", "error_message"]);
  if (directMessage) {
    return directMessage;
  }

  try {
    return JSON.stringify(body).slice(0, 500);
  } catch {
    return "";
  }
}

function isPaidStatus(status: string | null) {
  return [
    "paid",
    "success",
    "settlement",
    "settled",
    "completed",
    "complete",
    "berhasil",
    "sukses",
  ].includes(normalizeStatus(status));
}

function isExpiredStatus(status: string | null) {
  return ["expired", "expire", "failed", "cancelled", "canceled", "void"].includes(normalizeStatus(status));
}

function getSayabayarExpiredMinutes() {
  const expiredMinutes = Number(readEnv("SAYABAYAR_EXPIRED_MINUTES", "60"));
  return Number.isFinite(expiredMinutes)
    ? Math.min(10080, Math.max(60, Math.floor(expiredMinutes)))
    : 60;
}

function buildDefaultExpiresAt() {
  return new Date(Date.now() + getSayabayarExpiredMinutes() * 60 * 1000).toISOString();
}

function parseExpiresAt(rawValue: string | null) {
  if (!rawValue) {
    return buildDefaultExpiresAt();
  }

  const parsed = new Date(rawValue);
  return Number.isNaN(parsed.getTime()) ? buildDefaultExpiresAt() : parsed.toISOString();
}

function buildCallbackUrl(mode: string) {
  const publicBaseUrl = readEnv("PUBLIC_API_BASE_URL") || readEnv("API_PUBLIC_URL") || readEnv("BACKEND_PUBLIC_URL");
  const configuredCallbackUrl = readEnv("SAYABAYAR_CALLBACK_URL");
  if (configuredCallbackUrl) {
    return configuredCallbackUrl;
  }

  if (!publicBaseUrl) {
    return "";
  }

  const modePrefix = mode === "sandbox" ? "/sandbox" : "";
  return `${trimTrailingSlash(publicBaseUrl)}${modePrefix}/webhooks/sayabayar`;
}

function buildReturnUrl(orderId: string) {
  const configuredReturnUrl = readEnv("SAYABAYAR_RETURN_URL");
  if (configuredReturnUrl) {
    return configuredReturnUrl.replace("{orderId}", encodeURIComponent(orderId));
  }

  const storefrontUrl = readEnv("FRONTEND_PUBLIC_URL") || readEnv("NEXT_PUBLIC_SITE_URL");
  return storefrontUrl ? `${trimTrailingSlash(storefrontUrl)}/tracking?orderId=${encodeURIComponent(orderId)}` : "";
}

function buildHeaders() {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const apiKey = readEnv("SAYABAYAR_API_KEY");
  const apiKeyHeader = readEnv("SAYABAYAR_API_KEY_HEADER", "X-API-Key");
  const apiKeyPrefix = readEnv("SAYABAYAR_API_KEY_PREFIX", "");

  if (apiKey) {
    headers[apiKeyHeader] = apiKeyPrefix ? `${apiKeyPrefix} ${apiKey}` : apiKey;
  }

  return headers;
}

function buildCreateBody(payload: PaymentGatewayCreatePayload) {
  const returnUrl = buildReturnUrl(payload.orderId);
  const body: JsonRecord = {
    customer_name: payload.customerName || payload.customerEmail,
    customer_email: payload.customerEmail,
    amount: Math.round(payload.amount),
    description: payload.description,
    redirect_url: returnUrl || undefined,
    channel_preference: readEnv("SAYABAYAR_CHANNEL_PREFERENCE", "platform"),
    expired_minutes: getSayabayarExpiredMinutes(),
  };

  return body;
}

async function fetchJson(url: string, init: RequestInit) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SAYABAYAR_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    const contentType = response.headers.get("content-type") ?? "";
    const rawBody = await response.text();
    const body = contentType.includes("application/json") && rawBody ? JSON.parse(rawBody) : rawBody;

    if (!response.ok) {
      const summary = summarizeGatewayErrorBody(body);
      throw new Error(
        summary
          ? `Sayabayar responded ${response.status}: ${summary}`
          : `Sayabayar responded ${response.status}`,
      );
    }

    return body;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Sayabayar terlalu lama merespons. Coba ulangi pembayaran beberapa saat lagi.");
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

function normalizePaymentResult(rawResponse: unknown): Omit<PaymentGatewayCreateResult, "provider" | "qrImageDataUrl"> {
  const invoice = unwrapData(rawResponse);
  const gatewayReference =
    firstString(invoice, [
      "id",
      "invoice_number",
      "transaction_id",
      "payment_id",
      "invoice_id",
    ]) ?? "";
  const qrPayload =
    firstString(invoice, [
      "qr_string",
      "qr_payload",
      "qris",
      "qris_string",
      "qris_payload",
      "qr_content",
      "qr_code",
    ]) ?? "";
  const paymentUrl =
    firstString(invoice, [
      "payment_url",
      "checkout_url",
      "invoice_url",
      "redirect_url",
      "pay_url",
      "url",
    ]) ?? null;
  const configuredStatusUrl =
    firstString(invoice, [
      "status_url",
      "check_status_url",
      "payment_status_url",
    ]) ?? null;
  const expiresAt = parseExpiresAt(
    firstString(invoice, [
      "expires_at",
      "expired_at",
      "expiration_time",
      "expiry_time",
      "valid_until",
    ]),
  );
  const amount = Math.round(
    firstNumber(invoice, ["amount_unique", "payable_amount", "total_amount", "amount"]) ?? 0,
  );
  const uniqueCode = Math.round(firstNumber(invoice, ["unique_code"]) ?? 0);
  const statusUrl = configuredStatusUrl ?? joinUrl(readEnv("SAYABAYAR_BASE_URL", "https://api.sayabayar.com/v1"), `/invoices/${gatewayReference}`);

  if (!gatewayReference) {
    throw new Error("Sayabayar response tidak berisi invoice id.");
  }
  if (!paymentUrl) {
    throw new Error("Sayabayar response tidak berisi payment_url.");
  }

  return {
    gatewayReference,
    amount,
    uniqueCode,
    qrPayload,
    paymentUrl,
    statusUrl,
    expiresAt,
    rawResponse,
  };
}

function normalizeStatusResult(rawResponse: unknown): PaymentGatewayStatusResult {
  const invoice = unwrapData(rawResponse);
  const status = firstString(invoice, ["status", "payment_status", "transaction_status", "state"]);
  const description = firstString(invoice, ["description", "notes", "note", "reference"]);
  return {
    provider: "sayabayar",
    gatewayReference: firstString(invoice, [
      "id",
      "invoice_number",
      "transaction_id",
      "payment_id",
      "invoice_id",
    ]),
    orderId: firstString(invoice, ["external_id", "order_id", "reference_id"]) ?? extractOrderIdFromText(description),
    paid: isPaidStatus(status),
    expired: isExpiredStatus(status),
    status,
    rawResponse,
  };
}

function verifyWebhookSecret(payload: unknown, headers: Record<string, string | string[] | undefined>) {
  const secret = readEnv("SAYABAYAR_WEBHOOK_SECRET");
  if (!secret) {
    return;
  }

  const requireSignature = isTruthyEnv(readEnv("SAYABAYAR_WEBHOOK_SIGNATURE_REQUIRED"));
  const configuredHeader = readEnv("SAYABAYAR_WEBHOOK_SECRET_HEADER", "x-sayabayar-signature").toLowerCase();
  const headerValue =
    headers[configuredHeader] ??
    headers[configuredHeader.toLowerCase()] ??
    headers["x-signature"] ??
    headers["x-webhook-signature"] ??
    headers["x-sayabayar-webhook-secret"];
  const signature = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!signature) {
    if (requireSignature) {
      throw new Error("Missing Sayabayar webhook signature.");
    }
    console.warn("[sayabayar] Webhook signature header missing; continuing with API status verification.");
    return;
  }

  const rawPayload = JSON.stringify(payload);
  const expected = createHmac("sha256", secret).update(rawPayload).digest("hex");
  const normalizedSignature = signature.replace(/^sha256=/i, "").trim();
  if (normalizedSignature === secret) {
    return;
  }
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(normalizedSignature);
  if (expectedBuffer.length !== actualBuffer.length || !timingSafeEqual(expectedBuffer, actualBuffer)) {
    if (!requireSignature) {
      console.warn("[sayabayar] Webhook signature did not match; continuing with API status verification.");
      return;
    }
    throw new Error("Invalid Sayabayar webhook signature.");
  }
}

export function createSayabayarGateway(): PaymentGateway {
  const baseUrl = readEnv("SAYABAYAR_BASE_URL", "https://api.sayabayar.com/v1");
  const createPath = readEnv("SAYABAYAR_CREATE_PAYMENT_PATH", "/invoices");
  const statusPathTemplate = readEnv("SAYABAYAR_STATUS_PATH", "/invoices/{reference}");

  return {
    provider: "sayabayar",
    isEnabled() {
      const paymentGateway = readEnv("PAYMENT_GATEWAY").toLowerCase();
      const sayabayarEnabled = readEnv("SAYABAYAR_ENABLED");

      if (paymentGateway === "manual_qris" || isFalseyEnv(sayabayarEnabled)) {
        return false;
      }

      return paymentGateway === "sayabayar" || isTruthyEnv(sayabayarEnabled) || Boolean(readEnv("SAYABAYAR_API_KEY"));
    },
    async createPayment(payload: PaymentGatewayCreatePayload) {
      const rawResponse = await fetchJson(joinUrl(baseUrl, createPath), {
        method: "POST",
        headers: buildHeaders(),
        body: JSON.stringify(buildCreateBody(payload)),
      });
      const normalized = normalizePaymentResult(rawResponse);
      return {
        provider: "sayabayar",
        ...normalized,
        amount: normalized.amount || Math.round(payload.amount),
        qrImageDataUrl: "",
      };
    },
    async checkStatus(session) {
      const statusUrl = session.gatewayStatusUrl ||
        (statusPathTemplate
          ? joinUrl(
              baseUrl,
              statusPathTemplate
                .replace("{reference}", encodeURIComponent(session.gatewayReference))
                .replace("{orderId}", encodeURIComponent(session.orderId)),
            )
          : "");
      if (!statusUrl) {
        return null;
      }

      const rawResponse = await fetchJson(statusUrl, {
        method: "GET",
        headers: buildHeaders(),
      });
      return normalizeStatusResult(rawResponse);
    },
    parseWebhook(payload, headers) {
      verifyWebhookSecret(payload, headers);
      return normalizeStatusResult(payload);
    },
  };
}
