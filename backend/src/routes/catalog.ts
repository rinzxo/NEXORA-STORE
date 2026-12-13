import { Router } from "express";
import { categories } from "../data";
import { GUEST_VIEWER_ROLE, isOwner, isReseller, resolveRequestAuth } from "../lib/auth";
import {
  applyViewerRoleToProducts,
  resolveStorefrontViewerRole,
  serializeError,
  type Runtime,
} from "../lib/helpers";
import {
  normalizeBoundedText,
  parseBoundedPagination,
  setPrivateShortCache,
} from "../lib/request-guards";
import type { Category, Product, StorefrontBootstrap, ViewerRole } from "../types";

function buildCatalogCategories(products: Product[]): Category[] {
  const categoryMap = new Map<string, Category>();

  for (const category of categories) {
    categoryMap.set(category.slug, category);
  }

  for (const product of products) {
    const slug = String(product.category ?? "").trim().toLowerCase();
    if (!slug || slug === "all" || categoryMap.has(slug)) {
      continue;
    }

    categoryMap.set(slug, {
      id: slug,
      slug,
      name: slug
        .split("-")
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" "),
    });
  }

  return [
    categoryMap.get("all") ?? { id: "all", slug: "all", name: "All Products" },
    ...[...categoryMap.values()].filter((category) => category.slug !== "all"),
  ];
}

function getVisibleProducts(products: Product[]) {
  return products.filter((product) => product.active !== false);
}

const productNameCollator = new Intl.Collator("id-ID", {
  numeric: true,
  sensitivity: "base",
});

function sortProductsByName(products: Product[]) {
  return [...products].sort((left, right) => {
    const nameComparison = productNameCollator.compare(left.name, right.name);
    return nameComparison || productNameCollator.compare(left.id, right.id);
  });
}

function serializeCatalogProduct(product: Product): Product {
  return {
    id: product.id,
    name: product.name,
    category: product.category,
    sellerName: product.sellerName,
    active: product.active,
    price: product.price,
    costPrice: product.costPrice ?? null,
    modal: product.modal ?? null,
    compareAtPrice: product.compareAtPrice,
    billingPeriod: product.billingPeriod,
    deliverySpeed: product.deliverySpeed,
    stockStatus: product.stockStatus,
    stockCount: product.stockCount,
    rating: product.rating,
    reviewCount: product.reviewCount,
    purchaseCount: product.purchaseCount,
    resellerPrice: product.resellerPrice ?? null,
    featured: product.featured,
    highlight: product.highlight,
    iconKey: product.iconKey,
    productLogoUrl: product.productLogoUrl ?? null,
    description: product.description,
    stockSource: product.stockSource ?? "database",
    apiProductId: product.apiProductId ?? null,
  };
}

function paginateProducts(products: Product[], offset: number, limit: number) {
  return products.slice(offset, offset + limit).map(serializeCatalogProduct);
}

