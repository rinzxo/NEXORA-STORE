import QRCode from "qrcode";
import { generateDynamicQrisPayload } from "../lib/qris";
import { createId } from "../lib/utils";
import type { QrisGenerationPayload, QrisProvider } from "./store";

type ExternalQrisResponse = {
  status: string;
  nominal: string;
  link_qris: string;
  converted_qris: string;
};

const QRIS_CONVERTER_URL =
  process.env.QRIS_CONVERTER_URL ?? "https://cvqris-ariepulsa.my.id/api/";
const PAYMENT_SESSION_TTL_MS = 30 * 60 * 1000;
const QRIS_CONVERTER_TIMEOUT_MS = 4_000;

function parseConverterResponse(rawBody: string, contentType: string) {
  if (!contentType.includes("application/json")) {
    throw new Error(`QRIS converter returned non-JSON content: ${contentType || "unknown"}`);
  }

  return JSON.parse(rawBody) as ExternalQrisResponse;
}

export function createMockQrisProvider(): QrisProvider {
  return {
    async generateDynamicQris(payload: QrisGenerationPayload) {
      const payableAmount = Number(Math.max(0.01, payload.amount).toFixed(2));
      const fallbackPayload = generateDynamicQrisPayload(payload.sourceQrPayload, payableAmount);

      let qrPayload = fallbackPayload;
      let qrImageDataUrl: string;

      try {
        const searchParams = new URLSearchParams({
          qris_data: payload.sourceQrPayload,
          nominal: String(payableAmount),
        });
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), QRIS_CONVERTER_TIMEOUT_MS);

        const response = await fetch(`${QRIS_CONVERTER_URL}?${searchParams.toString()}`, {
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (!response.ok) {
          throw new Error(`QRIS converter responded ${response.status}`);
        }

        const contentType = response.headers.get("content-type") ?? "";
        const rawBody = await response.text();
        const result = parseConverterResponse(rawBody, contentType);
        if (result.status !== "success" || !result.converted_qris || !result.link_qris) {
          throw new Error("QRIS converter returned invalid payload");
        }

        qrPayload = result.converted_qris;
        qrImageDataUrl = await QRCode.toDataURL(qrPayload, {
          width: 320,
          margin: 1,
          color: {
            dark: "#0f172a",
            light: "#ffffff",
          },
        });
      } catch (error) {
        console.warn("QRIS converter fallback activated:", error);
        qrImageDataUrl = await QRCode.toDataURL(qrPayload, {
          width: 320,
          margin: 1,
          color: {
            dark: "#0f172a",
            light: "#ffffff",
          },
        });
      }

      const expiresAt = new Date(Date.now() + PAYMENT_SESSION_TTL_MS).toISOString();

      return {
        gatewayReference: createId("qris"),
        amount: payableAmount,
        uniqueCode: 0,
        qrPayload,
        qrImageDataUrl,
        expiresAt,
      };
    },
  };
}
