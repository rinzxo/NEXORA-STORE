"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import nexoraLogoTypo from "@/assets/logo/Nexora Logo + Typograph.png";
import {
  SealCheck as BadgeCheck,
  CaretDown as ChevronDown,
  CaretRight as ChevronRight,
  Clock as Clock3,
  Flame,
  Headphones,
  Image as ImageIcon,
  MonitorPlay,
  MusicNote as Music,
  Package as Package2,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  MagnifyingGlass as Search,
  Shapes,
  ShoppingCart,
  Storefront as Store,
  Television as Tv,
  WhatsappLogo,
  X,
} from "@phosphor-icons/react";
import { SkeletonBlock } from "@/components/loading-ui";
import { StorefrontNav } from "@/components/storefront-nav";
import { Badge, Button, Card, Input } from "@/components/ui/primitives";
import { addCartItem, getStorefrontBootstrap } from "@/lib/api";
import { resolveProductLogoUrl } from "@/lib/product-logos";
import type { Cart, Category, Product, StoreMode, HomeCmsConfig, StorefrontBootstrap } from "@/lib/types";
import {
  clearCheckoutSelection,
  cn,
  formatCurrency,
  normalizeQuantity,
  saveDirectCheckoutDraft,
  sanitizeImageUrl,
  sanitizeSafeHref,
} from "@/lib/utils";

const sortOptions = [
  { value: "name-asc", label: "Abjad A-Z" },
  { value: "featured", label: "Rekomendasi" },
  { value: "price-asc", label: "Harga terendah" },
  { value: "price-desc", label: "Harga tertinggi" },
  { value: "rating", label: "Rating terbaik" },
  { value: "reviews", label: "Ulasan terbanyak" },
] as const;

type SortValue = (typeof sortOptions)[number]["value"];
type ModalAction = "add" | "buy";
const STOREFRONT_BOOTSTRAP_INVALIDATION_KEY = "nexora-storefront-bootstrap-invalidated-at";
const STOREFRONT_BOOTSTRAP_INVALIDATION_EVENT = "nexora:storefront-bootstrap-invalidated";
const productNameCollator = new Intl.Collator("id-ID", {
  numeric: true,
  sensitivity: "base",
});

function compareProductsByName(left: Product, right: Product) {
  const nameComparison = productNameCollator.compare(left.name, right.name);
  return nameComparison || productNameCollator.compare(left.id, right.id);
}

function buildStockWarningMessage(product: Product, quantity: number) {
  if (product.stockCount < 1) {
    return `Stok ${product.name} sedang habis, jadi produk ini belum bisa ditambahkan ke keranjang atau dilanjutkan ke checkout.`;
  }

  return `Stok ${product.name} saat ini hanya ${product.stockCount}. Jumlah ${quantity} belum bisa diproses.`;
}

function useImageBrightness(imageUrl: string | null): "dark" | "light" | null {
  const [brightness, setBrightness] = useState<"dark" | "light" | null>(null);

  useEffect(() => {
    if (!imageUrl) {
      setBrightness(null);
      return;
    }
    const img = new window.Image();
    img.crossOrigin = "Anonymous";
    img.src = imageUrl;
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);

        // Sample the left side where text usually is
        const sampleWidth = Math.floor(img.width * 0.4);
        const imageData = ctx.getImageData(0, 0, sampleWidth, img.height);
        const data = imageData.data;

        let r, g, b, avg;
        let colorSum = 0;

        for (let x = 0, len = data.length; x < len; x += 4) {
          r = data[x];
          g = data[x + 1];
          b = data[x + 2];
          avg = Math.floor((r + g + b) / 3);
          colorSum += avg;
        }

        const pixelsCount = sampleWidth * img.height;
        const averageBrightness = Math.floor(colorSum / pixelsCount);
        // 128 is the middle, but we prefer light text for mid-dark backgrounds
        setBrightness(averageBrightness > 140 ? "light" : "dark");
      } catch (e) {
        console.warn("Could not calculate image brightness, defaulting to null", e);
        setBrightness(null);
      }
    };
  }, [imageUrl]);

  return brightness;
}

const MARKETING_BASE_BUYERS = 1480;

// Deterministic per-product marketing baseline so cards never show 0 sold while still growing with live orders.
function getDisplayedSoldCount(product: Product): number {
  let hash = 0;
  for (let index = 0; index < product.id.length; index += 1) {
    hash = (hash * 31 + product.id.charCodeAt(index)) >>> 0;
  }
  const baseSold = 48 + (hash % 240);
  const liveSold = typeof product.purchaseCount === "number" && product.purchaseCount > 0 ? product.purchaseCount : 0;
  return baseSold + liveSold;
}

function getProductIcon(iconKey: string) {
  switch (iconKey) {
    case "tv":
      return Tv;
    case "headphones":
      return Headphones;
    case "sparkles":
      return Package2;
    case "play":
      return Play;
    default:
      return Store;
  }
}

