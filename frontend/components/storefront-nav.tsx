"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CaretDown as ChevronDown,
  House,
  Plus,
  SignIn as LogIn,
  Receipt as ReceiptText,
  ShieldCheck,
  ShoppingCart,
  Trophy,
  User as UserRound,
  Wallet,
} from "@phosphor-icons/react";
import rofLogoWhite from "@/assets/logo/Nexora Logo + Typograph.png";
import { useAuth } from "@/components/auth-provider";

import { cn, formatCurrency } from "@/lib/utils";

const navItems = [
  { href: "/", label: "Beranda", icon: House },
  { href: "/cart", label: "Keranjang", icon: ShoppingCart },
  { href: "/tracking", label: "Pesanan", icon: ReceiptText },
  { href: "/leaderboard", label: "Top Buyer", icon: Trophy },
] as const;

export function StorefrontNav({
  cartCount,
  basePath = "",
  sandboxLabel,
  transparentOnTop = false,
}: {
  cartCount?: number;
  basePath?: string;
  sandboxLabel?: string;
  transparentOnTop?: boolean;
}) {
  const pathname = usePathname();
  const { impersonationEmail, user, logout } = useAuth();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const desktopProfileMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileProfileMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!transparentOnTop) {
      setIsScrolled(true);
      return;
    }

    function handleScroll() {
      setIsScrolled(window.scrollY > 24);
    }

    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [transparentOnTop]);

  useEffect(() => {
    if (!isProfileOpen) {
      return;
    }

    function handlePointerDown(event: MouseEvent) {
      const targetNode = event.target as Node;
      const clickedDesktopMenu = desktopProfileMenuRef.current?.contains(targetNode) ?? false;
      const clickedMobileMenu = mobileProfileMenuRef.current?.contains(targetNode) ?? false;

      if (!clickedDesktopMenu && !clickedMobileMenu) {
        setIsProfileOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsProfileOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isProfileOpen]);

  const avatarLabel = useMemo(() => {
    const source = user?.displayName?.trim() || user?.email?.trim() || "RF";
    return source
      .split(" ")
      .slice(0, 2)
      .map((word) => word.charAt(0))
      .join("")
      .toUpperCase()
      .substring(0, 2);
  }, [user]);


  const isResellerAccount = user?.role === "reseller";
  const isOwnerAccount = user?.role === "owner";
  const isDeveloperAccount = user?.role === "developer";
  const isStockerAccount = user?.role === "stocker";

  function resolveNavHref(href: string) {
    if (href.startsWith("/reseller") || href.startsWith("/admin")) {
      return href;
    }

    return `${basePath}${href}` || href;
  }

  const visibleDesktopNavItems = [
    ...navItems.filter(item => item.href !== "/cart"),
    ...(!sandboxLabel && (isOwnerAccount || isDeveloperAccount || isStockerAccount)
      ? [{ href: "/admin", label: "Admin", icon: ShieldCheck }]
      : []),
  ];

  const mobileNavItems = navItems.map((item) => ({
    ...item,
    resolvedHref: resolveNavHref(item.href),
  }));

  const cartHref = `${basePath}/cart` || "/cart";

  function isItemActive(itemHref: string, itemRootHref: string) {
    return itemRootHref === "/"
      ? pathname === itemHref
      : pathname === itemHref || pathname.startsWith(`${itemHref}/`);
  }

  return (
    <>
      <header
        className={cn(
          "z-50 px-3 sm:px-6 lg:px-8 transition-all duration-300",
          transparentOnTop
            ? cn("pointer-events-none fixed inset-x-0 top-0", isScrolled ? "pt-2" : "pt-3")
            : "sticky top-0 pt-2.5 pb-2",
        )}
      >
        <div
          className={cn(
            "pointer-events-auto mx-auto flex max-w-5xl flex-col gap-2 rounded-2xl border px-4 py-2.5 transition-all duration-300 sm:px-6 lg:grid lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:items-center lg:gap-4",
            transparentOnTop && !isScrolled
              ? "glass-surface border-white/30 bg-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_10px_30px_rgba(0,0,0,0.22)] backdrop-blur-md backdrop-saturate-150"
              : "glass-surface border-white/15 bg-[#0c0c10]/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_14px_38px_rgba(0,0,0,0.55)] backdrop-blur-xl backdrop-saturate-150",
          )}
        >
          <div className="flex items-center justify-between gap-3 lg:justify-start">
            <Link
              href={`${basePath}/` || "/"}
              className="flex min-w-0 shrink-0 items-center py-0.5 transition opacity-95 hover:opacity-100"
              aria-label="Buka beranda Nexora"
            >
              <Image
                src={rofLogoWhite}
                alt="Nexora"
                priority
                className="block h-9 w-auto sm:h-10"
              />
            </Link>

            <div className="flex items-center gap-2 lg:hidden">
              {isResellerAccount ? (
                <Link
                  href={`${basePath}/account#deposit` || "/account#deposit"}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-red-200 bg-red-50/90 px-3 text-xs font-extrabold text-red-800 shadow-sm transition hover:bg-red-100"
                  title="Saldo Deposit Reseller (Klik untuk Top Up)"
                >
                  <Wallet className="h-3.5 w-3.5 text-red-700" />
                  <span>{formatCurrency(user?.depositBalance ?? 0)}</span>
                </Link>
              ) : null}

              <Link
                href={cartHref}
                className={cn(
                  "glass-surface relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-white transition hover:border-red-500/50 hover:bg-red-600/20",
                  transparentOnTop && !isScrolled
                    ? "border-white/30 bg-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] backdrop-blur-md"
                    : "border-white/15 bg-white/[0.08]",
                )}
                aria-label="Buka cart"
              >
                <ShoppingCart className={cn("h-5 w-5 text-white", (cartCount ?? 0) === 0 && "animate-ringCart transform origin-bottom")} />
                {(cartCount ?? 0) > 0 ? (
                  <span className="absolute -right-1 -top-1 inline-flex min-h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-black leading-none text-white shadow-[0_8px_18px_rgba(220,38,38,0.35)]">
                    {cartCount}
                  </span>
                ) : null}
              </Link>

              {user ? (
                <div className="relative" ref={mobileProfileMenuRef}>
                  <button
                    type="button"
                    onClick={() => setIsProfileOpen((current) => !current)}
                    className={cn(
                      "relative inline-flex h-11 w-11 items-center justify-center rounded-full border bg-white text-sm font-bold text-slate-700",
                      isOwnerAccount
                        ? "overflow-hidden border-[#d4a63a] bg-[linear-gradient(135deg,#1f2937_0%,#0f172a_52%,#111827_100%)] shadow-[0_12px_26px_rgba(180,136,16,0.26)] before:pointer-events-none before:absolute before:inset-0 before:rounded-full before:bg-[linear-gradient(118deg,transparent_18%,rgba(255,248,214,0.16)_36%,rgba(255,244,200,0.82)_50%,rgba(255,248,214,0.16)_64%,transparent_82%)] before:animate-idleShine"
                        : isDeveloperAccount
                        ? "developer-account-button overflow-hidden"
                        : isStockerAccount
                        ? "overflow-hidden border-slate-400 bg-[linear-gradient(135deg,#1e293b_0%,#334155_52%,#475569_100%)] shadow-[0_12px_24px_rgba(51,65,85,0.24)] before:pointer-events-none before:absolute before:inset-0 before:rounded-full before:bg-[linear-gradient(118deg,transparent_18%,rgba(255,255,255,0.08)_36%,rgba(226,232,240,0.38)_50%,rgba(255,255,255,0.08)_64%,transparent_82%)] before:animate-idleShine"
                        : isResellerAccount
                        ? "overflow-hidden border-red-400 shadow-[0_12px_24px_rgba(220,38,38,0.18)] before:pointer-events-none before:absolute before:inset-0 before:rounded-full before:bg-[linear-gradient(120deg,transparent_16%,rgba(255,255,255,0.16)_34%,rgba(255,255,255,0.78)_50%,rgba(255,255,255,0.16)_66%,transparent_84%)] before:animate-idleShine"
                        : "border-red-100",
                    )}
                    aria-label="Buka profil"
                  >
                    <span
                      className={cn(
                        "relative z-[1] inline-flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-extrabold text-white",
                        isOwnerAccount
                          ? "bg-[linear-gradient(135deg,#f6e27a_0%,#d4a63a_54%,#b7791f_100%)] text-[#111827] shadow-[0_0_0_4px_rgba(212,166,58,0.22)]"
                          : isDeveloperAccount
                          ? "developer-account-avatar"
                          : isStockerAccount
                          ? "bg-[linear-gradient(135deg,#475569_0%,#64748b_54%,#94a3b8_100%)] text-white shadow-[0_0_0_4px_rgba(100,116,139,0.22)]"
                          : isResellerAccount
                          ? "bg-[linear-gradient(135deg,#b91c1c_0%,#dc2626_52%,#f87171_100%)] shadow-[0_0_0_4px_rgba(239,68,68,0.18)]"
                          : "bg-red-600",
                      )}
                    >
                      {isDeveloperAccount ? <UserRound className="developer-account-icon h-4 w-4" strokeWidth={2.4} /> : avatarLabel}
                    </span>
                    {isDeveloperAccount ? (
                      <span className="developer-account-badge absolute -bottom-1.5 -right-3 z-[2] rounded-full px-1.5 py-[2px] text-[8px] font-black uppercase tracking-[0.18em] shadow-[0_8px_16px_rgba(8,145,178,0.2)]">
                        DEV
                      </span>
                    ) : null}
                  </button>

                  {isProfileOpen ? (
                    <div className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-56 rounded-[20px] border border-slate-200 bg-white p-2 shadow-[0_18px_36px_rgba(15,23,42,0.12)]">
                      {isResellerAccount ? (
                        <div className="mb-1.5 rounded-[14px] border border-red-100 bg-red-50/80 px-3.5 py-2.5">
                          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-red-700">Saldo Deposit</p>
                          <p className="mt-0.5 text-sm font-extrabold text-slate-950">
                            {formatCurrency(user?.depositBalance ?? 0)}
                          </p>
                          <Link
                            href={`${basePath}/account#deposit` || "/account#deposit"}
                            onClick={() => setIsProfileOpen(false)}
                            className="mt-2 inline-flex w-full items-center justify-center gap-1 rounded-full bg-red-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-red-700"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Top Up Deposit
                          </Link>
                        </div>
                      ) : null}
                      <Link
                        href={`${basePath}/account` || "/account"}
                        onClick={() => setIsProfileOpen(false)}
                        className="block rounded-[16px] px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-red-50 hover:text-red-700"
                      >
                        Detail akun
                      </Link>
                      <button
                        type="button"
                        onClick={() => void logout()}
                        className="block w-full rounded-[16px] px-4 py-3 text-left text-sm font-semibold text-slate-700 transition hover:bg-red-50 hover:text-red-700"
                      >
                        Logout
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <Link
                  href="/login"
                  className="inline-flex h-10 items-center justify-center rounded-xl bg-red-600 px-4 text-xs font-bold text-white shadow-[0_8px_20px_rgba(220,38,38,0.3)] transition hover:bg-red-500"
                >
                  Login
                </Link>
              )}
            </div>
          </div>

          {sandboxLabel ? (
            <div className="lg:col-span-3">
              <div className="rounded-full border border-amber-200 bg-amber-50 px-4 py-2 text-center text-[11px] font-bold uppercase tracking-[0.14em] text-amber-800 sm:text-xs">
                {sandboxLabel}
              </div>
            </div>
          ) : null}

          {impersonationEmail ? (
            <div className="lg:col-span-3">
              <div className="rounded-[22px] border border-cyan-200 bg-[linear-gradient(135deg,rgba(236,254,255,0.96),rgba(236,253,245,0.92))] px-4 py-3 text-center text-xs font-semibold text-cyan-900 shadow-[0_12px_28px_rgba(8,145,178,0.08)] sm:text-sm">
                Mode pinjam sesi aktif. Anda sedang menguji storefront sebagai <span className="font-black">{impersonationEmail}</span>.
              </div>
            </div>
          ) : null}

          <nav aria-label="Navigasi utama" className="hidden flex-wrap items-center gap-1 lg:flex lg:justify-center">
            {visibleDesktopNavItems.map((item) => {
              const Icon = item.icon;
              const itemHref = resolveNavHref(item.href);
              const active = isItemActive(itemHref, item.href);
              const isCart = item.href === "/cart";

              return (
                <Link
                  key={item.href}
                  href={itemHref}
                  aria-label={item.label}
                  className={cn(
                    "relative inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition sm:text-sm",
                    active
                      ? transparentOnTop && !isScrolled
                        ? "glass-surface border border-white/30 bg-white/20 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4)]"
                        : "glass-surface border border-white/15 bg-white/15 text-white"
                      : "text-white/85 hover:bg-white/10 hover:text-white",
                  )}
                >
                  <Icon aria-hidden="true" weight={active ? "fill" : "duotone"} className="h-[17px] w-[17px] shrink-0" />
                  <span>{item.label}</span>
                  {isCart && (cartCount ?? 0) > 0 ? (
                    <span className="ml-1 inline-flex min-h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-black leading-none text-white">
                      {cartCount}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>

          <div className="hidden items-center justify-end gap-3 lg:flex">
            {isResellerAccount ? (
              <Link
                href={`${basePath}/account#deposit` || "/account#deposit"}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-red-200 bg-red-50/90 px-3.5 text-xs font-extrabold text-red-800 shadow-[0_10px_22px_rgba(220,38,38,0.08)] transition hover:border-red-300 hover:bg-red-100"
                title="Klik untuk Top Up Saldo Deposit"
              >
                <Wallet className="h-4 w-4 text-red-700" />
                <span>{formatCurrency(user?.depositBalance ?? 0)}</span>
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-white">
                  <Plus className="h-3 w-3" />
                </span>
              </Link>
            ) : null}

            {user ? (
              <div className="relative" ref={desktopProfileMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsProfileOpen((current) => !current)}
                  className={cn(
                    "relative inline-flex items-center gap-2 rounded-full border bg-white px-2.5 py-2 text-sm font-semibold text-slate-700 shadow-[0_10px_22px_rgba(220,38,38,0.08)] transition hover:bg-red-50",
                    isOwnerAccount
                      ? "overflow-hidden border-[#d4a63a] bg-[linear-gradient(135deg,#1f2937_0%,#0f172a_52%,#111827_100%)] text-[#fff7d6] shadow-[0_14px_30px_rgba(180,136,16,0.24)] before:pointer-events-none before:absolute before:inset-0 before:rounded-full before:bg-[linear-gradient(115deg,transparent_20%,rgba(255,246,214,0.18)_38%,rgba(255,241,189,0.72)_50%,rgba(255,246,214,0.18)_62%,transparent_80%)] before:opacity-90 before:animate-idleShine hover:bg-[linear-gradient(135deg,#273244_0%,#111827_56%,#172033_100%)]"
                      : isDeveloperAccount
                      ? "developer-account-button overflow-hidden"
                      : isStockerAccount
                      ? "overflow-hidden border-slate-400 bg-[linear-gradient(135deg,#1e293b_0%,#334155_52%,#475569_100%)] text-slate-100 shadow-[0_14px_28px_rgba(51,65,85,0.24)] before:pointer-events-none before:absolute before:inset-0 before:rounded-full before:bg-[linear-gradient(115deg,transparent_20%,rgba(255,255,255,0.08)_38%,rgba(226,232,240,0.34)_50%,rgba(255,255,255,0.08)_62%,transparent_80%)] before:opacity-90 before:animate-idleShine hover:bg-[linear-gradient(135deg,#273449_0%,#334155_56%,#526174_100%)]"
                      : isResellerAccount
                      ? "overflow-hidden border-red-400 shadow-[0_12px_26px_rgba(220,38,38,0.18)] before:pointer-events-none before:absolute before:inset-0 before:rounded-full before:bg-[linear-gradient(115deg,transparent_20%,rgba(255,255,255,0.18)_38%,rgba(255,255,255,0.75)_50%,rgba(255,255,255,0.18)_62%,transparent_80%)] before:opacity-90 before:animate-idleShine"
                      : "border-red-100 hover:border-red-200",
                  )}
                  aria-label="Buka profil"
                >
                  <span
                    className={cn(
                      "relative z-[1] inline-flex h-9 w-9 items-center justify-center rounded-full text-xs font-extrabold text-white",
                      isOwnerAccount
                        ? "bg-[linear-gradient(135deg,#f6e27a_0%,#d4a63a_54%,#b7791f_100%)] text-[#111827] shadow-[0_0_0_4px_rgba(212,166,58,0.18)]"
                        : isDeveloperAccount
                        ? "developer-account-avatar"
                        : isStockerAccount
                        ? "bg-[linear-gradient(135deg,#475569_0%,#64748b_54%,#94a3b8_100%)] text-white shadow-[0_0_0_4px_rgba(100,116,139,0.18)]"
                        : isResellerAccount
                        ? "bg-[linear-gradient(135deg,#b91c1c_0%,#dc2626_52%,#f87171_100%)] shadow-[0_0_0_4px_rgba(239,68,68,0.18)]"
                        : "bg-red-600",
                    )}
                  >
                    {isDeveloperAccount ? <UserRound className="developer-account-icon h-[18px] w-[18px]" strokeWidth={2.4} /> : avatarLabel}
                  </span>
                  {isDeveloperAccount ? (
                    <span className="developer-account-badge relative z-[1] rounded-full px-2 py-1 text-[10px] font-black uppercase tracking-[0.2em]">
                      DEV
                    </span>
                  ) : null}
                  <ChevronDown
                    className={cn(
                      "relative z-[1] h-4 w-4",
                      isOwnerAccount
                        ? "text-[#f6e27a]"
                        : isDeveloperAccount
                        ? "developer-account-chevron"
                        : isStockerAccount
                        ? "text-slate-200"
                        : "text-red-700",
                    )}
                  />
                </button>

                {isProfileOpen ? (
                  <div className="absolute right-0 top-[calc(100%+0.75rem)] z-50 w-60 rounded-[24px] border border-slate-200 bg-white p-2 shadow-[0_24px_60px_rgba(15,23,42,0.18)]">
                    {isResellerAccount ? (
                      <div className="mb-1.5 rounded-[16px] border border-red-100 bg-red-50/80 px-4 py-3">
                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-red-700">Saldo Deposit</p>
                        <p className="mt-1 text-base font-extrabold text-slate-950">
                          {formatCurrency(user?.depositBalance ?? 0)}
                        </p>
                        <Link
                          href={`${basePath}/account#deposit` || "/account#deposit"}
                          onClick={() => setIsProfileOpen(false)}
                          className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-red-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-red-700"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Top Up Deposit
                        </Link>
                      </div>
                    ) : null}
                      <Link
                        href={`${basePath}/account` || "/account"}
                      onClick={() => setIsProfileOpen(false)}
                      className="block rounded-[18px] px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-red-50 hover:text-red-700"
                    >
                      Detail akun
                    </Link>
                    <button
                      type="button"
                      onClick={() => void logout()}
                      className="block w-full rounded-[18px] px-4 py-3 text-left text-sm font-semibold text-slate-700 transition hover:bg-red-50 hover:text-red-700"
                    >
                      Logout
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <Link
                href="/login"
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-red-600 px-4 text-xs font-bold text-white shadow-[0_8px_22px_rgba(220,38,38,0.38)] transition hover:bg-red-500 sm:text-sm"
              >
                <LogIn aria-hidden="true" className="h-4 w-4" />
                Login
              </Link>
            )}
            <Link
              href={cartHref}
              className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.08] text-zinc-100 transition hover:border-red-500/50 hover:bg-red-600/20 hover:text-white"
              aria-label="Buka keranjang"
            >
              <ShoppingCart aria-hidden="true" className={cn("h-5 w-5 text-white", (cartCount ?? 0) === 0 && "animate-ringCart transform origin-bottom")} />
              {(cartCount ?? 0) > 0 ? (
                <span className="absolute -right-1 -top-1 inline-flex min-h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-black leading-none text-white">
                  {cartCount}
                </span>
              ) : null}
            </Link>
          </div>
        </div>
      </header>

      <nav className="glass-surface fixed inset-x-0 bottom-0 z-50 border-t border-white/15 bg-[#09090b]/70 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl backdrop-saturate-150 lg:hidden">
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1 md:gap-2">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const active = isItemActive(item.resolvedHref, item.href);
            const isCartItem = item.href === "/cart";

            return (
              <Link
                key={item.href}
                href={item.resolvedHref}
                aria-label={item.label}
                className={cn(
                  "relative flex h-12 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-[11px] font-bold transition",
                  active
                    ? "bg-red-600 text-white shadow-[0_10px_22px_rgba(220,38,38,0.3)]"
                    : "text-zinc-400 hover:bg-white/5 hover:text-white",
                )}
              >
                <div className="relative">
                  <Icon aria-hidden="true" weight={active ? "fill" : "duotone"} className="h-5 w-5" />
                  {isCartItem && (cartCount ?? 0) > 0 ? (
                    <span
                      className={cn(
                        "absolute -right-2.5 -top-2.5 inline-flex min-h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-black leading-none shadow-sm",
                        active ? "bg-white text-red-700" : "bg-red-600 text-white",
                      )}
                    >
                      {cartCount}
                    </span>
                  ) : null}
                </div>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
