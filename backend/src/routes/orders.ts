import { Router } from "express";
import { asyncHandler } from "../lib/async-handler";
import { resolveRequestAuth, requireSignedInUser } from "../lib/auth";
import { applyProductRating } from "../lib/helpers";
import type { Runtime } from "../lib/helpers";
import {
  normalizeBoundedText,
  parseBoundedPagination,
  setPrivateShortCache,
} from "../lib/request-guards";

const MAX_ORDER_ID_LENGTH = 80;
const MAX_EMAIL_LENGTH = 254;

function serializeOrderListItem<T extends Awaited<ReturnType<Runtime["store"]["getOrders"]>>[number]>(order: T): T {
  return {
    ...order,
    items: order.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
      product: {
        ...item.product,
        description: "",
        outputDescription: null,
      },
    })),
    deliveredAccounts: [],
    deliveredCredentials: [],
    productRatings: [],
    claimedInventoryIds: [],
    lastRecoveryError: null,
  };
}

export function createOrdersRouter(runtime: Runtime) {
  const router = Router();

  router.get("/orders", asyncHandler(async (request, response) => {
    const pagination = parseBoundedPagination(request);
    if (!pagination.ok) {
      response.status(400).json({ message: pagination.message });
      return;
    }

    const auth = await resolveRequestAuth(runtime, request);
    const orders = requireSignedInUser(auth)
      ? await runtime.store.getOrdersByCustomerUserId(auth.user!.uid)
      : await runtime.store.getOrdersByGuestKey(auth.cartScopeKey);
    const sortedOrders = [...orders].sort(
        (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
    );
    const pagedOrders = sortedOrders
      .slice(pagination.offset, pagination.offset + pagination.limit)
      .map((order) => serializeOrderListItem(order));
    setPrivateShortCache(response, 10);
    response.setHeader("x-total-count", String(sortedOrders.length));
    response.json(pagedOrders);
  }));

  router.post("/orders/track", asyncHandler(async (request, response) => {
    const orderIdInput = normalizeBoundedText(request.body.orderId, "orderId", MAX_ORDER_ID_LENGTH);
    if (!orderIdInput.ok) {
      response.status(400).json({ message: orderIdInput.message });
      return;
    }
    const orderId = orderIdInput.value;

    if (!orderId) {
      response.status(400).json({ message: "orderId is required" });
      return;
    }

    const order = await runtime.store.getOrderById(orderId);

    if (!order) {
      response.status(404).json({ message: "Order not found" });
      return;
    }

    response.json(order);
  }));

  router.get("/orders/:id", asyncHandler(async (request, response) => {
    const orderIdInput = normalizeBoundedText(request.params.id, "orderId", MAX_ORDER_ID_LENGTH);
    if (!orderIdInput.ok || !orderIdInput.value) {
      response.status(400).json({ message: orderIdInput.ok ? "orderId is required" : orderIdInput.message });
      return;
    }
    const orderId = orderIdInput.value;
    const order = await runtime.store.getOrderById(orderId);

    if (!order) {
      response.status(404).json({ message: "Order not found" });
      return;
    }

    response.json(order);
  }));

  router.post("/orders/:id/ratings", asyncHandler(async (request, response) => {
    const orderIdInput = normalizeBoundedText(request.params.id, "orderId", MAX_ORDER_ID_LENGTH);
    const productIdInput = normalizeBoundedText(request.body.productId, "productId", 80);
    if (!orderIdInput.ok || !productIdInput.ok) {
      response.status(400).json({ message: orderIdInput.ok ? productIdInput.message : orderIdInput.message });
      return;
    }
    const orderId = orderIdInput.value;
    const productId = productIdInput.value;
    const rating = Math.max(1, Math.min(5, Math.floor(Number(request.body.rating) || 0)));

    if (!orderId || !productId || !rating) {
      response.status(400).json({ message: "orderId, productId, and rating are required" });
      return;
    }

    const order = await runtime.store.getOrderById(orderId);
    if (!order) {
      response.status(404).json({ message: "Order not found" });
      return;
    }

    if (order.status !== "success") {
      response.status(409).json({ message: "Product rating is only available after a successful order." });
      return;
    }

    if (order.orderType === "reseller_upgrade" || order.orderType === "reseller_deposit") {
      response.status(409).json({ message: "Rating tidak tersedia untuk jenis order ini." });
      return;
    }

    if (runtime.mode === "sandbox" || order.mode === "sandbox") {
      response.status(409).json({ message: "Sandbox orders cannot submit live product ratings." });
      return;
    }

    const boughtProduct = order.items.some((item) => item.productId === productId);
    if (!boughtProduct) {
      response.status(400).json({ message: "This product was not part of the selected order." });
      return;
    }

    if ((order.productRatings ?? []).some((entry) => entry.productId === productId)) {
      response.status(409).json({ message: "This product has already been rated for the selected order." });
      return;
    }

    const result = await applyProductRating(runtime, order, productId, rating);
    response.json(result);
  }));

  return router;
}