function ProductCard({
  product,
  onOpenModal,
}: {
  product: Product;
  onOpenModal: (product: Product, preferredAction: ModalAction) => void;
}) {
  const hasDiscount = product.compareAtPrice > product.price;
  const isOutOfStock = product.stockCount < 1;
  const ProductIcon = getProductIcon(product.iconKey);
  const logoUrl = resolveProductLogoUrl(product);
  const discount = hasDiscount
    ? Math.max(0, Math.round(((product.compareAtPrice - product.price) / product.compareAtPrice) * 100))
    : 0;

  return (
    <Card
      as="article"
      className={cn(
        "group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#131317] transition-colors duration-200 hover:border-red-500/45",
        isOutOfStock && "opacity-65 saturate-50",
      )}
    >
      {/* Top Visual Banner */}
      <div
        className={cn(
          "relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden border-b border-white/10 bg-[radial-gradient(circle_at_50%_20%,rgba(220,38,38,0.22),rgba(17,17,21,0.98)_72%)] p-4",
          isOutOfStock && "bg-[radial-gradient(circle_at_50%_20%,rgba(113,113,122,0.16),rgba(17,17,21,0.98)_72%)]",
        )}
      >
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,transparent_40%,rgba(9,9,11,0.75)_100%)]" />

        {/* Top-Right Status / Promo Pill */}
        <span
          className={cn(
            "absolute right-2.5 top-2.5 z-10 rounded-md px-2 py-0.5 text-[10px] font-black uppercase tracking-wider",
            isOutOfStock
              ? "bg-zinc-700 text-zinc-200"
              : hasDiscount
                ? "bg-red-600 text-white"
                : "bg-red-600/90 text-white",
          )}
        >
          {isOutOfStock ? "HABIS" : hasDiscount ? `-${discount}%` : "READY"}
        </span>

        {/* Centered Product Visual */}
        <div className="relative z-[1] flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-[#0c0c10] p-3 transition-transform duration-200 group-hover:scale-105 sm:h-20 sm:w-20">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={product.name}
              width={80}
              height={80}
              className="h-full w-full object-contain"
            />
          ) : (
            <ProductIcon aria-hidden="true" className="h-8 w-8 text-red-400 sm:h-10 sm:w-10" />
          )}
        </div>
      </div>

      {/* Card Body */}
      <div className="flex flex-1 flex-col justify-between p-3 sm:p-4">
        <div>
          <span className="inline-block max-w-full truncate rounded-md border border-red-500/20 bg-red-600/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-red-400">
            {product.category}
          </span>
          <h3 className="mt-2 line-clamp-2 text-xs font-extrabold leading-snug text-white sm:text-sm">
            {product.name}
          </h3>
          <p className="mt-1 line-clamp-2 min-h-[2rem] text-[11px] leading-relaxed text-zinc-400 sm:min-h-[2.25rem] sm:text-xs">
            {product.description}
          </p>
        </div>

        <div className="mt-3 border-t border-white/10 pt-2.5">
          {/* Stock & Sold Meta */}
          <div className="flex items-center justify-between gap-2 text-[10px] font-semibold sm:text-[11px]">
            <span
              className={cn(
                "inline-flex items-center gap-1.5",
                product.stockCount > 3
                  ? "text-green-400"
                  : product.stockCount > 0
                    ? "text-amber-400"
                    : "text-zinc-500",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  product.stockCount > 3
                    ? "bg-green-400"
                    : product.stockCount > 0
                      ? "bg-amber-400"
                      : "bg-zinc-500",
                )}
              />
              {product.stockCount > 0 ? `Stok ${product.stockCount}` : "Stok Habis"}
            </span>
            <span className="truncate text-zinc-400">
              {getDisplayedSoldCount(product).toLocaleString("id-ID")} Terjual
            </span>
          </div>

          {/* Price */}
          <div className="mt-2 flex flex-wrap items-baseline gap-1.5">
            <p className="truncate text-sm font-black tracking-tight text-white sm:text-lg">
              {formatCurrency(product.price)}
            </p>
            {hasDiscount ? (
              <span className="text-[10px] font-medium text-zinc-500 line-through sm:text-xs">
                {formatCurrency(product.compareAtPrice)}
              </span>
            ) : null}
          </div>

          {/* Action Row */}
          <div className="mt-3 flex items-center gap-1.5">
            <button
              type="button"
              disabled={isOutOfStock}
              onClick={() => onOpenModal(product, "buy")}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-red-600 px-3 text-xs font-extrabold text-white transition hover:bg-red-500 active:bg-red-700 disabled:bg-zinc-800 disabled:text-zinc-500"
            >
              {isOutOfStock ? "Stok Habis" : "Beli Sekarang"}
            </button>
            <button
              type="button"
              disabled={isOutOfStock}
              onClick={() => onOpenModal(product, "add")}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#1a1a20] text-zinc-200 transition hover:border-red-500/40 hover:bg-red-600/15 hover:text-red-400 active:bg-red-600/25 disabled:opacity-40"
              aria-label={`Tambah ${product.name} ke keranjang`}
            >
              <ShoppingCart aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </Card>
  );
}

function MarketplaceSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
      {Array.from({ length: 8 }).map((_, index) => (
        <div key={index} className="overflow-hidden rounded-2xl border border-white/10 bg-[#131317] p-3">
          <SkeletonBlock className="aspect-[16/10] w-full rounded-xl bg-white/5" />
          <SkeletonBlock className="mt-3 h-4 w-16 bg-white/5" />
          <SkeletonBlock className="mt-2 h-4 w-full bg-white/5" />
          <SkeletonBlock className="mt-2 h-3 w-3/4 bg-white/5" />
          <SkeletonBlock className="mt-4 h-9 w-full rounded-xl bg-white/5" />
        </div>
      ))}
    </div>
  );
}

