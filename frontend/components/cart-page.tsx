"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Headphones,
  Minus,
  Package2,
  Play,
  Plus,
  Search,
  ShoppingCart,
  Store,
  Trash2,
  Tv,
  X,
} from "lucide-react";
import { SkeletonBlock } from "@/components/loading-ui";
import { StorefrontNav } from "@/components/storefront-nav";
import { deleteCartItem, getCart, previewCheckoutPayment, updateCartItem } from "@/lib/api";
import { resolveProductLogoUrl } from "@/lib/product-logos";
import type { Cart, CheckoutPaymentPreview, StoreMode } from "@/lib/types";
import {
  clearDirectCheckoutDraft,
  cn,
  formatCurrency,
  normalizeQuantity,
  saveCheckoutSelection,
} from "@/lib/utils";

function buildStockWarningMessage(productName: string, stockCount: number, quantity: number) {
  if (stockCount < 1) {
    return `${productName} sedang habis, jadi jumlahnya belum bisa ditambah lagi.`;
  }

  return `${productName} saat ini hanya tersedia ${stockCount}. Jumlah ${quantity} belum bisa diproses.`;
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
      if (event.key === "Escape") onClose();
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
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">Peringatan stok</p>
          <h3 className="mt-2 text-lg font-bold text-white">Jumlah melebihi stok</h3>
        </div>
        <p className="mt-4 rounded-2xl border border-red-500/25 bg-red-600/15 px-4 py-3 text-sm font-medium leading-6 text-red-300">
          {message}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center rounded-full bg-red-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-red-500"
        >
          Mengerti
        </button>
      </div>
    </div>
  );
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

function CartPageSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 3 }).map((_, index) => (
        <div key={index} className="rounded-2xl border border-white/10 bg-[#141418] p-3.5">
          <div className="flex items-center gap-3">
            <SkeletonBlock className="h-16 w-16 rounded-xl bg-white/5" />
            <div className="min-w-0 flex-1 space-y-2">
              <SkeletonBlock className="h-4 w-36 bg-white/5" />
              <SkeletonBlock className="h-3 w-24 bg-white/5" />
              <SkeletonBlock className="h-7 w-28 rounded-full bg-white/5" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function applyQuantityToCart(cart: Cart, itemId: string, quantity: number) {
  const nextItems = cart.items.map((item) =>
    item.id === itemId
      ? {
          ...item,
          quantity,
          lineTotal: Number((item.product.price * quantity).toFixed(2)),
        }
      : item,
  );
  const subtotal = Number(nextItems.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2));
  return {
    ...cart,
    items: nextItems,
    subtotal,
    serviceFee: 0,
    total: subtotal,
  };
}

function removeItemFromCart(cart: Cart, itemId: string) {
  const nextItems = cart.items.filter((item) => item.id !== itemId);
  const subtotal = Number(nextItems.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2));
  return {
    ...cart,
    items: nextItems,
    subtotal,
    serviceFee: 0,
    total: subtotal,
  };
}

