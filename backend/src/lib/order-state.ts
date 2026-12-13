import type { Order, OrderFulfillmentStatus } from "../types";

export function inferFulfillmentStatus(order: Pick<Order, "status" | "deliveryStatus" | "deliveredCredentials">) {
  if (order.status === "refund") {
    return "failed" as OrderFulfillmentStatus;
  }

  if (order.deliveryStatus === "delivered" || (order.deliveredCredentials?.length ?? 0) > 0) {
    return "delivered" as OrderFulfillmentStatus;
  }

  if (order.deliveryStatus === "delivery_in_progress" || order.status === "delivery_in_progress") {
    return "delivering" as OrderFulfillmentStatus;
  }

  if (order.deliveryStatus === "unavailable") {
    return "failed" as OrderFulfillmentStatus;
  }

  if (order.status === "payment_verified") {
    return "pending" as OrderFulfillmentStatus;
  }

  return "pending" as OrderFulfillmentStatus;
}

export function normalizeOrder(order: Order): Order {
  return {
    ...order,
    fulfillmentStatus: order.fulfillmentStatus ?? inferFulfillmentStatus(order),
    claimedInventoryIds: Array.isArray(order.claimedInventoryIds) ? order.claimedInventoryIds : [],
    recoveryAttemptCount: Number.isFinite(order.recoveryAttemptCount) ? order.recoveryAttemptCount : 0,
    lastRecoveryError: order.lastRecoveryError ?? null,
    lastRecoveryAt: order.lastRecoveryAt ?? null,
    voucherUsageRecordedAt: order.voucherUsageRecordedAt ?? null,
    purchaseCountRecordedAt: order.purchaseCountRecordedAt ?? null,
    depositTopUpAmount: order.depositTopUpAmount ?? null,
    depositCreditedAt: order.depositCreditedAt ?? null,
    depositDeductedAmount: order.depositDeductedAmount ?? null,
    depositRefundedAt: order.depositRefundedAt ?? null,
    paymentSessionArchive: order.paymentSessionArchive ?? null,
  };
}
