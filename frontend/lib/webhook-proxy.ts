function normalizeApiBaseUrl(rawValue: string) {
  const trimmedValue = rawValue.trim();
  if (!trimmedValue) {
    return "";
  }

  if (trimmedValue.startsWith("http://") || trimmedValue.startsWith("https://")) {
    return trimmedValue.replace(/\/$/, "");
  }

  return `https://${trimmedValue}`.replace(/\/$/, "");
}

function uniqueValues(values: string[]) {
  return [...new Set(values.map(normalizeApiBaseUrl).filter(Boolean))];
}

type ForwardWebhookPayload = {
  accept: string;
  backendPath: string;
  body: string;
  contentType: string;
  search: string;
};

const WEBHOOK_FORWARD_TIMEOUT_MS = 1_500;

function summarizeBody(body: string) {
  const trimmedBody = body.trim();
  if (!trimmedBody) {
    return "";
  }

  return trimmedBody.length > 500 ? `${trimmedBody.slice(0, 500)}...` : trimmedBody;
}

async function forwardWebhookToBackend(payload: ForwardWebhookPayload) {
  const apiBaseUrlCandidates = uniqueValues([
    process.env.BACKEND_PUBLIC_URL ?? "",
    process.env.API_PUBLIC_URL ?? "",
    process.env.NEXT_PUBLIC_API_BASE_URL ?? "",
    "http://localhost:8080",
    "http://127.0.0.1:8080",
    "http://localhost:4000",
  ]);

  if (apiBaseUrlCandidates.length === 0) {
    console.error("[webhook-proxy] Backend public URL is not configured.");
    return;
  }

  const headers: Record<string, string> = {
    Accept: payload.accept,
  };
  if (payload.contentType) {
    headers["Content-Type"] = payload.contentType;
  }
  const forwardedBody = payload.contentType.includes("application/json") && !payload.body.trim()
    ? "{}"
    : payload.body;

  let lastErrorMessage = "";
  for (const apiBaseUrl of apiBaseUrlCandidates) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), WEBHOOK_FORWARD_TIMEOUT_MS);
    try {
      const upstreamResponse = await fetch(`${apiBaseUrl}${payload.backendPath}${payload.search}`, {
        method: "POST",
        headers,
        body: forwardedBody,
        cache: "no-store",
        signal: controller.signal,
      });
      const responseBody = await upstreamResponse.text();

      console.log("[webhook-proxy] forwarded", {
        backendPath: payload.backendPath,
        status: upstreamResponse.status,
        target: apiBaseUrl,
        response: summarizeBody(responseBody),
      });
      return;
    } catch (error) {
      lastErrorMessage = error instanceof Error ? error.message : "Unknown webhook proxy error.";
    } finally {
      clearTimeout(timeoutId);
    }
  }

  console.error("[webhook-proxy] could not reach backend", {
    backendPath: payload.backendPath,
    detail: lastErrorMessage,
    tried: apiBaseUrlCandidates,
  });
}

export async function proxyWebhookToBackend(
  request: Request,
  backendPath: string,
  fallbackBackendPaths: string[] = [],
) {
  const requestUrl = new URL(request.url);
  let body = "";
  try {
    body = await request.text();
  } catch (error) {
    console.error("[webhook-proxy] failed to read request body", {
      backendPath,
      error: error instanceof Error ? error.message : "Unknown request body error.",
    });
  }

  const contentType = request.headers.get("content-type") ?? "";
  console.log("[webhook-proxy] accepted", {
    backendPath,
    fallbackBackendPaths,
    contentType,
    bodyLength: body.length,
    search: requestUrl.search,
    preview: summarizeBody(body),
  });

  const backendPaths = [...new Set([backendPath, ...fallbackBackendPaths])];
  await Promise.all(
    backendPaths.map((targetBackendPath) =>
      forwardWebhookToBackend({
        accept: request.headers.get("accept") ?? "application/json",
        backendPath: targetBackendPath,
        body,
        contentType,
        search: requestUrl.search,
      }),
    ),
  ).catch((error) => {
    console.error("[webhook-proxy] background forwarding failed", {
      backendPath,
      error: error instanceof Error ? error.message : "Unknown webhook proxy error.",
    });
  });

  return Response.json(
    {
      ok: true,
      accepted: true,
      backendPath,
    },
    { status: 200 },
  );
}