export function CartPage({
  mode = "production",
  basePath = "",
}: {
  mode?: StoreMode;
  basePath?: string;
}) {
  const router = useRouter();
  const [cart, setCart] = useState<Cart | null>(null);
  const [activeCategory, setActiveCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [mobileStep, setMobileStep] = useState<"select" | "summary">("select");
  const [isLoading, setIsLoading] = useState(true);
  const [pendingItemIds, setPendingItemIds] = useState<string[]>([]);
  const [isClearingAll, setIsClearingAll] = useState(false);
  const [livePreview, setLivePreview] = useState<CheckoutPaymentPreview | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stockWarning, setStockWarning] = useState<string | null>(null);

  const cartItems = useMemo(() => cart?.items ?? [], [cart]);

  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems],
  );

  const cartCategories = useMemo(() => {
    const unique = Array.from(new Set(cartItems.map((item) => item.product.category).filter(Boolean)));
    return ["all", ...unique];
  }, [cartItems]);

  const filteredCartItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cartItems.filter((item) => {
      const matchCategory =
        activeCategory === "all" || item.product.category.toLowerCase() === activeCategory.toLowerCase();
      const matchQuery =
        !q ||
        item.product.name.toLowerCase().includes(q) ||
        item.product.category.toLowerCase().includes(q);
      return matchCategory && matchQuery;
    });
  }, [activeCategory, cartItems, searchQuery]);

  const selectedItems = useMemo(
    () => cartItems.filter((item) => selectedItemIds.includes(item.id)),
    [cartItems, selectedItemIds],
  );

  const selectedSubtotal = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.lineTotal, 0),
    [selectedItems],
  );

  const selectedItemsPayload = useMemo(
    () =>
      selectedItems.map((item) => ({
        productId: item.product.id,
        quantity: item.quantity,
      })),
    [selectedItems],
  );

  const selectedQuantitySignature = useMemo(
    () => selectedItemsPayload.map((item) => `${item.productId}:${item.quantity}`).join("|"),
    [selectedItemsPayload],
  );

  useEffect(() => {
    if (selectedItemsPayload.length === 0 || basePath === "/reseller") {
      setLivePreview(null);
      setIsPreviewLoading(false);
      return;
    }

    let cancelled = false;
    const fetchLivePreview = () => {
      setIsPreviewLoading(true);
      previewCheckoutPayment(
        {
          checkoutSource: "direct_buy",
          checkoutItems: selectedItemsPayload,
        },
        mode,
      )
        .then((preview) => {
          if (!cancelled) {
            setLivePreview(preview);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setLivePreview(null);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setIsPreviewLoading(false);
          }
        });
    };

    fetchLivePreview();

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        fetchLivePreview();
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [basePath, mode, selectedItemsPayload, selectedQuantitySignature]);

  const estimatedServiceFee =
    basePath === "/reseller" || selectedItems.length === 0
      ? 0
      : (livePreview?.serviceFee ?? 0);

  const estimatedTotal =
    selectedItems.length === 0
      ? 0
      : (livePreview?.total ?? selectedSubtotal + estimatedServiceFee);

  const selectedStockIssue = useMemo(
    () =>
      selectedItems.find(
        (item) => item.product.stockCount < 1 || item.quantity > item.product.stockCount,
      ) ?? null,
    [selectedItems],
  );

  useEffect(() => {
    async function loadCart() {
      try {
        setError(null);
        clearDirectCheckoutDraft(mode);
        const nextCart = await getCart(mode);
        setCart(nextCart);
        setSelectedItemIds([]);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Gagal memuat keranjang.");
      } finally {
        setIsLoading(false);
      }
    }

    void loadCart();
  }, [mode]);

  useEffect(() => {
    if (selectedItemIds.length === 0 && mobileStep === "summary") {
      setMobileStep("select");
    }
  }, [selectedItemIds.length, mobileStep]);

  async function handleQuantity(itemId: string, quantity: number) {
    if (!cart) return;

    const nextQuantity = normalizeQuantity(quantity);
    const targetItem = cart.items.find((item) => item.id === itemId);
    if (!targetItem) return;

    if (nextQuantity > targetItem.product.stockCount) {
      setStockWarning(
        buildStockWarningMessage(targetItem.product.name, targetItem.product.stockCount, nextQuantity),
      );
      return;
    }

    const previousCart = cart;
    try {
      setPendingItemIds((current) => [...current, itemId]);
      setCart(applyQuantityToCart(cart, itemId, nextQuantity));
      const nextCart = await updateCartItem(itemId, nextQuantity, mode);
      setCart(nextCart);
    } catch (mutationError) {
      setCart(previousCart);
      setError(mutationError instanceof Error ? mutationError.message : "Gagal memperbarui jumlah.");
    } finally {
      setPendingItemIds((current) => current.filter((id) => id !== itemId));
    }
  }

  async function handleRemove(itemId: string) {
    if (!cart) return;

    const previousCart = cart;
    const previousSelectedItemIds = selectedItemIds;

    try {
      setPendingItemIds((current) => [...current, itemId]);
      setCart(removeItemFromCart(cart, itemId));
      setSelectedItemIds((current) => current.filter((id) => id !== itemId));
      const nextCart = await deleteCartItem(itemId, mode);
      setCart(nextCart);
    } catch (mutationError) {
      setCart(previousCart);
      setSelectedItemIds(previousSelectedItemIds);
      setError(mutationError instanceof Error ? mutationError.message : "Gagal menghapus produk.");
    } finally {
      setPendingItemIds((current) => current.filter((id) => id !== itemId));
    }
  }

  async function handleClearAll() {
    if (!cart || cart.items.length === 0 || isClearingAll) return;

    const previousCart = cart;
    const previousSelected = selectedItemIds;
    const idsToDelete = cart.items.map((item) => item.id);

    try {
      setIsClearingAll(true);
      setCart({ ...cart, items: [], subtotal: 0, serviceFee: 0, total: 0 });
      setSelectedItemIds([]);
      let latestCart = cart;
      for (const id of idsToDelete) {
        latestCart = await deleteCartItem(id, mode);
      }
      setCart(latestCart);
    } catch (mutationError) {
      setCart(previousCart);
      setSelectedItemIds(previousSelected);
      setError(mutationError instanceof Error ? mutationError.message : "Gagal mengosongkan keranjang.");
    } finally {
      setIsClearingAll(false);
    }
  }

  function toggleSelection(itemId: string) {
    setSelectedItemIds((current) =>
      current.includes(itemId) ? current.filter((id) => id !== itemId) : [...current, itemId],
    );
  }

  function handleProceedToCheckout() {
    clearDirectCheckoutDraft(mode);
    saveCheckoutSelection(selectedItemIds, mode);
    router.push(`${basePath}/checkout` || "/checkout");
  }

  const checkoutDisabled =
    selectedItemIds.length === 0 ||
    pendingItemIds.length > 0 ||
    isClearingAll ||
    selectedStockIssue != null;

  return (
    <main className="storefront-mobile-shell min-h-screen overflow-x-clip bg-[#09090b] pb-32 text-zinc-100 lg:pb-12">
      <StorefrontNav
        cartCount={cartCount}
        basePath={basePath}
        sandboxLabel={mode === "sandbox" ? "Mode pratinjau storefront" : undefined}
      />

      <section className="mx-auto max-w-6xl px-4 pt-3 sm:px-6 lg:px-8 lg:pt-5">
        {error ? (
          <div
            role="alert"
            className="mb-4 rounded-2xl border border-red-500/30 bg-red-600/15 px-4 py-3 text-sm font-semibold text-red-300"
          >
            {error}
          </div>
        ) : null}

        {/* ==================== DESKTOP SPLIT LAYOUT ==================== */}
        <div className="hidden lg:grid lg:grid-cols-[1.35fr_1fr] lg:items-start lg:gap-6">
          {/* Left Column: Cart Products (Click card to add/toggle into Right Checkout Panel) */}
          <div className="rounded-3xl border border-white/10 bg-[#121216] p-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h1 className="text-lg font-extrabold tracking-tight text-white">Produk di Keranjang</h1>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Klik produk untuk memasukkan ke daftar pembayaran di sebelah kanan.
                </p>
              </div>
              <label className="relative w-56 shrink-0">
                <span className="sr-only">Cari di keranjang</span>
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Cari produk..."
                  className="h-10 w-full rounded-full border border-white/10 bg-[#0b0b0e] pl-10 pr-4 text-xs font-medium text-white placeholder:text-zinc-500 focus:border-red-500/60"
                />
              </label>
            </div>

            {cartCategories.length > 1 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {cartCategories.map((category) => {
                  const active = activeCategory === category;
                  return (
                    <button
                      key={category}
                      type="button"
                      onClick={() => setActiveCategory(category)}
                      className={cn(
                        "rounded-full px-3.5 py-1.5 text-xs font-bold transition",
                        active
                          ? "bg-red-600 text-white"
                          : "border border-white/10 bg-[#18181e] text-zinc-300 hover:border-red-500/40 hover:text-white",
                      )}
                    >
                      {category === "all" ? "Semua" : category}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {isLoading ? (
              <div className="mt-5">
                <CartPageSkeleton />
              </div>
            ) : cartItems.length === 0 ? (
              <div className="mt-5 rounded-2xl border border-dashed border-white/15 bg-[#0e0e12] px-5 py-14 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-600/15 text-red-400">
                  <ShoppingCart aria-hidden="true" className="h-5 w-5" />
                </div>
                <p className="mt-4 text-base font-bold text-white">Keranjang masih kosong</p>
                <p className="mt-1 text-xs text-zinc-400">
                  Tambahkan produk dari katalog terlebih dahulu untuk memilihnya di sini.
                </p>
                <Link
                  href={basePath || "/"}
                  className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-full bg-red-600 px-6 text-xs font-extrabold text-white transition hover:bg-red-500"
                >
                  Lihat Katalog
                </Link>
              </div>
            ) : filteredCartItems.length === 0 ? (
              <div className="mt-5 rounded-2xl border border-dashed border-white/15 bg-[#0e0e12] px-5 py-12 text-center">
                <p className="text-sm font-bold text-white">Tidak ada item yang cocok</p>
                <p className="mt-1 text-xs text-zinc-400">Coba ubah kata kunci atau kategori.</p>
              </div>
            ) : (
              <div className="mt-5 grid grid-cols-3 gap-3.5">
                {filteredCartItems.map((item) => {
                  const selected = selectedItemIds.includes(item.id);
                  const logoUrl = resolveProductLogoUrl(item.product);
                  const ProductIcon = getProductIcon(item.product.iconKey);
                  const isOutOfStock = item.product.stockCount < 1;
                  const hasDiscount = item.product.compareAtPrice > item.product.price;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleSelection(item.id)}
                      aria-pressed={selected}
                      className={cn(
                        "group flex flex-col rounded-2xl border p-3 text-left transition",
                        selected
                          ? "border-red-500 bg-red-600/10 shadow-[0_10px_28px_rgba(220,38,38,0.18)]"
                          : "border-white/10 bg-[#16161c] hover:border-red-500/40",
                        isOutOfStock && "opacity-60",
                      )}
                    >
                      <div className="relative flex aspect-square w-full items-center justify-center rounded-xl border border-white/5 bg-[#0c0c10] p-5">
                        {logoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={logoUrl}
                            alt={item.product.name}
                            width={64}
                            height={64}
                            className="h-14 w-14 object-contain transition-transform duration-200 group-hover:scale-105"
                          />
                        ) : (
                          <ProductIcon aria-hidden="true" className="h-10 w-10 text-red-400" />
                        )}
                        <span
                          className={cn(
                            "absolute right-2 top-2 rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase",
                            selected
                              ? "bg-red-600 text-white"
                              : isOutOfStock
                                ? "bg-zinc-800 text-zinc-400"
                                : "bg-white/10 text-zinc-300",
                          )}
                        >
                          {selected ? `Dipilih · x${item.quantity}` : `x${item.quantity}`}
                        </span>
                      </div>

                      <h2 className="mt-3 line-clamp-1 text-xs font-bold text-white">
                        {item.product.name}
                      </h2>

                      <div className="mt-2 flex w-full items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-extrabold text-red-400">
                            {formatCurrency(item.lineTotal)}
                          </p>
                          {hasDiscount ? (
                            <p className="truncate text-[10px] text-zinc-500 line-through">
                              {formatCurrency(item.product.compareAtPrice * item.quantity)}
                            </p>
                          ) : null}
                        </div>

                        <span
                          aria-hidden="true"
                          className={cn(
                            "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition",
                            selected
                              ? "bg-red-600 text-white"
                              : "bg-white/10 text-zinc-200 group-hover:bg-red-600 group-hover:text-white",
                          )}
                        >
                          {selected ? <Check className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Column: Selected Items Ready for Checkout */}
          <div className="sticky top-24 rounded-3xl border border-white/10 bg-[#121216] p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-extrabold tracking-tight text-white">Ringkasan Checkout</h2>
              {selectedItems.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setSelectedItemIds([])}
                  className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-zinc-300 transition hover:bg-white/10 hover:text-white"
                >
                  Reset Pilihan
                </button>
              ) : cartItems.length > 0 ? (
                <button
                  type="button"
                  disabled={isClearingAll}
                  onClick={() => void handleClearAll()}
                  className="rounded-full border border-red-500/30 bg-red-600/10 px-3 py-1.5 text-xs font-bold text-red-400 transition hover:bg-red-600/20 disabled:opacity-50"
                >
                  Hapus Semua
                </button>
              ) : null}
            </div>

            {selectedItems.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-white/15 bg-[#0d0d11] px-5 py-10 text-center">
                <p className="text-sm font-bold text-white">Belum ada produk dipilih</p>
                <p className="mt-1 text-xs text-zinc-400">
                  Klik produk di kolom kiri untuk memasukkannya ke sini.
                </p>
              </div>
            ) : (
              <div className="mt-4 max-h-[380px] space-y-3 overflow-y-auto pr-1">
                {selectedItems.map((item) => {
                  const isPending = pendingItemIds.includes(item.id);
                  const logoUrl = resolveProductLogoUrl(item.product);
                  const ProductIcon = getProductIcon(item.product.iconKey);
                  const isOutOfStock = item.product.stockCount < 1;

                  return (
                    <div
                      key={item.id}
                      className={cn(
                        "flex items-center gap-3 rounded-2xl border border-red-500/30 bg-[#16161c] p-3",
                        isOutOfStock && "border-red-500/60 opacity-80",
                      )}
                    >
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[#0c0c10] p-2">
                        {logoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={logoUrl}
                            alt={item.product.name}
                            width={44}
                            height={44}
                            className="h-11 w-11 object-contain"
                          />
                        ) : (
                          <ProductIcon aria-hidden="true" className="h-6 w-6 text-red-400" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="line-clamp-1 text-xs font-bold text-white">
                            {item.product.name}
                          </p>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => toggleSelection(item.id)}
                              aria-label={`Keluarkan ${item.product.name} dari pilihan`}
                              title="Batalkan pilihan"
                              className="text-zinc-400 transition hover:text-white"
                            >
                              <X aria-hidden="true" className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => void handleRemove(item.id)}
                              aria-label={`Hapus ${item.product.name} dari keranjang`}
                              title="Hapus dari keranjang"
                              className="text-zinc-500 transition hover:text-red-400 disabled:opacity-40"
                            >
                              <Trash2 aria-hidden="true" className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        <p className="mt-0.5 text-[11px] text-zinc-400">
                          {item.product.category} · {formatCurrency(item.product.price)}
                        </p>

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => void handleQuantity(item.id, item.quantity - 1)}
                              aria-label={`Kurangi ${item.product.name}`}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-[#0c0c10] text-zinc-200 hover:border-white/30 disabled:opacity-40"
                            >
                              <Minus aria-hidden="true" className="h-3 w-3" />
                            </button>
                            <span className="min-w-5 text-center text-xs font-extrabold text-white">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={isPending || isOutOfStock || item.quantity >= item.product.stockCount}
                              onClick={() => void handleQuantity(item.id, item.quantity + 1)}
                              aria-label={`Tambah ${item.product.name}`}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-white hover:bg-red-500 disabled:bg-zinc-800 disabled:text-zinc-500"
                            >
                              <Plus aria-hidden="true" className="h-3 w-3" />
                            </button>
                          </div>

                          <p className="text-xs font-extrabold text-white">
                            Total {formatCurrency(item.lineTotal)}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-4 space-y-2.5 rounded-2xl border border-white/10 bg-[#0d0d11] p-4 text-xs">
              <div className="flex items-center justify-between text-zinc-400">
                <span>Total Harga Produk ({selectedItems.length} item)</span>
                <span className="font-semibold text-zinc-200">{formatCurrency(selectedSubtotal)}</span>
              </div>
              <div className="flex items-center justify-between text-zinc-400">
                <span>Biaya Layanan (KitaPay)</span>
                <span className="font-semibold text-zinc-200">
                  {selectedItems.length === 0
                    ? formatCurrency(0)
                    : isPreviewLoading
                      ? "Menghitung..."
                      : estimatedServiceFee > 0
                        ? formatCurrency(estimatedServiceFee)
                        : "Gratis"}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-white/10 pt-2.5 text-sm font-extrabold text-white">
                <span>Estimasi Total Pembayaran</span>
                <span>{formatCurrency(estimatedTotal)}</span>
              </div>
            </div>

            {selectedStockIssue ? (
              <div className="mt-3 rounded-xl border border-red-500/30 bg-red-600/15 px-3.5 py-2.5 text-xs font-semibold text-red-300">
                {selectedStockIssue.product.stockCount < 1
                  ? `${selectedStockIssue.product.name} stok habis dan harus dihapus.`
                  : `${selectedStockIssue.product.name} hanya tersedia ${selectedStockIssue.product.stockCount}.`}
              </div>
            ) : null}

            <button
              type="button"
              disabled={checkoutDisabled}
              onClick={handleProceedToCheckout}
              className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-full bg-red-600 px-5 text-sm font-extrabold text-white shadow-[0_10px_28px_rgba(220,38,38,0.35)] transition hover:bg-red-500 disabled:bg-zinc-800 disabled:text-zinc-500 disabled:shadow-none"
            >
              Lanjut ke Pembayaran
            </button>
          </div>
        </div>

        {/* ==================== MOBILE 2-STEP CART LAYOUT ==================== */}
        <div className="space-y-4 lg:hidden">
          {mobileStep === "select" ? (
            <>
              <div className="flex items-center justify-between">
                <Link
                  href={basePath || "/"}
                  aria-label="Kembali ke beranda"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-[#141418] text-zinc-200"
                >
                  <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                </Link>
                <h1 className="text-base font-extrabold text-white">Keranjang</h1>
                {cartItems.length > 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedItemIds(
                        selectedItemIds.length === cartItems.length
                          ? []
                          : cartItems.map((item) => item.id),
                      )
                    }
                    className="text-xs font-bold text-red-400"
                  >
                    {selectedItemIds.length === cartItems.length ? "Reset" : "Pilih Semua"}
                  </button>
                ) : (
                  <span className="w-10" />
                )}
              </div>

              {isLoading ? (
                <CartPageSkeleton />
              ) : cartItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/15 bg-[#121216] px-5 py-12 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-600/15 text-red-400">
                    <ShoppingCart aria-hidden="true" className="h-5 w-5" />
                  </div>
                  <p className="mt-4 text-base font-bold text-white">Keranjang masih kosong</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Jelajahi katalog dan tambahkan produk digital favorit Anda ke keranjang.
                  </p>
                  <Link
                    href={basePath || "/"}
                    className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-full bg-red-600 px-6 text-xs font-extrabold text-white"
                  >
                    Lihat Katalog
                  </Link>
                </div>
              ) : (
                <>
                  <p className="text-xs text-zinc-400">
                    Tap produk di bawah untuk memilih item yang ingin di-checkout.
                  </p>

                  <div className="space-y-3">
                    {cartItems.map((item) => {
                      const selected = selectedItemIds.includes(item.id);
                      const isPending = pendingItemIds.includes(item.id);
                      const logoUrl = resolveProductLogoUrl(item.product);
                      const ProductIcon = getProductIcon(item.product.iconKey);
                      const isOutOfStock = item.product.stockCount < 1;

                      return (
                        <div
                          key={`mobile-${item.id}`}
                          role="button"
                          tabIndex={0}
                          aria-pressed={selected}
                          onClick={() => toggleSelection(item.id)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              toggleSelection(item.id);
                            }
                          }}
                          className={cn(
                            "rounded-2xl border p-3.5 transition",
                            selected
                              ? "border-red-500 bg-red-600/10"
                              : "border-white/10 bg-[#141418]",
                          )}
                        >
                          <div className="flex items-start gap-3">
                            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-[#0c0c10] p-2.5">
                              {logoUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={logoUrl}
                                  alt={item.product.name}
                                  width={48}
                                  height={48}
                                  className="h-12 w-12 object-contain"
                                />
                              ) : (
                                <ProductIcon aria-hidden="true" className="h-6 w-6 text-red-400" />
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <p className="line-clamp-2 text-sm font-bold leading-snug text-white">
                                  {item.product.name}
                                </p>
                                {selected ? (
                                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                    <Check aria-hidden="true" className="h-3 w-3" />
                                    Dipilih
                                  </span>
                                ) : null}
                              </div>

                              <div className="mt-2 flex items-center justify-between gap-2">
                                <span className="inline-block rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-zinc-300">
                                  {item.product.category}
                                </span>
                                <p className="text-sm font-black text-white">
                                  {formatCurrency(item.lineTotal)}
                                </p>
                              </div>
                            </div>
                          </div>

                          <div
                            className="mt-3 flex items-center justify-between border-t border-white/10 pt-2.5"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <span
                              className={cn(
                                "text-xs font-semibold",
                                isOutOfStock ? "text-red-400" : "text-zinc-400",
                              )}
                            >
                              {isOutOfStock ? "Stok habis" : `Stok ${item.product.stockCount}`}
                            </span>

                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => void handleRemove(item.id)}
                                aria-label={`Hapus ${item.product.name}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:text-red-400 disabled:opacity-40"
                              >
                                <Trash2 aria-hidden="true" className="h-4 w-4" />
                              </button>

                              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#0c0c10] px-1.5 py-1">
                                <button
                                  type="button"
                                  disabled={isPending}
                                  onClick={() => void handleQuantity(item.id, item.quantity - 1)}
                                  aria-label={`Kurangi ${item.product.name}`}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-full text-zinc-200 disabled:opacity-40"
                                >
                                  <Minus aria-hidden="true" className="h-3.5 w-3.5" />
                                </button>
                                <span className="min-w-5 text-center text-xs font-extrabold text-white">
                                  {item.quantity}
                                </span>
                                <button
                                  type="button"
                                  disabled={
                                    isPending || isOutOfStock || item.quantity >= item.product.stockCount
                                  }
                                  onClick={() => void handleQuantity(item.id, item.quantity + 1)}
                                  aria-label={`Tambah ${item.product.name}`}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-red-600 text-white disabled:bg-zinc-800 disabled:text-zinc-500"
                                >
                                  <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Step 1 Sticky Footer CTA -> Go to Summary */}
                  <div className="fixed inset-x-0 bottom-[68px] z-40 border-t border-white/10 bg-[#0d0d11]/95 px-4 py-3 backdrop-blur-md lg:hidden">
                    <div className="mx-auto flex max-w-md items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-zinc-400">
                          {selectedItems.length} produk · est. +fee
                        </p>
                        <p className="truncate text-sm font-black text-white">
                          {formatCurrency(estimatedTotal)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={selectedItems.length === 0}
                        onClick={() => setMobileStep("summary")}
                        className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-red-600 px-5 text-xs font-extrabold text-white transition hover:bg-red-500 disabled:bg-zinc-800 disabled:text-zinc-500"
                      >
                        Lanjut Ringkasan
                        <ArrowRight aria-hidden="true" className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </>
          ) : (
            /* Step 2: Mobile Price Accumulation & Checkout */
            <>
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setMobileStep("select")}
                  aria-label="Kembali ke daftar keranjang"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-[#141418] text-zinc-200"
                >
                  <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                </button>
                <h1 className="text-base font-extrabold text-white">Ringkasan Pesanan</h1>
                <span className="w-10" />
              </div>

              <div className="space-y-2.5">
                {selectedItems.map((item) => {
                  const logoUrl = resolveProductLogoUrl(item.product);
                  const ProductIcon = getProductIcon(item.product.iconKey);
                  return (
                    <div
                      key={`summary-${item.id}`}
                      className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#141418] p-3"
                    >
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#0c0c10] p-2">
                        {logoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={logoUrl}
                            alt={item.product.name}
                            width={36}
                            height={36}
                            className="h-9 w-9 object-contain"
                          />
                        ) : (
                          <ProductIcon aria-hidden="true" className="h-5 w-5 text-red-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-1 text-xs font-bold text-white">{item.product.name}</p>
                        <p className="mt-0.5 text-[11px] text-zinc-400">
                          {item.quantity} × {formatCurrency(item.product.price)}
                        </p>
                      </div>
                      <p className="text-xs font-black text-white">{formatCurrency(item.lineTotal)}</p>
                    </div>
                  );
                })}
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#141418] p-4">
                <h2 className="text-sm font-extrabold text-white">Akumulasi Harga</h2>
                <div className="mt-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between text-zinc-400">
                    <span>Subtotal ({selectedItems.length} produk)</span>
                    <span className="font-semibold text-zinc-200">{formatCurrency(selectedSubtotal)}</span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-400">
                    <span>Biaya Layanan (KitaPay)</span>
                    <span className="font-semibold text-zinc-200">
                      {isPreviewLoading
                        ? "Menghitung..."
                        : estimatedServiceFee > 0
                          ? formatCurrency(estimatedServiceFee)
                          : "Gratis"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-white/10 pt-2.5 text-base font-black text-white">
                    <span>Estimasi Total</span>
                    <span>{formatCurrency(estimatedTotal)}</span>
                  </div>
                </div>

                {selectedStockIssue ? (
                  <div className="mt-3 rounded-xl border border-red-500/30 bg-red-600/15 px-3 py-2 text-xs font-semibold text-red-300">
                    {selectedStockIssue.product.stockCount < 1
                      ? `${selectedStockIssue.product.name} stok habis dan harus dihapus.`
                      : `${selectedStockIssue.product.name} hanya tersedia ${selectedStockIssue.product.stockCount}.`}
                  </div>
                ) : null}

                <button
                  type="button"
                  disabled={checkoutDisabled}
                  onClick={handleProceedToCheckout}
                  className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-full bg-red-600 text-sm font-extrabold text-white shadow-[0_8px_22px_rgba(220,38,38,0.35)] transition hover:bg-red-500 disabled:bg-zinc-800 disabled:text-zinc-500 disabled:shadow-none"
                >
                  Checkout
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      <StockWarningDialog message={stockWarning} onClose={() => setStockWarning(null)} />
    </main>
  );
}
