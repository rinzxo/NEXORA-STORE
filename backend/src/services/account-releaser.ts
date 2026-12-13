import type {
  AccountReleaseFailure,
  AccountReleasePayload,
  AccountReleaseSuccess,
  AccountReleaser,
} from "./store";

const DEFAULT_ACCOUNT_RELEASE_API_URL =
  process.env.ACCOUNT_RELEASE_API_URL ?? "http://localhost:5000/api/v1/release-account";
const DEFAULT_ACCOUNT_RELEASE_API_KEY =
  process.env.ACCOUNT_RELEASE_API_KEY ?? "rinzsecure-081208019080-laksmana-giqusXsY";
const ACCOUNT_RELEASE_API_TIMEOUT_MS = 15_000;

type ReleaseAccountResponse = {
  success?: boolean;
  account?: string;
  message?: string;
};

function normalizeProductName(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function buildProductAliases(productName: string) {
  const normalized = normalizeProductName(productName);
  const uppercased = normalized.toUpperCase();
  const firstWord = uppercased.split(" ")[0] ?? uppercased;
  const aliases = [normalized, uppercased, firstWord];

  return [...new Set(aliases.filter(Boolean))];
}

function createFailure(
  reason: AccountReleaseFailure["reason"],
  message: string,
): AccountReleaseFailure {
  return {
    ok: false,
    reason,
    message,
  };
}

export function createAccountReleaser(): AccountReleaser {
  return {
    async releaseAccount(
      payload: AccountReleasePayload,
    ): Promise<AccountReleaseSuccess | AccountReleaseFailure> {
      const apiKey = DEFAULT_ACCOUNT_RELEASE_API_KEY.trim();
      if (!apiKey) {
        return createFailure(
          "bot_unreachable",
          "Akun belum bisa dikirim karena server stok sedang tidak merespons.",
        );
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), ACCOUNT_RELEASE_API_TIMEOUT_MS);

      try {
        const aliases = buildProductAliases(payload.productName);
        let lastFailure: AccountReleaseFailure | null = null;

        for (const alias of aliases) {
          const response = await fetch(DEFAULT_ACCOUNT_RELEASE_API_URL, {
            method: "POST",
            headers: {
              authorization: apiKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              productName: alias,
            }),
            signal: controller.signal,
          });

          let responseBody: ReleaseAccountResponse | null = null;
          try {
            responseBody = (await response.json()) as ReleaseAccountResponse;
          } catch {
            responseBody = null;
          }

          const account = typeof responseBody?.account === "string" ? responseBody.account.trim() : "";

          if (response.ok && responseBody?.success === true && account) {
            return {
              ok: true,
              account,
            };
          }

          if (response.status === 404) {
            lastFailure = createFailure(
              "bot_unreachable",
              "Endpoint release akun di bot tidak ditemukan.",
            );
            continue;
          }

          if (response.ok && responseBody?.success === false) {
            lastFailure = createFailure(
              "out_of_stock",
              "Pembayaran terverifikasi, tetapi stok akun untuk produk ini sedang habis.",
            );
            continue;
          }

          lastFailure = createFailure(
            "bot_unreachable",
            "Akun belum bisa dikirim karena server stok sedang tidak merespons.",
          );
        }

        return lastFailure ??
          createFailure(
            "bot_unreachable",
            "Akun belum bisa dikirim karena server stok sedang tidak merespons.",
          );
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          return createFailure(
            "bot_unreachable",
            "Akun belum bisa dikirim karena server stok sedang tidak merespons.",
          );
        }

        return createFailure(
          "bot_unreachable",
          "Akun belum bisa dikirim karena server stok sedang tidak merespons.",
        );
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
