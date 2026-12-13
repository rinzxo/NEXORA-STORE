import { Router } from "express";
import { calculateCart, createCartItem } from "../data";
import { asyncHandler } from "../lib/async-handler";
import { isOwner, isReseller, resolveRequestAuth } from "../lib/auth";
import {
  applyViewerRoleToProducts,
  buildStockIssueMessage,
  findProduct,
  findStockIssue,
  recalculateCartItems,
  resolveStorefrontViewerRole,
  syncCartItemsWithProducts,
  type Runtime,
} from "../lib/helpers";

export function createCartRouter(runtime: Runtime) {
  const router = Router();

  router.get("/cart", asyncHandler(async (request, response) => {
    const startedAt = performance.now();
    const auth = await resolveRequestAuth(runtime, request);
    const resellerRoute = request.baseUrl.startsWith("/reseller");
    if (resellerRoute && !isReseller(auth) && !isOwner(auth)) {
      response.status(403).json({ message: "Reseller access required" });
      return;
    }
    const [rawProducts, scopedCart] = await Promise.all([
      runtime.store.getProducts(),
      runtime.store.getScopedCart(auth.cartScopeKey),
    ]);
    const viewerRole = resolveStorefrontViewerRole(
      auth.viewerRole,
      resellerRoute ? "reseller" : "public",
    );
    const products = applyViewerRoleToProducts(rawProducts, viewerRole);
    const syncedItems = syncCartItemsWithProducts(scopedCart.items, products);
    const cart = calculateCart(recalculateCartItems(syncedItems), scopedCart.id || `cart-${auth.cartScopeKey}`);
    await runtime.store.setScopedCart(auth.cartScopeKey, cart);
    console.log(
      `[cart] /cart items=${cart.items.length} durationMs=${Math.round(performance.now() - startedAt)}`,
    );
    response.json(cart);
  }));

  router.post("/cart/items", asyncHandler(async (request, response) => {
    const auth = await resolveRequestAuth(runtime, request);
    const resellerRoute = request.baseUrl.startsWith("/reseller");
    if (resellerRoute && !isReseller(auth) && !isOwner(auth)) {
      response.status(403).json({ message: "Reseller access required" });
      return;
    }
    const [rawProducts, scopedCart] = await Promise.all([
      runtime.store.getProducts(),
      runtime.store.getScopedCart(auth.cartScopeKey),
    ]);
    const viewerRole = resolveStorefrontViewerRole(
      auth.viewerRole,
      resellerRoute ? "reseller" : "public",
    );
    const products = applyViewerRoleToProducts(rawProducts, viewerRole);
    const productId = String(request.body.productId ?? "");
    const quantity = Math.max(1, Math.floor(Number(request.body.quantity ?? 1) || 1));
    const product = findProduct(products, productId);

    if (!product) {
      response.status(404).json({ message: "Product not found" });
      return;
    }

    const existingItem = scopedCart.items.find((item) => item.productId === productId);
    const nextQuantity = (existingItem?.quantity ?? 0) + quantity;
    const stockIssue = findStockIssue([{ product, quantity: nextQuantity }]);

    if (stockIssue) {
      response.status(409).json({ message: buildStockIssueMessage(product, nextQuantity) });
      return;
    }

    const nextItems = existingItem
      ? scopedCart.items.map((item) =>
          item.productId === productId
            ? createCartItem(product, item.quantity + quantity)
            : item,
        )
      : [...scopedCart.items, createCartItem(product, quantity)];

    const nextCart = calculateCart(recalculateCartItems(nextItems), scopedCart.id || `cart-${auth.cartScopeKey}`);
    await runtime.store.setScopedCart(auth.cartScopeKey, nextCart);
    response.status(201).json(nextCart);
  }));

  router.patch("/cart/items/:id", asyncHandler(async (request, response) => {
    const auth = await resolveRequestAuth(runtime, request);
    const resellerRoute = request.baseUrl.startsWith("/reseller");
    if (resellerRoute && !isReseller(auth) && !isOwner(auth)) {
      response.status(403).json({ message: "Reseller access required" });
      return;
    }
    const [rawProducts, scopedCart] = await Promise.all([
      runtime.store.getProducts(),
      runtime.store.getScopedCart(auth.cartScopeKey),
    ]);
    const viewerRole = resolveStorefrontViewerRole(
      auth.viewerRole,
      resellerRoute ? "reseller" : "public",
    );
    const products = applyViewerRoleToProducts(rawProducts, viewerRole);
    const currentItem = scopedCart.items.find((item) => item.id === request.params.id);

    if (!currentItem) {
      response.status(404).json({ message: "Cart item not found" });
      return;
    }

    const product = findProduct(products, currentItem.productId);
    if (!product) {
      response.status(404).json({ message: "Product not found" });
      return;
    }

    const quantity = Math.max(1, Math.floor(Number(request.body.quantity ?? 1) || 1));
    const stockIssue = findStockIssue([{ product, quantity }]);

    if (stockIssue) {
      response.status(409).json({ message: buildStockIssueMessage(product, quantity) });
      return;
    }

    const nextItems = scopedCart.items.map((item) =>
      item.id === request.params.id ? createCartItem(product, quantity) : item,
    );
    const nextCart = calculateCart(recalculateCartItems(nextItems), scopedCart.id || `cart-${auth.cartScopeKey}`);

    await runtime.store.setScopedCart(auth.cartScopeKey, nextCart);
    response.json(nextCart);
  }));

  router.delete("/cart/items/:id", asyncHandler(async (request, response) => {
    const auth = await resolveRequestAuth(runtime, request);
    const resellerRoute = request.baseUrl.startsWith("/reseller");
    if (resellerRoute && !isReseller(auth) && !isOwner(auth)) {
      response.status(403).json({ message: "Reseller access required" });
      return;
    }
    const scopedCart = await runtime.store.getScopedCart(auth.cartScopeKey);
    const nextItems = scopedCart.items.filter((item) => item.id !== request.params.id);
    const nextCart = calculateCart(recalculateCartItems(nextItems), scopedCart.id || `cart-${auth.cartScopeKey}`);

    await runtime.store.setScopedCart(auth.cartScopeKey, nextCart);
    response.json(nextCart);
  }));

  return router;
}
