"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { getStorefrontBootstrap } from "@/lib/api";
import type { HomeCmsConfig, StoreMode } from "@/lib/types";
import { sanitizeImageUrl, sanitizeSafeHref } from "@/lib/utils";

const STOREFRONT_BOOTSTRAP_INVALIDATION_KEY = "nexora-storefront-bootstrap-invalidated-at";
const STOREFRONT_BOOTSTRAP_INVALIDATION_EVENT = "nexora:storefront-bootstrap-invalidated";

function resolveStoreMode(pathname: string): StoreMode {
  return pathname.startsWith("/sandbox") ? "sandbox" : "production";
}

function buildResolvedPath(pathname: string, targetHref: string) {
  const fallbackPath = pathname.startsWith("/sandbox") ? "/sandbox/catalog" : "/catalog";
  const safeTargetHref = sanitizeSafeHref(targetHref, fallbackPath);

  if (/^https?:\/\//i.test(safeTargetHref)) {
    return safeTargetHref;
  }

  const basePath = pathname.startsWith("/sandbox") ? "/sandbox" : "";
  return basePath && !safeTargetHref.startsWith(basePath) ? `${basePath}${safeTargetHref}` : safeTargetHref;
}

function shouldSkipPromoPopup(pathname: string) {
  const isHomePath = pathname === "/" || pathname === "/sandbox";
  const isBlockedPath =
    pathname.startsWith("/admin") ||
    pathname.startsWith("/sandbox/admin") ||
    pathname.startsWith("/login");

  return !isHomePath || isBlockedPath;
}

export function StorefrontPromoPopup() {
  const pathname = usePathname();
  const [homeCms, setHomeCms] = useState<HomeCmsConfig | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const isLoadingRef = useRef(false);

  const mode = useMemo(() => resolveStoreMode(pathname), [pathname]);

  useEffect(() => {
    if (!pathname || shouldSkipPromoPopup(pathname)) {
      setIsOpen(false);
      return;
    }

    let isCancelled = false;

    const loadPromo = (forceFresh = false) => {
      if (isLoadingRef.current) {
        return;
      }

      isLoadingRef.current = true;
      void getStorefrontBootstrap({ includeCart: false, mode, forceFresh })
        .then((bootstrap) => {
          if (isCancelled) {
            return;
          }

          setHomeCms(bootstrap.homeCms);
          const shouldOpen = Boolean(
            bootstrap.homeCms?.promoBanner.enabled && bootstrap.homeCms?.promoBanner.imageUrl,
          );
          setIsOpen(shouldOpen);
        })
        .catch(() => {
          if (!isCancelled) {
            setIsOpen(false);
          }
        })
        .finally(() => {
          isLoadingRef.current = false;
        });
    };

    loadPromo(false);

    const handleStorage = (event: StorageEvent) => {
      if (event.key === STOREFRONT_BOOTSTRAP_INVALIDATION_KEY) {
        loadPromo(true);
      }
    };

    const handleBootstrapInvalidation = () => {
      loadPromo(true);
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener(STOREFRONT_BOOTSTRAP_INVALIDATION_EVENT, handleBootstrapInvalidation);

    return () => {
      isCancelled = true;
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(STOREFRONT_BOOTSTRAP_INVALIDATION_EVENT, handleBootstrapInvalidation);
    };
  }, [mode, pathname]);

  function closePromo() {
    setIsOpen(false);
  }

  const promoImageUrl = sanitizeImageUrl(homeCms?.promoBanner.imageUrl);

  if (
    !pathname ||
    shouldSkipPromoPopup(pathname) ||
    !isOpen ||
    !homeCms?.promoBanner.enabled ||
    !promoImageUrl
  ) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/55 px-4">
      <div className="theme-store-popover relative w-full max-w-[18rem] rounded-[30px] border border-slate-200 bg-white p-3 shadow-[0_28px_80px_rgba(15,23,42,0.28)]">
        <button
          type="button"
          onClick={closePromo}
          className="absolute right-3 top-3 z-[1] inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-slate-700 shadow-[0_6px_18px_rgba(15,23,42,0.14)]"
          aria-label="Tutup promosi"
        >
          <i className="fi fi-ss-cross text-sm"></i>
        </button>

        <Link
          href={buildResolvedPath(pathname, homeCms.promoBanner.targetHref || "/catalog")}
          onClick={closePromo}
          className="block"
        >
          <div className="relative aspect-[9/16] overflow-hidden rounded-[24px] bg-slate-100">
            <Image
              src={promoImageUrl}
              alt={homeCms.promoBanner.title}
              fill
              unoptimized
              className="object-contain"
            />
          </div>
          <div className="px-2 pb-2 pt-3 text-center">
            <p className="text-sm font-bold text-slate-950">{homeCms.promoBanner.title}</p>
            <p className="mt-1 text-xs text-slate-500">Ketuk banner untuk membuka detail promo.</p>
          </div>
        </Link>
      </div>
    </div>
  );
}
