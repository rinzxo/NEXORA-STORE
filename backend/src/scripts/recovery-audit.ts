import { createRuntime } from "../services/runtime";
import { previewOrderRecovery } from "../services/order-recovery";

async function main() {
  const mode = process.argv[2] === "sandbox" ? "sandbox" : "production";
  const runtime = createRuntime(mode);
  const state = await runtime.store.getState();
  const preview = await previewOrderRecovery(runtime);

  const verifiedButNotSuccess = state.orders
    .filter((order) => order.status === "payment_verified" || order.status === "delivery_in_progress")
    .filter((order) => order.status !== "success")
    .map((order) => ({
      orderId: order.id,
      status: order.status,
      fulfillmentStatus: order.fulfillmentStatus,
      deliveryStatus: order.deliveryStatus,
      paymentSessionId: order.paymentSessionId,
      proofId: order.proofId,
      claimedInventoryIds: order.claimedInventoryIds,
      lastRecoveryError: order.lastRecoveryError,
    }));

  const successWithoutDelivery = state.orders
    .filter((order) => order.status === "success")
    .filter((order) => (order.deliveredCredentials?.length ?? 0) === 0 && (order.deliveredAccounts?.length ?? 0) === 0)
    .map((order) => ({
      orderId: order.id,
      paymentSessionId: order.paymentSessionId,
      proofId: order.proofId,
      emailSentAt: order.emailSentAt,
      fulfillmentStatus: order.fulfillmentStatus,
    }));

  const unavailableOrders = state.orders
    .filter((order) => order.deliveryStatus === "unavailable")
    .map((order) => ({
      orderId: order.id,
      status: order.status,
      fulfillmentStatus: order.fulfillmentStatus,
      lastRecoveryError: order.lastRecoveryError,
      claimedInventoryIds: order.claimedInventoryIds,
    }));

  console.log(JSON.stringify({
    mode,
    generatedAt: new Date().toISOString(),
    preview,
    verifiedButNotSuccess,
    successWithoutDelivery,
    unavailableOrders,
  }, null, 2));
}

void main().catch((error) => {
  console.error("Recovery audit failed:", error);
  process.exit(1);
});
