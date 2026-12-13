export type VipSupplyOrderPayload = {
  productId: string;
  targetNumber: string;
  zoneId?: string | null;
  quantity?: number;
  pin?: string | null;
};

export type VipSupplyOrderResult =
  | {
      ok: true;
      orderId: string;
      credentials: string;
      status: string;
      rawResponse: any;
    }
  | {
      ok: false;
      message: string;
      rawResponse?: any;
    };

export type VipSupplyService = {
  isEnabled(): boolean;
  createOrder(payload: VipSupplyOrderPayload): Promise<VipSupplyOrderResult>;
  getBalance(): Promise<{ ok: boolean; balance?: number; message?: string }>;
};

function readEnv(name: string, fallback = "") {
  return String(process.env[name] ?? fallback).trim();
}

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, "");
}

export function createVipSupplyService(): VipSupplyService {
  const baseUrl = trimTrailingSlash(readEnv("VIPSUPPLY_BASE_URL", "https://vipsupply.my.id"));
  const apiKey = readEnv("VIPSUPPLY_API_KEY");
  const defaultPin = readEnv("VIPSUPPLY_PIN");
  const timeoutMs = Number(readEnv("VIPSUPPLY_TIMEOUT_MS", "15000")) || 15_000;

  return {
    isEnabled() {
      const explicitEnabled = readEnv("VIPSUPPLY_ENABLED").toLowerCase();
      if (explicitEnabled === "false" || explicitEnabled === "0" || explicitEnabled === "disabled") {
        return false;
      }
      return Boolean(apiKey);
    },

    async createOrder(payload: VipSupplyOrderPayload): Promise<VipSupplyOrderResult> {
      if (!apiKey) {
        return {
          ok: false,
          message: "Kunci API VIP Supply (VIPSUPPLY_API_KEY) belum dikonfigurasi di server.",
        };
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const body: Record<string, unknown> = {
          product_id: payload.productId,
          target_number: payload.targetNumber,
          quantity: payload.quantity && payload.quantity > 0 ? payload.quantity : 1,
        };

        if (payload.zoneId) {
          body.zone_id = payload.zoneId;
        }

        const pin = payload.pin || defaultPin;
        if (pin) {
          body.pin = pin;
        }

        const response = await fetch(`${baseUrl}/api/v1/orders/create`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        const rawText = await response.text();
        let jsonResponse: any = null;
        try {
          jsonResponse = JSON.parse(rawText);
        } catch {
          jsonResponse = null;
        }

        if (response.ok && (jsonResponse?.success === true || jsonResponse?.status === "SUCCESS")) {
          const orderData = jsonResponse?.data ?? jsonResponse;
          const orderId = String(orderData?.order_id ?? orderData?.id ?? "VIPS-ORDER");
          const credentials =
            typeof orderData?.credentials === "string"
              ? orderData.credentials.trim()
              : typeof orderData?.account === "string"
                ? orderData.account.trim()
                : jsonResponse?.message || "Akun sukses diproses oleh VIP Supply.";

          return {
            ok: true,
            orderId,
            credentials,
            status: String(orderData?.status ?? "SUCCESS"),
            rawResponse: jsonResponse,
          };
        }

        const errorMessage =
          jsonResponse?.message ||
          jsonResponse?.error?.message ||
          `VIP Supply mengembalikan status ${response.status}: ${rawText.slice(0, 200)}`;

        return {
          ok: false,
          message: errorMessage,
          rawResponse: jsonResponse,
        };
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          return {
            ok: false,
            message: "VIP Supply terlalu lama merespons (timeout). Pesanan masuk antrean manual.",
          };
        }
        return {
          ok: false,
          message: error instanceof Error ? error.message : "Gagal menghubungi server VIP Supply.",
        };
      } finally {
        clearTimeout(timeoutId);
      }
    },

    async getBalance() {
      if (!apiKey) {
        return { ok: false, message: "VIPSUPPLY_API_KEY tidak dikonfigurasi." };
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetch(`${baseUrl}/api/v1/merchant/me`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: "application/json",
          },
          signal: controller.signal,
        });

        const json: any = await response.json();
        if (response.ok && json.success) {
          const balance = json.data?.balance ?? json.data?.wallet_balance ?? 0;
          return { ok: true, balance: Number(balance) };
        }
        return { ok: false, message: json.message || "Gagal mengambil saldo VIP Supply" };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : "Error checking balance" };
      } finally {
        clearTimeout(timeoutId);
      }
    },
  };
}

