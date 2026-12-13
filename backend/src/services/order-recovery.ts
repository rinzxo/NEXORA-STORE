import { finalizeSuccessfulOrder, isRecoverableVerifiedOrder, persistOrder, type Runtime } from "../lib/helpers";
import { normalizeOrder } from "../lib/order-state";
import type { Order, PaymentProof, PaymentSession } from "../types";

const OCR_STALE_MS = 5 * 60 * 1000;
const RECOVERY_INTERVAL_MS = Number(process.env.ORDER_RECOVERY_INTERVAL_MS ?? 5 * 60 * 1000);
const EXPIRED_CONTACT_ADMIN_MESSAGE =
  "Waktu pembayaran sudah habis. Sesi pembayaran lama tidak berlaku lagi. Hubungi admin jika masih butuh bantuan.";

function isOrderRecoveryEnabled() {
  const value = String(process.env.ORDER_RECOVERY_ENABLED ?? "").trim().toLowerCase();
  return ["1", "true", "yes", "on", "enabled"].includes(value);
}

export type RecoveryPreview = {
  staleOcrOrderIds: string[];
  expiredOrderIds: string[];
  autoRecoverOrderIds: string[];
  emailRetryOrderIds: string[];
};

export type RecoveryRunResult = {
  preview: RecoveryPreview;
  processedOrderIds: string[];
  succeededOrderIds: string[];
  failed: Array<{ orderId: string; message: string }>;
};

function isExpired(session: PaymentSession) {
  return new Date(session.expiresAt).getTime() < Date.now();
}

function resolveOcrReferenceTime(session: PaymentSession, proof: PaymentProof | null) {
  const candidates = [
    proof?.verifiedAt ?? null,
    proof?.createdAt ?? null,
    session.createdAt,
  ]
    .map((value) => (value ? new Date(value).getTime() : Number.NaN))
    .filter((value) => Number.isFinite(value));

  return candidates.length > 0 ? Math.max(...candidates) : Number.NaN;
}

function isStaleOcr(session: PaymentSession, proof: PaymentProof | null) {
  if (session.status !== "ocr_checking") {
    return false;
  }

  const referenceTime = resolveOcrReferenceTime(session, proof);
  if (!Number.isFinite(referenceTime)) {
    return false;
  }

  return Date.now() - referenceTime >= OCR_STALE_MS;
}

function isProofRecoverable(session: PaymentSession, proof: PaymentProof | null, order: Order) {
  if (order.status === "success" && order.emailSentAt == null) {
    return false;
  }

  return isRecoverableVerifiedOrder(session, proof, order);
}

export async function previewOrderRecovery(runtime: Runtime): Promise<RecoveryPreview> {
  const [orders, paymentSessions, paymentProofs] = await Promise.all([
    runtime.store.getOrders(),
    runtime.store.getPaymentSessions(),
    runtime.store.getPaymentProofs(),
  ]);
  const sessionByOrderId = new Map(paymentSessions.map((session) => [session.orderId, session] as const));
  const proofByOrderId = new Map(paymentProofs.map((proof) => [proof.orderId, proof] as const));

  const staleOcrOrderIds: string[] = [];
  const expiredOrderIds: string[] = [];
  const autoRecoverOrderIds: string[] = [];
  const emailRetryOrderIds: string[] = [];

  for (const rawOrder of orders) {
    const order = normalizeOrder(rawOrder);
    const session = sessionByOrderId.get(order.id);
    const proof = proofByOrderId.get(order.id) ?? null;

    if (!session) {
      continue;
    }

    if (isStaleOcr(session, proof) && order.status !== "success") {
      staleOcrOrderIds.push(order.id);
      continue;
    }

    if (
      isExpired(session) &&
      !["payment_verified", "needs_review", "rejected_proof", "failed_verification", "expired"].includes(session.status) &&
      !["success", "refund", "needs_review", "rejected_proof", "expired"].includes(order.status)
    ) {
      expiredOrderIds.push(order.id);
      continue;
    }

    if (order.status === "success" && !order.emailSentAt && (order.deliveredAccounts.length > 0 || order.deliveredCredentials.length > 0)) {
      emailRetryOrderIds.push(order.id);
      continue;
    }

    if (order.status !== "success" && isProofRecoverable(session, proof, order)) {
      autoRecoverOrderIds.push(order.id);
    }
  }

  return {
    staleOcrOrderIds,
    expiredOrderIds,
    autoRecoverOrderIds,
    emailRetryOrderIds,
  };
}