function CustomSelect({
  value,
  options,
  onChange,
  label,
}: {
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  onChange: (value: string) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const activeOption = options.find((option) => option.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="inline-flex h-10 items-center gap-2.5 rounded-xl border border-white/10 bg-[#141418] px-3.5 text-xs font-semibold text-zinc-100 transition hover:border-red-500/40 hover:bg-[#1a1a20] sm:text-sm"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="text-zinc-400">{label}</span>
        <span>{activeOption?.label}</span>
        <ChevronDown className={cn("h-4 w-4 text-zinc-400 transition", open && "rotate-180")} />
      </button>

      {open ? (
        <div className="absolute right-0 top-[calc(100%+0.5rem)] z-40 min-w-[220px] rounded-2xl border border-white/10 bg-[#141418] p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.65)]">
          {options.map((option) => {
            const active = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition sm:text-sm",
                  active
                    ? "bg-red-600 text-white"
                    : "text-zinc-300 hover:bg-white/5 hover:text-white",
                )}
                role="option"
                aria-selected={active}
              >
                <span>{option.label}</span>
                {active ? <BadgeCheck className="h-4 w-4" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function QuantityModal({
  product,
  quantity,
  busy,
  preferredAction,
  onClose,
  onQuantityChange,
  onAddToCart,
  onBuyNow,
}: {
  product: Product | null;
  quantity: number;
  busy: boolean;
  preferredAction: ModalAction;
  onClose: () => void;
  onQuantityChange: (quantity: number) => void;
  onAddToCart: () => void;
  onBuyNow: () => void;
}) {
  useEffect(() => {
    if (!product) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [product, onClose]);

  if (!product) {
    return null;
  }

  const maxQuantity = Math.max(1, product.stockCount);
  const isOutOfStock = product.stockCount < 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Atur jumlah pembelian ${product.name}`}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 px-4 py-8"
    >
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#131317] p-5 shadow-[0_24px_60px_rgba(0,0,0,0.7)]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">
              Atur jumlah pembelian
            </p>
            <h3 className="mt-2 text-xl font-bold text-white">{product.name}</h3>
            <p className="mt-1 text-sm text-zinc-400">{formatCurrency(product.price)} per akun</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog jumlah"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-[#1c1c22] text-zinc-300 hover:text-white"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 rounded-2xl border border-white/10 bg-[#0d0d11] p-4">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={isOutOfStock || quantity <= 1}
              onClick={() => onQuantityChange(quantity - 1)}
              aria-label="Kurangi jumlah"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#1a1a20] text-lg font-bold text-white disabled:opacity-40"
            >
              -
            </button>
            <input
              type="number"
              min={1}
              max={maxQuantity}
              value={quantity}
              aria-label="Jumlah pembelian"
              onChange={(event) => onQuantityChange(Number(event.target.value))}
              className="h-11 w-28 rounded-xl border border-white/10 bg-[#141418] px-3 text-center text-base font-bold text-white focus:border-red-500"
              disabled={isOutOfStock}
            />
            <button
              type="button"
              disabled={isOutOfStock || quantity >= maxQuantity}
              onClick={() => onQuantityChange(quantity + 1)}
              aria-label="Tambah jumlah"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#1a1a20] text-lg font-bold text-white disabled:opacity-40"
            >
              +
            </button>
          </div>
          <p className="mt-3 text-center text-xs font-medium text-zinc-400">
            {isOutOfStock ? "Produk ini sedang tidak tersedia." : `Maksimal ${product.stockCount} akun tersedia.`}
          </p>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={busy || isOutOfStock}
            onClick={onAddToCart}
            className={cn(
              "rounded-xl border px-4 py-3 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50",
              preferredAction === "add"
                ? "border-red-500/50 bg-red-600/20 text-red-300"
                : "border-white/10 bg-[#1a1a20] text-zinc-200 hover:border-red-500/40 hover:bg-red-600/15 hover:text-white",
            )}
          >
            Tambah ke Keranjang
          </button>
          <button
            type="button"
            disabled={busy || isOutOfStock}
            onClick={onBuyNow}
            className={cn(
              "rounded-xl px-4 py-3 text-sm font-bold text-white transition disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500",
              preferredAction === "buy" ? "bg-red-600 hover:bg-red-500" : "bg-red-600 hover:bg-red-500",
            )}
          >
            Lanjutkan Pembelian
          </button>
        </div>
      </div>
    </div>
  );
}

function StockWarningDialog({
  message,
  onClose,
}: {
  message: string | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!message) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [message, onClose]);

  if (!message) {
    return null;
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="Peringatan stok"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 px-4 py-8"
    >
      <div className="w-full max-w-sm rounded-3xl border border-red-500/30 bg-[#131317] p-5 shadow-[0_24px_60px_rgba(0,0,0,0.7)]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">
              Peringatan stok
            </p>
            <h3 className="mt-2 text-lg font-bold text-white">Jumlah melebihi stok</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-[#1c1c22] text-zinc-300"
            aria-label="Tutup peringatan stok"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-4 rounded-2xl border border-red-500/25 bg-red-600/15 px-4 py-3 text-sm font-medium leading-6 text-red-300">
          {message}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-red-500"
        >
          Mengerti
        </button>
      </div>
    </div>
  );
}

export function MarketplacePage({
  mode = "production",
  basePath = "",
}: {
  mode?: StoreMode;
  basePath?: string;
}) {
  const router = useRouter();
  const [categories, setCategories] = useState<Category[]>([]);
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);
  const [stats, setStats] = useState<StorefrontBootstrap["stats"] | null>(null);
  const [homeCms, setHomeCms] = useState<HomeCmsConfig | null>(null);
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("all");
  const [sortBy, setSortBy] = useState<SortValue>("name-asc");
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [modalQuantity, setModalQuantity] = useState(1);
  const [preferredAction, setPreferredAction] = useState<ModalAction>("add");
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stockWarning, setStockWarning] = useState<string | null>(null);

  const cartCount = useMemo(
    () => cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0,
    [cart],
  );

  useEffect(() => {
    async function loadInitialMarketplace(forceFresh = false) {
      const startedAt = performance.now();
      try {
        setError(null);
        const bootstrap = await getStorefrontBootstrap({ includeCart: true, mode, forceFresh });

        setCategories(bootstrap.categories);
        setAllProducts(bootstrap.products);
        setCart(bootstrap.cart);
        setStats(bootstrap.stats ?? {});
        setHomeCms(bootstrap.homeCms);
        console.log(
          `[catalog-ui] initial categories=${bootstrap.categories.length} products=${bootstrap.products.length} cartItems=${bootstrap.cart.items.length} durationMs=${Math.round(performance.now() - startedAt)}`,
        );
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Failed to load marketplace.");
      } finally {
        setIsLoading(false);
      }
    }

    void loadInitialMarketplace();

    const handleStorage = (event: StorageEvent) => {
      if (event.key === STOREFRONT_BOOTSTRAP_INVALIDATION_KEY) {
        void loadInitialMarketplace(true);
      }
    };

    const handleBootstrapInvalidation = () => {
      void loadInitialMarketplace(true);
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener(STOREFRONT_BOOTSTRAP_INVALIDATION_EVENT, handleBootstrapInvalidation);

    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(STOREFRONT_BOOTSTRAP_INVALIDATION_EVENT, handleBootstrapInvalidation);
    };
  }, [mode]);

  function openQuantityModal(product: Product, action: ModalAction) {
    setError(null);
    setStockWarning(null);
    setSelectedProduct(product);
    setModalQuantity(product.stockCount > 0 ? 1 : 0);
    setPreferredAction(action);
  }

  function closeQuantityModal() {
    setSelectedProduct(null);
    setModalQuantity(1);
  }

  function handleModalQuantityChange(quantity: number) {
    if (!selectedProduct) {
      setModalQuantity(normalizeQuantity(quantity));
      return;
    }

    const normalizedQuantity = normalizeQuantity(quantity);
    if (selectedProduct.stockCount < 1) {
      setModalQuantity(1);
      setStockWarning(buildStockWarningMessage(selectedProduct, normalizedQuantity));
      return;
    }

    if (normalizedQuantity > selectedProduct.stockCount) {
      setModalQuantity(selectedProduct.stockCount);
      setStockWarning(buildStockWarningMessage(selectedProduct, normalizedQuantity));
      return;
    }

    setModalQuantity(normalizedQuantity);
  }

  async function handleAddToCart() {
    if (!selectedProduct) {
      return;
    }

    if (selectedProduct.stockCount < 1) {
      setError(`Produk ${selectedProduct.name} stok habis.`);
      return;
    }

    const quantity = normalizeQuantity(modalQuantity);
    if (quantity > selectedProduct.stockCount) {
      setStockWarning(buildStockWarningMessage(selectedProduct, quantity));
      return;
    }

    try {
      setIsMutating(true);
      const nextCart = await addCartItem(selectedProduct.id, quantity, mode);
      setCart(nextCart);
      closeQuantityModal();
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : "Failed to add product.");
    } finally {
      setIsMutating(false);
    }
  }

  async function handleBuyNow() {
    if (!selectedProduct) {
      return;
    }

    if (selectedProduct.stockCount < 1) {
      setError(`Produk ${selectedProduct.name} stok habis.`);
      return;
    }

    try {
      setIsMutating(true);
      const quantity = normalizeQuantity(modalQuantity);
      if (quantity > selectedProduct.stockCount) {
        setStockWarning(buildStockWarningMessage(selectedProduct, quantity));
        return;
      }
      clearCheckoutSelection(mode);
      saveDirectCheckoutDraft({
        productId: selectedProduct.id,
        quantity,
        product: {
          id: selectedProduct.id,
          name: selectedProduct.name,
          price: selectedProduct.price,
        },
      }, mode);
      closeQuantityModal();
      router.push(`${basePath}/checkout` || "/checkout");
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : "Failed to start checkout.");
    } finally {
      setIsMutating(false);
    }
  }

  const heroContent = homeCms?.hero;
  const heroBgImage = heroContent?.imageUrl
    ? sanitizeImageUrl(heroContent.imageUrl)
    : (heroContent?.imageUrls?.[0] ? sanitizeImageUrl(heroContent.imageUrls[0]) : null);
    
  const bgBrightness = useImageBrightness(heroBgImage);
  const isDarkBg = bgBrightness === "dark";
  const shouldBeWhite = heroBgImage && isDarkBg;

  const promoBanners = useMemo(() => {
    return Array.isArray(heroContent?.imageUrls)
      ? (heroContent.imageUrls.map((url) => sanitizeImageUrl(url)).filter(Boolean) as string[])
          .filter((url) => url !== heroBgImage)
      : [];
  }, [heroContent?.imageUrls, heroBgImage]);

  const filteredProducts = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    return allProducts.filter((product) => {
      const matchesQuery =
        !normalizedQuery ||
        product.name.toLowerCase().includes(normalizedQuery) ||
        product.description.toLowerCase().includes(normalizedQuery) ||
        product.sellerName.toLowerCase().includes(normalizedQuery);
      const matchesCategory =
        activeCategory === "all" || product.category.toLowerCase() === activeCategory.toLowerCase();

      return matchesQuery && matchesCategory;
    });
  }, [activeCategory, allProducts, query]);

  const sortedProducts = useMemo(() => {
    const items = [...filteredProducts];

    switch (sortBy) {
      case "name-asc":
        return items.sort(compareProductsByName);
      case "price-asc":
        return items.sort((a, b) => a.price - b.price || compareProductsByName(a, b));
      case "price-desc":
        return items.sort((a, b) => b.price - a.price || compareProductsByName(a, b));
      case "rating":
        return items.sort((a, b) => b.rating - a.rating || compareProductsByName(a, b));
      case "reviews":
        return items.sort((a, b) => b.reviewCount - a.reviewCount || compareProductsByName(a, b));
      case "featured":
      default:
        return items.sort((a, b) => Number(b.featured) - Number(a.featured) || compareProductsByName(a, b));
    }
  }, [filteredProducts, sortBy]);

  const bestSellerProducts = useMemo(() => {
    return [...allProducts]
      .sort((a, b) => b.purchaseCount - a.purchaseCount || Number(b.featured) - Number(a.featured) || compareProductsByName(a, b))
      .slice(0, 4);
  }, [allProducts]);

  const offerBannerUrl =
    homeCms?.offerBanner?.enabled && homeCms?.offerBanner?.imageUrl
      ? sanitizeImageUrl(homeCms.offerBanner.imageUrl)
      : null;
  const offerBannerHref = sanitizeSafeHref(homeCms?.offerBanner?.targetHref, "#catalog-section", {
    allowExternal: true,
  });
  const isExternalOfferHref = /^https?:\/\//i.test(offerBannerHref);

  const sliderBanners = useMemo(() => {
    const slides: string[] = [];
    for (const url of promoBanners) {
      if (!slides.includes(url)) slides.push(url);
    }
    return slides;
  }, [promoBanners]);

  const [activeBannerSlide, setActiveBannerSlide] = useState(0);
  const [isBannerPaused, setIsBannerPaused] = useState(false);

  useEffect(() => {
    if (sliderBanners.length <= 1 || isBannerPaused) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveBannerSlide((current) => (current + 1) % sliderBanners.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [sliderBanners.length, isBannerPaused]);

  const safeBannerSlideIndex = sliderBanners.length > 0 ? activeBannerSlide % sliderBanners.length : 0;
  const desktopSliderOffset =
    sliderBanners.length > 3
      ? safeBannerSlideIndex % (sliderBanners.length - 2)
      : 0;
  const supportWhatsappHref =
    homeCms?.support?.whatsappEnabled && homeCms?.support?.whatsappHref
      ? sanitizeSafeHref(homeCms.support.whatsappHref, "", { allowExternal: true }) || null
      : null;

  const liveOrderCount =
    typeof stats?.orderCount === "number" && stats.orderCount > 0
      ? stats.orderCount
      : 0;
  const hasManualOrderOffset =
    typeof homeCms?.stats?.orderCount === "number" && homeCms.stats.orderCount > 0;
  const totalBuyerCount = hasManualOrderOffset
    ? liveOrderCount
    : MARKETING_BASE_BUYERS + liveOrderCount;
  const totalProductCount =
    typeof stats?.productCount === "number" && stats.productCount > 0
      ? stats.productCount
      : allProducts.length;

  const heroStatItems = [
    {
      value: totalBuyerCount.toLocaleString("id-ID"),
      label: "Pelanggan",
      accent: false,
    },
    {
      value: totalProductCount.toLocaleString("id-ID"),
      label: "Produk",
      accent: false,
    },
    {
      value: "4.8★",
      label: "Rating",
      accent: true,
    },
  ];

  function getCategoryIcon(name: string, slug: string) {
    const key = `${name} ${slug}`.toLowerCase();
    if (slug === "all") return Store;
    if (key.includes("musik") || key.includes("music") || key.includes("spotify") || key.includes("apple")) return Music;
    if (key.includes("video") || key.includes("stream") || key.includes("netflix") || key.includes("tv") || key.includes("anime")) return Tv;
    if (key.includes("edit") || key.includes("design") || key.includes("canva") || key.includes("capcut")) return Shapes;
    if (key.includes("audio") || key.includes("podcast")) return Headphones;
    return Package2;
  }

  useEffect(() => {
    if (!isFilterSheetOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsFilterSheetOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFilterSheetOpen]);

  return (
    <main className="storefront-mobile-shell min-h-screen overflow-x-clip bg-[#09090b] pb-24 text-zinc-100 lg:pb-0">
      <StorefrontNav
        cartCount={cartCount}
        basePath={basePath}
        sandboxLabel={mode === "sandbox" ? "Mode pratinjau storefront" : undefined}
        transparentOnTop={true}
      />

      {/* Full-Bleed Adaptive Hero Banner with Seamless Fade */}
      <section className="relative flex min-h-[300px] w-full items-center overflow-hidden bg-[#09090b] pb-8 pt-24 sm:min-h-[430px] sm:pb-14 sm:pt-28 lg:min-h-[540px] lg:pb-16 lg:pt-32">
        {heroBgImage ? (
          <div className="pointer-events-none absolute inset-0 z-0">
            <Image
              src={heroBgImage}
              alt=""
              fill
              priority
              fetchPriority="high"
              className="object-cover object-center opacity-90"
              unoptimized
            />
            {/* Inline gradient avoids the legacy [class*="bg-gradient-to"] dark override in globals.css */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(90deg, rgba(9, 9, 11, 0.56) 0%, rgba(9, 9, 11, 0.28) 50%, rgba(9, 9, 11, 0.16) 100%)",
              }}
            />
            <div
              className="absolute inset-x-0 -bottom-px h-28 sm:h-44 lg:h-56"
              style={{
                background:
                  "linear-gradient(180deg, rgba(9, 9, 11, 0) 0%, rgba(9, 9, 11, 0.22) 38%, rgba(9, 9, 11, 0.72) 74%, #09090b 100%)",
              }}
            />
          </div>
        ) : (
          <div
            aria-label="Background hero"
            className="pointer-events-none absolute inset-0 z-0 bg-[radial-gradient(ellipse_75%_65%_at_50%_18%,rgba(220,38,38,0.26),transparent_72%)]"
          />
        )}

        <div className="relative z-10 mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col items-center gap-5 text-center sm:gap-7 lg:flex-row lg:items-end lg:justify-between lg:text-left">
            <div className="max-w-xl">
              <h1
                className="text-[1.75rem] font-black uppercase leading-[1.08] tracking-tight text-white sm:text-5xl lg:text-[3.5rem] lg:leading-[1.04]"
                style={{ textShadow: "0 2px 14px rgba(0, 0, 0, 0.38)" }}
              >
                {heroContent?.title?.includes("pembayaran cepat dan pengiriman otomatis")
                  ? "NEXORA STORE INDONESIA"
                  : (heroContent?.title || "NEXORA STORE INDONESIA").replaceAll("—", ":")}
              </h1>
              <p
                className="mt-2 text-xs font-medium leading-relaxed text-zinc-100/95 sm:mt-3 sm:text-base"
                style={{ textShadow: "0 1px 10px rgba(0, 0, 0, 0.4)" }}
              >
                {heroContent?.copy?.includes("Nexora Store menghadirkan")
                  ? "Semua kebutuhan akun premium & layanan digital ada di sini."
                  : (heroContent?.copy || "Semua kebutuhan akun premium & layanan digital ada di sini.").replaceAll("—", ",")}
              </p>
              <div className="mt-4 sm:mt-6">
                <Link
                  href="#catalog-section"
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-5 text-[11px] font-extrabold uppercase tracking-wider text-white shadow-[0_8px_24px_rgba(220,38,38,0.45)] transition hover:bg-red-500 active:bg-red-700 sm:h-11 sm:px-6 sm:text-sm"
                >
                  Beli Sekarang
                  <ChevronRight aria-hidden="true" className="h-4 w-4" />
                </Link>
              </div>
            </div>

            {/* 3 Frosted-Glass Stat Tiles — Centered compact 3-col on mobile, Flush Right on desktop */}
            <div className="grid w-full max-w-[300px] grid-cols-3 gap-2 sm:flex sm:w-auto sm:max-w-none sm:flex-wrap sm:items-center sm:gap-3 lg:shrink-0 lg:justify-end">
              {heroStatItems.map((item) => (
                <div
                  key={item.label}
                  className="glass-surface flex min-h-[60px] flex-col items-center justify-center rounded-xl border border-white/30 bg-white/[0.16] px-2 py-2 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_10px_28px_rgba(0,0,0,0.26)] backdrop-blur-md backdrop-saturate-150 sm:min-h-[92px] sm:min-w-[122px] sm:px-4 sm:py-3"
                >
                  <span
                    className={cn(
                      "text-sm font-black sm:text-2xl",
                      item.accent ? "text-amber-400" : "text-white",
                    )}
                  >
                    {item.value}
                  </span>
                  <span className="mt-0.5 text-[10px] font-semibold text-zinc-100 sm:text-[11px]">
                    {item.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Static Offer Banner (16:9, clickable via CMS offerBanner) + Running Lower Slider Banners (16:9) */}
      <section className="relative z-10 mx-auto max-w-6xl px-4 pt-2 sm:px-6 lg:px-8">
        <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/15 bg-[#121216] shadow-[0_20px_50px_rgba(0,0,0,0.6)] sm:rounded-2xl">
          {offerBannerUrl ? (
            isExternalOfferHref ? (
              <a
                href={offerBannerHref}
                target="_blank"
                rel="noopener noreferrer"
                className="relative block h-full w-full"
                aria-label="Banner penawaran utama"
              >
                <Image
                  src={offerBannerUrl}
                  alt="Banner Penawaran Utama"
                  fill
                  className="object-cover transition-transform duration-300 hover:scale-[1.01]"
                  unoptimized
                />
              </a>
            ) : (
              <Link
                href={offerBannerHref}
                className="relative block h-full w-full"
                aria-label="Banner penawaran utama"
              >
                <Image
                  src={offerBannerUrl}
                  alt="Banner Penawaran Utama"
                  fill
                  className="object-cover transition-transform duration-300 hover:scale-[1.01]"
                  unoptimized
                />
              </Link>
            )
          ) : (
            <div
              aria-label="Slot banner penawaran utama"
              className="h-full w-full bg-[linear-gradient(125deg,#19191f_0%,#121216_55%,#1b0d10_100%)]"
            />
          )}
        </div>

        {/* Lower Running Promo Slider (16:9): auto-slides on mobile with right peek, 3-col (or sliding track if >3) on desktop */}
        <div
          className="mt-3 sm:mt-4"
          onMouseEnter={() => setIsBannerPaused(true)}
          onMouseLeave={() => setIsBannerPaused(false)}
        >
          {/* Mobile auto-sliding 16:9 carousel with peek */}
          <div className="overflow-hidden sm:hidden">
            {sliderBanners.length > 0 ? (
              <>
                <div
                  className="flex gap-3 transition-transform duration-500 ease-out"
                  style={{
                    transform:
                      sliderBanners.length > 1
                        ? `translateX(calc(-${safeBannerSlideIndex} * (88% + 0.75rem)))`
                        : undefined,
                  }}
                >
                  {sliderBanners.map((bannerUrl, idx) => (
                    <div
                      key={`mobile-slider-${idx}`}
                      className={cn(
                        "relative aspect-video shrink-0 overflow-hidden rounded-xl border border-white/15 bg-[#121216] shadow-[0_12px_30px_rgba(0,0,0,0.48)]",
                        sliderBanners.length > 1 ? "w-[88%]" : "w-full",
                      )}
                    >
                      <Image
                        src={bannerUrl}
                        alt={`Slider Banner ${idx + 1}`}
                        fill
                        className="object-cover"
                        unoptimized
                      />
                    </div>
                  ))}
                </div>
                {sliderBanners.length > 1 ? (
                  <div className="mt-2.5 flex justify-center">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 py-1.5">
                      {sliderBanners.map((_, idx) => (
                        <button
                          key={`mobile-slider-dot-${idx}`}
                          type="button"
                          onClick={() => setActiveBannerSlide(idx)}
                          aria-label={`Pilih slider banner ${idx + 1}`}
                          className={cn(
                            "h-1.5 rounded-full transition-all",
                            idx === safeBannerSlideIndex ? "w-5 bg-red-500" : "w-1.5 bg-white/35 hover:bg-white/65",
                          )}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="grid grid-cols-1 gap-3">
                <div
                  aria-label="Slot slider banner"
                  className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/15 bg-[linear-gradient(135deg,#17171d_0%,#121216_60%,#1a0d10_100%)] shadow-[0_12px_30px_rgba(0,0,0,0.48)]"
                />
              </div>
            )}
          </div>

          {/* Desktop 3-column 16:9 row (auto-slides smoothly when > 3 banners) */}
          <div className="hidden overflow-hidden sm:block">
            {sliderBanners.length > 3 ? (
              <>
                <div
                  className="flex gap-3.5 transition-transform duration-500 ease-out"
                  style={{
                    transform: `translateX(calc(-${desktopSliderOffset} * (33.3333% + 0.29rem)))`,
                  }}
                >
                  {sliderBanners.map((bannerUrl, idx) => (
                    <div
                      key={`desktop-slider-${idx}`}
                      className="relative aspect-video w-[calc((100%-1.75rem)/3)] shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-[#121216] shadow-[0_12px_30px_rgba(0,0,0,0.48)]"
                    >
                      <Image
                        src={bannerUrl}
                        alt={`Slider Banner ${idx + 1}`}
                        fill
                        className="object-cover transition-transform duration-300 hover:scale-105"
                        unoptimized
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex justify-center">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 py-1.5">
                    {Array.from({ length: sliderBanners.length - 2 }).map((_, idx) => (
                      <button
                        key={`desktop-slider-dot-${idx}`}
                        type="button"
                        onClick={() => setActiveBannerSlide(idx)}
                        aria-label={`Geser slider banner ${idx + 1}`}
                        className={cn(
                          "h-2 rounded-full transition-all",
                          idx === desktopSliderOffset ? "w-5 bg-red-500" : "w-2 bg-white/35 hover:bg-white/65",
                        )}
                      />
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="grid grid-cols-3 gap-3.5">
                {[0, 1, 2].map((slotIndex) => {
                  const bannerUrl = sliderBanners[slotIndex];
                  return (
                    <div
                      key={`mini-banner-${slotIndex}`}
                      aria-label={`Slot slider banner ${slotIndex + 1}`}
                      className="relative aspect-video overflow-hidden rounded-2xl border border-white/15 bg-[linear-gradient(135deg,#17171d_0%,#121216_60%,#1a0d10_100%)] shadow-[0_12px_30px_rgba(0,0,0,0.48)]"
                    >
                      {bannerUrl ? (
                        <Image
                          src={bannerUrl}
                          alt={`Slider Banner ${slotIndex + 1}`}
                          fill
                          className="object-cover transition-transform duration-300 hover:scale-105"
                          unoptimized
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Best Sellers Section: Produk Paling Laku! (Reference Glass Pill Header + 4-Col Grid) */}
      {!isLoading && bestSellerProducts.length > 0 && !query.trim() && activeCategory === "all" ? (
        <section className="relative z-10 mx-auto max-w-6xl px-4 pt-10 sm:px-6 sm:pt-12 lg:px-8">
          <div className="mb-6 flex justify-center">
            <div className="glass-surface inline-flex items-center gap-2.5 rounded-2xl border border-white/25 bg-white/[0.12] px-6 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.32),0_12px_32px_rgba(0,0,0,0.38)] backdrop-blur-xl backdrop-saturate-150">
              <Flame aria-hidden="true" className="h-5 w-5 text-red-500" weight="fill" />
              <h2 className="text-base font-black tracking-tight text-white sm:text-xl">
                Produk Paling Laku!
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            {bestSellerProducts.map((product) => (
              <ProductCard key={`best-${product.id}`} product={product} onOpenModal={openQuantityModal} />
            ))}
          </div>
        </section>
      ) : null}

      {/* Main Catalog Section */}
      <section id="catalog-section" className="relative z-10 mx-auto max-w-6xl px-4 pb-16 pt-12 sm:px-6 lg:px-8">
        <div className="space-y-6">
          {/* Reference-Style Centered Frosted-Glass Category Icon Tiles */}
          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
            {categories.map((category) => {
              const active = activeCategory === category.slug;
              const CatIcon = getCategoryIcon(category.name, category.slug);
              return (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => setActiveCategory(category.slug)}
                  className={cn(
                    "flex min-h-[64px] min-w-[76px] flex-col items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-[11px] font-extrabold transition sm:min-h-[70px] sm:min-w-[88px] sm:px-3.5 sm:text-xs",
                    active
                      ? "border-red-400/60 bg-red-600 text-white shadow-[0_10px_24px_rgba(220,38,38,0.38)]"
                      : "border-white/15 bg-white/[0.06] text-zinc-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md hover:border-red-500/45 hover:bg-white/[0.12] hover:text-white",
                  )}
                >
                  <CatIcon aria-hidden="true" className="h-4 w-4 sm:h-5 sm:w-5" />
                  <span className="max-w-[78px] truncate">{category.name}</span>
                </button>
              );
            })}
          </div>

          {/* Compact Glass Search & Sort Bar */}
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/15 bg-white/[0.05] p-2.5 backdrop-blur-md sm:gap-3 sm:p-3">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <label className="relative block min-w-0 flex-1 sm:max-w-md">
                <span className="sr-only">Cari produk digital</span>
                <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 z-[1] h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <Input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Cari produk digital..."
                  className="h-11 rounded-xl border-white/15 bg-black/40 pl-10 pr-3 text-sm text-white placeholder:text-zinc-400"
                />
              </label>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setIsFilterSheetOpen(true)}
                className="h-11 w-11 rounded-xl sm:hidden"
                aria-label="Buka filter produk"
              >
                <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
              </Button>
            </div>
            <div className="hidden shrink-0 sm:block">
              <CustomSelect
                value={sortBy}
                options={sortOptions.map((option) => ({ value: option.value, label: option.label }))}
                onChange={(value) => setSortBy(value as SortValue)}
                label="Urutkan"
              />
            </div>
          </div>

          {error ? (
            <div role="alert" className="rounded-2xl border border-red-500/30 bg-red-600/15 px-4 py-4 text-sm font-semibold text-red-300">
              {error}
            </div>
          ) : null}

          {isLoading ? (
            <MarketplaceSkeleton />
          ) : sortedProducts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/15 bg-[#121216] px-6 py-14 text-center">
              <p className="text-lg font-bold text-white">Produk tidak ditemukan</p>
              <p className="mt-2 text-sm text-zinc-400">Coba gunakan kata kunci lain atau pilih kategori yang berbeda.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3 lg:grid-cols-4">
              {sortedProducts.map((product) => (
                <ProductCard key={product.id} product={product} onOpenModal={openQuantityModal} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Asymmetric 3-Column Dark Footer */}
      <footer className="border-t border-white/10 bg-[#060608] text-zinc-400">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-8 md:grid-cols-[1.5fr_1fr_1fr]">
            <div>
              <Link href={`${basePath}/` || "/"} className="inline-block" aria-label="Beranda Nexora Store">
                <Image
                  src={nexoraLogoTypo}
                  alt="Nexora Store"
                  className="h-9 w-auto"
                />
              </Link>
              <p className="mt-3 max-w-sm text-xs leading-relaxed text-zinc-400">
                Penyedia akun premium dan layanan digital otomatis dengan pembayaran QRIS KitaPay serta pelacakan pesanan langsung.
              </p>
              {supportWhatsappHref ? (
                <a
                  href={supportWhatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-red-500"
                >
                  <WhatsappLogo aria-hidden="true" className="h-4 w-4" weight="fill" />
                  {homeCms?.support?.whatsappLabel || "WhatsApp Admin"}
                </a>
              ) : null}
            </div>

            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-white">Navigasi</h3>
              <ul className="mt-3 space-y-2 text-xs">
                <li>
                  <Link href={`${basePath}/` || "/"} className="transition hover:text-red-400">Beranda</Link>
                </li>
                <li>
                  <Link href={`${basePath}/cart` || "/cart"} className="transition hover:text-red-400">Keranjang</Link>
                </li>
                <li>
                  <Link href={`${basePath}/tracking` || "/tracking"} className="transition hover:text-red-400">Lacak Pesanan</Link>
                </li>
                <li>
                  <Link href={`${basePath}/leaderboard` || "/leaderboard"} className="transition hover:text-red-400">Top Buyer</Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-white">Legal</h3>
              <ul className="mt-3 space-y-2 text-xs">
                <li>
                  <Link href="/privacy-policy" className="transition hover:text-red-400">Kebijakan Privasi</Link>
                </li>
                <li>
                  <Link href="/terms-of-service" className="transition hover:text-red-400">Syarat &amp; Ketentuan</Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-white/10 pt-6 text-xs text-zinc-400 sm:flex-row">
            <p>© {new Date().getFullYear()} Nexora Store.</p>
            <p>Pembayaran otomatis via KitaPay QRIS</p>
          </div>
        </div>
      </footer>

      {/* Mobile-only Floating WhatsApp Icon (Desktop uses Footer button) */}
      {supportWhatsappHref ? (
        <a
          href={supportWhatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={homeCms?.support?.whatsappLabel || "WhatsApp Admin"}
          className="fixed bottom-20 right-4 z-40 inline-flex h-12 w-12 items-center justify-center rounded-full bg-green-600 text-white shadow-[0_10px_24px_rgba(0,0,0,0.45)] transition hover:bg-green-500 active:scale-95 lg:hidden"
        >
          <WhatsappLogo aria-hidden="true" className="h-6 w-6" weight="fill" />
        </a>
      ) : null}

      <QuantityModal
        product={selectedProduct}
        quantity={modalQuantity}
        busy={isMutating}
        preferredAction={preferredAction}
        onClose={closeQuantityModal}
        onQuantityChange={handleModalQuantityChange}
        onAddToCart={() => void handleAddToCart()}
        onBuyNow={() => void handleBuyNow()}
      />

      <StockWarningDialog message={stockWarning} onClose={() => setStockWarning(null)} />

      {isFilterSheetOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Filter dan sortir katalog"
          className="fixed inset-0 z-[70] flex items-end bg-black/80 px-3 pb-3 sm:hidden"
        >
          <div className="w-full rounded-3xl border border-white/10 bg-[#131317] p-5 shadow-[0_24px_60px_rgba(0,0,0,0.7)]">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">Katalog</p>
                <h3 className="mt-1 text-lg font-bold text-white">Sesuaikan tampilan produk</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsFilterSheetOpen(false)}
                aria-label="Tutup filter katalog"
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-[#1c1c22] text-zinc-300"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5">
              <span className="mb-2 block text-sm font-semibold text-zinc-300">Filter Produk</span>
              <div className="flex flex-wrap gap-2">
                {categories.map((category) => {
                  const active = activeCategory === category.slug;
                  return (
                    <button
                      key={`sheet-${category.id}`}
                      type="button"
                      onClick={() => {
                        setActiveCategory(category.slug);
                        setIsFilterSheetOpen(false);
                      }}
                      className={cn(
                        "rounded-xl px-4 py-2 text-xs font-bold transition",
                        active
                          ? "bg-red-600 text-white"
                          : "border border-white/10 bg-[#1a1a20] text-zinc-300 hover:bg-red-600/15 hover:text-white",
                      )}
                    >
                      {category.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5">
              <span className="mb-2 block text-sm font-semibold text-zinc-300">Urutkan berdasarkan</span>
              <div className="flex flex-wrap gap-2">
                {sortOptions.map((option) => {
                  const active = sortBy === option.value;
                  return (
                    <button
                      key={`sort-${option.value}`}
                      type="button"
                      onClick={() => setSortBy(option.value)}
                      className={cn(
                        "rounded-xl px-4 py-2 text-xs font-bold transition",
                        active
                          ? "bg-red-600 text-white"
                          : "border border-white/10 bg-[#1a1a20] text-zinc-300 hover:bg-red-600/15 hover:text-white",
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsFilterSheetOpen(false)}
              className="mt-6 inline-flex h-11 w-full items-center justify-center rounded-xl bg-red-600 px-4 text-sm font-bold text-white"
            >
              Terapkan Pengaturan
            </button>
          </div>
        </div>
      ) : null}
    </main>
  );
}
