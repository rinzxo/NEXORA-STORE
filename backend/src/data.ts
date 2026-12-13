import type {
  Cart,
  CartItem,
  Category,
  InventoryAccount,
  Order,
  PaymentProof,
  PaymentSession,
  Product,
  QrisSource,
} from "./types";

export const categories: Category[] = [
  { id: "all", name: "All Products", slug: "all" },
  { id: "streaming", name: "Streaming", slug: "streaming" },
  { id: "music", name: "Music", slug: "music" },
  { id: "productivity", name: "Productivity", slug: "productivity" },
  { id: "video", name: "Video", slug: "video" },
];

export const products: Product[] = [
  {
    id: "netflix-premium",
    name: "Netflix Premium",
    category: "streaming",
    sellerName: "Nexora Direct",
    price: 12.9,
    costPrice: 0,
    modal: 0,
    compareAtPrice: 16.5,
    resellerPrice: 10.9,
    billingPeriod: "month",
    deliverySpeed: "1-3 min",
    stockStatus: "ready",
    stockCount: 1,
    rating: 4.9,
    reviewCount: 192,
    purchaseCount: 684,
    featured: true,
    highlight: "Best Seller",
    iconKey: "tv",
    description: "4K profile access with automated provisioning and quick dashboard delivery.",
    outputDescription: null,
  },
  {
    id: "spotify-family",
    name: "Spotify Family",
    category: "music",
    sellerName: "Nexora Audio Hub",
    price: 6.4,
    costPrice: 0,
    modal: 0,
    compareAtPrice: 9.2,
    resellerPrice: 5.4,
    billingPeriod: "month",
    deliverySpeed: "under 2 min",
    stockStatus: "ready",
    stockCount: 1,
    rating: 4.8,
    reviewCount: 146,
    purchaseCount: 521,
    featured: true,
    highlight: "Fast Delivery",
    iconKey: "headphones",
    description: "Ad-free music streaming with invite onboarding and instant proof-based approval.",
    outputDescription: null,
  },
  {
    id: "canva-pro",
    name: "Canva Pro",
    category: "productivity",
    sellerName: "Creator Desk",
    price: 8.5,
    costPrice: 0,
    modal: 0,
    compareAtPrice: 12,
    resellerPrice: 7.2,
    billingPeriod: "month",
    deliverySpeed: "3-5 min",
    stockStatus: "limited",
    stockCount: 0,
    rating: 4.7,
    reviewCount: 88,
    purchaseCount: 274,
    featured: false,
    highlight: "Limited Slots",
    iconKey: "sparkles",
    description: "Premium design tools, brand kit access, and team-ready creative templates.",
    outputDescription: null,
  },
  {
    id: "youtube-premium",
    name: "YouTube Premium",
    category: "video",
    sellerName: "Nexora Media",
    price: 7.2,
    costPrice: 0,
    modal: 0,
    compareAtPrice: 10.1,
    resellerPrice: 6.1,
    billingPeriod: "month",
    deliverySpeed: "under 3 min",
    stockStatus: "ready",
    stockCount: 1,
    rating: 4.8,
    reviewCount: 102,
    purchaseCount: 409,
    featured: false,
    highlight: "No Waiting",
    iconKey: "play",
    description: "Ad-free viewing, background play, and managed access after verification.",
    outputDescription: null,
  },
];

function lineTotal(product: Product, quantity: number) {
  return Number((product.price * quantity).toFixed(2));
}

export function createCartItem(product: Product, quantity: number): CartItem {
  return {
    id: `item-${product.id}`,
    productId: product.id,
    quantity,
    lineTotal: lineTotal(product, quantity),
    product,
  };
}

export function calculateCart(items: CartItem[], cartId = "cart-nexora-demo"): Cart {
  const subtotal = Number(items.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2));
  const serviceFee = 0;
  const total = subtotal;

  return {
    id: cartId,
    items,
    subtotal,
    serviceFee,
    total,
  };
}

export function buildInitialCart(cartId?: string) {
  return calculateCart([], cartId);
}

export function buildSeedQrisSources(): QrisSource[] {
  return [];
}

export function buildSeedInventory(): InventoryAccount[] {
  return [];
}

export function buildSeedOrders(): Order[] {
  return [];
}

export function buildSeedSessions(): PaymentSession[] {
  return [];
}

export function buildSeedProofs(): PaymentProof[] {
  return [];
}

export function buildSeedProducts(): Product[] {
  return [];
}
