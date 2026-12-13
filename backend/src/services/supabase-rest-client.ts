import type { RuntimeMode } from "../types";

type SupabaseDocumentRow<T> = {
  doc_id: string;
  data: T;
};

function normalizeBaseUrl(value: string) {
  return value.trim().replace(/\/+$/, "");
}

function readSupabaseConfig() {
  const url = normalizeBaseUrl(String(process.env.SUPABASE_URL ?? ""));
  const apiKey = String(
    process.env.SUPABASE_SECRET_KEY ??
      process.env.SUPABASE_SERVICE_ROLE_KEY ??
      "",
  ).trim();

  if (!url || !apiKey) {
    throw new Error(
      "Supabase is selected but SUPABASE_URL and SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY are not configured.",
    );
  }

  return {
    restUrl: `${url}/rest/v1`,
    apiKey,
  };
}

function buildQuery(params: Record<string, string>, extraEntries: Array<[string, string]> = []) {
  const query = new URLSearchParams(params);
  for (const [key, value] of extraEntries) {
    query.append(key, value);
  }
  return query.toString();
}

function assertSafeFilterValue(value: string) {
  const innerList =
    value.startsWith("in.(") && value.endsWith(")")
      ? value.slice(4, -1)
      : value.startsWith("not.in.(") && value.endsWith(")")
        ? value.slice(8, -1)
        : null;
  if (innerList !== null) {
    const entries = innerList.split(",");
    if (entries.length > 0 && entries.every((entry) => entry && !/[(),]/.test(entry))) {
      return;
    }
  }

  if (/[(),]/.test(value)) {
    throw new Error(`Unsupported Supabase filter value: ${value}`);
  }
}

export function createSupabaseRestClient(mode: RuntimeMode) {
  const { restUrl, apiKey } = readSupabaseConfig();
  const tableName = String(process.env.SUPABASE_APP_DOCUMENTS_TABLE ?? "app_documents").trim() || "app_documents";
  const baseHeaders = {
    apikey: apiKey,
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };

  async function requestResponse(path: string, init?: RequestInit, retryCount = 0): Promise<Response> {
    try {
      const response = await fetch(`${restUrl}/${path}`, {
        ...init,
        headers: {
          ...baseHeaders,
          ...(init?.headers ?? {}),
        },
      });

      if (!response.ok) {
        const details = await response.text().catch(() => "");
        throw new Error(`Supabase request failed (${response.status}): ${details || response.statusText}`);
      }

      return response;
    } catch (error) {
      if (error instanceof TypeError && retryCount < 2) {
        await new Promise((resolve) => setTimeout(resolve, 500 * (retryCount + 1)));
        return requestResponse(path, init, retryCount + 1);
      }
      if (error instanceof Error && error.message === "fetch failed") {
        throw new Error(`Supabase connection failed: ${error.message}. Please check your network and SUPABASE_URL.`);
      }
      throw error;
    }
  }

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await requestResponse(path, init);

    if (response.status === 204) {
      return undefined as T;
    }

    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  function collectionFilter(collection: string) {
    assertSafeFilterValue(collection);
    return {
      mode: `eq.${mode}`,
      collection: `eq.${collection}`,
    };
  }

  return {
    async listDocuments<T>(
      collection: string,
      options?: {
        filters?: Record<string, string>;
        extraFilters?: Array<[string, string]>;
        order?: string;
        limit?: number;
        offset?: number;
      },
    ) {
      for (const value of Object.values(options?.filters ?? {})) {
        assertSafeFilterValue(value);
      }
      for (const [, value] of options?.extraFilters ?? []) {
        assertSafeFilterValue(value);
      }
      
      const allRows: Array<SupabaseDocumentRow<T>> = [];
      const userLimit = typeof options?.limit === "number" ? Math.max(1, Math.floor(options.limit)) : undefined;
      let offset = typeof options?.offset === "number" ? Math.max(0, Math.floor(options.offset)) : 0;
      const CHUNK_SIZE = 1000;

      while (true) {
        const currentLimit = userLimit ? Math.min(CHUNK_SIZE, userLimit - allRows.length) : CHUNK_SIZE;
        if (currentLimit <= 0) break;

        const query = buildQuery(
          {
            select: "doc_id,data",
            ...collectionFilter(collection),
            ...(options?.filters ?? {}),
            ...(options?.order ? { order: options.order } : {}),
            limit: String(currentLimit),
            offset: String(offset),
          },
          options?.extraFilters ?? [],
        );
        
        const rows = await request<Array<SupabaseDocumentRow<T>>>(`${tableName}?${query}`);
        allRows.push(...rows);
        
        if (rows.length < currentLimit || (userLimit && allRows.length >= userLimit)) {
          break;
        }
        offset += currentLimit;
      }
      
      return allRows.map((row) => ({
        id: row.doc_id,
        data: row.data,
      }));
    },

    async countDocuments(collection: string, options?: { filters?: Record<string, string> }) {
      for (const value of Object.values(options?.filters ?? {})) {
        assertSafeFilterValue(value);
      }
      const query = buildQuery({
        select: "doc_id",
        ...collectionFilter(collection),
        ...(options?.filters ?? {}),
        limit: "1",
      });
      const response = await requestResponse(`${tableName}?${query}`, {
        method: "GET",
        headers: {
          Prefer: "count=exact",
          Range: "0-0",
        },
      });
      const contentRange = response.headers.get("content-range") ?? "";
      const total = Number(contentRange.split("/").at(-1));
      return Number.isFinite(total) ? total : 0;
    },

    async getDocument<T>(collection: string, id: string) {
      assertSafeFilterValue(id);
      const query = buildQuery({
        select: "doc_id,data",
        ...collectionFilter(collection),
        doc_id: `eq.${id}`,
        limit: "1",
      });
      const rows = await request<Array<SupabaseDocumentRow<T>>>(`${tableName}?${query}`);
      return rows[0]?.data ?? null;
    },

    async upsertDocument<T>(collection: string, id: string, data: T) {
      await request<void>(
        `${tableName}?${buildQuery({ on_conflict: "mode,collection,doc_id" })}`,
        {
          method: "POST",
          headers: {
            Prefer: "resolution=merge-duplicates,return=minimal",
          },
          body: JSON.stringify({
            mode,
            collection,
            doc_id: id,
            data,
          }),
        },
      );
    },

    async deleteDocument(collection: string, id: string) {
      assertSafeFilterValue(id);
      const query = buildQuery({
        ...collectionFilter(collection),
        doc_id: `eq.${id}`,
      });
      await request<void>(`${tableName}?${query}`, {
        method: "DELETE",
        headers: {
          Prefer: "return=minimal",
        },
      });
    },

    async deleteDocuments(collection: string, ids: string[]) {
      for (const id of ids) {
        await this.deleteDocument(collection, id);
      }
    },
  };
}
