import type {
  PaymentGateway,
  PaymentGatewayCreatePayload,
  PaymentGatewayCreateResult,
  PaymentGatewayStatusResult,
} from "./store";
import type { PaymentSession } from "../types";
import QRCode from "qrcode";

const KITAPAY_TIMEOUT_MS = Number(process.env.KITAPAY_TIMEOUT_MS ?? 8_000);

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

function getKitapayConfig() {
  const baseUrl = trimTrailingSlash(readEnv("KITAPAY_BASE_URL", "https://apikita.rinzgroup.web.id/v1"));
  const secretKey = readEnv("KITAPAY_SECRET_KEY");
  const merchantId = readEnv("KITAPAY_MERCHANT_ID");

  return {
    secretKey,
    baseUrl,
    merchantId,
  };
}

function assertKitapayConfigured() {
  const config = getKitapayConfig();
  if (!config.secretKey || !config.merchantId) {
    throw new Error("KITAPAY_SECRET_KEY dan KITAPAY_MERCHANT_ID wajib diisi.");
  }
  return config;
}

function buildDefaultExpiresAt() {
  const minutes = Number(readEnv("KITAPAY_EXPIRED_MINUTES", "60"));
  const normalizedMinutes = Number.isFinite(minutes)
    ? Math.min(10080, Math.max(5, Math.floor(minutes)))
    : 60;
  return new Date(Date.now() + normalizedMinutes * 60 * 1000).toISOString();
}

async function fetchJson(url: string, init: RequestInit) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), KITAPAY_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    const rawBody = await response.text();
    let body = rawBody;
    try {
      body = JSON.parse(rawBody);
    } catch {}

    if (!response.ok) {
      throw new Error(`KitaPay responded ${response.status}: ${typeof body === 'object' ? JSON.stringify(body) : body}`);
    }

    return body;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("KitaPay terlalu lama merespons. Coba ulangi pembayaran.");
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export function createKitapayGateway(): PaymentGateway {
  return {
    provider: "kitapay",
    isEnabled() {
      const paymentGateway = readEnv("PAYMENT_GATEWAY").toLowerCase();
      const kitapayEnabled = readEnv("KITAPAY_ENABLED");

      if (paymentGateway === "manual_qris" || isFalseyEnv(kitapayEnabled)) {
        return false;
      }

      return paymentGateway === "kitapay" || isTruthyEnv(kitapayEnabled);
    },
    async estimateFee(baseAmount) {
      const config = assertKitapayConfigured();
      const normalizedAmount = Math.round(Math.max(0, baseAmount));
      if (normalizedAmount <= 0) {
        return {
          baseAmount: 0,
          serviceFee: 0,
          payableAmount: 0,
        };
      }

      const queryAmount = Math.max(1000, normalizedAmount);
      const rawResponse: any = await fetchJson(
        `${config.baseUrl}/payments/fee-estimate?amount=${encodeURIComponent(String(queryAmount))}`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${config.secretKey}`,
          },
        },
      );

      const serviceFee =
        typeof rawResponse?.serviceFee === "number" && Number.isFinite(rawResponse.serviceFee)
          ? Math.max(0, Math.round(rawResponse.serviceFee))
          : 0;
      const payableAmount = normalizedAmount + serviceFee;

      return {
        baseAmount: normalizedAmount,
        serviceFee,
        payableAmount,
      };
    },
    async createPayment(payload) {
      const config = assertKitapayConfigured();
      // Kirim baseAmount (sebelum fee) ke KitaPay agar perhitungan biaya layanan mengikuti pengaturan merchant
      const amount = Math.round(payload.baseAmount || payload.amount);
      if (!Number.isFinite(amount) || amount < 1000) {
        throw new Error("Minimal nominal transaksi QRIS KitaPay adalah Rp 1.000.");
      }

      const rawResponse: any = await fetchJson(`${config.baseUrl}/payments/create`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.secretKey}`,
        },
        body: JSON.stringify({
          merchantId: config.merchantId,
          amount,
          customerEmail: payload.customerEmail || "buyer@nexora.store",
          customerWhatsapp: payload.customerWhatsapp || "081111111111",
          paymentMethod: "qris"
        }),
      });

      if (!rawResponse.success || !rawResponse.transactionId) {
        throw new Error("Gagal membuat transaksi di KitaPay.");
      }

      const gatewayAmount = rawResponse.amount;
      const qrPayload = rawResponse.qrisString || "";
      const qrImageDataUrl = qrPayload
        ? await QRCode.toDataURL(qrPayload, {
            width: 320,
            margin: 1,
            color: { dark: "#0f172a", light: "#ffffff" },
          })
        : "";

      return {
        provider: "kitapay",
        gatewayReference: rawResponse.transactionId,
        amount: gatewayAmount,
        gatewayAmount,
        uniqueCode: 0,
        qrPayload,
        qrImageDataUrl,
        paymentUrl: null,
        statusUrl: null,
        expiresAt: rawResponse.expiresAt || buildDefaultExpiresAt(),
        rawResponse,
      };
    },
    async checkStatus(session, options) {
      const config = assertKitapayConfigured();
      
      try {
        const rawResponse: any = await fetchJson(`${config.baseUrl}/payments/${session.gatewayReference || session.orderId}`, {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${config.secretKey}`,
          },
        });
        
        const transaction = rawResponse;
        const status = String(transaction.status || "").toUpperCase();
        const gatewayReference =
          String(transaction.transactionId ?? transaction.id ?? "") || null;
        const orderId =
          String(transaction.externalId ?? transaction.external_id ?? "") || session.orderId;

        return {
          provider: "kitapay" as const,
          gatewayReference,
          orderId,
          amount: typeof transaction.amount === "number" ? transaction.amount : session.amount,
          paid: status === "PAID" || status === "COMPLETED" || status === "SUCCESS",
          expired: status === "EXPIRED" || status === "FAILED" || status === "CANCELLED",
          status,
          rawResponse,
        };
      } catch (error) {
        throw error instanceof Error ? error : new Error("Status transaksi KitaPay tidak dapat ditemukan.");
      }
    },
    parseWebhook(payload) {
      const raw = payload as Record<string, unknown>;
      // Kitapay forwards: { transactionId, externalId, amount, status, ... }
      // Pakasir upstream may send: { order_id, status, amount, ... }
      const transaction = (raw?.transaction as Record<string, unknown>) || raw;
      const status = String(transaction.status || "").toUpperCase();

      const gatewayReference =
        String(transaction.transactionId ?? transaction.id ?? "") || null;
      const orderId =
        String(transaction.externalId ?? transaction.external_id ?? transaction.order_id ?? "") || null;

      return {
        provider: "kitapay" as const,
        gatewayReference,
        orderId,
        amount: typeof transaction.amount === "number" ? transaction.amount : null,
        paid: status === "PAID" || status === "COMPLETED" || status === "SUCCESS",
        expired: status === "EXPIRED" || status === "FAILED" || status === "CANCELLED",
        status,
        rawResponse: payload,
      };
    },
  };
}
