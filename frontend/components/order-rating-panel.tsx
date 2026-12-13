"use client";

import { Loader2, Star } from "lucide-react";
import type { Order } from "@/lib/types";
import { cn } from "@/lib/utils";

type OrderRatingPanelProps = {
  order: Order;
  busyProductId: string | null;
  onRate: (productId: string, rating: number) => void;
};

function getUniqueOrderProducts(order: Order) {
  const seen = new Set<string>();

  return order.items.filter((item) => {
    if (seen.has(item.productId)) {
      return false;
    }

    seen.add(item.productId);
    return true;
  });
}

export function OrderRatingPanel({ order, busyProductId, onRate }: OrderRatingPanelProps) {
  const ratedProductIds = new Set((order.productRatings ?? []).map((entry) => entry.productId));
  const uniqueProducts = getUniqueOrderProducts(order);
  const isSandboxOrder = order.mode === "sandbox";

  if (
    order.orderType === "reseller_upgrade" ||
    order.orderType === "reseller_deposit" ||
    order.status !== "success" ||
    uniqueProducts.length === 0
  ) {
    return null;
  }

  return (
    <div className="theme-rating-panel rounded-[24px] border p-4">
      <div className="flex items-start gap-3">
        <div className="theme-rating-icon flex h-11 w-11 items-center justify-center rounded-2xl">
          <Star className="h-5 w-5 fill-current" />
        </div>
        <div>
          <h3 className="theme-rating-title text-lg font-bold">Beri rating produk</h3>
          <p className="theme-rating-copy text-sm">
            {isSandboxOrder
              ? "Panel rating tetap ditampilkan untuk testing tampilan, tetapi tidak merekam rating ke data live."
              : "Setelah transaksi selesai, customer bisa kasih penilaian per produk dari order ini."}
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        {uniqueProducts.map((item) => {
          const submittedRating = order.productRatings?.find((entry) => entry.productId === item.productId) ?? null;
          const isBusy = busyProductId === item.productId;
          const alreadyRated = Boolean(submittedRating || ratedProductIds.has(item.productId));
          const isDisabled = isSandboxOrder || alreadyRated || isBusy;

          return (
            <div key={item.productId} className="theme-rating-card rounded-[20px] border px-4 py-4 shadow-sm">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="theme-rating-title font-bold">{item.product?.name ?? item.productId}</p>
                  <p className="theme-rating-muted mt-1 text-sm">
                    Qty {item.quantity}
                  </p>
                </div>
                {submittedRating ? (
                  <span className="theme-rating-done rounded-full px-3 py-1 text-xs font-bold">
                    Sudah dinilai {submittedRating.rating}/5
                  </span>
                ) : null}
              </div>

              <div className="mt-4 grid grid-cols-5 gap-2 sm:flex sm:flex-wrap">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={`${item.productId}-${value}`}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => onRate(item.productId, value)}
                    className={cn(
                      "inline-flex h-11 w-full items-center justify-center rounded-full border transition sm:w-11",
                      alreadyRated
                        ? value <= (submittedRating?.rating ?? 0)
                          ? "theme-rating-star-active"
                          : "theme-rating-star-muted"
                        : isSandboxOrder
                          ? "theme-rating-star-muted"
                        : "theme-rating-star-idle",
                      isDisabled && "cursor-not-allowed",
                    )}
                    aria-label={`Beri rating ${value} bintang untuk ${item.product?.name ?? item.productId}`}
                  >
                    {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Star className="h-4 w-4 fill-current" />}
                  </button>
                ))}
              </div>

              <p className="theme-rating-muted mt-3 text-xs font-medium">
                {isSandboxOrder
                  ? "Mode sandbox hanya menampilkan preview komponen rating."
                  : submittedRating
                  ? "Terima kasih, rating produk ini sudah tersimpan."
                  : "Pilih 1 sampai 5 bintang untuk merekam kepuasan customer."}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
