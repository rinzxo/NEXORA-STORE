import { Router, type Request, type Response } from "express";
import {
  archiveAndDeletePaymentSession,
  finalizeGatewayPaidOrder,
  persistOrder,
  restoreArchivedPaymentSession,
  serializeError,
  type Runtime,
} from "../lib/helpers";
import { publishPaymentSessionChanged } from "../lib/payment-events";
import { createId, nowIso } from "../lib/utils";
import type { PaymentGatewayStatusResult } from "../services/store";
import type { Order, PaymentProof, PaymentSession } from "../types";

export function createWebhookRouter(runtime: Runtime) {
  const router = Router();

  function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  function hasObjectKeys(value: unknown) {
    return isRecord(value) && Object.keys(value).length > 0;
  }

  function resolveWebhookPayload(request: Request) {
    const body =
      request.body != null &&
      (typeof request.body !== "object" || Array.isArray(request.body) || hasObjectKeys(request.body))
        ? request.body
        : null;
    const query =
      request.query && typeof request.query === "object" && Object.keys(request.query).length > 0
        ? request.query
        : null;

    return body ?? query ?? {};
  }

  function redactWebhookPayload(value: unknown, depth = 0): unknown {
    if (depth > 4) {
      return "[MaxDepth]";
    }

    if (Array.isArray(value)) {
      return value.map((entry) => redactWebhookPayload(entry, depth + 1));
    }

    if (!isRecord(value)) {
      if (typeof value === "string" && value.length > 500) {
        return `${value.slice(0, 500)}...`;
      }
      return value;
    }

    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => {
        const normalizedKey = key.toLowerCase();
        if (
          normalizedKey.includes("api_key") ||
          normalizedKey.includes("apikey") ||
          normalizedKey.includes("token") ||
          normalizedKey.includes("secret") ||
          normalizedKey.includes("signature") ||
          normalizedKey.includes("authorization")
        ) {
          return [key, "[REDACTED]"];
        }

        return [key, redactWebhookPayload(entry, depth + 1)];
      }),
    );
  }

  function safeJson(value: unknown) {
    try {
      return JSON.stringify(redactWebhookPayload(value));
    } catch {
      return "[Unserializable payload]";
    }
  }

  function logWebhookAccepted(request: Request, payload: unknown) {
    console.log(`[webhook:${getGatewayLabel()}] accepted`, {
      at: nowIso(),
      mode: runtime.mode,
      path: request.originalUrl,
      contentType: request.headers["content-type"] ?? null,
      bodyType: Array.isArray(request.body) ? "array" : typeof request.body,
      hasBody: request.body != null && (typeof request.body !== "object" || hasObjectKeys(request.body)),
      queryKeys: Object.keys(request.query ?? {}),
      payload: safeJson(payload),
    });
  }

  function logWebhookStep(message: string, detail?: Record<string, unknown>) {
    console.log(`[webhook:${getGatewayLabel()}] ${message}`, {
      at: nowIso(),
      mode: runtime.mode,
      ...detail,
    });
  }

  function logWebhookError(message: string, error: unknown, detail?: Record<string, unknown>) {
    console.error(`[webhook:${getGatewayLabel()}] ${message}`, {
      at: nowIso(),
      mode: runtime.mode,
      error: serializeError(error),
      ...detail,
    });
  }

  async function findSessionForGatewayEvent(event: {
    gatewayReference: string | null;
    orderId: string | null;
  }) {
    if (event.orderId) {
      const order = await runtime.store.getOrderById(event.orderId);
      if (order?.paymentSessionId) {
        const session = await runtime.store.getPaymentSessionById(order.paymentSessionId);
        if (session) {
          return { order, session };
        }
        const archivedSession = restoreArchivedPaymentSession(order);
        if (archivedSession) {
          return { order, session: archivedSession };
        }
      }
    }

    if (!event.gatewayReference) {
      return { order: null, session: null };
    }

    const session = await runtime.store.getPaymentSessionByGatewayReference(event.gatewayReference);
    if (session) {
      const order = await runtime.store.getOrderById(session.orderId);
      return { order, session };
    }

    const archivedOrder = await runtime.store.getOrderByArchivedGatewayReference(event.gatewayReference);
    return {
      order: archivedOrder,
      session: archivedOrder ? restoreArchivedPaymentSession(archivedOrder) : null,
    };
  }

  function getGatewayLabel() {
    if (runtime.paymentGateway.provider === "pakasir") return "Pakasir";
    if (runtime.paymentGateway.provider === "kitapay") return "Kitapay";
    return "Sayabayar";
  }

  async function finalizeSandboxGatewayPaidOrder(
    session: PaymentSession,
    order: Order,
    event: {
      status: string | null;
      gatewayReference: string | null;
    },
  ) {
    const proof: PaymentProof = {
      id: order.proofId ?? createId("gateway-proof"),
      orderId: order.id,
      imageDataUrl: "",
      fileName: `${session.paymentGateway ?? "gateway"}-sandbox-callback.txt`,
      extractedMerchantPan: session.expectedMerchantPan || null,
      extractedText: `Sandbox payment confirmed by ${session.paymentGateway ?? "payment gateway"}.`,
      proofDetectedAmount: session.expectedAmount,
      proofDetectedMerchantName: session.expectedMerchantName || null,
      proofDetectedMerchantCity: session.expectedMerchantCity || null,
      proofDetectedTimestamp: nowIso(),
      proofDetectedReference: event.gatewayReference ?? session.gatewayReference,
      riskFlags: [`sandbox_gateway_${session.paymentGateway ?? "unknown"}_paid`],
      reviewStatus: "approved",
      verificationResult: "approved",
      createdAt: nowIso(),
      verifiedAt: nowIso(),
    };
    const paidSession: PaymentSession = {
      ...session,
      status: "payment_verified",
      reviewStatus: "approved",
      gatewayStatus: event.status ?? "completed",
      mode: "sandbox",
    };
    const paidOrder: Order = {
      ...order,
      proofId: proof.id,
      status: "success",
      verificationStatus: "payment_verified",
      deliveryStatus: order.deliveryStatus === "delivered" ? order.deliveryStatus : "delivered",
      fulfillmentStatus: order.fulfillmentStatus === "delivered" ? order.fulfillmentStatus : "delivered",
      verificationMessage: "Sandbox payment dikonfirmasi otomatis oleh Pakasir.",
      lastRecoveryError: null,
      mode: "sandbox",
    };

    await Promise.all([
      runtime.store.savePaymentProof(proof),
      runtime.store.savePaymentSession(paidSession),
      persistOrder(runtime, paidOrder),
    ]);

    return {
      paymentProof: proof,
      paymentSession: paidSession,
      order: paidOrder,
    };
  }

  async function processGatewayWebhook(
    payload: unknown,
    headers: Request["headers"],
    sourcePath: string,
  ) {
    if (!runtime.paymentGateway.parseWebhook) {
      logWebhookStep("ignored because gateway webhook parser is not enabled", { sourcePath });
      return;
    }

    let event: PaymentGatewayStatusResult;
    try {
      event = runtime.paymentGateway.parseWebhook(payload, headers);
    } catch (error) {
      logWebhookError("payload parse failed", error, {
        sourcePath,
        payload: safeJson(payload),
      });
      return;
    }

    logWebhookStep("parsed event", {
      sourcePath,
      orderId: event.orderId,
      gatewayReference: event.gatewayReference,
      amount: event.amount ?? null,
      status: event.status,
      paid: event.paid,
      expired: event.expired,
    });

    const { order, session } = await findSessionForGatewayEvent(event);
    if (!order || !session) {
      logWebhookStep("payment session not found", {
        sourcePath,
        orderId: event.orderId,
        gatewayReference: event.gatewayReference,
      });
      return;
    }

    if (session.paymentGateway !== runtime.paymentGateway.provider) {
      logWebhookStep("ignored because session belongs to another gateway", {
        orderId: order.id,
        sessionId: session.id,
        sessionGateway: session.paymentGateway ?? null,
        activeGateway: runtime.paymentGateway.provider,
      });
      return;
    }

    if (order.status === "success" || session.status === "payment_verified") {
      logWebhookStep("already processed", {
        orderId: order.id,
        sessionId: session.id,
        orderStatus: order.status,
        sessionStatus: session.status,
      });
      return;
    }

    if (event.paid) {
      let confirmedEvent: PaymentGatewayStatusResult | null = event;
      if (runtime.paymentGateway.checkStatus && runtime.mode !== "sandbox") {
        try {
          confirmedEvent = await runtime.paymentGateway.checkStatus(session, {
            amount: event.amount,
          });
        } catch (error) {
          logWebhookError("status verification failed; payment will not be finalized yet", error, {
            orderId: order.id,
            sessionId: session.id,
            eventStatus: event.status,
          });
          await runtime.store.savePaymentSession({
            ...session,
            gatewayStatus: event.status,
          });
          publishPaymentSessionChanged(session.id);
          return;
        }
      }

      if (!confirmedEvent?.paid) {
        await runtime.store.savePaymentSession({
          ...session,
          gatewayStatus: confirmedEvent?.status ?? event.status,
        });
        publishPaymentSessionChanged(session.id);
        logWebhookStep("paid event accepted but still pending verification", {
          orderId: order.id,
          sessionId: session.id,
          status: confirmedEvent?.status ?? event.status,
        });
        return;
      }

      if (
        runtime.mode !== "sandbox" &&
        typeof confirmedEvent.amount === "number" &&
        Math.abs(Math.round(confirmedEvent.amount) - Math.round(session.amount)) > 1
      ) {
        logWebhookStep("ignored because confirmed amount mismatch", {
          orderId: order.id,
          sessionId: session.id,
          expectedAmount: session.amount,
          confirmedAmount: confirmedEvent.amount,
        });
        return;
      }

      if (runtime.mode === "sandbox") {
        try {
          const result = await finalizeSandboxGatewayPaidOrder(session, order, {
            status: confirmedEvent.status ?? event.status,
            gatewayReference: confirmedEvent.gatewayReference ?? event.gatewayReference,
          });
          publishPaymentSessionChanged(session.id);
          logWebhookStep("sandbox order finalized", {
            orderId: result.order.id,
            sessionId: result.paymentSession.id,
            orderStatus: result.order.status,
            sessionStatus: result.paymentSession.status,
          });
          return;
        } catch (error) {
          logWebhookError("sandbox settlement failed", error, {
            orderId: order.id,
            sessionId: session.id,
          });
          await runtime.store.savePaymentSession({
            ...session,
            gatewayStatus: confirmedEvent.status ?? event.status,
          });
          publishPaymentSessionChanged(session.id);
          return;
        }
      }

      const result = await finalizeGatewayPaidOrder(runtime, session, order, {
        status: confirmedEvent.status ?? event.status,
        reference: confirmedEvent.gatewayReference ?? event.gatewayReference,
      });
      publishPaymentSessionChanged(session.id);
      logWebhookStep("production order settlement completed", {
        orderId: order.id,
        sessionId: session.id,
        statusCode: result.statusCode,
      });
      return;
    }

    if (event.expired) {
      const expiredSession: PaymentSession = {
        ...session,
        status: "expired",
        gatewayStatus: event.status,
      };
      const expiredOrder: Order = {
        ...order,
        status: "expired",
        verificationStatus: "failed_verification",
        verificationMessage: `Pembayaran ${getGatewayLabel()} kedaluwarsa sebelum dikonfirmasi.`,
      };
      const archivedExpiredOrder = await archiveAndDeletePaymentSession(runtime, expiredSession, expiredOrder);
      publishPaymentSessionChanged(session.id);
      logWebhookStep("payment expired", {
        orderId: archivedExpiredOrder.id,
        sessionId: session.id,
        status: event.status,
      });
      return;
    }

    await runtime.store.savePaymentSession({
      ...session,
      gatewayStatus: event.status,
    });
    publishPaymentSessionChanged(session.id);
    logWebhookStep("status saved", {
      orderId: order.id,
      sessionId: session.id,
      status: event.status,
    });
  }

  function handleGatewayWebhook(request: Request, response: Response) {
    const payload = resolveWebhookPayload(request);
    logWebhookAccepted(request, payload);

    response.status(200).json({
      ok: true,
      accepted: true,
      provider: runtime.paymentGateway.provider,
      mode: runtime.mode,
    });

    void processGatewayWebhook(payload, request.headers, request.originalUrl).catch((error) => {
      logWebhookError("background processing failed", error, {
        path: request.originalUrl,
        payload: safeJson(payload),
      });
    });
  }

  router.post("/webhook", handleGatewayWebhook);
  router.post("/webhooks/sayabayar", handleGatewayWebhook);
  router.post("/webhooks/pakasir", handleGatewayWebhook);
  router.post("/webhooks/kitapay", handleGatewayWebhook);

  return router;
}
