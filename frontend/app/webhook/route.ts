import { proxyWebhookToBackend } from "@/lib/webhook-proxy";

export const runtime = "nodejs";

export function POST(request: Request) {
  return proxyWebhookToBackend(request, "/webhook", ["/sandbox/webhook"]);
}