export function createCatalogRouter(runtime: Runtime, audience: "public" | "reseller" = "public") {
  const router = Router();

  function mergeManualStatWithLiveCount(manualValue: number | null | undefined, liveValue: number) {
    const normalizedManualValue =
      typeof manualValue === "number" && Number.isFinite(manualValue)
        ? Math.max(0, Math.floor(manualValue))
        : null;

    const normalizedLiveValue = Math.max(0, Math.floor(liveValue));

    if (normalizedManualValue == null) {
      return normalizedLiveValue;
    }

    return normalizedManualValue + normalizedLiveValue;
  }

  router.get("/categories", (request, response) => {
    void (async () => {
      const auth = await resolveRequestAuth(runtime, request);
      if (audience === "reseller" && !isReseller(auth) && !isOwner(auth)) {
        response.status(403).json({ message: "Reseller access required" });
        return;
      }
      const viewerRole: ViewerRole =
        audience === "reseller" ? "reseller" : GUEST_VIEWER_ROLE;
      const products = getVisibleProducts(
        applyViewerRoleToProducts(await runtime.store.getProducts(), viewerRole),
      );
      setPrivateShortCache(response, 30);
      response.json(buildCatalogCategories(products));
    })().catch((error) => {
      response.status(500).json({ message: serializeError(error) });
    });
  });

  router.get("/storefront/bootstrap", (request, response) => {
    void (async () => {
      const startedAt = performance.now();
      const auth = await resolveRequestAuth(runtime, request);
      if (audience === "reseller" && !isReseller(auth) && !isOwner(auth)) {
        response.status(403).json({ message: "Reseller access required" });
        return;
      }
      const pagination = parseBoundedPagination(request);
      if (!pagination.ok) {
        response.status(400).json({ message: pagination.message });
        return;
      }
      const viewerRole: ViewerRole = resolveStorefrontViewerRole(auth.viewerRole, audience);
      const [homeCms, rawProducts, cart, orderCount, visitorCount] = await Promise.all([
        runtime.store.getHomeCmsConfig(),
        runtime.store.getProducts(),
        runtime.store.getScopedCart(auth.cartScopeKey),
        runtime.store.getOrderCount(),
        runtime.store.getVisitorCount(),
      ]);
      const products = sortProductsByName(getVisibleProducts(applyViewerRoleToProducts(rawProducts, viewerRole)));
      const catalogCategories = buildCatalogCategories(products);
      const activeCategoryCount = Math.max(catalogCategories.filter((category) => category.slug !== "all").length, 0);

      const payload: StorefrontBootstrap = {
        categories: catalogCategories,
        products: paginateProducts(products, pagination.offset, pagination.limit),
        cart,
        viewerRole,
        stats: {
          orderCount: mergeManualStatWithLiveCount(homeCms.stats.orderCount, orderCount),
          productCount: homeCms.stats.productCount ?? products.length,
          activeCategoryCount: homeCms.stats.activeCategoryCount ?? activeCategoryCount,
          visitorCount,
        },
        homeCms,
      };

      console.log(
        `[catalog] /storefront/bootstrap products=${payload.products.length}/${products.length} cartItems=${cart.items.length} orderCount=${orderCount} durationMs=${Math.round(performance.now() - startedAt)}`,
      );
      setPrivateShortCache(response, 15);
      response.setHeader("x-total-count", String(products.length));
      response.json(payload);
    })().catch((error) => {
      response.status(500).json({ message: serializeError(error) });
    });
  });

  router.get("/products", (request, response) => {
    void (async () => {
      const startedAt = performance.now();
      const auth = await resolveRequestAuth(runtime, request);
      if (audience === "reseller" && !isReseller(auth) && !isOwner(auth)) {
        response.status(403).json({ message: "Reseller access required" });
        return;
      }
      const pagination = parseBoundedPagination(request);
      if (!pagination.ok) {
        response.status(400).json({ message: pagination.message });
        return;
      }
      const queryInput = normalizeBoundedText(request.query.q, "q");
      const categoryInput = normalizeBoundedText(request.query.category, "category");
      if (!queryInput.ok || !categoryInput.ok) {
        response.status(400).json({ message: queryInput.ok ? categoryInput.message : queryInput.message });
        return;
      }
      const viewerRole: ViewerRole = resolveStorefrontViewerRole(auth.viewerRole, audience);
      const products = sortProductsByName(getVisibleProducts(
        applyViewerRoleToProducts(await runtime.store.getProducts(), viewerRole),
      ));
      const query = queryInput.value.toLowerCase();
      const category = categoryInput.value.toLowerCase();

      const filtered = products.filter((product) => {
        const matchesQuery =
          !query ||
          product.name.toLowerCase().includes(query) ||
          product.description.toLowerCase().includes(query) ||
          product.sellerName.toLowerCase().includes(query);
        const matchesCategory = !category || category === "all" || product.category === category;

        return matchesQuery && matchesCategory;
      });

      const pageItems = paginateProducts(filtered, pagination.offset, pagination.limit);
      console.log(
        `[catalog] /products q="${query}" category="${category || "all"}" count=${pageItems.length}/${filtered.length} source=cache-backed durationMs=${Math.round(performance.now() - startedAt)}`,
      );
      setPrivateShortCache(response, 15);
      response.setHeader("x-total-count", String(filtered.length));
      response.json(pageItems);
    })().catch((error) => {
      response.status(500).json({ message: serializeError(error) });
    });
  });

  router.post("/storefront/visit", (_request, response) => {
    void (async () => {
      const visitorCount = await runtime.store.incrementVisitorCount();
      response.json({ visitorCount });
    })().catch((error) => {
      response.status(500).json({ message: serializeError(error) });
    });
  });

  return router;
}
