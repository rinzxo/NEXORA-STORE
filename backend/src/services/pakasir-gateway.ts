import QRCode from "qrcode";
import type {
  PaymentGateway,
  PaymentGatewayCreatePayload,
  PaymentGatewayCreateResult,
  PaymentGatewayStatusResult,
} from "./store";
import type { PaymentSession } from "../types";

type JsonRecord = Record<string, unknown>;

const PAKASIR_TIMEOUT_MS = Number(process.env.PAKASIR_TIMEOUT_MS ?? 8_000);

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

  return null;
}

function positiveInteger(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);
  const rounded = Math.round(parsed);
  return Number.isFinite(rounded) && rounded > 0 ? rounded : null;
}

function uniquePositiveIntegers(values: Array<number | null | undefined>) {
  const result: number[] = [];
  const seen = new Set<number>();

  for (const value of values) {
    const normalized = positiveInteger(value);
    if (normalized == null || seen.has(normalized)) {
      continue;
    }

    seen.add(normalized);
    result.push(normalized);
  }

  return result;
}

function normalizeStatus(value: string | null) {
  return (value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function isPaidStatus(status: string | null) {
  return ["completed", "paid", "success", "settlement", "settled"].includes(normalizeStatus(status));
}

function isExpiredStatus(status: string | null) {
  return ["expired", "expire", "failed", "cancelled", "canceled"].includes(normalizeStatus(status));
}

function getPakasirConfig() {
  const baseUrl = trimTrailingSlash(readEnv("PAKASIR_BASE_URL", "https://app.pakasir.com"));
  const project = readEnv("PAKASIR_PROJECT_SLUG") || readEnv("PAKASIR_PROJECT");
  const apiKey = readEnv("PAKASIR_API_KEY");
  const method = readEnv("PAKASIR_METHOD", "qris");

  return {
    apiKey,
    baseUrl,
    method,
    project,
  };
}

function assertPakasirConfigured() {
  const config = getPakasirConfig();
  if (!config.project || !config.apiKey) {
    throw new Error("PAKASIR_PROJECT_SLUG dan PAKASIR_API_KEY wajib diisi untuk memakai Pakasir.");
  }

  return config;
}

function buildPayUrl(baseUrl: string, project: string, amount: number, orderId: string, method: string) {
  const encodedProject = encodeURIComponent(project);
  const searchParams = new URLSearchParams({
    order_id: orderId,
  });
  const redirectUrl = readEnv("PAKASIR_REDIRECT_URL");
  const qrisOnly = readEnv("PAKASIR_QRIS_ONLY", method === "qris" ? "true" : "false");

  if (redirectUrl) {
    searchParams.set("redirect", redirectUrl);
  }

  if (normalizeStatus(method) === "qris" && isTruthyEnv(qrisOnly)) {
    searchParams.set("qris_only", "1");
  }

  return `${baseUrl}/pay/${encodedProject}/${Math.round(amount)}?${searchParams.toString()}`;
}

function buildDefaultExpiresAt() {
  const minutes = Number(readEnv("PAKASIR_EXPIRED_MINUTES", "60"));
  const normalizedMinutes = Number.isFinite(minutes)
    ? Math.min(10080, Math.max(5, Math.floor(minutes)))
    : 60;
  return new Date(Date.now() + normalizedMinutes * 60 * 1000).toISOString();
}

function parseExpiresAt(value: string | null) {
  if (!value) {
    return buildDefaultExpiresAt();
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? buildDefaultExpiresAt() : parsed.toISOString();
}

function summarizeGatewayErrorBody(body: unknown) {
  if (typeof body === "string") {
    return body.replace(/\s+/g, " ").trim().slice(0, 500);
  }
  if (!isRecord(body)) {
    return "";
  }

  const message = firstString(body, ["message", "error", "error_message"]);
  if (message) {
    return message;
  }

  try {
    return JSON.stringify(body).slice(0, 500);
  } catch {
    return "";
  }
}

async function fetchJson(url: string, init: RequestInit) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PAKASIR_TIMEOUT_MS);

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
      throw new Error(summary ? `Pakasir responded ${response.status}: ${summary}` : `Pakasir responded ${response.status}`);
    }

    return body;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Pakasir terlalu lama merespons. Coba ulangi pembayaran beberapa saat lagi.");
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function normalizePaymentResult(
  payload: PaymentGatewayCreatePayload,
  rawResponse: unknown,
): Promise<PaymentGatewayCreateResult> {
  const config = getPakasirConfig();
  const payment = isRecord(rawResponse) && isRecord(rawResponse.payment) ? rawResponse.payment : rawResponse;
  const gatewayAmount = Math.round(
    firstNumber(payment, ["amount"]) ??
      positiveInteger(payload.baseAmount) ??
      positiveInteger(payload.amount) ??
      payload.amount,
  );
  const totalPayment = Math.round(
    firstNumber(payment, ["total_payment", "totalPayment", "payable_amount"]) ??
      gatewayAmount,
  );
  const fee = Math.max(0, Math.round(firstNumber(payment, ["fee"]) ?? totalPayment - gatewayAmount));
  const qrPayload = firstString(payment, ["payment_number", "paymentNumber", "qrPayload", "qris"]) ?? "";
  const paymentMethod = firstString(payment, ["payment_method", "paymentMethod"]) ?? config.method;
  const paymentUrl = buildPayUrl(config.baseUrl, config.project, gatewayAmount, payload.orderId, config.method);
  const qrImageDataUrl = qrPayload && normalizeStatus(paymentMethod) === "qris"
    ? await QRCode.toDataURL(qrPayload, {
        width: 320,
        margin: 1,
        color: {
          dark: "#0f172a",
          light: "#ffffff",
        },
      })
    : "";

  return {
    provider: "pakasir",
    gatewayReference: firstString(payment, ["order_id", "orderId", "reference"]) ?? payload.orderId,
    amount: totalPayment,
    gatewayAmount,
    uniqueCode: fee,
    qrPayload,
    qrImageDataUrl,
    paymentUrl,
    statusUrl: null,
    expiresAt: parseExpiresAt(firstString(payment, ["expired_at", "expires_at", "expiredAt"])),
    rawResponse,
  };
}

function normalizeStatusResult(rawResponse: unknown): PaymentGatewayStatusResult {
  const transaction = isRecord(rawResponse) && isRecord(rawResponse.transaction)
    ? rawResponse.transaction
    : rawResponse;
  const status = firstString(transaction, ["status", "transaction_status", "payment_status"]);
  const amount = firstNumber(transaction, ["amount", "transaction_amount"]);

  return {
    provider: "pakasir",
    gatewayReference: firstString(transaction, ["order_id", "orderId", "reference"]),
    orderId: firstString(transaction, ["order_id", "orderId", "reference"]),
    amount,
    paid: isPaidStatus(status),
    expired: isExpiredStatus(status),
    status,
    rawResponse,
  };
}

function buildStatusAmountCandidates(session: PaymentSession, preferredAmount?: number | null) {
  return uniquePositiveIntegers([
    preferredAmount,
    session.gatewayAmount,
    session.amount - session.uniqueCode,
    session.baseAmount + session.serviceFee,
    session.baseAmount,
    session.amount,
    session.expectedAmount,
  ]);
}

export function createPakasirGateway(): PaymentGateway {
  return {
    provider: "pakasir",
    isEnabled() {
      const paymentGateway = readEnv("PAYMENT_GATEWAY").toLowerCase();
      const pakasirEnabled = readEnv("PAKASIR_ENABLED");

      if (paymentGateway === "manual_qris" || isFalseyEnv(pakasirEnabled)) {
        return false;
      }

      return paymentGateway === "pakasir" || isTruthyEnv(pakasirEnabled);
    },
    async createPayment(payload) {
      const config = assertPakasirConfigured();
      const amount = Math.round(payload.baseAmount || payload.amount);
      if (!Number.isFinite(amount) || amount < 1) {
        throw new Error("Nominal pembayaran Pakasir tidak valid.");
      }

      const rawResponse = await fetchJson(`${config.baseUrl}/api/transactioncreate/${encodeURIComponent(config.method)}`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          project: config.project,
          order_id: payload.orderId,
          amount,
          api_key: config.apiKey,
        }),
      });

      return normalizePaymentResult(payload, rawResponse);
    },
    async checkStatus(session, options) {
      const config = assertPakasirConfigured();
      const amounts = buildStatusAmountCandidates(session, options?.amount);
      let lastError: unknown = null;

      for (const amount of amounts) {
        const searchParams = new URLSearchParams({
          project: config.project,
          amount: String(amount),
          order_id: session.orderId,
          api_key: config.apiKey,
        });

        try {
          const rawResponse = await fetchJson(`${config.baseUrl}/api/transactiondetail?${searchParams.toString()}`, {
            method: "GET",
            headers: {
              Accept: "application/json",
            },
          });
          const result = normalizeStatusResult(rawResponse);
          return {
            ...result,
            amount: result.amount ?? amount,
          };
        } catch (error) {
          lastError = error;
        }
      }

      throw lastError instanceof Error ? lastError : new Error("Status transaksi Pakasir tidak dapat ditemukan.");
    },
    parseWebhook(payload) {
      return normalizeStatusResult(payload);
    },
  };
}