async function loadRecoveryTuple(runtime: Runtime, orderId: string) {
  const order = await runtime.store.getOrderById(orderId);
  if (!order) {
    return null;
  }

  const session = order.paymentSessionId
    ? await runtime.store.getPaymentSessionById(order.paymentSessionId)
    : null;
  const proof = order.proofId
    ? await runtime.store.getPaymentProofById(order.proofId)
    : await runtime.store.getPaymentProofByOrderId(order.id);

  if (!session) {
    return null;
  }

  return {
    order: normalizeOrder(order),
    session,
    proof,
  };
}

async function getOrderCart(runtime: Runtime, order: Order) {
  return order.cartId.startsWith("cart-")
    ? runtime.store.getScopedCart(order.cartId.slice(5))
    : runtime.store.getCart();
}

export async function runOrderRecovery(runtime: Runtime): Promise<RecoveryRunResult> {
  const preview = await previewOrderRecovery(runtime);
  const processedOrderIds: string[] = [];
  const succeededOrderIds: string[] = [];
  const failed: Array<{ orderId: string; message: string }> = [];

  for (const orderId of preview.staleOcrOrderIds) {
    try {
      const tuple = await loadRecoveryTuple(runtime, orderId);
      if (!tuple || !tuple.proof) {
        continue;
      }

      const session: PaymentSession = {
        ...tuple.session,
        status: "needs_review",
        reviewStatus: "needs_review",
      };
      const proof: PaymentProof = {
        ...tuple.proof,
        reviewStatus: "needs_review",
        verificationResult: tuple.proof.verificationResult === "pending" ? "needs_review" : tuple.proof.verificationResult,
      };
      const order: Order = {
        ...tuple.order,
        status: "needs_review",
        verificationStatus: "needs_review",
        verificationMessage: "Verifikasi otomatis terlalu lama, jadi transaksi dipindahkan ke review manual admin.",
        fulfillmentStatus: tuple.order.fulfillmentStatus === "delivered" ? "delivered" : "pending",
      };

      await Promise.all([
        runtime.store.savePaymentSession(session),
        runtime.store.savePaymentProof(proof),
        persistOrder(runtime, order),
      ]);
      processedOrderIds.push(orderId);
      succeededOrderIds.push(orderId);
    } catch (error) {
      failed.push({ orderId, message: error instanceof Error ? error.message : "Unknown recovery error" });
    }
  }

  for (const orderId of preview.expiredOrderIds) {
    try {
      const tuple = await loadRecoveryTuple(runtime, orderId);
      if (!tuple) {
        continue;
      }

      await runtime.store.releaseReservedInventoryForOrder(orderId);
      const session: PaymentSession = {
        ...tuple.session,
        status: "expired",
      };
      const order: Order = {
        ...tuple.order,
        status: "expired",
        verificationStatus: "failed_verification",
        verificationMessage: EXPIRED_CONTACT_ADMIN_MESSAGE,
        fulfillmentStatus: "failed",
        claimedInventoryIds: [],
      };

      await Promise.all([
        runtime.store.savePaymentSession(session),
        persistOrder(runtime, order),
      ]);
      processedOrderIds.push(orderId);
      succeededOrderIds.push(orderId);
    } catch (error) {
      failed.push({ orderId, message: error instanceof Error ? error.message : "Unknown recovery error" });
    }
  }

  for (const orderId of [...preview.autoRecoverOrderIds, ...preview.emailRetryOrderIds]) {
    try {
      const tuple = await loadRecoveryTuple(runtime, orderId);
      if (!tuple || !tuple.proof) {
        continue;
      }

      const currentCart = await getOrderCart(runtime, tuple.order);
      await finalizeSuccessfulOrder(runtime, currentCart, tuple.session, tuple.order, tuple.proof);
      processedOrderIds.push(orderId);
      succeededOrderIds.push(orderId);
    } catch (error) {
      failed.push({ orderId, message: error instanceof Error ? error.message : "Unknown recovery error" });
    }
  }

  return {
    preview,
    processedOrderIds,
    succeededOrderIds,
    failed,
  };
}

export function startOrderRecovery(runtime: Runtime) {
  if (!isOrderRecoveryEnabled()) {
    return {
      unref() {
        return undefined;
      },
    };
  }

  void runOrderRecovery(runtime).catch((error) => {
    console.error(`[recovery:${runtime.mode}] startup recovery failed`, error);
  });

  return setInterval(() => {
    void runOrderRecovery(runtime).catch((error) => {
      console.error(`[recovery:${runtime.mode}] scheduled recovery failed`, error);
    });
  }, RECOVERY_INTERVAL_MS);
}
