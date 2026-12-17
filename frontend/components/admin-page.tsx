"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import Image from "next/image";
import Link from "next/link";
import { createPortal } from "react-dom";
import rofLogo from "@/assets/logo/Nexora Logo + Typograph.png";
import { useAuth } from "@/components/auth-provider";
import { AdminSupplierPanel } from "@/components/admin-supplier-panel";
import { CustomDatePicker } from "@/components/custom-date-picker";
import { SkeletonBlock } from "@/components/loading-ui";
import {
  ArrowsClockwise,
  ArrowSquareOut,
  ChartLineUp,
  CheckCircle,
  FloppyDisk,
  Package as PackagePhosphor,
  PaintBrushBroad,
  Receipt,
  SquaresFour,
  Trophy,
  UserSwitch,
  X as XPhosphor,
} from "@phosphor-icons/react";
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  Download,
  EyeOff,
  Loader2,
  Package,
  QrCode,
  Search,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import {
  approveReviewQueueItem,
  cleanupUnpaidAdminTransactions,
  clearDeveloperImpersonation,
  clearStorefrontBootstrapCache,
  deleteAdminTransaction,
  getDeveloperImpersonationEmail,
  createVoucher,
  createInventoryAccount,
  deleteAdminProduct,
  deleteInventoryAccount,
  deleteVoucher,
  getAdminCmsBootstrap,
  getAdminFinanceBootstrap,
  getAdminRevenueSummary,
  getAdminStockBootstrap,
  getAdminTransactionDetail,
  getAdminTransactions,
  getAdminTransactionsBootstrap,
  getReviewQueueDetail,
  importInventoryAccounts,
  resolveDeveloperImpersonationTarget,
  setAdminTransactionStatus,
  setUserRoleByEmail,
  updateAdminProduct,
  updateHomeCmsConfig,
  updateInventoryAccountStatus,
  updateVoucher,
  adjustAvailableInventory,
  rejectReviewQueueItem,
} from "@/lib/api";
import type {
  AdminCmsBootstrap,
  AdminFinanceBootstrap,
  AdminRevenueSummary,
  AdminStockBootstrap,
  AdminTransactionDetail,
  AdminTransactionSummary,
  AdminTransactionsBootstrap,
  HomeCmsConfig,
  InventoryAccount,
  Order,
  Product,
  ReviewQueueDetail,
  ReviewQueueSummaryItem,
  StockSnapshot,
  StoreMode,
  Voucher,
} from "@/lib/types";
import { PRODUCT_LOGO_PRESETS, resolveAutomaticProductLogoUrl } from "@/lib/product-logos";
import { formatCurrency, formatDateTime, formatDateTimeInIndonesianZones } from "@/lib/utils";

const CLOUDINARY_CLOUD_NAME = "b7r4mrsq";
const CLOUDINARY_UPLOAD_PRESET = "rofers";

function optimizeCloudinaryDeliveryUrl(url: string) {
  return url.includes("/image/upload/f_auto,q_auto/")
    ? url
    : url.replace("/image/upload/", "/image/upload/f_auto,q_auto/");
}
const DEFAULT_HOME_CMS: HomeCmsConfig = {
  hero: {
    eyebrow: "Layanan Instan",
    title: "Langganan digital premium dengan pembayaran cepat dan pengiriman otomatis.",
    copy:
      "Nexora Store menghadirkan pengalaman belanja yang ringkas, mulai dari katalog terkurasi, pembayaran gateway yang cepat, hingga pengiriman akun yang terstruktur.",
    primaryCtaLabel: "Lihat Katalog",
    primaryCtaHref: "/catalog",
    secondaryCtaLabel: "Mulai Belanja",
    secondaryCtaHref: "/checkout",
    imageUrl: "",
    imageUrls: [],
  },
  stats: {
    orderCount: null,
    productCount: null,
    activeCategoryCount: null,
  },
  promoBanner: {
    enabled: false,
    title: "Promo spesial Nexora Store",
    imageUrl: "",
    targetHref: "/catalog",
  },
  offerBanner: {
    enabled: false,
    imageUrl: "",
    targetHref: "#catalog-section",
  },
  support: {
    whatsappEnabled: true,
    whatsappLabel: "WhatsApp Admin",
    whatsappHref: "https://wa.me/6281234567890",
    helpLabel: "Bantuan Admin",
    helpHref: "https://wa.me/6281234567890",
    helpText: "Butuh bantuan order, verifikasi, atau pertanyaan produk? Hubungi admin kami.",
  },
  footer: {
    copyrightText: `Copyright ${new Date().getFullYear()} Nexora Store. All rights reserved.`,
    poweredByLabel: "Rinz Group",
    poweredByHref: "https://rinzgroup.web.id",
    instagramUrl: "",
    linkedinUrl: "",
    tiktokUrl: "",
    visitorLabel: "Pengunjung website",
  },
  resellerUpgrade: {
    enabled: false,
    title: "Upgrade ke Reseller",
    copy: "Aktifkan akses reseller untuk membuka katalog dan harga reseller selama masa aktif berlangsung.",
    price: null,
    durationDays: null,
  },
  leaderboardReward: {
    rank1VoucherValue: 50000,
    rank2VoucherValue: 30000,
    rank3VoucherValue: 10000,
    rank4To10VoucherValue: 5000,
    rank1ProductId: null,
    rank2ProductId: null,
    rank3ProductId: null,
    rank4To10ProductId: null,
    allTimeRank1VoucherValue: 100000,
    allTimeRank2VoucherValue: 50000,
    allTimeRank3VoucherValue: 25000,
    allTimeRank4To10VoucherValue: 10000,
    allTimeRank1ProductId: null,
    allTimeRank2ProductId: null,
    allTimeRank3ProductId: null,
    allTimeRank4To10ProductId: null,
  },
  updatedAt: null,
};

type CatalogDraft = {
  name: string;
  category: string;
  sellerName: string;
  active: boolean;
  billingPeriod: string;
  deliverySpeed: string;
  highlight: string;
  iconKey: string;
  productLogoUrl: string;
  description: string;
  outputDescription: string;
  stockSource: "database" | "api";
  apiProductId: string;
  featured: boolean;
};

type PricingDraft = {
  price: string;
  costPrice: string;
  compareAtPrice: string;
  resellerPrice: string;
};

type FinancialView = "overall" | "month" | "fortnight";
type AdminPanelTab = "keuangan" | "stok" | "transaksi" | "katalog" | "cms" | "leaderboard";

type PeriodOption = {
  key: string;
  label: string;
  description: string;
};

type ConfirmDialogTone = "danger" | "warning" | "default";

type ConfirmDialogOptions = {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmDialogTone;
};

type ActionFeedbackTone = "loading" | "success" | "error";

type ActionFeedbackState = {
  tone: ActionFeedbackTone;
  title: string;
  description?: string;
};

type CachedDetail<T> = {
  value: T;
  fetchedAt: number;
};

const ADMIN_PANEL_TABS: Array<{
  key: AdminPanelTab;
  label: string;
  description: string;
  icon: typeof ChartLineUp;
}> = [
  {
    key: "keuangan",
    label: "Keuangan",
    description: "Ringkasan omzet, modal, dan profit bersih.",
    icon: ChartLineUp,
  },
  {
    key: "stok",
    label: "Stok",
    description: "Kelola pricing produk, inventory account, dan ringkasan stok.",
    icon: PackagePhosphor,
  },
  {
    key: "transaksi",
    label: "Transaksi",
    description: "Review pembayaran, log transaksi, dan status operasional pesanan.",
    icon: Receipt,
  },
  {
    key: "katalog",
    label: "Katalog",
    description: "Atur kategori, nama, logo, highlight, dan tampilan kartu produk.",
    icon: SquaresFour,
  },
  {
    key: "cms",
    label: "CMS",
    description: "Ubah banner beranda, headline, promo aktif, dan toggle upgrade reseller.",
    icon: PaintBrushBroad,
  },
  {
    key: "leaderboard",
    label: "Leaderboard",
    description: "Rekap peringkat pelanggan teratas dan data penghargaan.",
    icon: Trophy,
  },
];

const EMPTY_ADMIN_REVENUE_SUMMARY: AdminRevenueSummary = {
  successfulOrderCount: 0,
  resellerTransactionCount: 0,
  resellerTransactionDeduction: 0,
  grossRevenue: 0,
  revenueAfterResellerDeduction: 0,
  totalProductCost: 0,
  grossProfit: 0,
  policyFee: 0,
  netProfit: 0,
};

const productNameCollator = new Intl.Collator("id-ID", {
  numeric: true,
  sensitivity: "base",
});

function compareProductsByName(left: Product, right: Product) {
  const nameComparison = productNameCollator.compare(left.name, right.name);
  return nameComparison || productNameCollator.compare(left.id, right.id);
}

function sortProductsByName(products: Product[]) {
  return [...products].sort(compareProductsByName);
}

function CustomProductSelect({
  value,
  onChange,
  products,
  themeClass
}: {
  value: string;
  onChange: (val: string) => void;
  products: Product[];
  themeClass: "amber" | "slate" | "orange" | "sky";
}) {
  const [isOpen, setIsOpen] = useState(false);
  const selectedProduct = products.find(p => p.id === value);

  let borderClass = "";
  if (themeClass === "amber") borderClass = isOpen ? "border-amber-400 ring-4 ring-amber-100" : "border-slate-200 focus:border-amber-400 focus:ring-4 focus:ring-amber-50";
  else if (themeClass === "slate") borderClass = isOpen ? "border-slate-400 ring-4 ring-slate-100" : "border-slate-200 focus:border-slate-400 focus:ring-4 focus:ring-slate-50";
  else if (themeClass === "orange") borderClass = isOpen ? "border-orange-400 ring-4 ring-orange-100" : "border-slate-200 focus:border-orange-400 focus:ring-4 focus:ring-orange-50";

  return (
    <div className="relative">
      {isOpen && (
        <div className="fixed inset-0 z-10" onClick={() => setIsOpen(false)} />
      )}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`w-full text-left bg-slate-50 border rounded-lg px-3 py-2 text-sm outline-none flex justify-between items-center z-20 relative transition-all ${borderClass}`}
      >
        <span className="truncate">{selectedProduct ? selectedProduct.name : "-- Tanpa App --"}</span>
        <i className="fi fi-rr-angle-small-down ml-2 text-slate-400"></i>
      </button>
      
      {isOpen && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-30 max-h-60 overflow-y-auto overflow-x-hidden p-1">
          <button
            type="button"
            className={`w-full text-left px-3 py-2.5 text-sm rounded-lg transition-colors border-b border-slate-100 mb-1 ${!value ? (themeClass === "amber" ? "bg-amber-50 text-amber-700 font-bold" : themeClass === "slate" ? "bg-slate-100 text-slate-700 font-bold" : "bg-orange-50 text-orange-700 font-bold") : "hover:bg-slate-50 text-slate-700"}`}
            onClick={() => {
              onChange("");
              setIsOpen(false);
            }}
          >
            -- Tanpa App --
          </button>
          {products.map(p => {
            const isSelected = p.id === value;
            let activeClass = "";
            if (isSelected) {
              if (themeClass === "amber") activeClass = "bg-amber-50 text-amber-700 font-bold";
              else if (themeClass === "slate") activeClass = "bg-slate-100 text-slate-700 font-bold";
              else if (themeClass === "orange") activeClass = "bg-orange-50 text-orange-700 font-bold";
            }
            return (
              <button
                key={p.id}
                type="button"
                className={`w-full text-left px-3 py-2.5 text-sm rounded-lg transition-colors truncate ${isSelected ? activeClass : 'text-slate-700 hover:bg-slate-50'}`}
                onClick={() => {
                  onChange(p.id);
                  setIsOpen(false);
                }}
              >
                {p.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AdminPageSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="glass-panel rounded-[28px] p-5 shadow-sm sm:p-6">
            <SkeletonBlock className="h-3 w-20" />
            <SkeletonBlock className="mt-4 h-9 w-36" />
            <SkeletonBlock className="mt-3 h-3 w-28" />
          </div>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.08fr)_minmax(320px,0.92fr)]">
        <div className="grid min-w-0 gap-6">
          <div className="glass-panel rounded-[30px] p-6 shadow-sm sm:p-8">
            <SkeletonBlock className="h-5 w-40" />
            <SkeletonBlock className="mt-3 h-3 w-72 max-w-full" />
            <SkeletonBlock className="mt-6 h-[26rem] w-full" />
          </div>
          <div className="glass-panel rounded-[30px] p-6 shadow-sm sm:p-8">
            <SkeletonBlock className="h-5 w-44" />
            <SkeletonBlock className="mt-3 h-3 w-56 max-w-full" />
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              <SkeletonBlock className="h-32 w-full" />
              <SkeletonBlock className="h-32 w-full" />
            </div>
          </div>
        </div>

        <div className="grid min-w-0 gap-6">
          <div className="glass-panel rounded-[30px] p-6 shadow-sm sm:p-8">
            <SkeletonBlock className="h-5 w-36" />
            <div className="mt-6 space-y-4">
              <SkeletonBlock className="h-36 w-full" />
              <SkeletonBlock className="h-36 w-full" />
              <SkeletonBlock className="h-36 w-full" />
            </div>
          </div>
          <div className="glass-panel rounded-[30px] p-6 shadow-sm sm:p-8">
            <SkeletonBlock className="h-5 w-32" />
            <SkeletonBlock className="mt-6 h-[22rem] w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

function AdminTabBootstrapLoader({
  label,
  description,
}: {
  label: string;
  description: string;
}) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center rounded-[34px] border border-white/70 bg-white/50 p-4 shadow-[0_24px_80px_rgba(15,23,42,0.16)] backdrop-blur-xl">
      <div className="w-full max-w-md rounded-[32px] border border-white/80 bg-white/85 px-6 py-8 text-center shadow-[0_20px_60px_rgba(15,23,42,0.12)]">
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-red-50 to-sky-50 shadow-inner">
          <div className="relative h-16 w-16">
            <div className="absolute inset-0 rounded-full border-[5px] border-red-100" />
            <div className="absolute inset-0 animate-spin rounded-full border-[5px] border-transparent border-t-red-500 border-r-sky-400" />
            <div className="absolute inset-4 rounded-full bg-white shadow-sm" />
            <i className="fi fi-ss-database absolute inset-0 flex items-center justify-center text-xl text-red-600"></i>
          </div>
        </div>
        <p className="mt-6 text-xs font-bold uppercase tracking-[0.24em] text-red-700">Memuat Bootstrap</p>
        <h3 className="mt-3 text-2xl font-semibold tracking-tight text-slate-950">{label}</h3>
        <p className="mt-2 text-sm leading-6 text-slate-500">{description}</p>
        <div className="mt-6 h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-gradient-to-r from-red-400 via-sky-400 to-red-400" />
        </div>
      </div>
    </div>
  );
}

function AdminTabBootstrapPreview() {
  return (
    <div className="pointer-events-none select-none space-y-6 opacity-70 blur-[2px]">
      <div className="glass-panel rounded-[30px] p-6 shadow-sm sm:p-8">
        <SkeletonBlock className="h-4 w-36 bg-white/80" />
        <SkeletonBlock className="mt-4 h-8 w-80 max-w-full bg-white/80" />
        <SkeletonBlock className="mt-3 h-3 w-[28rem] max-w-full bg-white/70" />
        <div className="mt-7 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <SkeletonBlock key={index} className="h-32 w-full bg-white/75" />
          ))}
        </div>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="glass-panel rounded-[30px] p-6 shadow-sm sm:p-8">
          <SkeletonBlock className="h-5 w-40 bg-white/80" />
          <SkeletonBlock className="mt-5 h-44 w-full bg-white/70" />
        </div>
        <div className="glass-panel rounded-[30px] p-6 shadow-sm sm:p-8">
          <SkeletonBlock className="h-5 w-44 bg-white/80" />
          <SkeletonBlock className="mt-5 h-44 w-full bg-white/70" />
        </div>
      </div>
    </div>
  );
}

const RoleAssignmentPanel = memo(function RoleAssignmentPanel({
  submitting,
  successMessage,
  onSubmit,
}: {
  submitting: boolean;
  successMessage: string | null;
  onSubmit: (email: string, role: "developer" | "stocker" | "customer") => Promise<boolean>;
}) {
  const [draftEmail, setDraftEmail] = useState("");

  async function handleSubmit(nextRole: "developer" | "stocker" | "customer") {
    const didSucceed = await onSubmit(draftEmail, nextRole);
    if (didSucceed) {
      setDraftEmail("");
    }
  }

  return (
    <div className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-950">Role Panel Admin</p>
          <p className="mt-1 text-xs leading-6 text-slate-500">
            Admin penuh bisa mengangkat akun menjadi <span className="font-medium">developer</span> atau <span className="font-medium">stocker</span>, lalu mengembalikannya ke <span className="font-medium">customer</span> langsung dari panel ini. Cukup masukkan email akun target yang sudah login ke sistem.
          </p>
        </div>
        <span className="rounded-full bg-amber-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-700">
          Admin penuh
        </span>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_auto] xl:items-end">
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-800">Email akun target</span>
          <input
            type="email"
            value={draftEmail}
            onChange={(event) => setDraftEmail(event.target.value)}
            placeholder="contoh@domain.com"
            className="h-12 w-full min-w-0 rounded-2xl border border-slate-200 bg-white px-5 text-sm text-slate-700 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <button
            type="button"
            onClick={() => void handleSubmit("developer")}
            disabled={submitting}
            className="rounded-full bg-violet-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-60"
          >
            {submitting ? "Memproses..." : "Jadikan Developer"}
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit("stocker")}
            disabled={submitting}
            className="rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white disabled:opacity-60"
          >
            {submitting ? "Memproses..." : "Jadikan Stocker"}
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit("customer")}
            disabled={submitting}
            className="rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-60"
          >
            Kembalikan ke Customer
          </button>
        </div>
      </div>

      {successMessage ? (
        <div className="mt-4 rounded-[20px] border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {successMessage}
        </div>
      ) : null}
    </div>
  );
});

const CatalogCardEditorItem = memo(function CatalogCardEditorItem({
  product,
  draft,
  catalogSubmittingProductId,
  deletingProductId,
  logoUploadingProductId,
  productLogoInputRefs,
  onDraftFieldChange,
  onFeaturedChange,
  onUploadLogo,
  onSave,
  onDelete,
}: {
  product: Product;
  draft: CatalogDraft;
  catalogSubmittingProductId: string | null;
  deletingProductId: string | null;
  logoUploadingProductId: string | null;
  productLogoInputRefs: MutableRefObject<Record<string, HTMLInputElement | null>>;
  onDraftFieldChange: (productId: string, field: keyof CatalogDraft, value: string | boolean) => void;
  onFeaturedChange: (productId: string, value: boolean) => void;
  onUploadLogo: (productId: string, file: File | null) => Promise<void>;
  onSave: (productId: string) => Promise<void>;
  onDelete: (productId: string) => Promise<void>;
}) {
  const selectedLogoPresetUrl =
    PRODUCT_LOGO_PRESETS.find((preset) => preset.url === draft.productLogoUrl)?.url ?? "";
  const automaticLogoUrl = resolveAutomaticProductLogoUrl({
    id: product.id,
    name: draft.name || product.name,
  });
  const isCustomLogo = Boolean(draft.productLogoUrl);
  const previewLogoUrl = draft.productLogoUrl || automaticLogoUrl;

  return (
    <div className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-slate-950">{product.name}</p>
            <span
              className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] ${
                draft.active
                  ? "bg-red-50 text-red-700"
                  : "bg-slate-200 text-slate-600"
              }`}
            >
              {draft.active ? "Aktif" : "Nonaktif"}
            </span>
            {draft.stockSource === "api" ? (
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-blue-700">
                VIP Supply API {draft.apiProductId ? `(${draft.apiProductId})` : ""}
              </span>
            ) : (
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-600">
                Database Stok
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">{product.id}</p>
        </div>
        <span className="rounded-full bg-red-50 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-red-700">
          {catalogSubmittingProductId === product.id ? "Menyimpan..." : "Card katalog"}
        </span>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-800">Nama produk</span>
          <input
            type="text"
            value={draft.name}
            disabled={catalogSubmittingProductId === product.id}
            onChange={(event) => onDraftFieldChange(product.id, "name", event.target.value)}
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
        </label>
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-800">Kategori</span>
          <input
            type="text"
            value={draft.category}
            disabled={catalogSubmittingProductId === product.id}
            onChange={(event) => onDraftFieldChange(product.id, "category", event.target.value)}
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
        </label>
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-800">Seller</span>
          <input
            type="text"
            value={draft.sellerName}
            disabled={catalogSubmittingProductId === product.id}
            onChange={(event) => onDraftFieldChange(product.id, "sellerName", event.target.value)}
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
        </label>
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-800">Status produk</span>
          <select
            value={draft.active ? "active" : "inactive"}
            disabled={catalogSubmittingProductId === product.id || deletingProductId === product.id}
            onChange={(event) => onDraftFieldChange(product.id, "active", event.target.value === "active")}
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          >
            <option value="active">Aktif dan tampil di toko</option>
            <option value="inactive">Nonaktif, sembunyikan dari toko</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-800">Ikon fallback</span>
          <input
            type="text"
            value={draft.iconKey}
            disabled={catalogSubmittingProductId === product.id}
            onChange={(event) => onDraftFieldChange(product.id, "iconKey", event.target.value)}
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
        </label>
        <div className="block">
          <span className="mb-2 block text-sm font-medium text-slate-800">Logo katalog</span>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            {previewLogoUrl ? (
              <div className="mb-3 flex h-20 items-center justify-center rounded-2xl border border-slate-200 bg-[linear-gradient(135deg,#f8fafc_25%,#eef2f7_25%,#eef2f7_50%,#f8fafc_50%,#f8fafc_75%,#eef2f7_75%,#eef2f7_100%)] bg-[length:20px_20px] p-3">
                <img
                  src={previewLogoUrl}
                  alt={`${draft.name} logo`}
                  className="max-h-14 w-auto object-contain"
                />
              </div>
            ) : (
              <div className="mb-3 flex h-20 items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white text-sm font-medium text-slate-400">
                {automaticLogoUrl ? "Menggunakan logo otomatis dari nama produk" : "Belum ada logo khusus"}
              </div>
            )}
            <div className="mb-3 rounded-2xl border border-red-100 bg-red-50/60 px-3 py-3 text-xs font-medium leading-5 text-red-900">
              Logo ini hanya untuk produk <span className="font-black">{draft.name || product.name}</span>.
              {automaticLogoUrl && !isCustomLogo ? " Sistem sedang memakai logo otomatis dari nama produk." : null}
            </div>
            <label className="block">
              <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                Pilih preset
              </span>
              <select
                value={selectedLogoPresetUrl}
                disabled={catalogSubmittingProductId === product.id || logoUploadingProductId === product.id}
                onChange={(event) => onDraftFieldChange(product.id, "productLogoUrl", event.target.value)}
                className="h-11 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
              >
                <option value="">Otomatis / tanpa preset</option>
                {PRODUCT_LOGO_PRESETS.map((preset) => (
                  <option key={preset.key} value={preset.url}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </label>
            {draft.productLogoUrl ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onDraftFieldChange(product.id, "productLogoUrl", "")}
                  disabled={catalogSubmittingProductId === product.id || logoUploadingProductId === product.id}
                  className="inline-flex rounded-full border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-60"
                >
                  {automaticLogoUrl ? "Pakai otomatis" : "Hapus logo khusus"}
                </button>
              </div>
            ) : null}
            <label className="mt-3 block">
              <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                URL logo manual
              </span>
              <input
                type="url"
                value={draft.productLogoUrl}
                placeholder="https://svgl.app/library/netflix-icon.svg"
                disabled={catalogSubmittingProductId === product.id || logoUploadingProductId === product.id}
                onChange={(event) => onDraftFieldChange(product.id, "productLogoUrl", event.target.value)}
                className="h-11 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
              />
            </label>
            <input
              ref={(node) => {
                productLogoInputRefs.current[product.id] = node;
              }}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              tabIndex={-1}
              className="hidden"
              disabled={logoUploadingProductId === product.id}
              onChange={(event) => {
                const selectedFile = event.target.files?.[0] ?? null;
                void onUploadLogo(product.id, selectedFile);
                event.currentTarget.value = "";
              }}
            />
            <button
              type="button"
              className="mt-3 inline-flex rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
              onClick={() => productLogoInputRefs.current[product.id]?.click()}
              disabled={logoUploadingProductId === product.id}
            >
              {logoUploadingProductId === product.id ? "Mengupload logo..." : "Upload logo"}
            </button>
            {draft.productLogoUrl ? (
              <p className="mt-3 break-all text-xs text-slate-500">{draft.productLogoUrl}</p>
            ) : null}
          </div>
        </div>
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-800">Highlight</span>
          <input
            type="text"
            value={draft.highlight}
            disabled={catalogSubmittingProductId === product.id}
            onChange={(event) => onDraftFieldChange(product.id, "highlight", event.target.value)}
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
        </label>
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-800">Delivery speed</span>
          <input
            type="text"
            value={draft.deliverySpeed}
            disabled={catalogSubmittingProductId === product.id}
            onChange={(event) => onDraftFieldChange(product.id, "deliverySpeed", event.target.value)}
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
        </label>
        <label className="block md:col-span-2">
          <span className="mb-2 block text-sm font-medium text-slate-800">Billing period</span>
          <input
            type="text"
            value={draft.billingPeriod}
            disabled={catalogSubmittingProductId === product.id}
            onChange={(event) => onDraftFieldChange(product.id, "billingPeriod", event.target.value)}
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
        </label>
        <label className="block md:col-span-2">
          <span className="mb-2 block text-sm font-medium text-slate-800">Deskripsi card</span>
          <textarea
            value={draft.description}
            disabled={catalogSubmittingProductId === product.id}
            onChange={(event) => onDraftFieldChange(product.id, "description", event.target.value)}
            rows={4}
            className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
        </label>
        <label className="block md:col-span-2">
          <span className="mb-2 block text-sm font-medium text-slate-800">Deskripsi output akun</span>
          <textarea
            value={draft.outputDescription}
            disabled={catalogSubmittingProductId === product.id}
            onChange={(event) => onDraftFieldChange(product.id, "outputDescription", event.target.value)}
            rows={3}
            className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
          <p className="mt-2 text-xs leading-6 text-slate-500">
            Jika diisi, deskripsi ini akan dipakai sebagai output akun untuk semua stok produk tersebut saat pesanan berhasil, menggantikan deskripsi per akun dari file import.
          </p>
        </label>
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 md:col-span-2">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="block text-sm font-semibold text-slate-800">Sumber Pengambilan Stok</span>
              <p className="mt-0.5 text-xs text-slate-500">
                Pilih apakah stok diambil dari akun database manual atau otomatis ditembak via VIP Supply API.
              </p>
            </div>
            <div className="inline-flex rounded-xl bg-slate-200/80 p-1">
              <button
                type="button"
                disabled={catalogSubmittingProductId === product.id}
                onClick={() => onDraftFieldChange(product.id, "stockSource", "database")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  draft.stockSource !== "api"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Database (Manual)
              </button>
              <button
                type="button"
                disabled={catalogSubmittingProductId === product.id}
                onClick={() => onDraftFieldChange(product.id, "stockSource", "api")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  draft.stockSource === "api"
                    ? "bg-red-600 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                VIP Supply API
              </button>
            </div>
          </div>

          {draft.stockSource === "api" ? (
            <div className="mt-4 pt-3 border-t border-slate-200/60">
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-slate-700">
                  ID / SKU Produk VIP Supply
                </span>
                <input
                  type="text"
                  placeholder="Contoh SKU: SM2, ML86, 530646c0..., dsb."
                  value={draft.apiProductId}
                  disabled={catalogSubmittingProductId === product.id}
                  onChange={(event) => onDraftFieldChange(product.id, "apiProductId", event.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-800 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100 font-mono"
                />
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Saat pembayaran pesanan sukses terverifikasi, sistem akan otomatis order ke VIP Supply API menggunakan ID/SKU ini tanpa mengambil dari database stok manual.
                </p>
              </label>
            </div>
          ) : null}
        </div>
      </div>

      <label className="mt-4 inline-flex items-center gap-3 rounded-full bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700">
        <input
          type="checkbox"
          checked={draft.featured}
          disabled={catalogSubmittingProductId === product.id}
          onChange={(event) => onFeaturedChange(product.id, event.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
        />
        Tampilkan badge featured / rekomendasi
      </label>

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={catalogSubmittingProductId !== null || deletingProductId !== null}
          onClick={() => void onSave(product.id)}
          className="rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          {catalogSubmittingProductId === product.id ? "Menyimpan tampilan..." : "Simpan tampilan card"}
        </button>
        <button
          type="button"
          disabled={catalogSubmittingProductId !== null || deletingProductId !== null}
          onClick={() => void onDelete(product.id)}
          className="rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          {deletingProductId === product.id ? "Menghapus..." : "Hapus produk"}
        </button>
      </div>
    </div>
  );
});

const ProductPricingEditorItem = memo(function ProductPricingEditorItem({
  product,
  draft,
  pricingSubmittingProductId,
  onSave,
}: {
  product: Product;
  draft: PricingDraft;
  pricingSubmittingProductId: string | null;
  onSave: (productId: string, draft: PricingDraft) => Promise<void>;
}) {
  const [localDraft, setLocalDraft] = useState(draft);

  useEffect(() => {
    setLocalDraft(draft);
  }, [draft]);

  return (
    <div className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-950">{product.name}</p>
          <p className="mt-1 text-xs text-slate-500">{product.sellerName}</p>
        </div>
        <span className="rounded-full bg-slate-950 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-white">
          {product.category}
        </span>
      </div>
      <div className="mt-3">
        <span className="inline-flex rounded-full bg-red-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-red-700">
          {pricingSubmittingProductId === product.id ? "Menyimpan..." : "Siap diubah"}
        </span>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-800">Price</span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={localDraft.price}
            disabled={pricingSubmittingProductId === product.id}
            onChange={(event) => setLocalDraft((current) => ({ ...current, price: event.target.value }))}
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
        </label>
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-800">Modal produk</span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={localDraft.costPrice}
            disabled={pricingSubmittingProductId === product.id}
            onChange={(event) => setLocalDraft((current) => ({ ...current, costPrice: event.target.value }))}
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
        </label>
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-800">Compare price</span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={localDraft.compareAtPrice}
            disabled={pricingSubmittingProductId === product.id}
            onChange={(event) => setLocalDraft((current) => ({ ...current, compareAtPrice: event.target.value }))}
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
        </label>
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-800">Harga reseller</span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={localDraft.resellerPrice}
            disabled={pricingSubmittingProductId === product.id}
            onChange={(event) => setLocalDraft((current) => ({ ...current, resellerPrice: event.target.value }))}
            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
          />
        </label>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Katalog reseller memakai <span className="font-semibold">harga reseller</span>, katalog biasa memakai <span className="font-semibold">price</span>, dan panel keuangan memakai <span className="font-semibold">modal produk</span> untuk menghitung profit.
      </p>
      <button
        type="button"
        disabled={pricingSubmittingProductId !== null}
        onClick={() => void onSave(product.id, localDraft)}
        className="mt-4 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
      >
        {pricingSubmittingProductId === product.id ? "Menyimpan harga..." : "Update Harga"}
      </button>
    </div>
  );
});

const INITIAL_PRICING_RENDER_COUNT = 20;
const INITIAL_TRANSACTION_RENDER_COUNT = 50;
const INITIAL_STOCK_RENDER_COUNT = 30;
const INITIAL_CATALOG_RENDER_COUNT = 20;
const DETAIL_CACHE_TTL_MS = 30_000;

async function optimizeProductLogoFile(file: File) {
  const normalizedType = file.type.toLowerCase();
  if (!normalizedType.startsWith("image/")) {
    throw new Error("File logo harus berupa gambar.");
  }

  if (normalizedType === "image/svg+xml" || file.size <= 800 * 1024) {
    return file;
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const image = new window.Image();
    image.decoding = "async";

    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Gagal membaca file logo."));
      image.src = objectUrl;
    });

    const maxDimension = 1200;
    const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
    const targetWidth = Math.max(1, Math.round(image.width * scale));
    const targetHeight = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("Browser tidak mendukung kompresi gambar logo.");
    }

    context.clearRect(0, 0, targetWidth, targetHeight);
    context.drawImage(image, 0, 0, targetWidth, targetHeight);

    const outputType = normalizedType === "image/png" ? "image/png" : "image/jpeg";
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), outputType, 0.86);
    });

    if (!blob) {
      throw new Error("Gagal memproses gambar logo.");
    }

    const extension = outputType === "image/png" ? "png" : "jpg";
    const safeBaseName = file.name.replace(/\.[^.]+$/, "") || "product-logo";
    return new File([blob], `${safeBaseName}.${extension}`, {
      type: outputType,
      lastModified: Date.now(),
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function AdminPage({
  mode = "production",
  basePath = "",
}: {
  mode?: StoreMode;
  basePath?: string;
}) {
  const {
    user,
    isLoading: isAuthLoading,
    impersonationEmail,
    startDeveloperImpersonation,
    stopDeveloperImpersonation,
  } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [stockSnapshots, setStockSnapshots] = useState<StockSnapshot[]>([]);
  const [financeBootstrap, setFinanceBootstrap] = useState<AdminFinanceBootstrap | null>(null);
  const [transactionsBootstrap, setTransactionsBootstrap] = useState<AdminTransactionsBootstrap | null>(null);
  const [stockBootstrap, setStockBootstrap] = useState<AdminStockBootstrap | null>(null);
  const [cmsBootstrap, setCmsBootstrap] = useState<AdminCmsBootstrap | null>(null);
  const [isFinanceBootstrapLoading, setIsFinanceBootstrapLoading] = useState(true);
  const [isTransactionsBootstrapLoading, setIsTransactionsBootstrapLoading] = useState(false);
  const [isStockBootstrapLoading, setIsStockBootstrapLoading] = useState(false);
  const [isCmsBootstrapLoading, setIsCmsBootstrapLoading] = useState(false);
  const [reviewQueueSummaries, setReviewQueueSummaries] = useState<ReviewQueueSummaryItem[]>([]);
  const [transactionSummaries, setTransactionSummaries] = useState<AdminTransactionSummary[]>([]);
  const [transactionSearchQuery, setTransactionSearchQuery] = useState("");
  const [transactionStatusFilter, setTransactionStatusFilter] = useState<
    "all" | "success" | "pending_payment" | "needs_review" | "refund" | "failed"
  >("all");
  const [transactionSearchResults, setTransactionSearchResults] = useState<AdminTransactionSummary[] | null>(null);
  const [isSearchingTransactions, setIsSearchingTransactions] = useState(false);
  const [hideUnpaidTransactions, setHideUnpaidTransactions] = useState(false);
  const [transactionDateFrom, setTransactionDateFrom] = useState("");
  const [transactionDateTo, setTransactionDateTo] = useState("");
  const [hasMoreServerTransactions, setHasMoreServerTransactions] = useState(true);
  const [isLoadingMoreTransactions, setIsLoadingMoreTransactions] = useState(false);
  const [isCleaningUnpaidTransactions, setIsCleaningUnpaidTransactions] = useState(false);
  const [deletingTransactionOrderId, setDeletingTransactionOrderId] = useState<string | null>(null);
  const [transactionDetailsById, setTransactionDetailsById] = useState<Record<string, CachedDetail<AdminTransactionDetail>>>({});
  const [reviewQueueDetailsById, setReviewQueueDetailsById] = useState<Record<string, CachedDetail<ReviewQueueDetail>>>({});
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [pricingDrafts, setPricingDrafts] = useState<Record<string, PricingDraft>>({});
  const [catalogDrafts, setCatalogDrafts] = useState<Record<string, CatalogDraft>>({});
  const [accountEmail, setAccountEmail] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [stockImporting, setStockImporting] = useState(false);
  const [stockImportMode, setStockImportMode] = useState<"existing" | "new">("existing");
  const [stockImportTargetProductId, setStockImportTargetProductId] = useState("");
  const [stockImportNewProductName, setStockImportNewProductName] = useState("");
  const [stockImportNewProductPrice, setStockImportNewProductPrice] = useState("");
  const [stockImportAllowDuplicateSharingAccounts, setStockImportAllowDuplicateSharingAccounts] = useState(false);
  const [stockImportSummary, setStockImportSummary] = useState<{
    importedProductCount: number;
    importedAccountCount: number;
    skippedProducts: string[];
    invalidAccounts: string[];
    totalInventoryCount: number;
    createdProductCount: number;
    message: string;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pricingSubmittingProductId, setPricingSubmittingProductId] = useState<string | null>(null);
  const [catalogSubmittingProductId, setCatalogSubmittingProductId] = useState<string | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);
  const [logoUploadingProductId, setLogoUploadingProductId] = useState<string | null>(null);
  const [stockAdjustingProductId, setStockAdjustingProductId] = useState<string | null>(null);
  const [stockReductionDrafts, setStockReductionDrafts] = useState<Record<string, string>>({});
  const [dirtyCatalogProductIds, setDirtyCatalogProductIds] = useState<Record<string, true>>({});
  const [error, setError] = useState<string | null>(null);
  const [overallRevenueSummary, setOverallRevenueSummary] = useState<AdminRevenueSummary>(EMPTY_ADMIN_REVENUE_SUMMARY);
  const [hasLoadedOverallRevenueSummary, setHasLoadedOverallRevenueSummary] = useState(false);
  const [isOverallRevenueSummaryRefreshing, setIsOverallRevenueSummaryRefreshing] = useState(false);
  const [financialView, setFinancialView] = useState<FinancialView>("overall");
  const [selectedMonthKey, setSelectedMonthKey] = useState("");
  const [selectedFortnightKey, setSelectedFortnightKey] = useState("");
  const [homeCmsDraft, setHomeCmsDraft] = useState<HomeCmsConfig>(DEFAULT_HOME_CMS);
  const [isHomeCmsDirty, setIsHomeCmsDirty] = useState(false);
  const [cmsSubmitting, setCmsSubmitting] = useState(false);
  const [cmsUploadingTarget, setCmsUploadingTarget] = useState<"heroBg" | "hero" | "promo" | "offer" | null>(null);
  const [heroBannerUrlInput, setHeroBannerUrlInput] = useState("");
  const [voucherDraft, setVoucherDraft] = useState({
    code: "",
    description: "",
    type: "fixed" as Voucher["type"],
    value: "",
    minSubtotal: "",
    maxDiscount: "",
    usageLimit: "",
  });
  const [voucherSubmittingId, setVoucherSubmittingId] = useState<string | null>(null);
  const [transactionStatusUpdatingOrderId, setTransactionStatusUpdatingOrderId] = useState<string | null>(null);
  const [transactionStatusMessage, setTransactionStatusMessage] = useState<string | null>(null);
  const [voucherSuccessMessage, setVoucherSuccessMessage] = useState<string | null>(null);
  const [roleSubmitting, setRoleSubmitting] = useState(false);
  const [roleSuccessMessage, setRoleSuccessMessage] = useState<string | null>(null);
  const [developerSessionEmail, setDeveloperSessionEmail] = useState("");
  const [developerSessionSubmitting, setDeveloperSessionSubmitting] = useState(false);
  const [developerSessionMessage, setDeveloperSessionMessage] = useState<string | null>(null);
  const [selectedReviewQueueItem, setSelectedReviewQueueItem] = useState<ReviewQueueDetail | null>(null);
  const [reviewProofZoom, setReviewProofZoom] = useState(1);
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    cancelLabel: string;
    tone: ConfirmDialogTone;
  }>({
    isOpen: false,
    title: "",
    description: "",
    confirmLabel: "Konfirmasi",
    cancelLabel: "Batal",
    tone: "default",
  });
  const [actionFeedback, setActionFeedback] = useState<ActionFeedbackState | null>(null);
  const confirmDialogResolverRef = useRef<((value: boolean) => void) | null>(null);
  const actionFeedbackTimeoutRef = useRef<number | null>(null);
  const isOwner = user?.role === "owner";
  const isDeveloper = user?.role === "developer";
  const isStocker = user?.role === "stocker";
  const hasOwnerLikeAdminAccess = isOwner || isDeveloper;
  const hasAdminPanelAccess = isOwner || isDeveloper || isStocker;
  const shouldBlockAdminAccess = !isAuthLoading && !hasAdminPanelAccess;
  const adminLoadSequenceRef = useRef(0);
  const transactionTabRefreshSequenceRef = useRef(0);
  const financialSummaryRefreshSequenceRef = useRef(0);
  const adminLoadInFlightRef = useRef(false);
  const adminMutationInFlightRef = useRef(false);
  const dirtyCatalogProductIdsRef = useRef<Record<string, true>>({});
  const isHomeCmsDirtyRef = useRef(false);
  const productLogoInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [pricingRenderCount, setPricingRenderCount] = useState(INITIAL_PRICING_RENDER_COUNT);
  const [transactionRenderCount, setTransactionRenderCount] = useState(INITIAL_TRANSACTION_RENDER_COUNT);
  const [stockRenderCount, setStockRenderCount] = useState(INITIAL_STOCK_RENDER_COUNT);
  const [catalogRenderCount, setCatalogRenderCount] = useState(INITIAL_CATALOG_RENDER_COUNT);
  const [activeAdminTab, setActiveAdminTab] = useState<AdminPanelTab>("keuangan");
  const [activeCmsSection, setActiveCmsSection] = useState<
    "hero" | "stats_popup" | "footer_contact" | "reseller_voucher"
  >("hero");
  const [isDevSessionOpen, setIsDevSessionOpen] = useState(false);
  const [expandedTransactionIds, setExpandedTransactionIds] = useState<Record<string, true>>({});

  const isFinanceTabActive = activeAdminTab === "keuangan";
  const isStockTabActive = activeAdminTab === "stok";
  const isTransactionTabActive = activeAdminTab === "transaksi";
  const isCatalogTabActive = activeAdminTab === "katalog";
  const isCmsTabActive = activeAdminTab === "cms";
  const isLeaderboardTabActive = activeAdminTab === "leaderboard";
  const activeAdminTabMeta =
    ADMIN_PANEL_TABS.find((tab) => tab.key === activeAdminTab) ?? ADMIN_PANEL_TABS[0];
  const activeBootstrapLoading =
    (isFinanceTabActive && isFinanceBootstrapLoading && !financeBootstrap) ||
    (isTransactionTabActive && isTransactionsBootstrapLoading && !transactionsBootstrap) ||
    (isStockTabActive && isStockBootstrapLoading && !stockBootstrap) ||
    (isCatalogTabActive && isCmsBootstrapLoading && !cmsBootstrap) ||
    (isCmsTabActive && isCmsBootstrapLoading && !cmsBootstrap);

  useEffect(() => {
    dirtyCatalogProductIdsRef.current = dirtyCatalogProductIds;
  }, [dirtyCatalogProductIds]);

  useEffect(() => {
    isHomeCmsDirtyRef.current = isHomeCmsDirty;
  }, [isHomeCmsDirty]);

  useEffect(() => {
    if (!confirmDialog.isOpen && !selectedReviewQueueItem && !isDevSessionOpen) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") {
        return;
      }
      if (confirmDialog.isOpen) {
        const resolver = confirmDialogResolverRef.current;
        confirmDialogResolverRef.current = null;
        setConfirmDialog((current) => ({ ...current, isOpen: false }));
        resolver?.(false);
      } else if (selectedReviewQueueItem) {
        setReviewProofZoom(1);
        setSelectedReviewQueueItem(null);
      } else if (isDevSessionOpen) {
        setIsDevSessionOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirmDialog.isOpen, selectedReviewQueueItem, isDevSessionOpen]);

  useEffect(() => {
    adminMutationInFlightRef.current = Boolean(
      isSubmitting ||
      stockImporting ||
      pricingSubmittingProductId ||
      catalogSubmittingProductId ||
      deletingProductId ||
      logoUploadingProductId ||
      stockAdjustingProductId ||
      cmsSubmitting ||
      cmsUploadingTarget ||
      voucherSubmittingId ||
      transactionStatusUpdatingOrderId ||
      roleSubmitting ||
      developerSessionSubmitting,
    );
  }, [
    catalogSubmittingProductId,
    cmsSubmitting,
    cmsUploadingTarget,
    deletingProductId,
    developerSessionSubmitting,
    isSubmitting,
    logoUploadingProductId,
    pricingSubmittingProductId,
    roleSubmitting,
    stockAdjustingProductId,
    stockImporting,
    transactionStatusUpdatingOrderId,
    voucherSubmittingId,
  ]);

  const requestConfirmation = useCallback((options: ConfirmDialogOptions) => {
    return new Promise<boolean>((resolve) => {
      confirmDialogResolverRef.current = resolve;
      setConfirmDialog({
        isOpen: true,
        title: options.title,
        description: options.description,
        confirmLabel: options.confirmLabel ?? "Konfirmasi",
        cancelLabel: options.cancelLabel ?? "Batal",
        tone: options.tone ?? "default",
      });
    });
  }, []);

  const resolveConfirmation = useCallback((accepted: boolean) => {
    confirmDialogResolverRef.current?.(accepted);
    confirmDialogResolverRef.current = null;
    setConfirmDialog((current) => ({
      ...current,
      isOpen: false,
    }));
  }, []);

  const showActionFeedback = useCallback((feedback: ActionFeedbackState, autoHideMs?: number) => {
    if (actionFeedbackTimeoutRef.current) {
      window.clearTimeout(actionFeedbackTimeoutRef.current);
      actionFeedbackTimeoutRef.current = null;
    }

    setActionFeedback(feedback);
    const delay = autoHideMs ?? (feedback.tone === "loading" ? 0 : 2600);
    if (delay > 0) {
      actionFeedbackTimeoutRef.current = window.setTimeout(() => {
        setActionFeedback(null);
        actionFeedbackTimeoutRef.current = null;
      }, delay);
    }
  }, []);

  const clearActionFeedback = useCallback(() => {
    if (actionFeedbackTimeoutRef.current) {
      window.clearTimeout(actionFeedbackTimeoutRef.current);
      actionFeedbackTimeoutRef.current = null;
    }
    setActionFeedback(null);
  }, []);

  useEffect(() => () => {
    if (actionFeedbackTimeoutRef.current) {
      window.clearTimeout(actionFeedbackTimeoutRef.current);
      actionFeedbackTimeoutRef.current = null;
    }
  }, []);

  const stockSnapshotByProductId = useMemo(
    () => new Map(stockSnapshots.map((snapshot) => [snapshot.productId, snapshot] as const)),
    [stockSnapshots],
  );

  const stockSummary = useMemo(() => (
    products.map((product) => {
      const snapshot = stockSnapshotByProductId.get(product.id) ?? {
        productId: product.id,
        available: product.stockCount,
        reserved: 0,
        delivered: 0,
        total: product.stockCount,
        updatedAt: "",
      };
      return {
        product,
        available: product.stockCount,
        reserved: snapshot.reserved,
        delivered: snapshot.delivered,
        total: snapshot.total,
      };
    }).filter((entry) => entry.total > 0)
  ), [products, stockSnapshotByProductId]);

  const totalAvailableStock = useMemo(
    () => financeBootstrap?.statusCounts.totalAvailableStock ?? stockSummary.reduce((sum, entry) => sum + entry.available, 0),
    [financeBootstrap, stockSummary],
  );

  const displayedPricingProducts = useMemo(
    () => products.slice(0, pricingRenderCount),
    [pricingRenderCount, products],
  );

  const filteredTransactions = useMemo(() => {
    const sourceList = transactionSearchResults ?? transactionSummaries;
    const normalizedQuery = transactionSearchQuery.trim().toLowerCase();
    const fromMs = transactionDateFrom
      ? new Date(`${transactionDateFrom}T00:00:00.000+07:00`).getTime()
      : Number.NaN;
    const toMs = transactionDateTo
      ? new Date(`${transactionDateTo}T23:59:59.999+07:00`).getTime()
      : Number.NaN;

    return sourceList.filter((order) => {
      if (hideUnpaidTransactions && order.status === "awaiting_payment") {
        return false;
      }

      if (Number.isFinite(fromMs) || Number.isFinite(toMs)) {
        const createdMs = new Date(order.createdAt).getTime();
        if (Number.isFinite(fromMs) && (!Number.isFinite(createdMs) || createdMs < fromMs)) {
          return false;
        }
        if (Number.isFinite(toMs) && (!Number.isFinite(createdMs) || createdMs > toMs)) {
          return false;
        }
      }

      if (transactionStatusFilter !== "all") {
        if (transactionStatusFilter === "pending_payment") {
          if (!["awaiting_payment", "proof_uploaded", "ocr_checking"].includes(order.status)) {
            return false;
          }
        } else if (transactionStatusFilter === "failed") {
          if (!["rejected_proof", "failed_verification", "expired"].includes(order.status)) {
            return false;
          }
        } else if (order.status !== transactionStatusFilter) {
          return false;
        }
      }

      if (!normalizedQuery) {
        return true;
      }

      if (
        order.id.toLowerCase().includes(normalizedQuery) ||
        (order.customerName ?? "").toLowerCase().includes(normalizedQuery) ||
        order.customerEmail.toLowerCase().includes(normalizedQuery) ||
        (order.customerWhatsapp ?? "").toLowerCase().includes(normalizedQuery)
      ) {
        return true;
      }

      return order.itemPreview.some((item) =>
        item.productName.toLowerCase().includes(normalizedQuery),
      );
    });
  }, [
    hideUnpaidTransactions,
    transactionDateFrom,
    transactionDateTo,
    transactionSearchQuery,
    transactionSearchResults,
    transactionStatusFilter,
    transactionSummaries,
  ]);

  const displayedTransactions = useMemo(
    () => filteredTransactions.slice(0, transactionRenderCount),
    [filteredTransactions, transactionRenderCount],
  );

  const transactionListMetrics = useMemo(() => {
    let successCount = 0;
    let pendingCount = 0;
    let successTotal = 0;
    for (const entry of filteredTransactions) {
      if (entry.status === "success") {
        successCount += 1;
        successTotal += Number(entry.total ?? 0);
      } else if (["awaiting_payment", "proof_uploaded", "ocr_checking", "needs_review", "payment_verified"].includes(entry.status)) {
        pendingCount += 1;
      }
    }
    return {
      totalCount: filteredTransactions.length,
      successCount,
      pendingCount,
      successTotal,
    };
  }, [filteredTransactions]);

  useEffect(() => {
    if (!isTransactionTabActive) {
      return;
    }

    const trimmedQuery = transactionSearchQuery.trim();
    const hasDateFilter = Boolean(transactionDateFrom || transactionDateTo);
    if (!trimmedQuery && transactionStatusFilter === "all" && !hideUnpaidTransactions && !hasDateFilter) {
      setTransactionSearchResults(null);
      setHasMoreServerTransactions(transactionSummaries.length >= 50);
      setIsSearchingTransactions(false);
      return;
    }

    let cancelled = false;
    setIsSearchingTransactions(true);
    const delayMs = trimmedQuery ? 300 : 50;
    const timer = window.setTimeout(() => {
      void getAdminTransactions(mode, {
        view: "summary",
        limit: 50,
        offset: 0,
        q: trimmedQuery || undefined,
        status: transactionStatusFilter !== "all" ? transactionStatusFilter : undefined,
        hideUnpaid: hideUnpaidTransactions,
        dateFrom: transactionDateFrom || undefined,
        dateTo: transactionDateTo || undefined,
      })
        .then((results) => {
          if (!cancelled) {
            const items = results as AdminTransactionSummary[];
            setTransactionSearchResults(items);
            setHasMoreServerTransactions(items.length >= 50);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setTransactionSearchResults(null);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setIsSearchingTransactions(false);
          }
        });
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    hideUnpaidTransactions,
    isTransactionTabActive,
    mode,
    transactionDateFrom,
    transactionDateTo,
    transactionSearchQuery,
    transactionStatusFilter,
    transactionSummaries.length,
  ]);

  const displayedStockSummary = useMemo(
    () => stockSummary.slice(0, stockRenderCount),
    [stockRenderCount, stockSummary],
  );

  const displayedCatalogProducts = useMemo(
    () => products.slice(0, catalogRenderCount),
    [catalogRenderCount, products],
  );

  const reviewQueueSummaryByOrderId = useMemo(
    () => new Map(reviewQueueSummaries.map((item) => [item.orderId, item] as const)),
    [reviewQueueSummaries],
  );

  const activeAdminStatusCounts =
    isTransactionTabActive && transactionsBootstrap
      ? transactionsBootstrap.statusCounts
      : financeBootstrap?.statusCounts ?? {
    pendingReviewCount: 0,
    awaitingPaymentCount: 0,
    activePaymentSourceCount: 0,
    totalAvailableStock,
  };

  const activeAdminStockPreview =
    isTransactionTabActive && transactionsBootstrap
      ? transactionsBootstrap.stockPreview
      : financeBootstrap?.stockPreview ?? [];

  const monthlyFinancialOptions = useMemo<PeriodOption[]>(
    () => financeBootstrap?.financePeriodOptions.months ?? [],
    [financeBootstrap],
  );

  const fortnightFinancialOptions = useMemo<PeriodOption[]>(
    () => financeBootstrap?.financePeriodOptions.fortnights ?? [],
    [financeBootstrap],
  );

  useEffect(() => {
    if (monthlyFinancialOptions.length === 0) {
      if (selectedMonthKey) {
        setSelectedMonthKey("");
      }
      return;
    }

    if (!monthlyFinancialOptions.some((entry) => entry.key === selectedMonthKey)) {
      setSelectedMonthKey(monthlyFinancialOptions[0].key);
    }
  }, [monthlyFinancialOptions, selectedMonthKey]);

  useEffect(() => {
    if (fortnightFinancialOptions.length === 0) {
      if (selectedFortnightKey) {
        setSelectedFortnightKey("");
      }
      return;
    }

    if (!fortnightFinancialOptions.some((entry) => entry.key === selectedFortnightKey)) {
      setSelectedFortnightKey(fortnightFinancialOptions[0].key);
    }
  }, [fortnightFinancialOptions, selectedFortnightKey]);

  const activeFinancialPeriodLabel = useMemo(() => {
    if (financialView === "month") {
      return monthlyFinancialOptions.find((entry) => entry.key === selectedMonthKey)?.label ?? "Per bulan";
    }

    if (financialView === "fortnight") {
      return fortnightFinancialOptions.find((entry) => entry.key === selectedFortnightKey)?.label ?? "Per 2 minggu";
    }

    return "Keseluruhan";
  }, [financialView, fortnightFinancialOptions, monthlyFinancialOptions, selectedFortnightKey, selectedMonthKey]);

  const displayedRevenueSummary = overallRevenueSummary;
  const isOverallRevenueSummaryPending = !hasLoadedOverallRevenueSummary || isOverallRevenueSummaryRefreshing;

  const markCatalogDraftDirty = useCallback((productId: string) => {
    setDirtyCatalogProductIds((current) => (
      current[productId]
        ? current
        : {
            ...current,
            [productId]: true,
          }
    ));
  }, []);

  function clearCatalogDraftDirty(productId: string) {
    setDirtyCatalogProductIds((current) => {
      if (!current[productId]) {
        return current;
      }

      const next = { ...current };
      delete next[productId];
      return next;
    });
  }

  const updateCatalogDraft = useCallback((
    productId: string,
    updater: (draft: CatalogDraft) => CatalogDraft,
  ) => {
    markCatalogDraftDirty(productId);
    setCatalogDrafts((current) => {
      const draft = current[productId];
      if (!draft) {
        return current;
      }

      const nextDraft = updater(draft);
      return {
        ...current,
        [productId]: nextDraft,
      };
    });
  }, [markCatalogDraftDirty]);


  const handleCatalogDraftFieldChange = useCallback((
    productId: string,
    field: keyof CatalogDraft,
    value: string | boolean,
  ) => {
    updateCatalogDraft(productId, (currentDraft) => ({
      ...currentDraft,
      [field]: value,
    }));
  }, [updateCatalogDraft]);

  const handleCatalogDraftFeaturedChange = useCallback((productId: string, value: boolean) => {
    updateCatalogDraft(productId, (currentDraft) => ({
      ...currentDraft,
      featured: value,
    }));
  }, [updateCatalogDraft]);

  function normalizeHomeCmsDraft(config: HomeCmsConfig | null | undefined): HomeCmsConfig {
    const source = config ?? DEFAULT_HOME_CMS;
    return {
      ...DEFAULT_HOME_CMS,
      ...source,
      hero: {
        ...DEFAULT_HOME_CMS.hero,
        ...source.hero,
        imageUrl: source.hero?.imageUrl ?? "",
        imageUrls: source.hero?.imageUrls ?? (source.hero?.imageUrl ? [source.hero.imageUrl] : []),
      },
      stats: {
        ...DEFAULT_HOME_CMS.stats,
        ...source.stats,
      },
      promoBanner: {
        ...DEFAULT_HOME_CMS.promoBanner,
        ...source.promoBanner,
        imageUrl: source.promoBanner?.imageUrl ?? "",
      },
      offerBanner: {
        enabled: Boolean(source.offerBanner?.enabled),
        targetHref: source.offerBanner?.targetHref ?? "#catalog-section",
        imageUrl: source.offerBanner?.imageUrl ?? "",
      },
      support: {
        ...DEFAULT_HOME_CMS.support,
        ...source.support,
      },
      footer: {
        ...DEFAULT_HOME_CMS.footer,
        ...source.footer,
      },
      resellerUpgrade: {
        ...DEFAULT_HOME_CMS.resellerUpgrade,
        ...source.resellerUpgrade,
      },
      leaderboardReward: source.leaderboardReward ?? DEFAULT_HOME_CMS.leaderboardReward,
    };
  }

  function shouldPauseAdminAutoRefresh() {
    if (typeof document === "undefined") {
      return false;
    }

    if (adminMutationInFlightRef.current) {
      return true;
    }

    const activeElement = document.activeElement;
    if (!(activeElement instanceof HTMLElement)) {
      return false;
    }

    if (
      activeElement instanceof HTMLInputElement ||
      activeElement instanceof HTMLTextAreaElement ||
      activeElement instanceof HTMLSelectElement
    ) {
      return true;
    }

    return activeElement.isContentEditable;
  }

  function getOrderStatusLabel(order: Order | AdminTransactionSummary) {
    switch (order.status) {
      case "success":
        return "Sukses";
      case "refund":
        return "Refund";
      case "awaiting_payment":
        return "Menunggu pembayaran";
      case "proof_uploaded":
        return "Bukti pembayaran diterima";
      case "ocr_checking":
        return "Pembayaran sedang dicek";
      case "payment_verified":
        return "Pembayaran sudah cocok";
      case "needs_review":
        return "Sedang dicek tim";
      case "delivery_in_progress":
        return "Pesanan sedang disiapkan";
      case "rejected_proof":
        return "Bukti pembayaran belum cocok";
      case "failed_verification":
        return "Pembayaran belum berhasil dicek";
      case "expired":
        return "Waktu pembayaran habis";
      default:
        return order.status;
    }
  }

  function getReviewStatusLabel(
    reviewStatus: "pending" | "auto_verified" | "needs_review" | "rejected" | "approved",
  ) {
    switch (reviewStatus) {
      case "pending":
        return "Belum direview";
      case "auto_verified":
        return "Lolos verifikasi otomatis";
      case "needs_review":
        return "Perlu review admin";
      case "rejected":
        return "Ditolak";
      case "approved":
        return "Disetujui admin";
      default:
        return reviewStatus;
    }
  }

  function getOrderStatusClassName(order: Order | AdminTransactionSummary) {
    switch (order.status) {
      case "success":
        return "bg-red-50 text-red-700";
      case "refund":
      case "rejected_proof":
      case "failed_verification":
      case "expired":
        return "bg-red-50 text-red-700";
      case "needs_review":
      case "ocr_checking":
      case "proof_uploaded":
        return "bg-amber-50 text-amber-700";
      default:
        return "bg-red-50 text-red-700";
    }
  }

  function getTransactionApprovalMeta(order: Order) {
    if (order.status !== "success") {
      return null;
    }

    const manualReviewStatuses: Order["verificationStatus"][] = ["needs_review", "rejected_proof", "failed_verification"];
    const wasManualApproval =
      order.verificationMessage?.toLowerCase().includes("approved by admin") ||
      order.verificationMessage?.toLowerCase().includes("manual oleh admin") ||
      manualReviewStatuses.includes(order.verificationStatus);

    if (wasManualApproval) {
      return {
        label: "ACC Manual Admin",
        className: "bg-sky-50 text-sky-700",
      };
    }

    return {
      label: "OCR Otomatis",
      className: "bg-red-50 text-red-700",
    };
  }

  function renderTransactionApprovalBadge(order: Order) {
    const approvalMeta = getTransactionApprovalMeta(order);
    if (!approvalMeta) {
      return null;
    }

    return (
      <span className={`rounded-full px-3 py-1 text-[11px] font-medium uppercase tracking-[0.18em] ${approvalMeta.className}`}>
        {approvalMeta.label}
      </span>
    );
  }

  function parseInlineTxtStockAccount(line: string) {
    const normalizedLine = line.trim();
    if (!normalizedLine) {
      return null;
    }

    const strippedLine = normalizedLine.replace(/^\d+\s*[.)-]?\s*/, "").trim();
    const delimiters = ["|", ",", ";", "\t"];

    for (const delimiter of delimiters) {
      if (!strippedLine.includes(delimiter)) {
        continue;
      }

      const parts = strippedLine
        .split(delimiter)
        .map((part) => part.trim())
        .filter(Boolean);
      if (parts.length < 2) {
        continue;
      }

      const identifier = parts[0] ?? "";
      const password = parts[1] ?? "";
      const trailingText = parts.slice(2).join(" | ").trim() || null;
      if (!identifier || !password) {
        continue;
      }

      const looksLikeEmail = identifier.includes("@");
      return {
        email: looksLikeEmail ? identifier : undefined,
        username: looksLikeEmail ? undefined : identifier,
        password,
        description: trailingText,
      };
    }

    const colonMatch = strippedLine.match(/^([^:\s][^:]*)\s*:\s*(.+)$/);
    if (!colonMatch) {
      return null;
    }

    const identifier = colonMatch[1]?.trim() ?? "";
    const password = colonMatch[2]?.trim() ?? "";
    if (!identifier || !password) {
      return null;
    }

    const looksLikeEmail = identifier.includes("@");
    return {
      email: looksLikeEmail ? identifier : undefined,
      username: looksLikeEmail ? undefined : identifier,
      password,
      description: null,
    };
  }

  function parseTxtStockAccounts(rawText: string) {
    const lines = rawText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const entries: Array<{
      email?: string;
      username?: string;
      password?: string;
      description?: string | null;
      billingPeriod?: string | null;
      soldAt?: string | null;
    }> = [];
    let currentEntry: {
      email?: string;
      username?: string;
      password?: string;
      description?: string | null;
      billingPeriod?: string | null;
      soldAt?: string | null;
    } | null = null;

    function ensureCurrentEntry() {
      if (!currentEntry) {
        currentEntry = {};
        entries.push(currentEntry);
      }
      return currentEntry;
    }

    function finalizeEntryIfComplete() {
      if (!currentEntry) {
        return;
      }

      if ((currentEntry.email || currentEntry.username) && currentEntry.password) {
        currentEntry = null;
      }
    }

    for (const line of lines) {
      const normalizedLine = line.replace(/^[|\-\d.\s\]]+/, "").trim();
      if (!normalizedLine) {
        continue;
      }

      const emailMatch = normalizedLine.match(/^(email)\s*:\s*(.+)$/i);
      if (emailMatch) {
        currentEntry = { email: emailMatch[2].trim() };
        entries.push(currentEntry);
        continue;
      }

      const usernameMatch = normalizedLine.match(/^(username)\s*:\s*(.+)$/i);
      if (usernameMatch) {
        const entry = ensureCurrentEntry();
        entry.username = usernameMatch[2].trim();
        finalizeEntryIfComplete();
        continue;
      }

      const passwordMatch = normalizedLine.match(/^(password)\s*:\s*(.+)$/i);
      if (passwordMatch) {
        const entry = ensureCurrentEntry();
        const rawPasswordValue = passwordMatch[2].trim();
        const passwordWithDescription = rawPasswordValue.match(/^(.+?)\s:\s(.+)$/);
        if (passwordWithDescription) {
          entry.password = passwordWithDescription[1].trim();
          entry.billingPeriod = passwordWithDescription[2].trim();
        } else {
          entry.password = rawPasswordValue;
        }
        finalizeEntryIfComplete();
        continue;
      }

      const descriptionMatch = normalizedLine.match(/^(deskripsi|description)\s*:\s*(.+)$/i);
      if (descriptionMatch) {
        const entry = ensureCurrentEntry();
        entry.description = descriptionMatch[2].trim();
        finalizeEntryIfComplete();
        continue;
      }

      const soldAtMatch = normalizedLine.match(/^(tanggal\s*terjual|soldat)\s*:\s*(.+)$/i);
      if (soldAtMatch) {
        const entry = ensureCurrentEntry();
        entry.soldAt = soldAtMatch[2].trim();
        finalizeEntryIfComplete();
        continue;
      }

      const inlineAccount = parseInlineTxtStockAccount(normalizedLine);
      if (inlineAccount) {
        currentEntry = {
          ...inlineAccount,
          billingPeriod: null,
          soldAt: null,
        };
        entries.push(currentEntry);
        currentEntry = null;
      }
    }

    return entries.filter((entry) => (entry.email || entry.username) && entry.password);
  }

  function buildTxtImportItems(rawText: string) {
    const parsedAccounts = parseTxtStockAccounts(rawText);
    if (parsedAccounts.length === 0) {
      throw new Error("Format TXT belum dikenali. Pastikan file berisi baris Email dan Password.");
    }

    const selectedProduct = products.find((product) => product.id === stockImportTargetProductId) ?? null;
    const targetProductName =
      stockImportMode === "existing"
        ? selectedProduct?.name?.trim() ?? ""
        : stockImportNewProductName.trim();

    if (!targetProductName) {
      throw new Error(
        stockImportMode === "existing"
          ? "Pilih produk tujuan untuk import TXT."
          : "Isi nama produk baru untuk import TXT.",
      );
    }

    const importedPrice =
      stockImportMode === "new" && stockImportNewProductPrice.trim()
        ? Number(stockImportNewProductPrice)
        : undefined;

    if (
      stockImportMode === "new" &&
      stockImportNewProductPrice.trim() &&
      (!Number.isFinite(importedPrice) || Number(importedPrice) <= 0)
    ) {
      throw new Error("Harga produk baru untuk import TXT harus angka lebih dari 0.");
    }

    return parsedAccounts.map((entry) => ({
      productId: stockImportMode === "existing" ? selectedProduct?.id ?? null : null,
      produk: targetProductName,
      forceCreateProduct: stockImportMode === "new",
      allowDuplicateSharingAccounts: stockImportAllowDuplicateSharingAccounts,
      harga: importedPrice,
      durasi: entry.billingPeriod ?? null,
      email: entry.email ?? null,
      username: entry.username ?? null,
      password: entry.password ?? null,
      deskripsi: entry.description ?? null,
      soldAt: entry.soldAt ?? null,
    }));
  }

  function normalizeJsonStockImportPayload(parsed: unknown) {
    if (Array.isArray(parsed)) {
      return parsed;
    }

    if (!parsed || typeof parsed !== "object") {
      throw new Error("Format stock.json harus berupa array atau object yang berisi array data.");
    }

    const source =
      (parsed as { produk?: unknown }).produk ??
      (parsed as { items?: unknown }).items ??
      (parsed as { data?: unknown }).data ??
      (parsed as { stocks?: unknown }).stocks ??
      (parsed as { result?: unknown }).result;

    if (Array.isArray(source)) {
      return source;
    }

    throw new Error("Format stock.json tidak dikenali. Gunakan array atau object dengan field produk/items/data/stocks/result.");
  }

  function stripTrailingJsonCommas(rawText: string) {
    let result = "";
    let inString = false;
    let isEscaped = false;

    for (let index = 0; index < rawText.length; index += 1) {
      const character = rawText[index];

      if (isEscaped) {
        result += character;
        isEscaped = false;
        continue;
      }

      if (character === "\\") {
        result += character;
        isEscaped = true;
        continue;
      }

      if (character === "\"") {
        result += character;
        inString = !inString;
        continue;
      }

      if (!inString && character === ",") {
        let nextIndex = index + 1;
        while (nextIndex < rawText.length && /\s/.test(rawText[nextIndex] ?? "")) {
          nextIndex += 1;
        }

        const nextCharacter = rawText[nextIndex];
        if (nextCharacter === "]" || nextCharacter === "}") {
          continue;
        }
      }

      result += character;
    }

    return result;
  }

  function repairJsonLikeStockText(rawText: string) {
    let result = "";
    let inString = false;
    let isEscaped = false;

    for (const character of rawText) {
      if (isEscaped) {
        result += character;
        isEscaped = false;
        continue;
      }

      if (character === "\\") {
        result += character;
        isEscaped = true;
        continue;
      }

      if (character === "\"") {
        result += character;
        inString = !inString;
        continue;
      }

      if (inString && (character === "\n" || character === "\r")) {
        if (character === "\r") {
          continue;
        }
        result += "\\n";
        continue;
      }

      result += character;
    }

    return stripTrailingJsonCommas(result);
  }

  function escapeSvgText(value: string) {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function wrapSvgLines(value: string, maxLength = 42) {
    const words = value.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let currentLine = "";

    for (const word of words) {
      const nextLine = currentLine ? `${currentLine} ${word}` : word;
      if (nextLine.length > maxLength && currentLine) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = nextLine;
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }

    return lines.length > 0 ? lines : [value];
  }

  function downloadTransactionInvoice(order: Order) {
    const topRows = [
      ["Invoice", order.id],
      ["Tanggal", formatDateTime(order.createdAt)],
      ["Customer", order.customerName || order.customerEmail],
      ["Email", order.customerEmail],
      ["WhatsApp", order.customerWhatsapp || "-"],
      ["Status", getOrderStatusLabel(order)],
      ["Pembayaran", order.paymentMethod],
      ["Total", formatCurrency(order.total)],
    ];
    const itemLines = order.items.flatMap((item) =>
      wrapSvgLines(`${item.product.name} x${item.quantity} - ${formatCurrency(item.lineTotal)}`, 50),
    );
    const height = 340 + topRows.length * 26 + itemLines.length * 22;
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${height}" viewBox="0 0 1080 ${height}">
        <rect width="1080" height="${height}" fill="#f4f8ff"/>
        <rect x="40" y="40" width="1000" height="${height - 80}" rx="34" fill="#ffffff" stroke="#a7f3d0" stroke-width="2"/>
        <text x="80" y="108" font-size="42" font-weight="700" fill="#0f172a" font-family="Arial, sans-serif">Invoice Transaksi</text>
        <text x="80" y="146" font-size="18" fill="#475569" font-family="Arial, sans-serif">Nexora Admin Export</text>
        ${topRows.map((row, index) => `
          <text x="80" y="${208 + index * 26}" font-size="18" font-weight="700" fill="#1e293b" font-family="Arial, sans-serif">${escapeSvgText(row[0])}</text>
          <text x="250" y="${208 + index * 26}" font-size="18" fill="#334155" font-family="Arial, sans-serif">${escapeSvgText(row[1])}</text>
        `).join("")}
        <text x="80" y="${246 + topRows.length * 26}" font-size="22" font-weight="700" fill="#0f172a" font-family="Arial, sans-serif">Rincian Produk</text>
        ${itemLines.map((line, index) => `
          <text x="96" y="${284 + topRows.length * 26 + index * 22}" font-size="17" fill="#334155" font-family="Arial, sans-serif">• ${escapeSvgText(line)}</text>
        `).join("")}
      </svg>
    `.trim();

    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = `${order.id}-invoice.svg`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
  }

  async function downloadTransactionInvoicePng(order: Order) {
    const topRows = [
      ["Invoice", order.id],
      ["Tanggal", formatDateTime(order.createdAt)],
      ["Customer", order.customerName || order.customerEmail],
      ["Email", order.customerEmail],
      ["WhatsApp", order.customerWhatsapp || "-"],
      ["Status", getOrderStatusLabel(order)],
      ["Pembayaran", order.paymentMethod],
      ["Total", formatCurrency(order.total)],
    ];
    const itemLines = order.items.flatMap((item) =>
      wrapSvgLines(`${item.product.name} x${item.quantity} - ${formatCurrency(item.lineTotal)}`, 50),
    );
    const height = 340 + topRows.length * 26 + itemLines.length * 22;
    const svg = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${height}" viewBox="0 0 1080 ${height}">`,
      `<rect width="1080" height="${height}" fill="#f4f8ff"/>`,
      `<rect x="40" y="40" width="1000" height="${height - 80}" rx="34" fill="#ffffff" stroke="#a7f3d0" stroke-width="2"/>`,
      `<text x="80" y="108" font-size="42" font-weight="700" fill="#0f172a" font-family="Arial, sans-serif">Invoice Transaksi</text>`,
      `<text x="80" y="146" font-size="18" fill="#475569" font-family="Arial, sans-serif">Nexora Store Admin Export</text>`,
      ...topRows.map(
        (row, index) =>
          `<text x="80" y="${208 + index * 26}" font-size="18" font-weight="700" fill="#1e293b" font-family="Arial, sans-serif">${escapeSvgText(row[0])}</text><text x="250" y="${208 + index * 26}" font-size="18" fill="#334155" font-family="Arial, sans-serif">${escapeSvgText(row[1])}</text>`,
      ),
      `<text x="80" y="${246 + topRows.length * 26}" font-size="22" font-weight="700" fill="#0f172a" font-family="Arial, sans-serif">Rincian Produk</text>`,
      ...itemLines.map(
        (line, index) =>
          `<text x="96" y="${284 + topRows.length * 26 + index * 22}" font-size="17" fill="#334155" font-family="Arial, sans-serif">&#8226; ${escapeSvgText(line)}</text>`,
      ),
      `</svg>`,
    ].join("");

    const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const svgUrl = URL.createObjectURL(svgBlob);

    try {
      const image = new window.Image();
      image.decoding = "async";

      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("Failed to render invoice image."));
        image.src = svgUrl;
      });

      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = height;
      const context = canvas.getContext("2d");

      if (!context) {
        throw new Error("Canvas export is not supported in this browser.");
      }

      context.fillStyle = "#f4f8ff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      const logoImage = new window.Image();
      logoImage.decoding = "async";
      await new Promise<void>((resolve, reject) => {
        logoImage.onload = () => resolve();
        logoImage.onerror = () => reject(new Error("Failed to render logo image."));
        logoImage.src = rofLogo.src;
      });
      const logoWidth = 170;
      const logoHeight = Math.round((logoWidth / 150) * 54);
      context.drawImage(logoImage, 1080 - 40 - 60 - logoWidth, 72, logoWidth, logoHeight);

      const pngUrl = canvas.toDataURL("image/png");
      const anchor = document.createElement("a");
      anchor.href = pngUrl;
      anchor.download = `${order.id}-invoice.png`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  }

  const syncProductsState = useCallback((nextProducts: Product[]) => {
    const sortedProducts = sortProductsByName(nextProducts);
    setProducts(sortedProducts);
    setSelectedProductId((current) =>
      sortedProducts.some((product) => product.id === current) ? current : (sortedProducts[0]?.id || ""),
    );
    setStockImportTargetProductId((current) =>
      sortedProducts.some((product) => product.id === current) ? current : (sortedProducts[0]?.id || ""),
    );
    setPricingDrafts((current) => {
      const activeProductIds = new Set(sortedProducts.map((product) => product.id));
      const nextDrafts = Object.fromEntries(
        Object.entries(current).filter(([productId]) => activeProductIds.has(productId)),
      );
      let hasChanged = Object.keys(nextDrafts).length !== Object.keys(current).length;

      for (const product of sortedProducts) {
        const expectedDraft = {
          price: String(product.price),
          costPrice: product.costPrice != null || product.modal != null ? String(product.costPrice ?? product.modal ?? "") : "",
          compareAtPrice: String(product.compareAtPrice),
          resellerPrice: product.resellerPrice != null ? String(product.resellerPrice) : "",
        };
        const currentDraft = nextDrafts[product.id];
        if (
          !currentDraft ||
          currentDraft.price !== expectedDraft.price ||
          currentDraft.costPrice !== expectedDraft.costPrice ||
          currentDraft.compareAtPrice !== expectedDraft.compareAtPrice ||
          currentDraft.resellerPrice !== expectedDraft.resellerPrice
        ) {
          nextDrafts[product.id] = expectedDraft;
          hasChanged = true;
        }
      }

      return hasChanged ? nextDrafts : current;
    });
    setCatalogDrafts((current) => {
      const activeProductIds = new Set(sortedProducts.map((product) => product.id));
      const nextDrafts = Object.fromEntries(
        Object.entries(current).filter(([productId]) => activeProductIds.has(productId)),
      );
      let hasChanged = Object.keys(nextDrafts).length !== Object.keys(current).length;

      for (const product of sortedProducts) {
        const expectedDraft: CatalogDraft = {
          name: product.name,
          category: product.category,
          sellerName: product.sellerName,
          active: product.active !== false,
          billingPeriod: product.billingPeriod,
          deliverySpeed: product.deliverySpeed,
          highlight: product.highlight,
          iconKey: product.iconKey,
          productLogoUrl: product.productLogoUrl ?? "",
          description: product.description,
          outputDescription: product.outputDescription ?? "",
          stockSource: product.stockSource === "api" ? "api" : "database",
          apiProductId: product.apiProductId ?? "",
          featured: product.featured,
        };
        if (dirtyCatalogProductIdsRef.current[product.id]) {
          continue;
        }
        const currentDraft = nextDrafts[product.id];
        if (
          !currentDraft ||
          currentDraft.name !== expectedDraft.name ||
          currentDraft.category !== expectedDraft.category ||
          currentDraft.sellerName !== expectedDraft.sellerName ||
          currentDraft.active !== expectedDraft.active ||
          currentDraft.billingPeriod !== expectedDraft.billingPeriod ||
          currentDraft.deliverySpeed !== expectedDraft.deliverySpeed ||
          currentDraft.highlight !== expectedDraft.highlight ||
          currentDraft.iconKey !== expectedDraft.iconKey ||
          currentDraft.productLogoUrl !== expectedDraft.productLogoUrl ||
          currentDraft.description !== expectedDraft.description ||
          currentDraft.outputDescription !== expectedDraft.outputDescription ||
          currentDraft.stockSource !== expectedDraft.stockSource ||
          currentDraft.apiProductId !== expectedDraft.apiProductId ||
          currentDraft.featured !== expectedDraft.featured
        ) {
          nextDrafts[product.id] = expectedDraft;
          hasChanged = true;
        }
      }

      return hasChanged ? nextDrafts : current;
    });
    setStockReductionDrafts((current) => {
      const activeProductIds = new Set(sortedProducts.map((product) => product.id));
      const nextDrafts = Object.fromEntries(
        Object.entries(current).filter(([productId]) => activeProductIds.has(productId)),
      );
      return Object.keys(nextDrafts).length === Object.keys(current).length ? current : nextDrafts;
    });
  }, []);

  const applyTransactionsBootstrap = useCallback((data: AdminTransactionsBootstrap) => {
    const fetchedAt = Date.now();
    setTransactionsBootstrap(data);
    setTransactionSummaries(data.transactionSummaries);
    setTransactionDetailsById((current) => {
      const bootstrapDetails = data.transactionDetails ?? [];
      if (bootstrapDetails.length === 0) {
        return current;
      }

      return bootstrapDetails.reduce<Record<string, CachedDetail<AdminTransactionDetail>>>(
        (nextDetails, detail) => ({
          ...nextDetails,
          [detail.order.id]: {
            value: detail,
            fetchedAt,
          },
        }),
        current,
      );
    });
    setReviewQueueSummaries(data.reviewQueueSummaries);
    setFinanceBootstrap((current) => current
      ? {
          ...current,
          statusCounts: data.statusCounts,
        }
      : current);
  }, []);

  const ensureTransactionDetail = useCallback(async (orderId: string) => {
    const cachedEntry = transactionDetailsById[orderId];
    if (cachedEntry && Date.now() - cachedEntry.fetchedAt <= DETAIL_CACHE_TTL_MS) {
      return cachedEntry.value;
    }

    const detail = await getAdminTransactionDetail(orderId, mode);
    setTransactionDetailsById((current) => ({
      ...current,
      [orderId]: {
        value: detail,
        fetchedAt: Date.now(),
      },
    }));
    return detail;
  }, [mode, transactionDetailsById]);

  const ensureReviewQueueDetail = useCallback(async (orderId: string) => {
    const cachedEntry = reviewQueueDetailsById[orderId];
    if (cachedEntry && Date.now() - cachedEntry.fetchedAt <= DETAIL_CACHE_TTL_MS) {
      return cachedEntry.value;
    }

    const detail = await getReviewQueueDetail(orderId, mode);
    setReviewQueueDetailsById((current) => ({
      ...current,
      [orderId]: {
        value: detail,
        fetchedAt: Date.now(),
      },
    }));
    return detail;
  }, [mode, reviewQueueDetailsById]);

  const refreshOverallRevenueSummary = useCallback(async () => {
    if (shouldBlockAdminAccess || !hasOwnerLikeAdminAccess) {
      return;
    }

    const requestSequence = financialSummaryRefreshSequenceRef.current + 1;
    financialSummaryRefreshSequenceRef.current = requestSequence;

    const period =
      financialView === "month"
        ? "month"
        : financialView === "fortnight"
          ? "fortnight"
          : "overall";
    const key =
      financialView === "month"
        ? selectedMonthKey
        : financialView === "fortnight"
          ? selectedFortnightKey
          : undefined;

    if (period === "overall" && financeBootstrap) {
      setOverallRevenueSummary(financeBootstrap.overallRevenueSummary);
      setHasLoadedOverallRevenueSummary(true);
      setIsOverallRevenueSummaryRefreshing(false);
      return;
    }

    if (period !== "overall" && !key) {
      setOverallRevenueSummary(EMPTY_ADMIN_REVENUE_SUMMARY);
      setHasLoadedOverallRevenueSummary(true);
      return;
    }

    try {
      setIsOverallRevenueSummaryRefreshing(true);
      const nextRevenueSummary = await getAdminRevenueSummary(mode, { period, key });
      if (financialSummaryRefreshSequenceRef.current !== requestSequence) {
        return;
      }

      setOverallRevenueSummary(nextRevenueSummary);
      setHasLoadedOverallRevenueSummary(true);
    } catch (loadError) {
      if (financialSummaryRefreshSequenceRef.current !== requestSequence) {
        return;
      }

      setError(loadError instanceof Error ? loadError.message : "Failed to refresh revenue summary.");
    } finally {
      if (financialSummaryRefreshSequenceRef.current === requestSequence) {
        setIsOverallRevenueSummaryRefreshing(false);
      }
    }
  }, [
    financialView,
    hasOwnerLikeAdminAccess,
    financeBootstrap,
    mode,
    selectedFortnightKey,
    selectedMonthKey,
    shouldBlockAdminAccess,
  ]);

  const loadAdmin = useCallback(async () => {
    if (shouldBlockAdminAccess) {
      setIsFinanceBootstrapLoading(false);
      setIsLoading(false);
      return;
    }

    if (adminLoadInFlightRef.current) {
      return;
    }

    const requestSequence = adminLoadSequenceRef.current + 1;
    adminLoadSequenceRef.current = requestSequence;
    adminLoadInFlightRef.current = true;

    try {
      setIsFinanceBootstrapLoading(true);
      setError(null);
      const data = await getAdminFinanceBootstrap(mode);
      if (adminLoadSequenceRef.current !== requestSequence) {
        return;
      }
      setFinanceBootstrap(data);
      setOverallRevenueSummary(data.overallRevenueSummary);
      setHasLoadedOverallRevenueSummary(true);
    } catch (loadError) {
      if (adminLoadSequenceRef.current !== requestSequence) {
        return;
      }
      setError(loadError instanceof Error ? loadError.message : "Failed to load admin finance bootstrap.");
    } finally {
      adminLoadInFlightRef.current = false;
      if (adminLoadSequenceRef.current === requestSequence) {
        setIsFinanceBootstrapLoading(false);
        setIsLoading(false);
      }
    }
  }, [mode, shouldBlockAdminAccess]);

  const loadStockTabData = useCallback(async (options?: { force?: boolean }) => {
    if (shouldBlockAdminAccess) {
      return;
    }

    if (!options?.force && adminMutationInFlightRef.current) {
      return;
    }

    try {
      setIsStockBootstrapLoading(true);
      setError(null);
      const data = await getAdminStockBootstrap(mode);
      setStockBootstrap(data);
      setStockSnapshots(data.stockSnapshots);
      syncProductsState(data.products);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load stock bootstrap.");
    } finally {
      setIsStockBootstrapLoading(false);
    }
  }, [mode, shouldBlockAdminAccess, syncProductsState]);

  const loadCmsTabData = useCallback(async (options?: { force?: boolean }) => {
    if (shouldBlockAdminAccess || !hasOwnerLikeAdminAccess) {
      return;
    }

    if (!options?.force && adminMutationInFlightRef.current) {
      return;
    }

    try {
      setIsCmsBootstrapLoading(true);
      setError(null);
      const data = await getAdminCmsBootstrap(mode);
      setCmsBootstrap(data);
      syncProductsState(data.products);
      setVouchers(data.vouchers);
      if (!isHomeCmsDirtyRef.current) {
        setHomeCmsDraft(normalizeHomeCmsDraft(data.homeCms));
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load CMS bootstrap.");
    } finally {
      setIsCmsBootstrapLoading(false);
    }
  }, [hasOwnerLikeAdminAccess, mode, shouldBlockAdminAccess, syncProductsState]);

  const refreshTransactionTabData = useCallback(async (options?: { force?: boolean }) => {
    if (shouldBlockAdminAccess || !hasOwnerLikeAdminAccess) {
      return;
    }

    if (!options?.force && adminMutationInFlightRef.current) {
      return;
    }

    const requestSequence = transactionTabRefreshSequenceRef.current + 1;
    transactionTabRefreshSequenceRef.current = requestSequence;

    try {
      setIsTransactionsBootstrapLoading(true);
      setError(null);
      const data = await getAdminTransactionsBootstrap(mode);
      if (transactionTabRefreshSequenceRef.current !== requestSequence) {
        return;
      }

      applyTransactionsBootstrap(data);
    } catch (loadError) {
      if (transactionTabRefreshSequenceRef.current !== requestSequence) {
        return;
      }

      setError(loadError instanceof Error ? loadError.message : "Failed to refresh transactions.");
    } finally {
      if (transactionTabRefreshSequenceRef.current === requestSequence) {
        setIsTransactionsBootstrapLoading(false);
      }
    }
  }, [applyTransactionsBootstrap, hasOwnerLikeAdminAccess, mode, shouldBlockAdminAccess]);

  useEffect(() => {
    void loadAdmin();
  }, [loadAdmin]);

  useEffect(() => {
    if (activeAdminTab === "transaksi" && hasOwnerLikeAdminAccess && !transactionsBootstrap) {
      void refreshTransactionTabData();
    }

    if (activeAdminTab === "stok" && !stockBootstrap) {
      void loadStockTabData();
    }

    if ((activeAdminTab === "cms" || activeAdminTab === "katalog" || activeAdminTab === "leaderboard") && hasOwnerLikeAdminAccess && !cmsBootstrap) {
      void loadCmsTabData();
    }
  }, [
    activeAdminTab,
    cmsBootstrap,
    hasOwnerLikeAdminAccess,
    loadCmsTabData,
    loadStockTabData,
    refreshTransactionTabData,
    stockBootstrap,
    transactionsBootstrap,
  ]);

  useEffect(() => {
    if (activeAdminTab !== "keuangan" || !hasOwnerLikeAdminAccess) {
      return;
    }

    if (financialView === "overall") {
      if (financeBootstrap) {
        setOverallRevenueSummary(financeBootstrap.overallRevenueSummary);
        setHasLoadedOverallRevenueSummary(true);
      }
      return;
    }

    void refreshOverallRevenueSummary();
  }, [activeAdminTab, financeBootstrap, financialView, hasOwnerLikeAdminAccess, refreshOverallRevenueSummary]);

  useEffect(() => {
    setHasLoadedOverallRevenueSummary(false);
    setIsOverallRevenueSummaryRefreshing(false);
    setOverallRevenueSummary(EMPTY_ADMIN_REVENUE_SUMMARY);
    setFinanceBootstrap(null);
    setTransactionsBootstrap(null);
    setStockBootstrap(null);
    setCmsBootstrap(null);
    setIsFinanceBootstrapLoading(true);
    setIsTransactionsBootstrapLoading(false);
    setIsStockBootstrapLoading(false);
    setIsCmsBootstrapLoading(false);
    setTransactionSummaries([]);
    setReviewQueueSummaries([]);
    setTransactionDetailsById({});
    setReviewQueueDetailsById({});
    setStockSnapshots([]);
    setProducts([]);
    setVouchers([]);
    setExpandedTransactionIds({});
  }, [mode]);

  useEffect(() => {
    setDeveloperSessionEmail(impersonationEmail ?? getDeveloperImpersonationEmail() ?? "");
  }, [impersonationEmail]);

  useEffect(() => {
    if (shouldBlockAdminAccess) {
      return;
    }

    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== "visible") {
        return;
      }

      if (shouldPauseAdminAutoRefresh()) {
        return;
      }

      if (activeAdminTab === "keuangan") {
        void loadAdmin();
        return;
      }

      if (activeAdminTab === "transaksi" && hasOwnerLikeAdminAccess) {
        void refreshTransactionTabData();
        return;
      }

      if (activeAdminTab === "stok") {
        if (Object.keys(dirtyCatalogProductIdsRef.current).length > 0) {
          return;
        }
        void loadStockTabData();
        return;
      }

      if (activeAdminTab === "katalog" && hasOwnerLikeAdminAccess) {
        if (Object.keys(dirtyCatalogProductIdsRef.current).length > 0) {
          return;
        }
        void loadCmsTabData();
        return;
      }

      if ((activeAdminTab === "cms" || activeAdminTab === "leaderboard") && hasOwnerLikeAdminAccess) {
        if (isHomeCmsDirtyRef.current) {
          return;
        }
        void loadCmsTabData();
      }
    }, 30000);

    return () => window.clearInterval(intervalId);
  }, [
    activeAdminTab,
    hasOwnerLikeAdminAccess,
    loadAdmin,
    loadCmsTabData,
    loadStockTabData,
    refreshTransactionTabData,
    shouldBlockAdminAccess,
  ]);

  const handleAssignPanelRole = useCallback(async (email: string, nextRole: "developer" | "stocker" | "customer") => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      const message = "Masukkan email akun yang ingin diubah role-nya.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Email belum diisi", description: message }, 3600);
      return false;
    }

    const confirmed = await requestConfirmation({
      title: "Ubah role akun?",
      description: `${normalizedEmail} akan diberi role ${nextRole}. Pastikan email target sudah benar.`,
      confirmLabel: "Ubah role",
      tone: nextRole === "customer" ? "warning" : "default",
    });
    if (!confirmed) {
      return false;
    }

    try {
      setRoleSubmitting(true);
      setError(null);
      setRoleSuccessMessage(null);
      showActionFeedback({
        tone: "loading",
        title: "Mengubah role akun",
        description: `${normalizedEmail} sedang diperbarui.`,
      });
      const updatedProfile = await setUserRoleByEmail(normalizedEmail, nextRole, mode);
      setRoleSuccessMessage(
        `${updatedProfile.email} sekarang memiliki role ${updatedProfile.role}.`,
      );
      showActionFeedback({
        tone: "success",
        title: "Role akun diperbarui",
        description: `${updatedProfile.email} sekarang memiliki role ${updatedProfile.role}.`,
      });
      return true;
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Failed to update role.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal mengubah role", description: message }, 4200);
      return false;
    } finally {
      setRoleSubmitting(false);
    }
  }, [mode, requestConfirmation, showActionFeedback]);

  async function handleStartDeveloperSession() {
    const normalizedEmail = developerSessionEmail.trim().toLowerCase();
    if (!normalizedEmail) {
      const message = "Masukkan email user yang ingin dipinjam sesinya.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Email belum diisi", description: message }, 3600);
      return;
    }

    const confirmed = await requestConfirmation({
      title: "Pinjam sesi user?",
      description: `Panel akan memakai profil Supabase ${normalizedEmail} untuk testing alur user. Data toko tetap memakai mode saat ini.`,
      confirmLabel: "Pinjam sesi",
      tone: "warning",
    });
    if (!confirmed) {
      return;
    }

    try {
      setDeveloperSessionSubmitting(true);
      setError(null);
      setDeveloperSessionMessage(null);
      showActionFeedback({
        tone: "loading",
        title: "Menyiapkan sesi user",
        description: `${normalizedEmail} sedang divalidasi dari Supabase.`,
      });
      const targetUser = await resolveDeveloperImpersonationTarget(normalizedEmail, mode);
      await startDeveloperImpersonation(normalizedEmail);
      clearStorefrontBootstrapCache();
      setDeveloperSessionMessage(
        `Mode pinjam sesi aktif untuk ${targetUser.email} (${targetUser.role}). Buka halaman user untuk mulai testing.`,
      );
      showActionFeedback({
        tone: "success",
        title: "Sesi user aktif",
        description: `Sekarang memakai konteks ${targetUser.email}.`,
      });
    } catch (sessionError) {
      const message = sessionError instanceof Error ? sessionError.message : "Gagal memulai mode pinjam sesi.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal memulai sesi user", description: message }, 4200);
    } finally {
      setDeveloperSessionSubmitting(false);
    }
  }

  async function handleStopDeveloperSession() {
    const confirmed = await requestConfirmation({
      title: "Hentikan mode pinjam sesi?",
      description: "Panel akan kembali memakai identitas developer asli.",
      confirmLabel: "Hentikan",
      tone: "default",
    });
    if (!confirmed) {
      return;
    }

    try {
      setDeveloperSessionSubmitting(true);
      setError(null);
      setDeveloperSessionMessage(null);
      showActionFeedback({
        tone: "loading",
        title: "Menghentikan sesi user",
        description: "Konteks developer sedang dipulihkan.",
      });
      clearDeveloperImpersonation();
      await stopDeveloperImpersonation();
      clearStorefrontBootstrapCache();
      setDeveloperSessionMessage("Mode pinjam sesi dihentikan. Panel kembali memakai identitas developer asli.");
      showActionFeedback({
        tone: "success",
        title: "Sesi user dihentikan",
        description: "Panel kembali memakai identitas developer asli.",
      });
    } catch (sessionError) {
      const message = sessionError instanceof Error ? sessionError.message : "Gagal menghentikan mode pinjam sesi.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal menghentikan sesi user", description: message }, 4200);
    } finally {
      setDeveloperSessionSubmitting(false);
    }
  }

  if (shouldBlockAdminAccess) {
    return (
      <main className="theme-admin-shell min-h-screen bg-[linear-gradient(180deg,#f8fbff_0%,#ffffff_24%,#f5f9ff_100%)]">
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 px-4">
          <div className="w-full max-w-md rounded-[30px] border border-red-200 bg-white p-6 text-center shadow-[0_24px_60px_rgba(15,23,42,0.18)]">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-600">
              <i className="fi fi-ss-shield-exclamation text-3xl"></i>
            </div>
            <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-950">
              Akses admin ditolak
            </h1>
            <p className="mt-3 text-sm font-medium text-slate-500">
              Panel admin hanya bisa dibuka oleh akun dengan role owner, developer, atau stocker.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/"
                className="inline-flex rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
              >
                Kembali ke beranda
              </Link>
              <Link
                href="/login"
                className="inline-flex rounded-full bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700"
              >
                Login akun panel
              </Link>
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (isStocker) {
    return (
      <main className="theme-admin-shell min-h-screen bg-[linear-gradient(180deg,#f8fbff_0%,#ffffff_24%,#f5f9ff_100%)]">
        <section className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
          <div className="glass-panel rounded-[32px] border border-red-100 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-red-700">Stocker Panel</p>
                <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-950">
                  Upload stock.json
                </h1>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
                  Role stocker hanya diberi akses untuk impor data stok. Format lama dan format akun
                  per baris seperti `produk`, `username`, `email`, `password`, `deskripsi`, serta
                  `tanggalTerjual` sekarang bisa dibaca oleh sistem.
                </p>
              </div>
              <span className="rounded-full bg-red-50 px-4 py-2 text-xs font-bold uppercase tracking-[0.18em] text-red-700">
                Role stocker
              </span>
            </div>

            {error ? (
              <div className="mt-5 rounded-[20px] border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                {error}
              </div>
            ) : null}

            <div className="mt-6 rounded-[24px] border border-red-100 bg-red-50/70 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-950">Import stok `.json` atau `.txt`</p>
                  <p className="mt-1 text-xs leading-6 text-slate-600">
                    Sistem menerima format lama berbasis `akun`, dan format flat per akun seperti di
                    export bot yang berisi `produk`, `username`, `email`, `password`, `deskripsi`,
                    dan `tanggalTerjual`. Untuk file `.txt`, pilih dulu produk tujuan atau buat produk baru.
                  </p>
                </div>
                <label className="inline-flex cursor-pointer rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700">
                  <input
                    type="file"
                    accept=".json,.txt,application/json,text/plain"
                    className="sr-only"
                    disabled={stockImporting}
                    onChange={(event) => {
                      const selectedFile = event.target.files?.[0] ?? null;
                      void handleImportStockJson(selectedFile);
                      event.currentTarget.value = "";
                    }}
                  />
                  {stockImporting ? "Mengimpor stock..." : "Upload file stok"}
                </label>
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-slate-800">Target import TXT</span>
                  <select
                    value={stockImportMode}
                    onChange={(event) => setStockImportMode(event.target.value as "existing" | "new")}
                    className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                  >
                    <option value="existing">Gunakan produk yang sudah ada</option>
                    <option value="new">Buat produk baru saat import</option>
                  </select>
                </label>

                {stockImportMode === "existing" ? (
                  <label className="block">
                    <span className="mb-2 block text-sm font-medium text-slate-800">Pilih produk tujuan</span>
                    <select
                      value={stockImportTargetProductId}
                      onChange={(event) => setStockImportTargetProductId(event.target.value)}
                      className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                    >
                      {products.map((product) => (
                        <option key={product.id} value={product.id}>
                          {product.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-2 block text-sm font-medium text-slate-800">Nama produk baru</span>
                      <input
                        type="text"
                        value={stockImportNewProductName}
                        onChange={(event) => setStockImportNewProductName(event.target.value)}
                        className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-2 block text-sm font-medium text-slate-800">Harga produk baru</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={stockImportNewProductPrice}
                        onChange={(event) => setStockImportNewProductPrice(event.target.value)}
                        className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                      />
                    </label>
                  </div>
                )}
                <label className="flex items-start gap-3 rounded-2xl border border-dashed border-red-200 bg-white/70 px-4 py-3 text-sm text-slate-700 lg:col-span-2">
                  <input
                    type="checkbox"
                    checked={stockImportAllowDuplicateSharingAccounts}
                    onChange={(event) => setStockImportAllowDuplicateSharingAccounts(event.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                  />
                  <span>
                    <span className="block font-semibold text-slate-900">Mode sharing TXT</span>
                    <span className="block text-xs leading-5 text-slate-500">
                      Aktifkan jika file TXT memang berisi akun sharing dan baris duplikat harus tetap disimpan sebagai data terpisah.
                    </span>
                  </span>
                </label>
              </div>

              {stockImportSummary ? (
                <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-2xl bg-white px-4 py-3">
                    <span className="text-slate-500">Produk terhubung</span>
                    <p className="mt-1 text-lg font-semibold text-slate-950">
                      {stockImportSummary.importedProductCount}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white px-4 py-3">
                    <span className="text-slate-500">Akun diimport</span>
                    <p className="mt-1 text-lg font-semibold text-slate-950">
                      {stockImportSummary.importedAccountCount}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white px-4 py-3">
                    <span className="text-slate-500">Total inventory</span>
                    <p className="mt-1 text-lg font-semibold text-slate-950">
                      {stockImportSummary.totalInventoryCount}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white px-4 py-3">
                    <span className="text-slate-500">Produk baru dibuat</span>
                    <p className="mt-1 text-lg font-semibold text-slate-950">
                      {stockImportSummary.createdProductCount}
                    </p>
                  </div>
                  {stockImportSummary.invalidAccounts.length > 0 ? (
                    <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-slate-700 sm:col-span-2 xl:col-span-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                        Baris akun dilewati
                      </p>
                      <p className="mt-2 text-sm">
                        {stockImportSummary.invalidAccounts.slice(0, 8).join(" | ")}
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="mt-6 rounded-[24px] border border-slate-200 bg-slate-50 p-5">
              <p className="text-sm font-semibold text-slate-950">Produk katalog terdeteksi</p>
              <p className="mt-1 text-xs leading-6 text-slate-500">
                Daftar ini membantu memastikan nama produk di `stock.json` cocok dengan katalog.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {products.length === 0 ? (
                  <span className="text-sm text-slate-500">Belum ada produk terload.</span>
                ) : (
                  products.map((product) => (
                    <span
                      key={product.id}
                      className="rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
                    >
                      {product.name}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>
      </main>
    );
  }

  async function handleCreateInventory() {
    try {
      setIsSubmitting(true);
      setError(null);
      showActionFeedback({
        tone: "loading",
        title: "Menambahkan stok",
        description: "Akun inventory sedang disimpan ke produk yang dipilih.",
      });
      await createInventoryAccount({
        productId: selectedProductId,
        email: accountEmail,
        password: accountPassword,
      }, mode);
      setAccountEmail("");
      setAccountPassword("");
      await loadStockTabData({ force: true });
      showActionFeedback({
        tone: "success",
        title: "Stok ditambahkan",
        description: "Inventory baru sudah tersimpan dan ringkasan stok diperbarui.",
      });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Failed to create inventory.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal menambahkan stok", description: message }, 4200);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleInventoryStatus(
    accountId: string,
    status: InventoryAccount["status"],
  ) {
    try {
      setIsSubmitting(true);
      setError(null);
      showActionFeedback({
        tone: "loading",
        title: "Mengubah status stok",
        description: "Status akun inventory sedang diperbarui.",
      });
      await updateInventoryAccountStatus(accountId, status, mode);
      await loadStockTabData({ force: true });
      showActionFeedback({
        tone: "success",
        title: "Status stok diperbarui",
        description: "Perubahan sudah masuk ke ringkasan inventory.",
      });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Failed to update stock status.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal mengubah status stok", description: message }, 4200);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDeleteInventory(accountId: string) {
    try {
      setIsSubmitting(true);
      setError(null);
      showActionFeedback({
        tone: "loading",
        title: "Menghapus stok",
        description: "Akun inventory sedang dihapus dari daftar aktif.",
      });
      await deleteInventoryAccount(accountId, mode);
      await loadStockTabData({ force: true });
      showActionFeedback({
        tone: "success",
        title: "Stok dihapus",
        description: "Inventory sudah diperbarui.",
      });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Failed to delete inventory.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal menghapus stok", description: message }, 4200);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleAdjustAvailableStock(productId: string, action: "clear" | "reduce") {
    const entry = stockSummary.find((item) => item.product.id === productId);
    if (!entry) {
      return;
    }

    const requestedCount = Number(stockReductionDrafts[productId] ?? 0);
    if (action === "reduce" && (!Number.isFinite(requestedCount) || requestedCount <= 0)) {
      const message = "Isi jumlah stok yang ingin dikurangi dengan angka lebih dari 0.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Jumlah stok belum valid", description: message }, 3600);
      return;
    }

    const confirmed = await requestConfirmation({
      title: action === "clear" ? "Kosongkan stok available?" : "Kurangi stok available?",
      description:
        action === "clear"
          ? `Semua stok available untuk "${entry.product.name}" akan dihapus dari inventory tersedia.`
          : `${Math.floor(requestedCount)} stok available akan dikurangi dari "${entry.product.name}".`,
      confirmLabel: action === "clear" ? "Kosongkan stok" : "Kurangi stok",
      tone: action === "clear" ? "danger" : "warning",
    });
    if (!confirmed) {
      return;
    }

    try {
      setStockAdjustingProductId(productId);
      setError(null);
      showActionFeedback({
        tone: "loading",
        title: action === "clear" ? "Mengosongkan stok" : "Mengurangi stok",
        description: `Inventory "${entry.product.name}" sedang diperbarui.`,
      });
      const result = await adjustAvailableInventory({
        productId,
        action,
        count: action === "reduce" ? Math.floor(requestedCount) : undefined,
      }, mode);
      setStockReductionDrafts((current) => ({
        ...current,
        [productId]: "",
      }));
      setStockSnapshots((current) => {
        const nextSnapshots = current.filter((snapshot) => snapshot.productId !== productId);
        if (result.stockSnapshot.total > 0) {
          nextSnapshots.push(result.stockSnapshot);
        }
        return nextSnapshots;
      });
      setStockBootstrap((current) => {
        if (!current) {
          return current;
        }

        const nextSnapshots = current.stockSnapshots.filter((snapshot) => snapshot.productId !== productId);
        if (result.stockSnapshot.total > 0) {
          nextSnapshots.push(result.stockSnapshot);
        }

        return {
          ...current,
          stockSnapshots: nextSnapshots,
          products: sortProductsByName(current.products.map((product) =>
            product.id === productId
              ? {
                  ...product,
                  stockCount: result.stockSnapshot.available,
                  stockStatus: result.stockSnapshot.available > 3 ? "ready" : "limited",
                }
              : product,
          )),
        };
      });
      setProducts((current) =>
        sortProductsByName(current.map((product) =>
          product.id === productId
            ? {
                ...product,
                stockCount: result.stockSnapshot.available,
                stockStatus: result.stockSnapshot.available > 3 ? "ready" : "limited",
              }
            : product,
        )),
      );
      showActionFeedback({
        tone: "success",
        title: "Stok diperbarui",
        description: `Inventory "${entry.product.name}" sudah disesuaikan.`,
      });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Failed to adjust available stock.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal memperbarui stok", description: message }, 4200);
    } finally {
      setStockAdjustingProductId(null);
    }
  }

  async function handleImportStockJson(file: File | null) {
    if (!file) {
      return;
    }

    try {
      setStockImporting(true);
      setError(null);
      setStockImportSummary(null);
      showActionFeedback({
        tone: "loading",
        title: "Mengimpor stok",
        description: "File inventory sedang dibaca dan divalidasi.",
      });

      const rawText = await file.text();
      const fileName = file.name.toLowerCase();
      let importPayload: unknown;

      if (fileName.endsWith(".txt")) {
        importPayload = buildTxtImportItems(rawText);
      } else {
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawText) as unknown;
        } catch {
          parsed = JSON.parse(repairJsonLikeStockText(rawText)) as unknown;
        }
        importPayload = normalizeJsonStockImportPayload(parsed);
      }

      const result = await importInventoryAccounts(importPayload, mode);
      setStockImportSummary(result);
      if (fileName.endsWith(".txt")) {
        setStockImportNewProductName("");
        setStockImportNewProductPrice("");
      }
      await loadStockTabData({ force: true });
      showActionFeedback({
        tone: "success",
        title: "Import stok selesai",
        description: `${result.importedAccountCount} akun inventory berhasil diproses.`,
      });
    } catch (importError) {
      const message = importError instanceof Error ? importError.message : "Gagal mengimpor stock JSON.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal mengimpor stok", description: message }, 4200);
    } finally {
      setStockImporting(false);
    }
  }

  async function handleReviewDecision(orderId: string, action: "approve" | "reject") {
    if (!hasOwnerLikeAdminAccess) {
      setError("Aksi review pembayaran hanya bisa dipakai oleh owner atau developer.");
      return;
    }

    const confirmed = await requestConfirmation({
      title: action === "approve" ? "Setujui transaksi ini?" : "Tolak transaksi ini?",
      description:
        action === "approve"
          ? `Order ${orderId} akan ditandai valid dan akses akun akan dirilis jika stok tersedia.`
          : `Order ${orderId} akan ditolak dan tidak akan merilis akses akun ke pelanggan.`,
      confirmLabel: action === "approve" ? "Setujui" : "Tolak",
      tone: action === "approve" ? "default" : "danger",
    });
    if (!confirmed) {
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);
      showActionFeedback({
        tone: "loading",
        title: action === "approve" ? "Menyetujui transaksi" : "Menolak transaksi",
        description: `Order ${orderId} sedang diproses.`,
      });
      if (action === "approve") {
        const result = await approveReviewQueueItem(orderId, mode);
        applyUpdatedTransaction(result.order);
      } else {
        const result = await rejectReviewQueueItem(orderId, mode);
        applyUpdatedTransaction(result.order);
      }
      setReviewQueueSummaries((current) => current.filter((entry) => entry.orderId !== orderId));
      setSelectedReviewQueueItem((current) => (current?.order.id === orderId ? null : current));
      invalidateTransactionCaches(orderId);
      void refreshTransactionTabData();
      showActionFeedback({
        tone: "success",
        title: action === "approve" ? "Transaksi disetujui" : "Transaksi ditolak",
        description: `Order ${orderId} sudah diperbarui.`,
      });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Failed to process review queue.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal memproses transaksi", description: message }, 4200);
    } finally {
      setIsSubmitting(false);
    }
  }

  function summarizeTransactionOrder(order: Order): AdminTransactionSummary {
    return {
      id: order.id,
      createdAt: order.createdAt,
      customerName: order.customerName ?? null,
      customerEmail: order.customerEmail,
      customerWhatsapp: order.customerWhatsapp ?? null,
      total: Number(order.total ?? 0),
      status: order.status,
      verificationStatus: order.verificationStatus,
      salesChannel: order.salesChannel,
      orderType: order.orderType,
      itemCount: order.items.length,
      itemPreview: order.items.slice(0, 3).map((item) => ({
        productName: item.product.name,
        quantity: Math.max(0, Number(item.quantity ?? 0)),
        lineTotal: Number(item.lineTotal ?? 0),
      })),
      hasReviewQueueItem: reviewQueueSummaryByOrderId.has(order.id),
    };
  }

  function canManuallyUpdateFailedTransaction(order: Order | AdminTransactionSummary) {
    if (!hasOwnerLikeAdminAccess) {
      return false;
    }

    if (order.status === "payment_verified" && order.deliveryStatus === "unavailable") {
      return true;
    }

    return ["proof_uploaded", "rejected_proof", "failed_verification", "expired"].includes(order.status);
  }

  function canRefundTransaction(order: Order | AdminTransactionSummary) {
    if (!hasOwnerLikeAdminAccess) {
      return false;
    }

    return order.status !== "cart_active" && order.status !== "refund";
  }

  function getReviewQueueItemByOrderId(orderId: string) {
    return reviewQueueDetailsById[orderId]?.value ?? null;
  }

  async function openReviewProofPreview(orderId: string) {
    try {
      setError(null);
      const detail = await ensureReviewQueueDetail(orderId);
      setReviewProofZoom(1);
      setSelectedReviewQueueItem(detail);
    } catch (previewError) {
      setError(previewError instanceof Error ? previewError.message : "Failed to load payment proof.");
    }
  }

  function closeReviewProofPreview() {
    setReviewProofZoom(1);
    setSelectedReviewQueueItem(null);
  }

  function applyUpdatedTransaction(updatedOrder: Order) {
    const nextSummary = summarizeTransactionOrder(updatedOrder);
    setTransactionSummaries((current) => {
      const hasExistingEntry = current.some((entry) => entry.id === updatedOrder.id);
      const nextItems = hasExistingEntry
        ? current.map((entry) => (entry.id === updatedOrder.id ? { ...entry, ...nextSummary } : entry))
        : [nextSummary, ...current];
      return [...nextItems].sort(
        (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
      );
    });
    setTransactionDetailsById((current) => ({
      ...current,
      [updatedOrder.id]: {
        value: {
          order: updatedOrder,
          paymentSession: current[updatedOrder.id]?.value.paymentSession ?? null,
          paymentProof: current[updatedOrder.id]?.value.paymentProof ?? null,
        },
        fetchedAt: Date.now(),
      },
    }));
    setFinanceBootstrap((current) => current
      ? {
          ...current,
          recentTransactionPreview: current.recentTransactionPreview.some((entry) => entry.id === updatedOrder.id)
            ? current.recentTransactionPreview.map((entry) => (entry.id === updatedOrder.id ? nextSummary : entry))
            : current.recentTransactionPreview,
        }
      : current);
  }

  function invalidateTransactionCaches(orderId: string) {
    setTransactionDetailsById((current) => {
      if (!current[orderId]) {
        return current;
      }

      const next = { ...current };
      delete next[orderId];
      return next;
    });
    setReviewQueueDetailsById((current) => {
      if (!current[orderId]) {
        return current;
      }

      const next = { ...current };
      delete next[orderId];
      return next;
    });
  }

  async function handleDownloadTransactionInvoice(orderId: string) {
    try {
      setError(null);
      showActionFeedback({
        tone: "loading",
        title: "Menyiapkan invoice",
        description: `Invoice order ${orderId} sedang dibuat.`,
      });
      const detail = await ensureTransactionDetail(orderId);
      await downloadTransactionInvoicePng(detail.order);
      showActionFeedback({
        tone: "success",
        title: "Invoice diunduh",
        description: `Invoice order ${orderId} berhasil dibuat.`,
      });
    } catch (downloadError) {
      const message = downloadError instanceof Error ? downloadError.message : "Failed to download invoice.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal mengunduh invoice", description: message }, 4200);
    }
  }

  async function handleLoadMoreTransactionsFromServer() {
    if (isLoadingMoreTransactions || !hasMoreServerTransactions) {
      return;
    }

    const isFiltered =
      Boolean(transactionSearchQuery.trim()) ||
      transactionStatusFilter !== "all" ||
      hideUnpaidTransactions ||
      Boolean(transactionDateFrom || transactionDateTo);
    const currentList = isFiltered
      ? (transactionSearchResults ?? [])
      : transactionSummaries;

    try {
      setIsLoadingMoreTransactions(true);
      const nextBatch = (await getAdminTransactions(mode, {
        view: "summary",
        limit: 50,
        offset: currentList.length,
        q: transactionSearchQuery.trim() || undefined,
        status: transactionStatusFilter !== "all" ? transactionStatusFilter : undefined,
        hideUnpaid: hideUnpaidTransactions,
        dateFrom: transactionDateFrom || undefined,
        dateTo: transactionDateTo || undefined,
      })) as AdminTransactionSummary[];

      const mergeUnique = (prev: AdminTransactionSummary[], incoming: AdminTransactionSummary[]) => {
        const seen = new Set(prev.map((item) => item.id));
        const additions = incoming.filter((item) => !seen.has(item.id));
        return [...prev, ...additions];
      };

      if (isFiltered) {
        setTransactionSearchResults((current) => mergeUnique(current ?? [], nextBatch));
      } else {
        setTransactionSummaries((current) => mergeUnique(current, nextBatch));
      }
      setHasMoreServerTransactions(nextBatch.length >= 50);
      setTransactionRenderCount((current) => Math.max(current + nextBatch.length, currentList.length + nextBatch.length));
    } catch (error) {
      setActionMessage(error instanceof Error ? error.message : "Gagal memuat transaksi lebih lama.");
    } finally {
      setIsLoadingMoreTransactions(false);
    }
  }

  function applyTransactionDatePreset(preset: "all" | "today" | "yesterday" | "7d" | "30d") {
    const formatJakartaYmd = (date: Date) =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(date);

    const nowDate = new Date();
    const todayYmd = formatJakartaYmd(nowDate);
    if (preset === "all") {
      setTransactionDateFrom("");
      setTransactionDateTo("");
    } else if (preset === "today") {
      setTransactionDateFrom(todayYmd);
      setTransactionDateTo(todayYmd);
    } else if (preset === "yesterday") {
      const yesterdayYmd = formatJakartaYmd(new Date(nowDate.getTime() - 24 * 60 * 60 * 1000));
      setTransactionDateFrom(yesterdayYmd);
      setTransactionDateTo(yesterdayYmd);
    } else if (preset === "7d") {
      const startYmd = formatJakartaYmd(new Date(nowDate.getTime() - 6 * 24 * 60 * 60 * 1000));
      setTransactionDateFrom(startYmd);
      setTransactionDateTo(todayYmd);
    } else if (preset === "30d") {
      const startYmd = formatJakartaYmd(new Date(nowDate.getTime() - 29 * 24 * 60 * 60 * 1000));
      setTransactionDateFrom(startYmd);
      setTransactionDateTo(todayYmd);
    }
    setTransactionRenderCount(INITIAL_TRANSACTION_RENDER_COUNT);
  }

  function canDeleteUnpaidTransaction(order: { status: Order["status"] }) {
    return ["awaiting_payment", "expired", "rejected_proof", "failed_verification"].includes(order.status);
  }

  async function handleDeleteSingleTransaction(orderId: string) {
    if (deletingTransactionOrderId || isCleaningUnpaidTransactions) {
      return;
    }

    try {
      setDeletingTransactionOrderId(orderId);
      setActionMessage(null);
      await deleteAdminTransaction(orderId, mode);
      setTransactionSummaries((current) => current.filter((entry) => entry.id !== orderId));
      setTransactionSearchResults((current) => (current ? current.filter((entry) => entry.id !== orderId) : null));
      setActionMessage(`Transaksi ${orderId} berhasil dihapus.`);
    } catch (error) {
      setActionMessage(error instanceof Error ? error.message : "Gagal menghapus transaksi.");
    } finally {
      setDeletingTransactionOrderId(null);
    }
  }

  async function handleCleanupUnpaidTransactions() {
    if (isCleaningUnpaidTransactions) {
      return;
    }
    if (!window.confirm("Hapus semua transaksi yang belum dibayar / kedaluwarsa / gagal (spam)? Transaksi sukses & refund tidak akan disentuh.")) {
      return;
    }

    try {
      setIsCleaningUnpaidTransactions(true);
      setActionMessage(null);
      const result = await cleanupUnpaidAdminTransactions(0, mode);
      const deletedSet = new Set(result.deletedOrderIds);
      setTransactionSummaries((current) => current.filter((entry) => !deletedSet.has(entry.id)));
      setTransactionSearchResults((current) => (current ? current.filter((entry) => !deletedSet.has(entry.id)) : null));
      setActionMessage(
        result.deletedCount > 0
          ? `${result.deletedCount} transaksi belum dibayar / spam berhasil dibersihkan.`
          : "Tidak ada transaksi belum dibayar / spam untuk dibersihkan.",
      );
    } catch (error) {
      setActionMessage(error instanceof Error ? error.message : "Gagal membersihkan transaksi unpaid.");
    } finally {
      setIsCleaningUnpaidTransactions(false);
    }
  }

  async function handleManualTransactionStatusUpdate(
    orderId: string,
    targetStatus: "success" | "refund",
  ) {
    const targetOrder = transactionSummaries.find((entry) => entry.id === orderId);
    const canProceed =
      targetStatus === "refund"
        ? Boolean(targetOrder && canRefundTransaction(targetOrder))
        : Boolean(targetOrder && canManuallyUpdateFailedTransaction(targetOrder));
    if (!targetOrder || !canProceed) {
      return;
    }

    const confirmationMessage =
      targetStatus === "success"
        ? `Tandai order ${orderId} sebagai sukses? Sistem akan mencoba menyelesaikan order dan melepas akses akun jika stok tersedia.`
        : `Tandai order ${orderId} sebagai refund? Order akan tetap tampil di log transaksi, tetapi dikeluarkan dari perhitungan panel keuangan.`;
    const confirmed = await requestConfirmation({
      title:
        targetStatus === "success"
          ? "Tandai transaksi sukses?"
          : "Tandai transaksi refund?",
      description: confirmationMessage,
      confirmLabel:
        targetStatus === "success"
          ? "Tandai sukses"
          : "Tandai refund",
      tone: targetStatus === "refund" ? "danger" : "default",
    });
    if (!confirmed) {
      return;
    }

    try {
      setTransactionStatusUpdatingOrderId(orderId);
      setError(null);
      setTransactionStatusMessage(null);
      showActionFeedback({
        tone: "loading",
        title: targetStatus === "refund" ? "Memproses refund" : "Memproses transaksi sukses",
        description: `Order ${orderId} sedang diperbarui.`,
      });
      const result = await setAdminTransactionStatus(orderId, targetStatus, mode);
      applyUpdatedTransaction(result.order);
      if (targetStatus === "refund") {
        setReviewQueueSummaries((current) => current.filter((entry) => entry.orderId !== orderId));
        setSelectedReviewQueueItem((current) => (current?.order.id === orderId ? null : current));
      }
      invalidateTransactionCaches(orderId);
      void refreshTransactionTabData();
      setTransactionStatusMessage(
        targetStatus === "refund"
          ? `Order ${orderId} berhasil ditandai sebagai refund.`
          : `Order ${orderId} berhasil ditandai sebagai sukses.`,
      );
      showActionFeedback({
        tone: "success",
        title: targetStatus === "refund" ? "Transaksi refund" : "Transaksi sukses",
        description: `Order ${orderId} berhasil diperbarui.`,
      });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Gagal mengubah status transaksi.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal mengubah transaksi", description: message }, 4200);
    } finally {
      setTransactionStatusUpdatingOrderId(null);
    }
  }

  async function handleUpdatePricing(productId: string, draft: PricingDraft) {
    try {
      const nextPrice = Number(draft.price);
      const normalizedCostPrice = draft.costPrice.trim();
      const nextCostPrice = normalizedCostPrice ? Number(normalizedCostPrice) : null;
      const nextCompareAtPrice = Number(draft.compareAtPrice);
      const normalizedResellerPrice = draft.resellerPrice.trim();
      const nextResellerPrice = normalizedResellerPrice ? Number(normalizedResellerPrice) : null;

      if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
        const message = "Harga utama wajib berupa angka lebih dari 0.";
        setError(message);
        showActionFeedback({ tone: "error", title: "Harga belum valid", description: message }, 3600);
        return;
      }

      if (!Number.isFinite(nextCompareAtPrice) || nextCompareAtPrice < 0) {
        const message = "Harga coret harus berupa angka 0 atau lebih.";
        setError(message);
        showActionFeedback({ tone: "error", title: "Harga belum valid", description: message }, 3600);
        return;
      }

      if (nextCostPrice != null && (!Number.isFinite(nextCostPrice) || nextCostPrice < 0)) {
        const message = "Modal produk harus berupa angka 0 atau lebih.";
        setError(message);
        showActionFeedback({ tone: "error", title: "Modal belum valid", description: message }, 3600);
        return;
      }

      if (nextResellerPrice != null && (!Number.isFinite(nextResellerPrice) || nextResellerPrice < 0)) {
        const message = "Harga reseller harus berupa angka 0 atau lebih.";
        setError(message);
        showActionFeedback({ tone: "error", title: "Harga reseller belum valid", description: message }, 3600);
        return;
      }

      setPricingSubmittingProductId(productId);
      setError(null);
      showActionFeedback({
        tone: "loading",
        title: "Menyimpan harga",
        description: "Harga katalog dan reseller sedang diperbarui.",
      });
      const updated = await updateAdminProduct(productId, {
        price: nextPrice,
        costPrice: nextCostPrice,
        compareAtPrice: nextCompareAtPrice,
        resellerPrice: nextResellerPrice,
      }, mode);
      setProducts((current) => sortProductsByName(current.map((product) => (product.id === productId ? updated : product))));
      setStockBootstrap((current) => current
        ? {
            ...current,
            products: sortProductsByName(current.products.map((product) => (product.id === productId ? updated : product))),
          }
        : current);
      setCmsBootstrap((current) => current
        ? {
            ...current,
            products: sortProductsByName(current.products.map((product) => (product.id === productId ? updated : product))),
          }
        : current);
      setPricingDrafts((current) => ({
        ...current,
        [productId]: {
          price: String(updated.price),
          costPrice: updated.costPrice != null || updated.modal != null ? String(updated.costPrice ?? updated.modal ?? "") : "",
          compareAtPrice: String(updated.compareAtPrice),
          resellerPrice: updated.resellerPrice != null ? String(updated.resellerPrice) : "",
        },
      }));
      showActionFeedback({
        tone: "success",
        title: "Harga diperbarui",
        description: `Harga "${updated.name}" sudah tersimpan.`,
      });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Failed to update product pricing.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal menyimpan harga", description: message }, 4200);
    } finally {
      setPricingSubmittingProductId(null);
    }
  }

  async function handleCreateVoucher() {
    try {
      setVoucherSubmittingId("create");
      setError(null);
      setVoucherSuccessMessage(null);
      const normalizedCode = voucherDraft.code.trim().toUpperCase();
      if (!normalizedCode) {
        const message = "Kode voucher wajib diisi.";
        setError(message);
        showActionFeedback({ tone: "error", title: "Voucher belum valid", description: message }, 3600);
        return;
      }

      if (!voucherDraft.value.trim() || Number(voucherDraft.value) <= 0) {
        const message = "Nilai voucher harus lebih dari 0.";
        setError(message);
        showActionFeedback({ tone: "error", title: "Voucher belum valid", description: message }, 3600);
        return;
      }

      showActionFeedback({
        tone: "loading",
        title: "Menyimpan voucher",
        description: `Voucher ${normalizedCode} sedang dibuat.`,
      });
      const createdVoucher = await createVoucher(
        {
          code: normalizedCode,
          description: voucherDraft.description || null,
          type: voucherDraft.type,
          value: Number(voucherDraft.value),
          minSubtotal: voucherDraft.minSubtotal ? Number(voucherDraft.minSubtotal) : 0,
          maxDiscount: voucherDraft.maxDiscount ? Number(voucherDraft.maxDiscount) : null,
          usageLimit: voucherDraft.usageLimit ? Number(voucherDraft.usageLimit) : null,
        },
        mode,
      );
      setVouchers((current) => {
        const nextItems = [createdVoucher, ...current.filter((entry) => entry.id !== createdVoucher.id)];
        return nextItems.sort(
          (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
        );
      });
      setCmsBootstrap((current) => current
        ? {
            ...current,
            vouchers: [createdVoucher, ...current.vouchers.filter((entry) => entry.id !== createdVoucher.id)].sort(
              (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
            ),
          }
        : current);
      setVoucherSuccessMessage(`Voucher ${createdVoucher.code} berhasil disimpan.`);
      setVoucherDraft({
        code: "",
        description: "",
        type: "fixed",
        value: "",
        minSubtotal: "",
        maxDiscount: "",
        usageLimit: "",
      });
      showActionFeedback({
        tone: "success",
        title: "Voucher disimpan",
        description: `Voucher ${createdVoucher.code} siap digunakan.`,
      });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Failed to create voucher.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal menyimpan voucher", description: message }, 4200);
    } finally {
      setVoucherSubmittingId(null);
    }
  }

  async function handleToggleVoucher(voucher: Voucher) {
    try {
      setVoucherSubmittingId(voucher.id);
      setError(null);
      setVoucherSuccessMessage(null);
      showActionFeedback({
        tone: "loading",
        title: voucher.active ? "Menonaktifkan voucher" : "Mengaktifkan voucher",
        description: `Voucher ${voucher.code} sedang diperbarui.`,
      });
      const updatedVoucher = await updateVoucher(
        voucher.id,
        {
          active: !voucher.active,
          description: voucher.description,
          usageLimit: voucher.usageLimit,
        },
        mode,
      );
      setVouchers((current) =>
        current.map((entry) => (entry.id === updatedVoucher.id ? updatedVoucher : entry)),
      );
      setCmsBootstrap((current) => current
        ? {
            ...current,
            vouchers: current.vouchers.map((entry) => (entry.id === updatedVoucher.id ? updatedVoucher : entry)),
          }
        : current);
      setVoucherSuccessMessage(
        `Voucher ${updatedVoucher.code} ${updatedVoucher.active ? "diaktifkan" : "dinonaktifkan"}.`,
      );
      showActionFeedback({
        tone: "success",
        title: updatedVoucher.active ? "Voucher aktif" : "Voucher nonaktif",
        description: `Voucher ${updatedVoucher.code} berhasil diperbarui.`,
      });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Failed to update voucher.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal memperbarui voucher", description: message }, 4200);
    } finally {
      setVoucherSubmittingId(null);
    }
  }

  async function handleDeleteVoucher(voucher: Voucher) {
    const confirmed = await requestConfirmation({
      title: "Hapus voucher nonaktif?",
      description: `Voucher ${voucher.code} akan dihapus permanen dan tidak bisa dikembalikan.`,
      confirmLabel: "Hapus voucher",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }

    try {
      setVoucherSubmittingId(voucher.id);
      setError(null);
      setVoucherSuccessMessage(null);
      showActionFeedback({
        tone: "loading",
        title: "Menghapus voucher",
        description: `Voucher ${voucher.code} sedang dihapus.`,
      });
      await deleteVoucher(voucher.id, mode);
      setVouchers((current) => current.filter((entry) => entry.id !== voucher.id));
      setCmsBootstrap((current) => current
        ? {
            ...current,
            vouchers: current.vouchers.filter((entry) => entry.id !== voucher.id),
          }
        : current);
      setVoucherSuccessMessage(`Voucher ${voucher.code} berhasil dihapus.`);
      showActionFeedback({
        tone: "success",
        title: "Voucher dihapus",
        description: `Voucher ${voucher.code} sudah dihapus dari daftar.`,
      });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Failed to delete voucher.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal menghapus voucher", description: message }, 4200);
    } finally {
      setVoucherSubmittingId(null);
    }
  }

  async function handleUpdateCatalogCard(productId: string) {
    const draft = catalogDrafts[productId];
    if (!draft) {
      return;
    }

    try {
      setCatalogSubmittingProductId(productId);
      setError(null);
      showActionFeedback({
        tone: "loading",
        title: "Menyimpan katalog",
        description: `Tampilan "${draft.name}" sedang diperbarui.`,
      });
      const updated = await updateAdminProduct(productId, {
        name: draft.name,
        category: draft.category,
        sellerName: draft.sellerName,
        active: draft.active,
        billingPeriod: draft.billingPeriod,
        deliverySpeed: draft.deliverySpeed,
        highlight: draft.highlight,
        iconKey: draft.iconKey,
        productLogoUrl: draft.productLogoUrl.trim() || null,
        description: draft.description,
        outputDescription: draft.outputDescription.trim() || null,
        stockSource: draft.stockSource,
        apiProductId: draft.apiProductId.trim() || null,
        featured: draft.featured,
      }, mode);
      setProducts((current) => sortProductsByName(current.map((product) => (product.id === productId ? updated : product))));
      setStockBootstrap((current) => current
        ? {
            ...current,
            products: sortProductsByName(current.products.map((product) => (product.id === productId ? updated : product))),
          }
        : current);
      setCmsBootstrap((current) => current
        ? {
            ...current,
            products: sortProductsByName(current.products.map((product) => (product.id === productId ? updated : product))),
          }
        : current);
      setCatalogDrafts((current) => ({
        ...current,
        [productId]: {
          name: updated.name,
          category: updated.category,
          sellerName: updated.sellerName,
          active: updated.active !== false,
          billingPeriod: updated.billingPeriod,
          deliverySpeed: updated.deliverySpeed,
          highlight: updated.highlight,
          iconKey: updated.iconKey,
          productLogoUrl: updated.productLogoUrl ?? "",
          description: updated.description,
          outputDescription: updated.outputDescription ?? "",
          stockSource: updated.stockSource === "api" ? "api" : "database",
          apiProductId: updated.apiProductId ?? "",
          featured: updated.featured,
        },
      }));
      clearCatalogDraftDirty(productId);
      showActionFeedback({
        tone: "success",
        title: "Katalog diperbarui",
        description: `Tampilan "${updated.name}" sudah tersimpan.`,
      });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Failed to update catalog card.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal menyimpan katalog", description: message }, 4200);
    } finally {
      setCatalogSubmittingProductId(null);
    }
  }

  async function handleDeleteProduct(productId: string) {
    const currentProduct = products.find((product) => product.id === productId);
    if (!currentProduct) {
      return;
    }

    const confirmed = await requestConfirmation({
      title: "Hapus produk ini?",
      description: `Produk "${currentProduct.name}" beserta inventory terkait akan dihapus permanen dari panel.`,
      confirmLabel: "Hapus produk",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }

    try {
      setDeletingProductId(productId);
      setError(null);
      showActionFeedback({
        tone: "loading",
        title: "Menghapus produk",
        description: `Produk "${currentProduct.name}" sedang dihapus.`,
      });
      await deleteAdminProduct(productId, mode);
      setProducts((current) => current.filter((product) => product.id !== productId));
      setStockSnapshots((current) => current.filter((snapshot) => snapshot.productId !== productId));
      setStockBootstrap((current) => current
        ? {
            ...current,
            products: current.products.filter((product) => product.id !== productId),
            stockSnapshots: current.stockSnapshots.filter((snapshot) => snapshot.productId !== productId),
          }
        : current);
      setCmsBootstrap((current) => current
        ? {
            ...current,
            products: current.products.filter((product) => product.id !== productId),
          }
        : current);
      setPricingDrafts((current) => {
        const next = { ...current };
        delete next[productId];
        return next;
      });
      setCatalogDrafts((current) => {
        const next = { ...current };
        delete next[productId];
        return next;
      });
      clearCatalogDraftDirty(productId);
      setSelectedProductId((current) =>
        current === productId ? products.filter((product) => product.id !== productId)[0]?.id ?? "" : current,
      );
      setStockImportTargetProductId((current) =>
        current === productId ? products.filter((product) => product.id !== productId)[0]?.id ?? "" : current,
      );
      await loadStockTabData({ force: true });
      showActionFeedback({
        tone: "success",
        title: "Produk dihapus",
        description: `Produk "${currentProduct.name}" sudah dihapus dari katalog.`,
      });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Failed to delete product.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal menghapus produk", description: message }, 4200);
    } finally {
      setDeletingProductId(null);
    }
  }

  async function handleUploadProductLogo(productId: string, file: File | null) {
    if (!file) {
      return;
    }

    try {
      setLogoUploadingProductId(productId);
      setError(null);
      showActionFeedback({
        tone: "loading",
        title: "Mengunggah logo",
        description: "Logo katalog sedang diproses dan dikirim ke CDN.",
      });
      const optimizedFile = await optimizeProductLogoFile(file);

      const formData = new FormData();
      formData.append("file", optimizedFile);
      formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
      formData.append("folder", "nexora-store/product-logos");

      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
        {
          method: "POST",
          body: formData,
        },
      );

      if (!response.ok) {
        throw new Error("Gagal upload logo produk ke Cloudinary.");
      }

      const body = (await response.json()) as { secure_url?: string };
      const rawUrl = String(body.secure_url ?? "").trim();
      if (!rawUrl) {
        throw new Error("Cloudinary tidak mengembalikan URL logo.");
      }
      const secureUrl = optimizeCloudinaryDeliveryUrl(rawUrl);

      setCatalogDrafts((current) => ({
        ...current,
        [productId]: {
          ...current[productId],
          productLogoUrl: secureUrl,
        },
      }));
      markCatalogDraftDirty(productId);
      showActionFeedback({
        tone: "success",
        title: "Logo siap dipakai",
        description: "Logo sudah masuk ke draft katalog. Simpan kartu untuk menerapkan perubahan.",
      });
    } catch (uploadError) {
      const message = uploadError instanceof Error ? uploadError.message : "Failed to upload product logo.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal mengunggah logo", description: message }, 4200);
    } finally {
      setLogoUploadingProductId(null);
    }
  }

  async function uploadCmsImage(target: "heroBg" | "hero" | "promo" | "offer", file: File | null) {
    if (!file) {
      return;
    }

    try {
      setCmsUploadingTarget(target);
      setError(null);
      showActionFeedback({
        tone: "loading",
        title:
          target === "hero"
            ? "Mengunggah slider banner"
            : target === "heroBg"
              ? "Mengunggah background hero"
              : target === "offer"
                ? "Mengunggah banner penawaran"
                : "Mengunggah banner promo",
        description: "Aset CMS sedang dikirim ke CDN.",
      });

      const formData = new FormData();
      formData.append("file", file);
      formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
      formData.append("folder", "nexora-store/home-cms");

      const response = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        throw new Error("Gagal mengunggah aset CMS ke Cloudinary.");
      }

      const body = (await response.json()) as { secure_url?: string };
      const rawUrl = String(body.secure_url ?? "").trim();
      if (!rawUrl) {
        throw new Error("URL aset dari Cloudinary tidak tersedia.");
      }
      const secureUrl = optimizeCloudinaryDeliveryUrl(rawUrl);

      setHomeCmsDraft((current) => ({
        ...current,
        hero: target === "heroBg"
          ? {
              ...current.hero,
              imageUrl: secureUrl,
            }
          : target === "hero"
          ? {
              ...current.hero,
              imageUrls: [secureUrl, ...(current.hero.imageUrls ?? []).filter((entry) => entry !== secureUrl)],
            }
          : current.hero,
        promoBanner:
          target === "promo" ? { ...current.promoBanner, imageUrl: secureUrl } : current.promoBanner,
        offerBanner:
          target === "offer"
            ? {
                enabled: current.offerBanner?.enabled ?? true,
                targetHref: current.offerBanner?.targetHref ?? "#catalog-section",
                imageUrl: secureUrl,
              }
            : current.offerBanner,
      }));
      setIsHomeCmsDirty(true);
      showActionFeedback({
        tone: "success",
        title: "Aset CMS siap",
        description: "Gambar sudah masuk ke draft. Simpan CMS untuk menerapkan perubahan.",
      });
    } catch (uploadError) {
      const message = uploadError instanceof Error ? uploadError.message : "Gagal mengunggah aset CMS.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal mengunggah aset CMS", description: message }, 4200);
    } finally {
      setCmsUploadingTarget(null);
    }
  }

  async function handleSaveHomeCms() {
    try {
      setCmsSubmitting(true);
      setError(null);
      showActionFeedback({
        tone: "loading",
        title: "Menyimpan CMS",
        description: "Konten beranda sedang diperbarui.",
      });
      const updated = await updateHomeCmsConfig(
        {
          ...homeCmsDraft,
          hero: {
            ...homeCmsDraft.hero,
            imageUrl: homeCmsDraft.hero.imageUrl?.trim() || null,
            imageUrls: (homeCmsDraft.hero.imageUrls ?? [])
              .map((entry) => String(entry ?? "").trim())
              .filter(Boolean),
          },
          promoBanner: {
            ...homeCmsDraft.promoBanner,
            imageUrl: homeCmsDraft.promoBanner.imageUrl?.trim() || null,
          },
          offerBanner: {
            enabled: Boolean(homeCmsDraft.offerBanner?.enabled),
            imageUrl: homeCmsDraft.offerBanner?.imageUrl?.trim() || null,
            targetHref: homeCmsDraft.offerBanner?.targetHref?.trim() || "#catalog-section",
          },
        },
        mode,
      );
      setHomeCmsDraft(normalizeHomeCmsDraft(updated));
      setCmsBootstrap((current) => current
        ? {
            ...current,
            homeCms: updated,
          }
        : current);
      setIsHomeCmsDirty(false);
      showActionFeedback({
        tone: "success",
        title: "CMS tersimpan",
        description: "Konten beranda sudah diperbarui.",
      });
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Gagal menyimpan CMS beranda.";
      setError(message);
      showActionFeedback({ tone: "error", title: "Gagal menyimpan CMS", description: message }, 4200);
    } finally {
      setCmsSubmitting(false);
    }
  }

  function appendHeroBannerUrl(nextUrl: string) {
    const trimmedUrl = nextUrl.trim();
    if (!trimmedUrl) {
      return;
    }

    setHomeCmsDraft((current) => ({
      ...current,
      hero: {
        ...current.hero,
        imageUrls: [...(current.hero.imageUrls ?? []).filter((entry) => entry !== trimmedUrl), trimmedUrl],
      },
    }));
    setHeroBannerUrlInput("");
    setIsHomeCmsDirty(true);
  }

  function setPrimaryHeroBanner(index: number) {
    setHomeCmsDraft((current) => {
      const currentImageUrls = [...(current.hero.imageUrls ?? [])];
      const targetImageUrl = currentImageUrls[index];

      if (!targetImageUrl) {
        return current;
      }

      const reorderedImageUrls = [
        targetImageUrl,
        ...currentImageUrls.filter((_, entryIndex) => entryIndex !== index),
      ];

      return {
        ...current,
        hero: {
          ...current.hero,
          imageUrls: reorderedImageUrls,
        },
      };
    });
    setIsHomeCmsDirty(true);
  }

  function removeHeroBanner(index: number) {
    setHomeCmsDraft((current) => {
      const currentImageUrls = [...(current.hero.imageUrls ?? [])];
      const nextImageUrls = currentImageUrls.filter((_, entryIndex) => entryIndex !== index);

      return {
        ...current,
        hero: {
          ...current.hero,
          imageUrls: nextImageUrls,
        },
      };
    });
    setIsHomeCmsDirty(true);
  }

  const confirmButtonClassName =
    confirmDialog.tone === "danger"
      ? "bg-red-600 hover:bg-red-500"
      : confirmDialog.tone === "warning"
        ? "bg-amber-500 text-zinc-950 hover:bg-amber-400"
        : "bg-red-600 hover:bg-red-500";
  const actionFeedbackAccentClassName =
    actionFeedback?.tone === "error"
      ? "border-red-500/40 bg-[#141114] text-red-200"
      : actionFeedback?.tone === "success"
        ? "border-emerald-500/40 bg-[#111714] text-emerald-200"
        : "border-sky-500/40 bg-[#11151b] text-sky-200";
  const actionFeedbackDotClassName =
    actionFeedback?.tone === "error"
      ? "bg-red-400"
      : actionFeedback?.tone === "success"
        ? "bg-emerald-400"
        : "bg-sky-400";
  const ActiveTabIcon = activeAdminTabMeta.icon;
  const adminRoleLabel = isOwner ? "OWNER" : isDeveloper ? "DEV" : isStocker ? "STOCKER" : "ADMIN";

  return (
    <main className="theme-admin-shell min-h-screen overflow-x-clip bg-[#09090b] text-zinc-100">
      <div className="lg:grid lg:min-h-screen lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Persistent Desktop Sidebar */}
        <aside className="admin-native-surface hidden border-r border-white/10 bg-[#0c0c10] lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-5 py-4">
            <Link href={mode === "sandbox" ? `${basePath}/` || "/" : "/"} className="flex items-center gap-2.5">
              <Image src={rofLogo} alt="Nexora" className="h-7 w-auto" priority />
            </Link>
            <span
              className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                mode === "sandbox"
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                  : "border-red-500/40 bg-red-500/15 text-red-300"
              }`}
            >
              {mode === "sandbox" ? "Sandbox" : "Live"}
            </span>
          </div>

          <nav aria-label="Navigasi panel admin" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
            <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
              Menu Workspace
            </p>
            {ADMIN_PANEL_TABS.map((tab) => {
              const TabIcon = tab.icon;
              const isActive = activeAdminTab === tab.key;
              const pendingBadgeCount = tab.key === "transaksi" ? reviewQueueSummaries.length : 0;

              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveAdminTab(tab.key)}
                  className={`admin-native-surface flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition ${
                    isActive
                      ? "border-red-500/35 bg-red-600/15 text-white"
                      : "border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <TabIcon
                      aria-hidden="true"
                      weight={isActive ? "fill" : "duotone"}
                      className={`h-[18px] w-[18px] shrink-0 ${isActive ? "text-red-400" : "text-zinc-500"}`}
                    />
                    <span>{tab.label}</span>
                  </span>
                  {pendingBadgeCount > 0 ? (
                    <span className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-amber-300">
                      {pendingBadgeCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          <div className="border-t border-white/10 p-4 space-y-3">
            <div className="rounded-xl border border-white/10 bg-[#121216] px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-semibold text-zinc-100">
                  {user?.displayName || user?.email || "Admin"}
                </p>
                <span className="shrink-0 rounded bg-red-600/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-red-300">
                  {adminRoleLabel}
                </span>
              </div>
              {user?.email ? (
                <p className="mt-0.5 truncate text-[11px] text-zinc-500">{user.email}</p>
              ) : null}
            </div>

            <Link
              href={mode === "sandbox" ? `${basePath}/` || "/" : "/"}
              className="admin-native-surface flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#121216] px-4 text-xs font-semibold text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.06] hover:text-white"
            >
              <ArrowSquareOut aria-hidden="true" weight="duotone" className="h-4 w-4 text-zinc-400" />
              <span>{mode === "sandbox" ? "Kembali ke Sandbox" : "Kembali ke Toko"}</span>
            </Link>
          </div>
        </aside>

        {/* Right Main Column */}
        <div className="min-w-0 flex-1">
          {/* Sticky Top Action Bar (Desktop & Mobile) */}
          <header className="admin-native-surface sticky top-0 z-40 border-b border-white/10 bg-[#09090b]/90 backdrop-blur-md">
            <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
              <div className="flex min-w-0 items-center gap-3">
                <Link
                  href={mode === "sandbox" ? `${basePath}/` || "/" : "/"}
                  className="shrink-0 lg:hidden"
                  aria-label="Kembali ke beranda"
                >
                  <Image src={rofLogo} alt="Nexora" className="h-6 w-auto" priority />
                </Link>
                <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-red-500/30 bg-red-600/15 text-red-400 lg:flex">
                  <ActiveTabIcon aria-hidden="true" weight="duotone" className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="truncate text-base font-bold tracking-tight text-white sm:text-lg">
                      {activeAdminTabMeta.label}
                    </h1>
                    <span className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 lg:hidden">
                      {adminRoleLabel}
                    </span>
                  </div>
                  <p className="hidden truncate text-xs text-zinc-400 sm:block">
                    {activeAdminTabMeta.description}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {hasOwnerLikeAdminAccess ? (
                  <button
                    type="button"
                    onClick={() => setIsDevSessionOpen((current) => !current)}
                    className={`admin-native-surface inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                      impersonationEmail
                        ? "border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25"
                        : isDevSessionOpen
                          ? "border-white/25 bg-white/10 text-white"
                          : "border-white/10 bg-[#121216] text-zinc-300 hover:border-white/20 hover:text-white"
                    }`}
                  >
                    <UserSwitch aria-hidden="true" weight={impersonationEmail ? "fill" : "duotone"} className="h-4 w-4" />
                    <span className="hidden sm:inline">
                      {impersonationEmail ? "Sesi Aktif" : "Pinjam Sesi"}
                    </span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => void loadAdmin()}
                  className="admin-native-surface inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-[#121216] px-3 text-xs font-semibold text-zinc-300 transition hover:border-white/20 hover:text-white"
                  title="Muat ulang data admin"
                >
                  <ArrowsClockwise
                    aria-hidden="true"
                    weight="bold"
                    className={`h-4 w-4 ${activeBootstrapLoading ? "animate-spin text-red-400" : ""}`}
                  />
                  <span className="hidden sm:inline">Refresh</span>
                </button>

                <Link
                  href={mode === "sandbox" ? `${basePath}/` || "/" : "/"}
                  className="admin-native-surface inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-[#121216] px-3 text-xs font-semibold text-zinc-300 transition hover:border-white/20 hover:text-white lg:hidden"
                >
                  <ArrowSquareOut aria-hidden="true" weight="duotone" className="h-4 w-4" />
                  <span>Toko</span>
                </Link>
              </div>
            </div>

            {/* Active Impersonation Strip */}
            {impersonationEmail && !isDevSessionOpen ? (
              <div className="border-t border-cyan-500/20 bg-cyan-500/10 px-4 py-2 sm:px-6 lg:px-8">
                <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-2 text-xs text-cyan-200">
                  <span>
                    Sedang meminjam sesi <strong className="font-bold text-white">{impersonationEmail}</strong>. Buka storefront untuk menguji alur pelanggan ini.
                  </span>
                  <button
                    type="button"
                    disabled={developerSessionSubmitting}
                    onClick={() => void handleStopDeveloperSession()}
                    className="admin-native-surface rounded-lg border border-cyan-400/35 bg-cyan-500/20 px-2.5 py-1 font-semibold text-cyan-100 transition hover:bg-cyan-500/30 disabled:opacity-60"
                  >
                    Akhiri Sesi
                  </button>
                </div>
              </div>
            ) : null}

            {/* Collapsible Developer Session ("Pinjam Sesi") Drawer */}
            {hasOwnerLikeAdminAccess && isDevSessionOpen ? (
              <div className="border-t border-white/10 bg-[#101015] px-4 py-4 sm:px-6 lg:px-8">
                <div className="mx-auto max-w-[1400px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <UserSwitch aria-hidden="true" weight="duotone" className="h-4 w-4 text-red-400" />
                      <p className="text-sm font-semibold text-white">Pinjam Sesi User (Supabase)</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsDevSessionOpen(false)}
                      aria-label="Tutup panel pinjam sesi"
                      className="admin-native-surface inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:bg-white/5 hover:text-white"
                    >
                      <XPhosphor aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">
                    Uji katalog, checkout, dan tracking sebagai user tertentu tanpa logout dari akun admin.
                  </p>
                  <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                    <input
                      type="email"
                      value={developerSessionEmail}
                      onChange={(event) => setDeveloperSessionEmail(event.target.value)}
                      placeholder="Masukkan email user target (contoh@domain.com)"
                      className="admin-native-surface h-10 w-full flex-1 rounded-xl border border-white/15 bg-[#09090b] px-3.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-red-500/60"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={developerSessionSubmitting}
                        onClick={() => void handleStartDeveloperSession()}
                        className="admin-native-surface inline-flex h-10 items-center justify-center rounded-xl bg-red-600 px-4 text-xs font-semibold text-white transition hover:bg-red-500 disabled:opacity-60"
                      >
                        {developerSessionSubmitting ? "Memproses..." : "Pinjam Sesi"}
                      </button>
                      {impersonationEmail ? (
                        <button
                          type="button"
                          disabled={developerSessionSubmitting}
                          onClick={() => void handleStopDeveloperSession()}
                          className="admin-native-surface inline-flex h-10 items-center justify-center rounded-xl border border-white/15 bg-[#18181f] px-4 text-xs font-semibold text-zinc-200 transition hover:bg-white/10 disabled:opacity-60"
                        >
                          Hentikan
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {developerSessionMessage ? (
                    <p className="mt-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200">
                      {developerSessionMessage}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Mobile Horizontal Scrollable Tab Bar */}
            <div className="border-t border-white/10 px-3 py-2 lg:hidden">
              <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {ADMIN_PANEL_TABS.map((tab) => {
                  const TabIcon = tab.icon;
                  const isActive = activeAdminTab === tab.key;
                  const pendingBadgeCount = tab.key === "transaksi" ? reviewQueueSummaries.length : 0;

                  return (
                    <button
                      key={`mobile-tab-${tab.key}`}
                      type="button"
                      onClick={() => setActiveAdminTab(tab.key)}
                      className={`admin-native-surface inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        isActive
                          ? "border-red-500/40 bg-red-600/20 text-white"
                          : "border-white/10 bg-[#121216] text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      <TabIcon
                        aria-hidden="true"
                        weight={isActive ? "fill" : "duotone"}
                        className={`h-4 w-4 ${isActive ? "text-red-400" : "text-zinc-500"}`}
                      />
                      <span>{tab.label}</span>
                      {pendingBadgeCount > 0 ? (
                        <span className="rounded-full bg-amber-500/20 px-1.5 text-[10px] font-bold tabular-nums text-amber-300">
                          {pendingBadgeCount}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </header>

          {/* Main Workspace Content */}
          <section className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">
            <div className="w-full">
              {error ? (
                <div className="admin-native-surface mb-5 rounded-2xl border border-red-500/35 bg-red-500/10 px-4 py-3.5 text-sm font-medium text-red-200">
                  {error}
                </div>
              ) : null}
              {transactionStatusMessage ? (
                <div className="admin-native-surface mb-5 flex items-center gap-2.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3.5 text-sm font-medium text-emerald-200">
                  <CheckCircle aria-hidden="true" weight="fill" className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>{transactionStatusMessage}</span>
                </div>
              ) : null}

              {isLoading ? (
                <AdminPageSkeleton />
              ) : (
                <div className="space-y-6">
                  <div className="relative min-h-[30rem]">
                  {activeBootstrapLoading ? (
                    <>
                      <AdminTabBootstrapPreview />
                      <AdminTabBootstrapLoader
                        label={activeAdminTabMeta.label}
                        description={`Bootstrap ${activeAdminTabMeta.label.toLowerCase()} sedang diambil dari server. Tampilan panel akan muncul otomatis begitu data siap.`}
                      />
                    </>
                  ) : (
                  <>
                  {isFinanceTabActive ? (
                  <div className="glass-panel rounded-2xl border border-white/10 p-5 sm:p-6">
                    <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                      <div className="max-w-xl">
                        <h2 className="text-lg font-bold tracking-tight text-slate-950">Rekap Omzet & Keuntungan</h2>
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          Filter transaksi sukses berdasarkan keseluruhan, per bulan, atau per 2 minggu (WIB).
                        </p>
                      </div>

                  <div className="grid gap-3 sm:grid-cols-3 xl:min-w-[28rem]">
                    {[
                      {
                        key: "overall" as const,
                        label: "Keseluruhan",
                        caption: "Semua transaksi sukses",
                      },
                      {
                        key: "month" as const,
                        label: "Per Bulan",
                        caption: "Rekap 1 bulan penuh",
                      },
                      {
                        key: "fortnight" as const,
                        label: "Per 2 Minggu",
                        caption: "Periode 1-14 atau 15-akhir bulan",
                      },
                    ].map((option) => {
                      const isActive = financialView === option.key;
                      return (
                        <button
                          key={option.key}
                          type="button"
                          onClick={() => setFinancialView(option.key)}
                          className={`rounded-[24px] border px-4 py-4 text-left transition ${
                            isActive
                              ? "border-red-300 bg-red-50 shadow-sm"
                              : "border-slate-200 bg-white hover:border-red-200 hover:bg-red-50/40"
                          }`}
                        >
                          <p className={`text-sm font-semibold ${isActive ? "text-red-800" : "text-slate-900"}`}>{option.label}</p>
                          <p className="mt-1 text-xs leading-5 text-slate-500">{option.caption}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
                  <div className="rounded-[26px] border border-slate-200 bg-white/90 p-5">
                    <p className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">Periode Aktif</p>
                      <p className="mt-3 text-xl font-semibold tracking-tight text-slate-950">{activeFinancialPeriodLabel}</p>
                      <p className="mt-2 text-sm leading-6 text-slate-500">
                        {isOverallRevenueSummaryPending
                          ? "Memuat ringkasan seluruh transaksi sukses dari server..."
                          : financialView === "overall"
                          ? "Menampilkan seluruh transaksi sukses yang sudah masuk ke sistem."
                          : `Menampilkan ${displayedRevenueSummary.successfulOrderCount} transaksi sukses pada periode terpilih.`}
                      </p>

                    {financialView === "month" ? (
                      <label className="mt-5 block">
                        <span className="mb-2 block text-sm font-medium text-slate-800">Pilih bulan</span>
                        <select
                          value={selectedMonthKey}
                          onChange={(event) => setSelectedMonthKey(event.target.value)}
                          disabled={monthlyFinancialOptions.length === 0}
                          className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100 disabled:cursor-not-allowed disabled:bg-slate-50"
                        >
                          {monthlyFinancialOptions.length === 0 ? (
                            <option value="">Belum ada transaksi sukses</option>
                          ) : (
                            monthlyFinancialOptions.map((option) => (
                              <option key={option.key} value={option.key}>
                                {option.label}
                              </option>
                            ))
                          )}
                        </select>
                      </label>
                    ) : null}

                    {financialView === "fortnight" ? (
                      <label className="mt-5 block">
                        <span className="mb-2 block text-sm font-medium text-slate-800">Pilih periode 2 minggu</span>
                        <select
                          value={selectedFortnightKey}
                          onChange={(event) => setSelectedFortnightKey(event.target.value)}
                          disabled={fortnightFinancialOptions.length === 0}
                          className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100 disabled:cursor-not-allowed disabled:bg-slate-50"
                        >
                          {fortnightFinancialOptions.length === 0 ? (
                            <option value="">Belum ada transaksi sukses</option>
                          ) : (
                            fortnightFinancialOptions.map((option) => (
                              <option key={option.key} value={option.key}>
                                {option.label}
                              </option>
                            ))
                          )}
                        </select>
                      </label>
                    ) : null}

                    <div className="mt-5 rounded-[20px] border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                      <p className="font-semibold text-slate-900">Catatan perhitungan</p>
                      <p className="mt-1">
                        Omzet dihitung dari subtotal setelah voucher, lalu dikurangi total modal produk untuk menghasilkan profit kotor. Kebijakan 20% diambil dari profit kotor untuk menghasilkan keuntungan bersih.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 tabular-nums">
                    <div className="rounded-[26px] border border-slate-200 bg-white p-5 shadow-sm">
                      <p className="text-xs font-bold uppercase tracking-[0.2em] text-red-700">Transaksi Sukses</p>
                      <p className="mt-3 text-2xl font-black tracking-tight text-slate-950">
                        {isOverallRevenueSummaryPending ? "..." : displayedRevenueSummary.successfulOrderCount}
                      </p>
                      <p className="mt-2 text-xs leading-5 text-slate-500">
                        Jumlah order sukses pada periode yang sedang dipilih
                      </p>
                    </div>
                    <div className="rounded-[26px] border border-slate-200 bg-white p-5 shadow-sm">
                      <p className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">Omzet Bersih Produk</p>
                      <p className="mt-3 text-2xl font-black tracking-tight text-slate-950">
                        {isOverallRevenueSummaryPending ? "..." : formatCurrency(displayedRevenueSummary.grossRevenue)}
                      </p>
                      <p className="mt-2 text-xs leading-5 text-slate-500">
                        Subtotal transaksi sukses setelah voucher
                      </p>
                    </div>
                    <div className="rounded-[26px] border border-slate-200 bg-white p-5 shadow-sm">
                      <p className="text-xs font-bold uppercase tracking-[0.2em] text-rose-700">Total Modal Produk</p>
                      <p className="mt-3 text-2xl font-black tracking-tight text-slate-950">
                        {isOverallRevenueSummaryPending ? "..." : formatCurrency(displayedRevenueSummary.totalProductCost)}
                      </p>
                      <p className="mt-2 text-xs leading-5 text-slate-500">
                        Akumulasi modal per produk x qty dari transaksi sukses
                      </p>
                    </div>
                    <div className="rounded-[26px] border border-slate-200 bg-white p-5 shadow-sm">
                      <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-700">Profit Kotor</p>
                      <p className="mt-3 text-2xl font-black tracking-tight text-slate-950">
                        {isOverallRevenueSummaryPending ? "..." : formatCurrency(displayedRevenueSummary.grossProfit)}
                      </p>
                      <p className="mt-2 text-xs leading-5 text-slate-500">
                        Total omzet dikurangi total modal produk
                      </p>
                    </div>
                    <div className="rounded-[26px] border border-slate-200 bg-white p-5 shadow-sm">
                      <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-700">Kebijakan 20%</p>
                      <p className="mt-3 text-2xl font-black tracking-tight text-slate-950">
                        {isOverallRevenueSummaryPending ? "..." : formatCurrency(displayedRevenueSummary.policyFee)}
                      </p>
                      <p className="mt-2 text-xs leading-5 text-slate-500">
                        Potongan 20% dari profit kotor
                      </p>
                    </div>
                    <div className="rounded-[26px] border border-slate-200 bg-white p-5 shadow-sm">
                      <p className="text-xs font-bold uppercase tracking-[0.2em] text-red-700">Keuntungan Bersih</p>
                      <p className="mt-3 text-2xl font-black tracking-tight text-slate-950">
                        {isOverallRevenueSummaryPending ? "..." : formatCurrency(displayedRevenueSummary.netProfit)}
                      </p>
                      <p className="mt-2 text-xs leading-5 text-slate-500">
                        Sudah dikurangi modal produk dan kebijakan 20%
                      </p>
                    </div>
                  </div>
                </div>
              </div>
              ) : null}

              {!isFinanceTabActive ? (
              <>
              <div className="grid gap-6 overflow-x-clip">
              <div className="grid min-w-0 gap-6">
                {isCmsTabActive ? (
                <div className="glass-panel min-w-0 overflow-x-hidden rounded-2xl border border-white/10 p-5 sm:p-6">
                  <div className="mb-5 flex flex-col gap-4 border-b border-white/10 pb-4 lg:flex-row lg:items-center lg:justify-between">
                    <div>
                      <h2 className="text-lg font-bold tracking-tight text-slate-950">Pengaturan Konten Beranda</h2>
                      <p className="mt-1 text-xs text-slate-500">
                        Pilih kategori di bawah agar pengeditan lebih cepat tanpa scroll panjang.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { key: "hero", label: "Hero & Banner" },
                          { key: "stats_popup", label: "Statistik & Pop-Up" },
                          { key: "footer_contact", label: "Kontak & Footer" },
                          { key: "reseller_voucher", label: "Reseller, Role & Voucher" },
                        ] as const
                      ).map((section) => {
                        const active = activeCmsSection === section.key;
                        return (
                          <button
                            key={section.key}
                            type="button"
                            onClick={() => setActiveCmsSection(section.key)}
                            className={`admin-native-surface rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                              active
                                ? "border-red-500/40 bg-red-600/20 text-white"
                                : "border-white/10 bg-[#18181f] text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                            }`}
                          >
                            {section.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-6">
                    <div className={activeCmsSection === "hero" ? "space-y-6" : "hidden"}>
                    <div className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
                      <p className="text-sm font-semibold text-slate-950">Hero Section Beranda</p>
                      <p className="mt-1 text-xs text-slate-500">
                        Hero storefront saat ini tampil sebagai banner visual penuh 16:9 dan bisa memutar lebih dari satu gambar.
                      </p>
                      <div className="mt-4 grid gap-4">
                        {/* Background Banner */}
                        <div className="md:col-span-2 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Background Hero</span>
                          {homeCmsDraft.hero.imageUrl ? (
                            <div className="mb-3 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                              <div className="relative h-48 w-full">
                                <Image src={homeCmsDraft.hero.imageUrl} alt="Background Hero" fill unoptimized className="object-cover" />
                              </div>
                              <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
                                <p className="truncate text-xs font-medium text-slate-500">Background aktif</p>
                                <button
                                  type="button"
                                  onClick={() => setHomeCmsDraft(draft => ({ ...draft, hero: { ...draft.hero, imageUrl: "" } }))}
                                  className="rounded-full bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700"
                                >
                                  Hapus
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="mb-3 flex h-48 items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white text-sm font-medium text-slate-400">
                              Belum ada background hero
                            </div>
                          )}
                          <div className="flex flex-wrap gap-2">
                            <label className="inline-flex cursor-pointer rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700">
                              <input
                                type="file"
                                accept="image/*"
                                className="sr-only"
                                onChange={(event) => {
                                  const selectedFile = event.target.files?.[0] ?? null;
                                  void uploadCmsImage("heroBg", selectedFile);
                                  event.currentTarget.value = "";
                                }}
                              />
                              {cmsUploadingTarget === "heroBg" ? "Mengunggah..." : "Upload Background"}
                            </label>
                            <input
                              type="text"
                              value={homeCmsDraft.hero.imageUrl || ""}
                              onChange={(event) => setHomeCmsDraft(draft => ({ ...draft, hero: { ...draft.hero, imageUrl: event.target.value } }))}
                              placeholder="Atau tempel URL gambar di sini"
                              className="h-11 min-w-0 w-full flex-1 rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100 sm:min-w-[16rem]"
                            />
                          </div>
                        </div>

                        {/* Slider Banners */}
                        <div className="md:col-span-2 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Slider Banner (Rasio 16:9)</span>
                          {(homeCmsDraft.hero.imageUrls?.length ?? 0) > 0 ? (
                            <div className="mb-3 space-y-3">
                              {homeCmsDraft.hero.imageUrls?.map((imageUrl, index) => (
                                <div key={`${imageUrl}-${index}`} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                                  <div className="relative aspect-video w-full">
                                    <Image src={imageUrl} alt={`Hero preview ${index + 1}`} fill unoptimized className="object-contain p-3" />
                                  </div>
                                  <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
                                    <p className="truncate text-xs font-medium text-slate-500">Banner {index + 1}</p>
                                    <div className="flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setPrimaryHeroBanner(index)}
                                        className={`rounded-full px-3 py-1.5 text-xs font-semibold ${index === 0 ? "bg-red-600 text-white" : "bg-red-50 text-red-700"}`}
                                      >
                                        {index === 0 ? "Banner utama" : "Jadikan utama"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => removeHeroBanner(index)}
                                        className="rounded-full bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700"
                                      >
                                        Hapus
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="mb-3 flex aspect-video items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white text-sm font-medium text-slate-400">
                              Belum ada banner hero
                            </div>
                          )}
                          <div className="flex flex-wrap gap-2">
                            <label className="inline-flex cursor-pointer rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700">
                              <input
                                type="file"
                                accept="image/*"
                                className="sr-only"
                                onChange={(event) => {
                                  const selectedFile = event.target.files?.[0] ?? null;
                                  void uploadCmsImage("hero", selectedFile);
                                  event.currentTarget.value = "";
                                }}
                              />
                              {cmsUploadingTarget === "hero" ? "Mengunggah banner..." : "Upload banner"}
                            </label>
                            <input
                              type="text"
                              value={heroBannerUrlInput}
                              onChange={(event) => setHeroBannerUrlInput(event.target.value)}
                              placeholder="Tempel URL banner lalu Enter"
                              onKeyDown={(event) => {
                                if (event.key !== "Enter") {
                                  return;
                                }
                                event.preventDefault();
                                appendHeroBannerUrl(event.currentTarget.value);
                              }}
                              className="h-11 min-w-0 w-full flex-1 rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100 sm:min-w-[16rem]"
                            />
                            <button
                              type="button"
                              onClick={() => appendHeroBannerUrl(heroBannerUrlInput)}
                              className="rounded-full bg-slate-950 px-4 py-2 text-sm font-semibold text-white"
                            >
                              Tambah URL
                            </button>
                          </div>
                          <p className="mt-2 text-xs text-slate-500">
                            Anda bisa menambahkan lebih dari satu banner. Banner utama akan dipakai lebih dulu, lalu storefront memutar sisanya otomatis.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-slate-950">Banner Penawaran Utama (16:9)</p>
                          <p className="mt-1 text-xs text-slate-500">
                            Banner statis besar tepat di bawah hero yang dapat diklik menuju link penawaran khusus.
                          </p>
                        </div>
                        <label className="inline-flex items-center gap-2 rounded-full bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700">
                          <input
                            type="checkbox"
                            checked={Boolean(homeCmsDraft.offerBanner?.enabled)}
                            onChange={(event) => {
                              setHomeCmsDraft((current) => ({
                                ...current,
                                offerBanner: {
                                  enabled: event.target.checked,
                                  imageUrl: current.offerBanner?.imageUrl ?? "",
                                  targetHref: current.offerBanner?.targetHref ?? "#catalog-section",
                                },
                              }));
                              setIsHomeCmsDirty(true);
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                          />
                          Aktif
                        </label>
                      </div>
                      <div className="mt-4 grid gap-4 md:grid-cols-[1.15fr_0.85fr]">
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          {homeCmsDraft.offerBanner?.imageUrl ? (
                            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                              <div className="relative aspect-video w-full">
                                <Image
                                  src={homeCmsDraft.offerBanner.imageUrl}
                                  alt="Preview banner penawaran"
                                  fill
                                  unoptimized
                                  className="object-cover"
                                />
                              </div>
                            </div>
                          ) : (
                            <div className="flex aspect-video items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white text-sm font-medium text-slate-400">
                              Belum ada banner penawaran (16:9)
                            </div>
                          )}
                        </div>
                        <div className="grid gap-4 content-start">
                          <label className="block">
                            <span className="mb-2 block text-sm font-medium text-slate-800">Link tujuan banner</span>
                            <input
                              type="text"
                              placeholder="Contoh: /catalog atau https://..."
                              value={homeCmsDraft.offerBanner?.targetHref ?? ""}
                              onChange={(event) => {
                                setHomeCmsDraft((current) => ({
                                  ...current,
                                  offerBanner: {
                                    enabled: current.offerBanner?.enabled ?? false,
                                    imageUrl: current.offerBanner?.imageUrl ?? "",
                                    targetHref: event.target.value,
                                  },
                                }));
                                setIsHomeCmsDirty(true);
                              }}
                              className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                            />
                          </label>
                          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                            <span className="mb-2 block text-sm font-medium text-slate-800">Visual banner rasio 16:9</span>
                            <div className="flex flex-wrap gap-2">
                              <label className="inline-flex cursor-pointer rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700">
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="sr-only"
                                  onChange={(event) => {
                                    const selectedFile = event.target.files?.[0] ?? null;
                                    void uploadCmsImage("offer", selectedFile);
                                    event.currentTarget.value = "";
                                  }}
                                />
                                {cmsUploadingTarget === "offer" ? "Mengunggah..." : "Upload banner"}
                              </label>
                              {homeCmsDraft.offerBanner?.imageUrl ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setHomeCmsDraft((current) => ({
                                      ...current,
                                      offerBanner: {
                                        enabled: current.offerBanner?.enabled ?? false,
                                        imageUrl: "",
                                        targetHref: current.offerBanner?.targetHref ?? "#catalog-section",
                                      },
                                    }));
                                    setIsHomeCmsDirty(true);
                                  }}
                                  className="rounded-full bg-red-50 px-4 py-2 text-sm font-semibold text-red-700"
                                >
                                  Hapus
                                </button>
                              ) : null}
                            </div>
                            <input
                              type="text"
                              value={homeCmsDraft.offerBanner?.imageUrl ?? ""}
                              onChange={(event) => {
                                setHomeCmsDraft((current) => ({
                                  ...current,
                                  offerBanner: {
                                    enabled: current.offerBanner?.enabled ?? false,
                                    imageUrl: event.target.value,
                                    targetHref: current.offerBanner?.targetHref ?? "#catalog-section",
                                  },
                                }));
                                setIsHomeCmsDirty(true);
                              }}
                              placeholder="Atau tempel URL gambar banner 16:9"
                              className="mt-3 h-11 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                    </div>

                    <div className={activeCmsSection === "stats_popup" ? "space-y-6" : "hidden"}>
                    <div className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
                      <p className="text-sm font-semibold text-slate-950">Angka Statistik Beranda</p>
                      <p className="mt-1 text-xs text-slate-500">Nilai transaksi akan ditambahkan ke angka live sistem. Kosongkan field jika ingin menampilkan hitungan live murni.</p>
                      <div className="mt-4 grid gap-4 md:grid-cols-3">
                        <label className="block">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Jumlah transaksi</span>
                          <input
                            type="number"
                            min="0"
                            value={homeCmsDraft.stats.orderCount ?? ""}
                            onChange={(event) => {
                              setHomeCmsDraft((current) => ({ ...current, stats: { ...current.stats, orderCount: event.target.value === "" ? null : Number(event.target.value) } }));
                              setIsHomeCmsDirty(true);
                            }}
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Jumlah produk</span>
                          <input
                            type="number"
                            min="0"
                            value={homeCmsDraft.stats.productCount ?? ""}
                            onChange={(event) => {
                              setHomeCmsDraft((current) => ({ ...current, stats: { ...current.stats, productCount: event.target.value === "" ? null : Number(event.target.value) } }));
                              setIsHomeCmsDirty(true);
                            }}
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Kategori aktif</span>
                          <input
                            type="number"
                            min="0"
                            value={homeCmsDraft.stats.activeCategoryCount ?? ""}
                            onChange={(event) => {
                              setHomeCmsDraft((current) => ({ ...current, stats: { ...current.stats, activeCategoryCount: event.target.value === "" ? null : Number(event.target.value) } }));
                              setIsHomeCmsDirty(true);
                            }}
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          />
                        </label>
                      </div>
                    </div>

                    <div className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-slate-950">Pop Up Banner Promosi</p>
                          <p className="mt-1 text-xs text-slate-500">Banner vertikal 9:16 yang muncul di beranda dan dapat ditutup pelanggan.</p>
                        </div>
                        <label className="inline-flex items-center gap-2 rounded-full bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700">
                          <input
                            type="checkbox"
                            checked={homeCmsDraft.promoBanner.enabled}
                            onChange={(event) => {
                              setHomeCmsDraft((current) => ({ ...current, promoBanner: { ...current.promoBanner, enabled: event.target.checked } }));
                              setIsHomeCmsDirty(true);
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                          />
                          Aktif
                        </label>
                      </div>
                      <div className="mt-4 grid gap-4 md:grid-cols-[0.85fr_1.15fr]">
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          {homeCmsDraft.promoBanner.imageUrl ? (
                            <div className="mx-auto max-w-[220px] overflow-hidden rounded-2xl border border-slate-200 bg-white">
                              <div className="relative aspect-[9/16] w-full">
                                <Image src={homeCmsDraft.promoBanner.imageUrl} alt="Promo preview" fill unoptimized className="object-contain p-3" />
                              </div>
                            </div>
                          ) : (
                            <div className="mx-auto flex aspect-[9/16] max-w-[220px] items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white text-sm font-medium text-slate-400">
                              Belum ada banner promosi
                            </div>
                          )}
                        </div>
                        <div className="grid gap-4">
                          <label className="block">
                            <span className="mb-2 block text-sm font-medium text-slate-800">Judul banner</span>
                            <input
                              type="text"
                              value={homeCmsDraft.promoBanner.title}
                              onChange={(event) => {
                                setHomeCmsDraft((current) => ({ ...current, promoBanner: { ...current.promoBanner, title: event.target.value } }));
                                setIsHomeCmsDirty(true);
                              }}
                              className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                            />
                          </label>
                          <label className="block">
                            <span className="mb-2 block text-sm font-medium text-slate-800">Link banner</span>
                            <input
                              type="text"
                              value={homeCmsDraft.promoBanner.targetHref}
                              onChange={(event) => {
                                setHomeCmsDraft((current) => ({ ...current, promoBanner: { ...current.promoBanner, targetHref: event.target.value } }));
                                setIsHomeCmsDirty(true);
                              }}
                              className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                            />
                          </label>
                          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                            <span className="mb-2 block text-sm font-medium text-slate-800">Visual banner rasio 9:16</span>
                            <div className="flex flex-wrap gap-2">
                              <label className="inline-flex cursor-pointer rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700">
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="sr-only"
                                  onChange={(event) => {
                                    const selectedFile = event.target.files?.[0] ?? null;
                                    void uploadCmsImage("promo", selectedFile);
                                    event.currentTarget.value = "";
                                  }}
                                />
                                {cmsUploadingTarget === "promo" ? "Mengunggah banner..." : "Upload banner"}
                              </label>
                              <input
                                type="text"
                                value={homeCmsDraft.promoBanner.imageUrl ?? ""}
                                onChange={(event) => {
                                  setHomeCmsDraft((current) => ({ ...current, promoBanner: { ...current.promoBanner, imageUrl: event.target.value } }));
                                  setIsHomeCmsDirty(true);
                                }}
                                placeholder="https://..."
                                className="h-11 min-w-0 w-full flex-1 rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100 sm:min-w-[16rem]"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                    </div>

                    <div className={activeCmsSection === "reseller_voucher" ? "space-y-6" : "hidden"}>
                    <div className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-slate-950">Paket Upgrade Reseller</p>
                          <p className="mt-1 text-xs text-slate-500">
                            Atur penawaran upgrade reseller yang muncul di halaman detail akun customer.
                          </p>
                        </div>
                        <label className="inline-flex items-center gap-2 rounded-full bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700">
                          <input
                            type="checkbox"
                            checked={homeCmsDraft.resellerUpgrade.enabled}
                            onChange={(event) => {
                              setHomeCmsDraft((current) => ({
                                ...current,
                                resellerUpgrade: { ...current.resellerUpgrade, enabled: event.target.checked },
                              }));
                              setIsHomeCmsDirty(true);
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                          />
                          Aktif
                        </label>
                      </div>

                      <div className="mt-4 grid gap-4 lg:grid-cols-2">
                        <label className="block">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Judul paket</span>
                          <input
                            type="text"
                            value={homeCmsDraft.resellerUpgrade.title}
                            onChange={(event) => {
                              setHomeCmsDraft((current) => ({
                                ...current,
                                resellerUpgrade: { ...current.resellerUpgrade, title: event.target.value },
                              }));
                              setIsHomeCmsDirty(true);
                            }}
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Harga upgrade</span>
                          <input
                            type="number"
                            min="0"
                            value={homeCmsDraft.resellerUpgrade.price ?? ""}
                            onChange={(event) => {
                              setHomeCmsDraft((current) => ({
                                ...current,
                                resellerUpgrade: {
                                  ...current.resellerUpgrade,
                                  price: event.target.value === "" ? null : Number(event.target.value),
                                },
                              }));
                              setIsHomeCmsDirty(true);
                            }}
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Durasi reseller (hari)</span>
                          <input
                            type="number"
                            min="1"
                            value={homeCmsDraft.resellerUpgrade.durationDays ?? ""}
                            onChange={(event) => {
                              setHomeCmsDraft((current) => ({
                                ...current,
                                resellerUpgrade: {
                                  ...current.resellerUpgrade,
                                  durationDays: event.target.value === "" ? null : Number(event.target.value),
                                },
                              }));
                              setIsHomeCmsDirty(true);
                            }}
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          />
                        </label>
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-600">
                          Customer akan membayar melalui payment gateway seperti produk biasa. Setelah pembayaran sukses, role otomatis jadi reseller dan akan turun lagi ke customer saat masa aktif habis.
                        </div>
                      </div>

                      <label className="mt-4 block">
                        <span className="mb-2 block text-sm font-medium text-slate-800">Deskripsi paket</span>
                        <textarea
                          value={homeCmsDraft.resellerUpgrade.copy}
                          onChange={(event) => {
                            setHomeCmsDraft((current) => ({
                              ...current,
                              resellerUpgrade: { ...current.resellerUpgrade, copy: event.target.value },
                            }));
                            setIsHomeCmsDirty(true);
                          }}
                          rows={3}
                          className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                        />
                      </label>
                    </div>
                    </div>

                    <div className={activeCmsSection === "footer_contact" ? "space-y-6" : "hidden"}>
                    <div className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
                      <p className="text-sm font-semibold text-slate-950">Support & Footer</p>
                      <p className="mt-1 text-xs text-slate-500">
                        Atur tombol WhatsApp bantuan, link admin, credit footer, social media, dan label visitor count.
                      </p>

                      <div className="mt-4 grid gap-6 lg:grid-cols-2">
                        <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <div className="flex items-start justify-between gap-4">
                            <div>
                              <p className="text-sm font-semibold text-slate-900">Floating WhatsApp</p>
                              <p className="mt-1 text-xs text-slate-500">Tombol bantuan admin yang tampil melayang di beranda.</p>
                            </div>
                            <label className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-slate-700">
                              <input
                                type="checkbox"
                                checked={homeCmsDraft.support.whatsappEnabled}
                                onChange={(event) => {
                                  setHomeCmsDraft((current) => ({ ...current, support: { ...current.support, whatsappEnabled: event.target.checked } }));
                                  setIsHomeCmsDirty(true);
                                }}
                                className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                              />
                              Aktif
                            </label>
                          </div>
                          <label className="block">
                            <span className="mb-2 block text-sm font-medium text-slate-800">Label tombol</span>
                            <input
                              type="text"
                              value={homeCmsDraft.support.whatsappLabel}
                              onChange={(event) => {
                                setHomeCmsDraft((current) => ({ ...current, support: { ...current.support, whatsappLabel: event.target.value } }));
                                setIsHomeCmsDirty(true);
                              }}
                              className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                            />
                          </label>
                          <label className="block">
                            <span className="mb-2 block text-sm font-medium text-slate-800">Link WhatsApp</span>
                            <input
                              type="text"
                              value={homeCmsDraft.support.whatsappHref}
                              onChange={(event) => {
                                setHomeCmsDraft((current) => ({ ...current, support: { ...current.support, whatsappHref: event.target.value } }));
                                setIsHomeCmsDirty(true);
                              }}
                              className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                            />
                          </label>
                          <label className="block">
                            <span className="mb-2 block text-sm font-medium text-slate-800">Teks bantuan admin</span>
                            <textarea
                              value={homeCmsDraft.support.helpText}
                              onChange={(event) => {
                                setHomeCmsDraft((current) => ({ ...current, support: { ...current.support, helpText: event.target.value } }));
                                setIsHomeCmsDirty(true);
                              }}
                              rows={3}
                              className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                            />
                          </label>
                          <div className="grid gap-4 md:grid-cols-2">
                            <label className="block">
                              <span className="mb-2 block text-sm font-medium text-slate-800">Label bantuan</span>
                              <input
                                type="text"
                                value={homeCmsDraft.support.helpLabel}
                                onChange={(event) => {
                                  setHomeCmsDraft((current) => ({ ...current, support: { ...current.support, helpLabel: event.target.value } }));
                                  setIsHomeCmsDirty(true);
                                }}
                                className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                              />
                            </label>
                            <label className="block">
                              <span className="mb-2 block text-sm font-medium text-slate-800">Link bantuan</span>
                              <input
                                type="text"
                                value={homeCmsDraft.support.helpHref}
                                onChange={(event) => {
                                  setHomeCmsDraft((current) => ({ ...current, support: { ...current.support, helpHref: event.target.value } }));
                                  setIsHomeCmsDirty(true);
                                }}
                                className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                              />
                            </label>
                          </div>
                        </div>

                        <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <p className="text-sm font-semibold text-slate-900">Footer Brand & Social</p>
                          <label className="block">
                            <span className="mb-2 block text-sm font-medium text-slate-800">Copyright</span>
                            <input
                              type="text"
                              value={homeCmsDraft.footer.copyrightText}
                              onChange={(event) => {
                                setHomeCmsDraft((current) => ({ ...current, footer: { ...current.footer, copyrightText: event.target.value } }));
                                setIsHomeCmsDirty(true);
                              }}
                              className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                            />
                          </label>
                          <div className="grid gap-4 md:grid-cols-2">
                            <label className="block">
                              <span className="mb-2 block text-sm font-medium text-slate-800">Powered by label</span>
                              <input
                                type="text"
                                value={homeCmsDraft.footer.poweredByLabel}
                                onChange={(event) => {
                                  setHomeCmsDraft((current) => ({ ...current, footer: { ...current.footer, poweredByLabel: event.target.value } }));
                                  setIsHomeCmsDirty(true);
                                }}
                                className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                              />
                            </label>
                            <label className="block">
                              <span className="mb-2 block text-sm font-medium text-slate-800">Powered by link</span>
                              <input
                                type="text"
                                value={homeCmsDraft.footer.poweredByHref}
                                onChange={(event) => {
                                  setHomeCmsDraft((current) => ({ ...current, footer: { ...current.footer, poweredByHref: event.target.value } }));
                                  setIsHomeCmsDirty(true);
                                }}
                                className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                              />
                            </label>
                          </div>
                          <div className="grid gap-4 md:grid-cols-3">
                            <label className="block">
                              <span className="mb-2 block text-sm font-medium text-slate-800">Instagram</span>
                              <input
                                type="text"
                                value={homeCmsDraft.footer.instagramUrl}
                                onChange={(event) => {
                                  setHomeCmsDraft((current) => ({ ...current, footer: { ...current.footer, instagramUrl: event.target.value } }));
                                  setIsHomeCmsDirty(true);
                                }}
                                className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                              />
                            </label>
                            <label className="block">
                              <span className="mb-2 block text-sm font-medium text-slate-800">LinkedIn</span>
                              <input
                                type="text"
                                value={homeCmsDraft.footer.linkedinUrl}
                                onChange={(event) => {
                                  setHomeCmsDraft((current) => ({ ...current, footer: { ...current.footer, linkedinUrl: event.target.value } }));
                                  setIsHomeCmsDirty(true);
                                }}
                                className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                              />
                            </label>
                            <label className="block">
                              <span className="mb-2 block text-sm font-medium text-slate-800">TikTok</span>
                              <input
                                type="text"
                                value={homeCmsDraft.footer.tiktokUrl}
                                onChange={(event) => {
                                  setHomeCmsDraft((current) => ({ ...current, footer: { ...current.footer, tiktokUrl: event.target.value } }));
                                  setIsHomeCmsDirty(true);
                                }}
                                className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                              />
                            </label>
                          </div>
                          <label className="block">
                            <span className="mb-2 block text-sm font-medium text-slate-800">Label visitor count</span>
                            <input
                              type="text"
                              value={homeCmsDraft.footer.visitorLabel}
                              onChange={(event) => {
                                setHomeCmsDraft((current) => ({ ...current, footer: { ...current.footer, visitorLabel: event.target.value } }));
                                setIsHomeCmsDirty(true);
                              }}
                              className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                    </div>

                    <div className={activeCmsSection === "reseller_voucher" ? "space-y-6" : "hidden"}>
                    <RoleAssignmentPanel
                      submitting={roleSubmitting}
                      successMessage={roleSuccessMessage}
                      onSubmit={handleAssignPanelRole}
                    />
                    </div>

                    <div className="flex justify-end border-t border-white/10 pt-4">
                      <button
                        type="button"
                        onClick={() => void handleSaveHomeCms()}
                        disabled={cmsSubmitting}
                        className="admin-native-surface inline-flex h-11 items-center gap-2 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white transition hover:bg-red-500 disabled:opacity-60"
                      >
                        <FloppyDisk aria-hidden="true" weight="duotone" className="h-4 w-4" />
                        <span>{cmsSubmitting ? "Menyimpan CMS..." : isHomeCmsDirty ? "Simpan Perubahan CMS" : "Simpan CMS Beranda"}</span>
                      </button>
                    </div>
                  </div>
                </div>
                ) : null}
                {isCmsTabActive && activeCmsSection === "reseller_voucher" ? (
                <div className="glass-panel rounded-2xl border border-white/10 p-5 sm:p-6">
                  <div className="mb-6 flex items-center gap-3">
                    <i className="fi fi-ss-database text-red-600"></i>
                    <h2 className="text-xl font-semibold text-slate-950">Voucher Promo</h2>
                  </div>
                  <div className="grid gap-5">
                    <div className="rounded-[24px] border border-red-100 bg-red-50/70 p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-slate-950">Buat voucher checkout</p>
                          <p className="mt-1 text-xs leading-6 text-slate-600">
                            Voucher bisa dipakai user saat checkout sebelum pembayaran. Anda bisa atur tipe potongan, minimum subtotal, dan batas jumlah penggunaan.
                          </p>
                        </div>
                        <span className="rounded-full bg-white px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-red-700">
                          Owner only
                        </span>
                      </div>
                      <div className="mt-4 grid gap-4 sm:grid-cols-2">
                        <label className="block">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Kode voucher</span>
                          <input
                            type="text"
                            value={voucherDraft.code}
                            onChange={(event) =>
                              setVoucherDraft((current) => ({ ...current, code: event.target.value.toUpperCase() }))
                            }
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm font-semibold uppercase tracking-[0.08em] text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Tipe diskon</span>
                          <select
                            value={voucherDraft.type}
                            onChange={(event) =>
                              setVoucherDraft((current) => ({
                                ...current,
                                type: event.target.value as Voucher["type"],
                              }))
                            }
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          >
                            <option value="fixed">Potongan nominal</option>
                            <option value="percentage">Potongan persen</option>
                          </select>
                        </label>
                        <label className="block sm:col-span-2">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Deskripsi</span>
                          <input
                            type="text"
                            value={voucherDraft.description}
                            onChange={(event) =>
                              setVoucherDraft((current) => ({ ...current, description: event.target.value }))
                            }
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-2 block text-sm font-medium text-slate-800">
                            {voucherDraft.type === "fixed" ? "Nilai potongan" : "Persentase"}
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={voucherDraft.value}
                            onChange={(event) =>
                              setVoucherDraft((current) => ({ ...current, value: event.target.value }))
                            }
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Minimal subtotal</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={voucherDraft.minSubtotal}
                            onChange={(event) =>
                              setVoucherDraft((current) => ({ ...current, minSubtotal: event.target.value }))
                            }
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Maksimum diskon</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={voucherDraft.maxDiscount}
                            onChange={(event) =>
                              setVoucherDraft((current) => ({ ...current, maxDiscount: event.target.value }))
                            }
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Limit penggunaan</span>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={voucherDraft.usageLimit}
                            onChange={(event) =>
                              setVoucherDraft((current) => ({ ...current, usageLimit: event.target.value }))
                            }
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          />
                        </label>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCreateVoucher()}
                        disabled={voucherSubmittingId !== null}
                        className="mt-4 rounded-full bg-red-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-60"
                      >
                        {voucherSubmittingId === "create" ? "Menyimpan voucher..." : "Tambah Voucher"}
                      </button>
                      {voucherSuccessMessage ? (
                        <div className="mt-4 rounded-[20px] border border-red-200 bg-white px-4 py-3 text-sm font-semibold text-red-700">
                          {voucherSuccessMessage}
                        </div>
                      ) : null}
                    </div>

                  <div className="max-h-[36rem] space-y-4 overflow-x-hidden overflow-y-auto pr-1">
                      {vouchers.length === 0 ? (
                        <div className="rounded-[24px] border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center text-sm text-slate-500">
                          Belum ada voucher yang dibuat.
                        </div>
                      ) : (
                        vouchers.map((voucher) => (
                          <div key={voucher.id} className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
                            <div className="flex flex-wrap items-start justify-between gap-4">
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-lg font-semibold uppercase tracking-[0.08em] text-slate-950">
                                    {voucher.code}
                                  </p>
                                  <span
                                    className={`rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] ${
                                      voucher.active
                                        ? "bg-red-50 text-red-700"
                                        : "bg-slate-100 text-slate-600"
                                    }`}
                                  >
                                    {voucher.active ? "Aktif" : "Nonaktif"}
                                  </span>
                                </div>
                                <p className="mt-1 text-sm text-slate-500">
                                  {voucher.description || "Tanpa deskripsi tambahan"}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleToggleVoucher(voucher)}
                                disabled={voucherSubmittingId !== null}
                                className={`rounded-full px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${
                                  voucher.active ? "bg-red-600 hover:bg-red-700" : "bg-red-600 hover:bg-red-700"
                                }`}
                              >
                                {voucherSubmittingId === voucher.id
                                  ? "Memproses..."
                                  : voucher.active
                                    ? "Nonaktifkan"
                                    : "Aktifkan"}
                              </button>
                              {!voucher.active ? (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteVoucher(voucher)}
                                  disabled={voucherSubmittingId !== null}
                                  className="rounded-full border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-60"
                                >
                                  {voucherSubmittingId === voucher.id ? "Memproses..." : "Hapus Voucher"}
                                </button>
                              ) : null}
                            </div>

                            <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                              <div className="rounded-2xl bg-slate-50 px-4 py-3">
                                <span className="text-slate-500">Nilai voucher</span>
                                <p className="mt-1 font-medium text-slate-900">
                                  {voucher.type === "percentage"
                                    ? `${voucher.value}%`
                                    : formatCurrency(voucher.value)}
                                </p>
                              </div>
                              <div className="rounded-2xl bg-slate-50 px-4 py-3">
                                <span className="text-slate-500">Min. subtotal</span>
                                <p className="mt-1 font-medium text-slate-900">{formatCurrency(voucher.minSubtotal)}</p>
                              </div>
                              <div className="rounded-2xl bg-slate-50 px-4 py-3">
                                <span className="text-slate-500">Max. diskon</span>
                                <p className="mt-1 font-medium text-slate-900">
                                  {voucher.maxDiscount != null ? formatCurrency(voucher.maxDiscount) : "Tanpa batas"}
                                </p>
                              </div>
                              <div className="rounded-2xl bg-slate-50 px-4 py-3">
                                <span className="text-slate-500">Pemakaian</span>
                                <p className="mt-1 font-medium text-slate-900">
                                  {voucher.usedCount} / {voucher.usageLimit ?? "Tidak dibatasi"}
                                </p>
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
                ) : null}

                {isLeaderboardTabActive ? (
                <div className="glass-panel rounded-[30px] p-6 shadow-sm sm:p-8 space-y-8">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <i className="fi fi-ss-star text-red-600"></i>
                      <h2 className="text-xl font-semibold text-slate-950">Pengaturan Reward Leaderboard</h2>
                    </div>
                    {isHomeCmsDirty && (
                      <button
                        onClick={async () => {
                          const res = await updateHomeCmsConfig(homeCmsDraft);
                          if (res) {
                            setIsHomeCmsDirty(false);
                            alert("Berhasil menyimpan pengaturan leaderboard!");
                          }
                        }}
                        className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-red-700 transition-colors"
                      >
                        Simpan Perubahan
                      </button>
                    )}
                  </div>
                  
                  {/* Reward Bulanan */}
                  <div className="rounded-[24px] border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-6">
                    <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 mb-2">Reward Bulanan</h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
                      Atur nominal voucher diskon, masa aktif Premium, dan aplikasi (dari stok) untuk Top 3 pembeli bulanan.
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
                      {/* Rank 1 */}
                      <div className="space-y-4 rounded-2xl bg-white dark:bg-slate-800 p-5 border border-amber-200 dark:border-amber-500/30 shadow-sm relative">
                        <div className="absolute top-0 left-0 w-full h-1 bg-amber-400 rounded-t-2xl"></div>
                        <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center">
                          <span className="bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 rounded-full w-6 h-6 flex items-center justify-center text-xs mr-2">1</span>
                          Peringkat 1
                        </h3>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Voucher (Rp)</label>
                          <input
                            type="number"
                            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-amber-400 dark:text-slate-200"
                            value={homeCmsDraft.leaderboardReward?.rank1VoucherValue ?? 50000}
                            onChange={(e) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, rank1VoucherValue: Number(e.target.value) } }));
                              setIsHomeCmsDirty(true);
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Hadiah App (dari Stok)</label>
                          <CustomProductSelect
                            value={homeCmsDraft.leaderboardReward?.rank1ProductId ?? ""}
                            onChange={(val) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, rank1ProductId: val || null } }));
                              setIsHomeCmsDirty(true);
                            }}
                            products={products}
                            themeClass="amber"
                          />
                        </div>
                      </div>

                      {/* Rank 2 */}
                      <div className="space-y-4 rounded-2xl bg-white dark:bg-slate-800 p-5 border border-slate-300 dark:border-slate-600/50 shadow-sm relative">
                        <div className="absolute top-0 left-0 w-full h-1 bg-slate-400 rounded-t-2xl"></div>
                        <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center">
                          <span className="bg-slate-200 dark:bg-slate-700/50 text-slate-600 dark:text-slate-300 rounded-full w-6 h-6 flex items-center justify-center text-xs mr-2">2</span>
                          Peringkat 2
                        </h3>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Voucher (Rp)</label>
                          <input
                            type="number"
                            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-slate-400 dark:text-slate-200"
                            value={homeCmsDraft.leaderboardReward?.rank2VoucherValue ?? 30000}
                            onChange={(e) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, rank2VoucherValue: Number(e.target.value) } }));
                              setIsHomeCmsDirty(true);
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Hadiah App (dari Stok)</label>
                          <CustomProductSelect
                            value={homeCmsDraft.leaderboardReward?.rank2ProductId ?? ""}
                            onChange={(val) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, rank2ProductId: val || null } }));
                              setIsHomeCmsDirty(true);
                            }}
                            products={products}
                            themeClass="slate"
                          />
                        </div>
                      </div>

                      {/* Rank 3 */}
                      <div className="space-y-4 rounded-2xl bg-white dark:bg-slate-800 p-5 border border-orange-200 dark:border-orange-500/30 shadow-sm relative">
                        <div className="absolute top-0 left-0 w-full h-1 bg-orange-400 rounded-t-2xl"></div>
                        <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center">
                          <span className="bg-orange-100 dark:bg-orange-500/20 text-orange-600 dark:text-orange-400 rounded-full w-6 h-6 flex items-center justify-center text-xs mr-2">3</span>
                          Peringkat 3
                        </h3>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Voucher (Rp)</label>
                          <input
                            type="number"
                            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-orange-400 dark:text-slate-200"
                            value={homeCmsDraft.leaderboardReward?.rank3VoucherValue ?? 10000}
                            onChange={(e) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, rank3VoucherValue: Number(e.target.value) } }));
                              setIsHomeCmsDirty(true);
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Hadiah App (dari Stok)</label>
                          <CustomProductSelect
                            value={homeCmsDraft.leaderboardReward?.rank3ProductId ?? ""}
                            onChange={(val) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, rank3ProductId: val || null } }));
                              setIsHomeCmsDirty(true);
                            }}
                            products={products}
                            themeClass="orange"
                          />
                        </div>
                      </div>

                      {/* Rank 4-10 */}
                      <div className="space-y-4 rounded-2xl bg-white dark:bg-slate-800 p-5 border border-sky-200 dark:border-sky-500/30 shadow-sm relative">
                        <div className="absolute top-0 left-0 w-full h-1 bg-sky-400 rounded-t-2xl"></div>
                        <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center">
                          <span className="bg-sky-100 dark:bg-sky-500/20 text-sky-600 dark:text-sky-400 rounded-full w-auto px-3 h-6 flex items-center justify-center text-xs mr-2">4-10</span>
                          Peringkat 4-10
                        </h3>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Voucher (Rp)</label>
                          <input
                            type="number"
                            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-sky-400 dark:text-slate-200"
                            value={homeCmsDraft.leaderboardReward?.rank4To10VoucherValue ?? 5000}
                            onChange={(e) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, rank4To10VoucherValue: Number(e.target.value) } }));
                              setIsHomeCmsDirty(true);
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Hadiah App (dari Stok)</label>
                          <CustomProductSelect
                            value={homeCmsDraft.leaderboardReward?.rank4To10ProductId ?? ""}
                            onChange={(val) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, rank4To10ProductId: val || null } }));
                              setIsHomeCmsDirty(true);
                            }}
                            products={products}
                            themeClass="sky"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Reward Sepanjang Masa */}
                  <div className="rounded-[24px] border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/40 dark:bg-indigo-900/20 p-6">
                    <h3 className="text-lg font-bold text-indigo-900 dark:text-indigo-300 mb-2">Reward Sepanjang Masa (All-Time)</h3>
                    <p className="text-sm text-indigo-700/70 dark:text-indigo-300/70 mb-6">
                      Atur hadiah untuk Top 10 pembeli dengan total belanja terbanyak selama ini (tanpa batas bulan).
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
                      {/* Rank 1 All-Time */}
                      <div className="space-y-4 rounded-2xl bg-white dark:bg-slate-800 p-5 border border-amber-200 dark:border-amber-500/30 shadow-sm relative">
                        <div className="absolute top-0 left-0 w-full h-1 bg-amber-400 rounded-t-2xl"></div>
                        <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center">
                          <span className="bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 rounded-full w-6 h-6 flex items-center justify-center text-xs mr-2">1</span>
                          Peringkat 1
                        </h3>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Voucher (Rp)</label>
                          <input
                            type="number"
                            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-amber-400 dark:text-slate-200"
                            value={homeCmsDraft.leaderboardReward?.allTimeRank1VoucherValue ?? 100000}
                            onChange={(e) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, allTimeRank1VoucherValue: Number(e.target.value) } }));
                              setIsHomeCmsDirty(true);
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Hadiah App (dari Stok)</label>
                          <CustomProductSelect
                            value={homeCmsDraft.leaderboardReward?.allTimeRank1ProductId ?? ""}
                            onChange={(val) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, allTimeRank1ProductId: val || null } }));
                              setIsHomeCmsDirty(true);
                            }}
                            products={products}
                            themeClass="amber"
                          />
                        </div>
                      </div>

                      {/* Rank 2 All-Time */}
                      <div className="space-y-4 rounded-2xl bg-white dark:bg-slate-800 p-5 border border-slate-300 dark:border-slate-600/50 shadow-sm relative">
                        <div className="absolute top-0 left-0 w-full h-1 bg-slate-400 rounded-t-2xl"></div>
                        <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center">
                          <span className="bg-slate-200 dark:bg-slate-700/50 text-slate-600 dark:text-slate-300 rounded-full w-6 h-6 flex items-center justify-center text-xs mr-2">2</span>
                          Peringkat 2
                        </h3>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Voucher (Rp)</label>
                          <input
                            type="number"
                            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-slate-400 dark:text-slate-200"
                            value={homeCmsDraft.leaderboardReward?.allTimeRank2VoucherValue ?? 50000}
                            onChange={(e) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, allTimeRank2VoucherValue: Number(e.target.value) } }));
                              setIsHomeCmsDirty(true);
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Hadiah App (dari Stok)</label>
                          <CustomProductSelect
                            value={homeCmsDraft.leaderboardReward?.allTimeRank2ProductId ?? ""}
                            onChange={(val) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, allTimeRank2ProductId: val || null } }));
                              setIsHomeCmsDirty(true);
                            }}
                            products={products}
                            themeClass="slate"
                          />
                        </div>
                      </div>

                      {/* Rank 3 All-Time */}
                      <div className="space-y-4 rounded-2xl bg-white dark:bg-slate-800 p-5 border border-orange-200 dark:border-orange-500/30 shadow-sm relative">
                        <div className="absolute top-0 left-0 w-full h-1 bg-orange-400 rounded-t-2xl"></div>
                        <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center">
                          <span className="bg-orange-100 dark:bg-orange-500/20 text-orange-600 dark:text-orange-400 rounded-full w-6 h-6 flex items-center justify-center text-xs mr-2">3</span>
                          Peringkat 3
                        </h3>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Voucher (Rp)</label>
                          <input
                            type="number"
                            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-orange-400 dark:text-slate-200"
                            value={homeCmsDraft.leaderboardReward?.allTimeRank3VoucherValue ?? 25000}
                            onChange={(e) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, allTimeRank3VoucherValue: Number(e.target.value) } }));
                              setIsHomeCmsDirty(true);
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Hadiah App (dari Stok)</label>
                          <CustomProductSelect
                            value={homeCmsDraft.leaderboardReward?.allTimeRank3ProductId ?? ""}
                            onChange={(val) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, allTimeRank3ProductId: val || null } }));
                              setIsHomeCmsDirty(true);
                            }}
                            products={products}
                            themeClass="orange"
                          />
                        </div>
                      </div>

                      {/* Rank 4-10 All-Time */}
                      <div className="space-y-4 rounded-2xl bg-white dark:bg-slate-800 p-5 border border-sky-200 dark:border-sky-500/30 shadow-sm relative">
                        <div className="absolute top-0 left-0 w-full h-1 bg-sky-400 rounded-t-2xl"></div>
                        <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center">
                          <span className="bg-sky-100 dark:bg-sky-500/20 text-sky-600 dark:text-sky-400 rounded-full w-auto px-3 h-6 flex items-center justify-center text-xs mr-2">4-10</span>
                          Peringkat 4-10
                        </h3>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Voucher (Rp)</label>
                          <input
                            type="number"
                            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-sky-400 dark:text-slate-200"
                            value={homeCmsDraft.leaderboardReward?.allTimeRank4To10VoucherValue ?? 10000}
                            onChange={(e) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, allTimeRank4To10VoucherValue: Number(e.target.value) } }));
                              setIsHomeCmsDirty(true);
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Hadiah App (dari Stok)</label>
                          <CustomProductSelect
                            value={homeCmsDraft.leaderboardReward?.allTimeRank4To10ProductId ?? ""}
                            onChange={(val) => {
                              setHomeCmsDraft((curr) => ({ ...curr, leaderboardReward: { ...curr.leaderboardReward!, allTimeRank4To10ProductId: val || null } }));
                              setIsHomeCmsDirty(true);
                            }}
                            products={products}
                            themeClass="sky"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                ) : null}

                {isStockTabActive || isTransactionTabActive ? (
                <div className="grid gap-6">
                  {isStockTabActive ? (
                  <div className="min-w-0 space-y-6">
                    <AdminSupplierPanel
                      mode={mode}
                      canManage={hasOwnerLikeAdminAccess}
                      onProductImported={() => void loadAdmin()}
                    />
                    <div className="glass-panel min-w-0 overflow-x-hidden rounded-[30px] p-6 shadow-sm sm:p-8">
                      <div className="mb-6 flex items-center gap-3">
                        <i className="fi fi-ss-database text-red-600"></i>
                        <h2 className="text-xl font-semibold text-slate-950">Product Pricing</h2>
                      </div>
                      <div className="max-h-[58rem] space-y-4 overflow-x-hidden overflow-y-auto pr-1">
                        {displayedPricingProducts.map((product) => (
                          <ProductPricingEditorItem
                            key={product.id}
                            product={product}
                            draft={pricingDrafts[product.id] ?? {
                              price: String(product.price),
                              costPrice: product.costPrice != null || product.modal != null ? String(product.costPrice ?? product.modal ?? "") : "",
                              compareAtPrice: String(product.compareAtPrice),
                              resellerPrice: product.resellerPrice != null ? String(product.resellerPrice) : "",
                            }}
                            pricingSubmittingProductId={pricingSubmittingProductId}
                            onSave={handleUpdatePricing}
                          />
                        ))}
                        {products.length > displayedPricingProducts.length ? (
                          <button
                            type="button"
                            onClick={() => setPricingRenderCount((current) => current + INITIAL_PRICING_RENDER_COUNT)}
                            className="w-full rounded-[20px] border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
                          >
                            Tampilkan lebih banyak produk
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="glass-panel min-w-0 overflow-x-hidden rounded-[30px] p-6 shadow-sm sm:p-8">
                      <div className="mb-6 flex items-center gap-3">
                        <i className="fi fi-ss-cloud-database text-red-600"></i>
                        <h2 className="text-xl font-semibold text-slate-950">Inventory Accounts</h2>
                      </div>

                      <div className="grid gap-4">
                    <div className="rounded-[24px] border border-red-100 bg-red-50/70 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-slate-950">Import stok `.json` atau `.txt`</p>
                          <p className="mt-1 text-xs leading-6 text-slate-600">
                            Format yang didukung: <span className="font-medium">nama / produk</span>, <span className="font-medium">harga</span>, <span className="font-medium">akun</span>, serta format flat per akun seperti <span className="font-medium">username</span>, <span className="font-medium">email</span>, <span className="font-medium">password</span>, <span className="font-medium">deskripsi</span>, dan <span className="font-medium">tanggalTerjual</span>.
                            Import ini akan mengganti stok <span className="font-medium">available</span> untuk produk yang cocok, sambil mempertahankan akun yang sudah reserved atau delivered. Untuk file `.txt`, tentukan dulu produk tujuan atau buat produk baru.
                          </p>
                        </div>
                        <label className="inline-flex cursor-pointer rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700">
                          <input
                            type="file"
                            accept=".json,.txt,application/json,text/plain"
                            className="sr-only"
                            disabled={stockImporting}
                            onChange={(event) => {
                              const selectedFile = event.target.files?.[0] ?? null;
                              void handleImportStockJson(selectedFile);
                              event.currentTarget.value = "";
                            }}
                          />
                          {stockImporting ? "Mengimpor stock..." : "Upload file stok"}
                        </label>
                      </div>
                      <div className="mt-4 grid gap-4 lg:grid-cols-2">
                        <label className="block">
                          <span className="mb-2 block text-sm font-medium text-slate-800">Target import TXT</span>
                          <select
                            value={stockImportMode}
                            onChange={(event) => setStockImportMode(event.target.value as "existing" | "new")}
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                          >
                            <option value="existing">Gunakan produk yang sudah ada</option>
                            <option value="new">Buat produk baru saat import</option>
                          </select>
                        </label>
                        {stockImportMode === "existing" ? (
                          <label className="block">
                            <span className="mb-2 block text-sm font-medium text-slate-800">Pilih produk tujuan</span>
                            <select
                              value={stockImportTargetProductId}
                              onChange={(event) => setStockImportTargetProductId(event.target.value)}
                              className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                            >
                              {products.map((product) => (
                                <option key={product.id} value={product.id}>
                                  {product.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : (
                          <div className="grid gap-4 sm:grid-cols-2">
                            <label className="block">
                              <span className="mb-2 block text-sm font-medium text-slate-800">Nama produk baru</span>
                              <input
                                type="text"
                                value={stockImportNewProductName}
                                onChange={(event) => setStockImportNewProductName(event.target.value)}
                                className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                              />
                            </label>
                            <label className="block">
                              <span className="mb-2 block text-sm font-medium text-slate-800">Harga produk baru</span>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={stockImportNewProductPrice}
                                onChange={(event) => setStockImportNewProductPrice(event.target.value)}
                                className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                              />
                            </label>
                          </div>
                        )}
                        <label className="flex items-start gap-3 rounded-2xl border border-dashed border-red-200 bg-white/70 px-4 py-3 text-sm text-slate-700 lg:col-span-2">
                          <input
                            type="checkbox"
                            checked={stockImportAllowDuplicateSharingAccounts}
                            onChange={(event) => setStockImportAllowDuplicateSharingAccounts(event.target.checked)}
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                          />
                          <span>
                            <span className="block font-semibold text-slate-900">Mode sharing TXT</span>
                            <span className="block text-xs leading-5 text-slate-500">
                              Aktifkan jika file TXT memang berisi akun sharing dan baris duplikat harus tetap disimpan sebagai data terpisah.
                            </span>
                          </span>
                        </label>
                      </div>
                      {stockImportSummary ? (
                        <div className="mt-4 grid gap-3 text-sm md:grid-cols-3">
                          <div className="rounded-2xl bg-white px-4 py-3">
                            <span className="text-slate-500">Produk terhubung</span>
                            <p className="mt-1 text-lg font-semibold text-slate-950">
                              {stockImportSummary.importedProductCount}
                            </p>
                          </div>
                          <div className="rounded-2xl bg-white px-4 py-3">
                            <span className="text-slate-500">Akun diimport</span>
                            <p className="mt-1 text-lg font-semibold text-slate-950">
                              {stockImportSummary.importedAccountCount}
                            </p>
                          </div>
                          <div className="rounded-2xl bg-white px-4 py-3">
                            <span className="text-slate-500">Total inventory</span>
                            <p className="mt-1 text-lg font-semibold text-slate-950">
                              {stockImportSummary.totalInventoryCount}
                            </p>
                          </div>
                          <div className="rounded-2xl bg-white px-4 py-3">
                            <span className="text-slate-500">Produk baru dibuat</span>
                            <p className="mt-1 text-lg font-semibold text-slate-950">
                              {stockImportSummary.createdProductCount}
                            </p>
                          </div>
                          {stockImportSummary.skippedProducts.length > 0 ? (
                            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-800 md:col-span-3">
                              <p className="text-xs font-semibold uppercase tracking-[0.18em]">Produk belum cocok</p>
                              <p className="mt-2 text-sm">{stockImportSummary.skippedProducts.join(", ")}</p>
                            </div>
                          ) : null}
                          {stockImportSummary.invalidAccounts.length > 0 ? (
                            <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-slate-700 md:col-span-3">
                              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Baris akun dilewati</p>
                              <p className="mt-2 text-sm">{stockImportSummary.invalidAccounts.slice(0, 8).join(" | ")}</p>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                    <label className="block">
                      <span className="mb-2 block text-sm font-medium text-slate-800">Product</span>
                      <select
                        value={selectedProductId}
                        onChange={(event) => setSelectedProductId(event.target.value)}
                        className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                      >
                        {products.map((product) => (
                          <option key={product.id} value={product.id}>
                            {product.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="mb-2 block text-sm font-medium text-slate-800">Access email</span>
                      <input
                        type="email"
                        value={accountEmail}
                        onChange={(event) => setAccountEmail(event.target.value)}
                        className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-2 block text-sm font-medium text-slate-800">Access password</span>
                      <input
                        type="text"
                        value={accountPassword}
                        onChange={(event) => setAccountPassword(event.target.value)}
                        className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleCreateInventory()}
                      disabled={isSubmitting}
                      className="rounded-full bg-slate-950 px-5 py-3 text-sm font-medium text-white transition-all duration-300 hover:-translate-y-0.5 hover:bg-red-700 disabled:opacity-60"
                    >
                      Add Inventory Account
                    </button>
                  </div>
                    </div>
                  </div>
                  ) : null}

                  {isTransactionTabActive ? (
                  <div className="min-w-0 space-y-6">
                    <div className="glass-panel rounded-[30px] p-6 shadow-sm sm:p-8">
                      <div className="mb-6 flex items-center gap-3">
                        <i className="fi fi-ss-chart-tree-map text-red-600"></i>
                        <h2 className="text-xl font-semibold text-slate-950">Status Center</h2>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                        <div className="rounded-[22px] border border-amber-200 bg-amber-50 px-4 py-4">
                          <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-700">Pending Review</p>
                          <p className="mt-2 text-2xl font-black text-slate-950">{activeAdminStatusCounts.pendingReviewCount}</p>
                          <p className="mt-1 text-xs text-slate-600">Transaksi perlu approval manual</p>
                        </div>
                        <div className="rounded-[22px] border border-sky-200 bg-sky-50 px-4 py-4">
                          <p className="text-xs font-bold uppercase tracking-[0.18em] text-sky-700">Menunggu Bayar</p>
                          <p className="mt-2 text-2xl font-black text-slate-950">{activeAdminStatusCounts.awaitingPaymentCount}</p>
                          <p className="mt-1 text-xs text-slate-600">Order masih menunggu konfirmasi gateway</p>
                        </div>
                        <div className="rounded-[22px] border border-red-200 bg-red-50 px-4 py-4">
                          <p className="text-xs font-bold uppercase tracking-[0.18em] text-red-700">Gateway Aktif</p>
                          <p className="mt-2 text-2xl font-black text-slate-950">{activeAdminStatusCounts.activePaymentSourceCount}</p>
                          <p className="mt-1 text-xs text-slate-600">Payment gateway siap dipakai checkout</p>
                        </div>
                        <div className="rounded-[22px] border border-slate-200 bg-slate-50 px-4 py-4">
                          <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-600">Total Stok Available</p>
                          <p className="mt-2 text-2xl font-black text-slate-950">{activeAdminStatusCounts.totalAvailableStock}</p>
                          <p className="mt-1 text-xs text-slate-600">Akumulasi stok siap jual</p>
                        </div>
                      </div>
                    </div>

                    <div className="glass-panel rounded-[30px] p-6 shadow-sm sm:p-8">
                      <div className="mb-5 flex items-center gap-3">
                        <i className="fi fi-ss-shield-check text-red-600"></i>
                        <h2 className="text-xl font-semibold text-slate-950">Pending</h2>
                      </div>
                      <div className="max-h-[22rem] space-y-3 overflow-y-auto pr-1">
                        {reviewQueueSummaries.length === 0 ? (
                          <div className="rounded-[22px] border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                            Tidak ada transaksi pending review.
                          </div>
                        ) : (
                          reviewQueueSummaries.slice(0, 6).map((item) => (
                            <div key={item.orderId} className="rounded-[22px] border border-slate-200 bg-white px-4 py-4">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold text-slate-950">{item.orderId}</p>
                                  <p className="mt-1 truncate text-xs text-slate-500">{item.customerEmail}</p>
                                </div>
                                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-amber-700">
                                  {getReviewStatusLabel(item.reviewStatus)}
                                </span>
                              </div>
                              <p className="mt-2 text-xs text-slate-500">
                                {formatCurrency(item.expectedAmount)} expected
                              </p>
                              {item.hasImage ? (
                                <button
                                  type="button"
                                  onClick={() => void openReviewProofPreview(item.orderId)}
                                  className="mt-3 inline-flex text-xs font-semibold text-sky-700 transition hover:text-sky-800"
                                >
                                  Lihat bukti pembayaran
                                </button>
                              ) : null}
                              <div className="mt-3 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  disabled={isSubmitting}
                                  onClick={() => void handleReviewDecision(item.orderId, "approve")}
                                  className="rounded-full bg-red-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                                >
                                  {isSubmitting ? "Memproses..." : "Terima pembayaran"}
                                </button>
                                <button
                                  type="button"
                                  disabled={isSubmitting}
                                  onClick={() => void handleReviewDecision(item.orderId, "reject")}
                                  className="rounded-full border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 transition hover:border-red-300 hover:bg-red-100 disabled:opacity-60"
                                >
                                  {isSubmitting ? "Memproses..." : "Tolak pembayaran"}
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="glass-panel rounded-[30px] p-6 shadow-sm sm:p-8">
                      <div className="mb-5 flex items-center gap-3">
                        <i className="fi fi-ss-shop text-red-600"></i>
                        <h2 className="text-xl font-semibold text-slate-950">Jumlah Stock</h2>
                      </div>
                      <div className="max-h-[24rem] space-y-3 overflow-y-auto pr-1">
                        {activeAdminStockPreview.length === 0 ? (
                          <div className="rounded-[22px] border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                            Belum ada data stok tersimpan.
                          </div>
                        ) : (
                          activeAdminStockPreview.map((entry) => (
                            <div key={entry.productId} className="rounded-[22px] border border-slate-200 bg-white px-4 py-4">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold text-slate-950">{entry.productName}</p>
                                  <p className="mt-1 text-xs text-slate-500">Available {entry.available} • Reserved {entry.reserved}</p>
                                </div>
                                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-700">
                                  Total {entry.total}
                                </span>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                  ) : null}
                </div>
                ) : null}

                {isTransactionTabActive ? (
                <div className="glass-panel min-w-0 overflow-x-hidden rounded-[30px] p-6 shadow-sm sm:p-8">
                  <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div>
                      <div className="flex items-center gap-3">
                        <i className="fi fi-ss-receipt text-red-600"></i>
                        <h2 className="text-xl font-semibold text-slate-950">Riwayat Transaksi</h2>
                        <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-bold text-red-700">
                          {isSearchingTransactions ? "Memuat..." : `${transactionListMetrics.totalCount} transaksi`}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-slate-500">
                        Cari transaksi berdasarkan ID order, nama/email/WhatsApp customer, atau kata kunci produk.
                      </p>
                    </div>
                    <div className="relative w-full lg:max-w-sm">
                      <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="search"
                        value={transactionSearchQuery}
                        onChange={(event) => {
                          setTransactionSearchQuery(event.target.value);
                          setTransactionRenderCount(INITIAL_TRANSACTION_RENDER_COUNT);
                        }}
                        placeholder="Cari ID order, customer, atau produk..."
                        className="h-11 w-full rounded-2xl border border-slate-200 bg-white pl-10 pr-10 text-sm font-medium text-slate-900 outline-none transition focus:border-red-500 focus:ring-4 focus:ring-red-50"
                      />
                      {isSearchingTransactions ? (
                        <Loader2 className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-red-600" />
                      ) : transactionSearchQuery ? (
                        <button
                          type="button"
                          onClick={() => {
                            setTransactionSearchQuery("");
                            setTransactionRenderCount(INITIAL_TRANSACTION_RENDER_COUNT);
                          }}
                          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                          aria-label="Hapus pencarian transaksi"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { key: "all", label: "Semua" },
                        { key: "success", label: "Sukses" },
                        { key: "pending_payment", label: "Menunggu Bayar" },
                        { key: "needs_review", label: "Perlu Review" },
                        { key: "refund", label: "Refund" },
                        { key: "failed", label: "Gagal / Kedaluwarsa" },
                      ] as const
                    ).map((filterOption) => {
                      const active = transactionStatusFilter === filterOption.key;
                      return (
                        <button
                          key={filterOption.key}
                          type="button"
                          onClick={() => {
                            setTransactionStatusFilter(filterOption.key);
                            setTransactionRenderCount(INITIAL_TRANSACTION_RENDER_COUNT);
                          }}
                          className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                            active
                              ? "bg-slate-950 text-white shadow-sm"
                              : "border border-slate-200 bg-white text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                          }`}
                        >
                          {filterOption.label}
                        </button>
                      );
                    })}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setHideUnpaidTransactions((current) => !current);
                          setTransactionRenderCount(INITIAL_TRANSACTION_RENDER_COUNT);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                          hideUnpaidTransactions
                            ? "bg-amber-100 text-amber-800 border border-amber-200"
                            : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                        {hideUnpaidTransactions ? "Menunggu Bayar Disembunyikan" : "Sembunyikan Menunggu Bayar"}
                      </button>
                      <button
                        type="button"
                        disabled={isCleaningUnpaidTransactions}
                        onClick={() => void handleCleanupUnpaidTransactions()}
                        className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-bold text-red-700 transition hover:bg-red-100 disabled:opacity-60"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {isCleaningUnpaidTransactions ? "Membersihkan..." : "Bersihkan Spam / Unpaid"}
                      </button>
                    </div>
                  </div>

                  <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-1 text-xs font-bold text-slate-600">
                        <Calendar className="h-3.5 w-3.5 text-red-600" />
                        Filter Tanggal:
                      </span>
                      {(
                        [
                          { key: "all", label: "Semua Tanggal" },
                          { key: "today", label: "Hari Ini" },
                          { key: "yesterday", label: "Kemarin" },
                          { key: "7d", label: "7 Hari" },
                          { key: "30d", label: "30 Hari" },
                        ] as const
                      ).map((preset) => (
                        <button
                          key={preset.key}
                          type="button"
                          onClick={() => applyTransactionDatePreset(preset.key)}
                          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                            preset.key === "all" && !transactionDateFrom && !transactionDateTo
                              ? "bg-red-600 text-white"
                              : "border border-slate-200 bg-white text-slate-600 hover:border-red-200 hover:text-red-700"
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <CustomDatePicker
                        label="Dari"
                        value={transactionDateFrom}
                        placeholder="Pilih tgl awal"
                        onChange={(nextValue) => {
                          setTransactionDateFrom(nextValue);
                          setTransactionRenderCount(INITIAL_TRANSACTION_RENDER_COUNT);
                        }}
                      />
                      <CustomDatePicker
                        label="Sampai"
                        value={transactionDateTo}
                        placeholder="Pilih tgl akhir"
                        onChange={(nextValue) => {
                          setTransactionDateTo(nextValue);
                          setTransactionRenderCount(INITIAL_TRANSACTION_RENDER_COUNT);
                        }}
                      />
                      {transactionDateFrom || transactionDateTo ? (
                        <button
                          type="button"
                          onClick={() => applyTransactionDatePreset("all")}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 transition hover:bg-slate-100"
                        >
                          Reset
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3">
                      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">Ditampilkan</p>
                      <p className="mt-1 text-lg font-extrabold text-slate-950">{transactionListMetrics.totalCount}</p>
                    </div>
                    <div className="rounded-2xl border border-red-100 bg-red-50/70 px-4 py-3">
                      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-red-700">Sukses</p>
                      <p className="mt-1 text-lg font-extrabold text-red-800">{transactionListMetrics.successCount}</p>
                    </div>
                    <div className="rounded-2xl border border-amber-100 bg-amber-50/70 px-4 py-3">
                      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-amber-700">Pending / Review</p>
                      <p className="mt-1 text-lg font-extrabold text-amber-800">{transactionListMetrics.pendingCount}</p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
                      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">Total Nominal Sukses</p>
                      <p className="mt-1 text-lg font-extrabold text-slate-950">{formatCurrency(transactionListMetrics.successTotal)}</p>
                    </div>
                  </div>

                  <div className="max-h-[58rem] space-y-4 overflow-x-hidden overflow-y-auto pr-1">
                    {filteredTransactions.length === 0 ? (
                      <div className="rounded-[24px] border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center text-sm text-slate-500">
                        {transactionSearchQuery.trim() || transactionStatusFilter !== "all"
                          ? "Tidak ada transaksi yang cocok dengan kata kunci atau filter yang dipilih."
                          : "Belum ada transaksi yang tercatat."}
                      </div>
                    ) : (
                      displayedTransactions.map((order) => {
                        const reviewItem = reviewQueueSummaryByOrderId.get(order.id) ?? null;
                        const detail = transactionDetailsById[order.id]?.value ?? null;
                        const isExpanded = Boolean(expandedTransactionIds[order.id]);
                        const displayItems = detail?.order.items
                          ? detail.order.items.map((item) => ({
                              productName: item.product.name,
                              quantity: item.quantity,
                              lineTotal: item.lineTotal,
                            }))
                          : order.itemPreview;

                        return (
                        <div key={order.id} className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm transition hover:border-red-200 hover:shadow-md">
                          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                            <div className="flex items-start gap-3.5 min-w-0">
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-slate-900 px-2 shadow-sm">
                                <Image src={rofLogo} alt="Nexora Store" className="h-5 w-auto" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="break-all font-mono text-sm font-bold text-slate-950 sm:text-base">{order.id}</p>
                                  {order.salesChannel === "reseller" ? (
                                    <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-red-700">
                                      Reseller
                                    </span>
                                  ) : null}
                                  {order.orderType === "reseller_deposit" ? (
                                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-indigo-700">
                                      Top Up Deposit
                                    </span>
                                  ) : order.orderType === "reseller_upgrade" ? (
                                    <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-amber-700">
                                      Upgrade Reseller
                                    </span>
                                  ) : null}
                                  {order.paymentMethod === "DEPOSIT" ? (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-teal-700">
                                      <Wallet className="h-3 w-3" />
                                      Deposit
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-600">
                                      <QrCode className="h-3 w-3" />
                                      QRIS
                                    </span>
                                  )}
                                </div>
                                <p className="mt-1 text-xs font-medium text-slate-500">
                                  {formatDateTime(order.createdAt)}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 sm:flex-col sm:items-end">
                              <div className="flex flex-wrap items-center gap-2">
                                {detail ? renderTransactionApprovalBadge(detail.order) : null}
                                {(detail?.order.deliveryStatus || order.deliveryStatus) === "unavailable" && order.status === "payment_verified" ? (
                                  <span className="rounded-full bg-amber-500 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-white animate-pulse">
                                    Perlu Tindakan: Stok Kosong
                                  </span>
                                ) : null}
                                <span className={`rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] ${getOrderStatusClassName(order)}`}>
                                  {getOrderStatusLabel(order)}
                                </span>
                              </div>
                              <p className="text-lg font-extrabold tracking-tight text-slate-950">
                                {formatCurrency(order.total)}
                              </p>
                            </div>
                          </div>

                          <div className="mt-4 grid gap-3 rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 sm:grid-cols-[1fr_1.3fr]">
                            <div className="min-w-0">
                              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">Customer</p>
                              <p className="mt-1 truncate text-sm font-semibold text-slate-900">
                                {detail?.order.customerName || order.customerName || "Tanpa Nama"}
                              </p>
                              <p className="truncate text-xs text-slate-500">{detail?.order.customerEmail ?? order.customerEmail}</p>
                              {detail?.order.customerWhatsapp || order.customerWhatsapp ? (
                                <p className="mt-0.5 text-xs text-slate-500">{detail?.order.customerWhatsapp || order.customerWhatsapp}</p>
                              ) : null}
                            </div>
                            <div className="min-w-0">
                              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">
                                Produk ({order.itemCount} item)
                              </p>
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {displayItems.map((item, idx) => (
                                  <span
                                    key={`${order.id}-preview-${idx}`}
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700"
                                  >
                                    <Package className="h-3 w-3 text-red-600" />
                                    <span className="max-w-[200px] truncate">{item.productName}</span>
                                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                                      x{item.quantity}
                                    </span>
                                  </span>
                                ))}
                                {!detail && order.itemCount > order.itemPreview.length ? (
                                  <span className="inline-flex items-center rounded-xl bg-slate-200/70 px-2.5 py-1 text-[11px] font-bold text-slate-600">
                                    +{order.itemCount - order.itemPreview.length} lainnya
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </div>

                          {isExpanded ? (
                          <div className="mt-4 max-h-[24rem] space-y-3 overflow-x-hidden overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                            <div className="flex flex-wrap gap-2 text-xs text-slate-500">
                              {formatDateTimeInIndonesianZones(order.createdAt).map((entry) => (
                                <span key={`${order.id}-${entry}`} className="rounded-full bg-white px-3 py-1 border border-slate-200">
                                  {entry}
                                </span>
                              ))}
                            </div>
                            <div className="rounded-2xl bg-white p-3.5 border border-slate-200/80">
                              <span className="text-xs font-bold uppercase tracking-[0.14em] text-slate-400">Rincian invoice</span>
                              <div className="mt-2.5 divide-y divide-slate-100">
                                {displayItems.map((item, index) => (
                                  <div key={`${order.id}-${index}`} className="flex items-center justify-between gap-4 py-2 text-sm first:pt-0 last:pb-0">
                                    <div>
                                      <p className="font-semibold text-slate-900">{item.productName}</p>
                                      <p className="text-xs text-slate-500">Qty {item.quantity}</p>
                                    </div>
                                    <p className="font-bold text-slate-900">{formatCurrency(item.lineTotal)}</p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                          ) : null}

                          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3.5">
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedTransactionIds((current) => (
                                  current[order.id]
                                    ? Object.fromEntries(Object.entries(current).filter(([key]) => key !== order.id))
                                    : {
                                        ...current,
                                        [order.id]: true,
                                      }
                                ));
                                if (!isExpanded) {
                                  void ensureTransactionDetail(order.id);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
                            >
                              {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                              {isExpanded ? "Tutup detail" : "Detail lengkap"}
                            </button>
                            {canManuallyUpdateFailedTransaction(order) ? (
                              <button
                                type="button"
                                disabled={transactionStatusUpdatingOrderId !== null}
                                onClick={() => void handleManualTransactionStatusUpdate(order.id, "success")}
                                className="rounded-full bg-red-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-red-700 disabled:opacity-60"
                              >
                                {transactionStatusUpdatingOrderId === order.id ? "Memproses..." : "Tandai Sukses"}
                              </button>
                            ) : null}
                            {canRefundTransaction(order) ? (
                              <button
                                type="button"
                                disabled={transactionStatusUpdatingOrderId !== null}
                                onClick={() => void handleManualTransactionStatusUpdate(order.id, "refund")}
                                className="rounded-full border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 transition hover:border-red-300 hover:bg-red-100 disabled:opacity-60"
                              >
                                {transactionStatusUpdatingOrderId === order.id ? "Memproses..." : "Refund"}
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => void handleDownloadTransactionInvoice(order.id)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 transition hover:bg-red-100"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Unduh Invoice PNG
                            </button>
                            {canDeleteUnpaidTransaction(order) ? (
                              <button
                                type="button"
                                disabled={deletingTransactionOrderId === order.id || isCleaningUnpaidTransactions}
                                onClick={() => void handleDeleteSingleTransaction(order.id)}
                                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-60"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                {deletingTransactionOrderId === order.id ? "Menghapus..." : "Hapus"}
                              </button>
                            ) : null}
                            {reviewItem ? (
                              <>
                                {reviewItem.hasImage ? (
                                  <button
                                    type="button"
                                    onClick={() => void openReviewProofPreview(order.id)}
                                    className="rounded-full border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-700 transition hover:border-sky-300 hover:bg-sky-100"
                                  >
                                    Lihat Bukti
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  disabled={isSubmitting}
                                  onClick={() => void handleReviewDecision(order.id, "approve")}
                                  className="rounded-full bg-red-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-red-700 disabled:opacity-60"
                                >
                                  {isSubmitting ? "Memproses..." : "Terima"}
                                </button>
                                <button
                                  type="button"
                                  disabled={isSubmitting}
                                  onClick={() => void handleReviewDecision(order.id, "reject")}
                                  className="rounded-full border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 transition hover:border-red-300 hover:bg-red-100 disabled:opacity-60"
                                >
                                  {isSubmitting ? "Memproses..." : "Tolak"}
                                </button>
                              </>
                            ) : null}
                          </div>
                        </div>
                        );
                      })
                    )}
                    {filteredTransactions.length > displayedTransactions.length ? (
                      <button
                        type="button"
                        onClick={() => setTransactionRenderCount((current) => current + INITIAL_TRANSACTION_RENDER_COUNT)}
                        className="w-full rounded-[20px] border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
                      >
                        Tampilkan lebih banyak ({filteredTransactions.length - displayedTransactions.length} lagi)
                      </button>
                    ) : null}
                    {hasMoreServerTransactions ? (
                      <button
                        type="button"
                        disabled={isLoadingMoreTransactions}
                        onClick={() => void handleLoadMoreTransactionsFromServer()}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-[20px] border border-red-200 bg-red-50/80 px-4 py-3 text-sm font-bold text-red-700 transition hover:bg-red-100 disabled:opacity-60"
                      >
                        {isLoadingMoreTransactions ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        {isLoadingMoreTransactions ? "Memuat transaksi lama..." : "Muat 50 transaksi lebih lama"}
                      </button>
                    ) : null}
                  </div>
                </div>
                ) : null}

                {isStockTabActive ? (
                <div className="glass-panel min-w-0 overflow-x-hidden rounded-[30px] p-6 shadow-sm sm:p-8">
                  <div className="mb-6 flex items-center gap-3">
                    <i className="fi fi-ss-shop text-red-600"></i>
                    <h2 className="text-xl font-semibold text-slate-950">Stock Summary</h2>
                  </div>
                  <p className="mb-4 text-sm text-slate-500">
                    Angka available, reserved, dan delivered sekarang mengikuti snapshot inventory Firestore yang berasal dari akun stok tersimpan.
                  </p>
                  <div className="max-h-[50rem] space-y-4 overflow-x-hidden overflow-y-auto pr-1">
                    {displayedStockSummary.map((entry) => (
                      <div key={entry.product.id} className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-semibold text-slate-950">{entry.product.name}</p>
                            <p className="mt-1 text-xs text-slate-500">{entry.product.sellerName}</p>
                          </div>
                          <span className="rounded-full bg-slate-950 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-white">
                            Total {entry.total}
                          </span>
                        </div>
                        <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
                          <div className="rounded-2xl bg-red-50 px-4 py-3 text-red-800">
                            <p className="text-xs uppercase tracking-[0.18em]">Available</p>
                            <p className="mt-1 text-lg font-semibold">{entry.available}</p>
                          </div>
                          <div className="rounded-2xl bg-amber-50 px-4 py-3 text-amber-800">
                            <p className="text-xs uppercase tracking-[0.18em]">Reserved</p>
                            <p className="mt-1 text-lg font-semibold">{entry.reserved}</p>
                          </div>
                          <div className="rounded-2xl bg-red-50 px-4 py-3 text-red-800">
                            <p className="text-xs uppercase tracking-[0.18em]">Delivered</p>
                            <p className="mt-1 text-lg font-semibold">{entry.delivered}</p>
                          </div>
                        </div>
                        <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-end">
                          <label className="block min-w-0 flex-1">
                            <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                              Kurangi stok available
                            </span>
                            <input
                              type="number"
                              min={1}
                              inputMode="numeric"
                              value={stockReductionDrafts[entry.product.id] ?? ""}
                              disabled={stockAdjustingProductId === entry.product.id || entry.available <= 0}
                              onChange={(event) =>
                                setStockReductionDrafts((current) => ({
                                  ...current,
                                  [entry.product.id]: event.target.value,
                                }))
                              }
                              placeholder="Jumlah yang dikurangi"
                              className="h-11 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                            />
                          </label>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={stockAdjustingProductId !== null || entry.available <= 0}
                              onClick={() => void handleAdjustAvailableStock(entry.product.id, "reduce")}
                              className="rounded-full border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-700 disabled:opacity-60"
                            >
                              {stockAdjustingProductId === entry.product.id ? "Memproses..." : "Kurangi stok"}
                            </button>
                            <button
                              type="button"
                              disabled={stockAdjustingProductId !== null || entry.available <= 0}
                              onClick={() => void handleAdjustAvailableStock(entry.product.id, "clear")}
                              className="rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                            >
                              {stockAdjustingProductId === entry.product.id ? "Memproses..." : "Kosongkan semua"}
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                    {stockSummary.length > displayedStockSummary.length ? (
                      <button
                        type="button"
                        onClick={() => setStockRenderCount((current) => current + INITIAL_STOCK_RENDER_COUNT)}
                        className="w-full rounded-[20px] border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
                      >
                        Tampilkan lebih banyak ringkasan stok
                      </button>
                    ) : null}
                  </div>
                </div>
                ) : null}

                {isCatalogTabActive ? (
                <div className="glass-panel min-w-0 overflow-x-hidden rounded-[30px] p-6 shadow-sm sm:p-8">
                  <div className="mb-6 flex items-center gap-3">
                    <i className="fi fi-ss-apps text-red-600"></i>
                    <h2 className="text-xl font-semibold text-slate-950">Catalog Card Editor</h2>
                  </div>
                  <p className="mb-4 text-sm text-slate-500">
                    Ubah kategori, nama, seller, ikon/logo, highlight, deskripsi, dan elemen lain yang tampil di card katalog.
                  </p>
                  <div className="max-h-[58rem] space-y-4 overflow-x-hidden overflow-y-auto pr-1">
                    {displayedCatalogProducts.length === 0 ? (
                      <div className="rounded-[24px] border border-dashed border-slate-200 bg-slate-50 px-5 py-8 text-sm font-semibold text-slate-500">
                        Belum ada produk katalog yang bisa diedit.
                      </div>
                    ) : null}
                    {displayedCatalogProducts.map((product) => {
                      const draft = catalogDrafts[product.id];
                      if (!draft) {
                        return null;
                      }

                      return (
                        <CatalogCardEditorItem
                          key={product.id}
                          product={product}
                          draft={draft}
                          catalogSubmittingProductId={catalogSubmittingProductId}
                          deletingProductId={deletingProductId}
                          logoUploadingProductId={logoUploadingProductId}
                          productLogoInputRefs={productLogoInputRefs}
                          onDraftFieldChange={handleCatalogDraftFieldChange}
                          onFeaturedChange={handleCatalogDraftFeaturedChange}
                          onUploadLogo={handleUploadProductLogo}
                          onSave={handleUpdateCatalogCard}
                          onDelete={handleDeleteProduct}
                        />
                      );
                    })}
                    {products.length > displayedCatalogProducts.length ? (
                      <button
                        type="button"
                        onClick={() => setCatalogRenderCount((current) => current + INITIAL_CATALOG_RENDER_COUNT)}
                        className="w-full rounded-[20px] border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
                      >
                        Tampilkan lebih banyak kartu katalog
                      </button>
                    ) : null}
                  </div>
                  </div>
                ) : null}
              </div>
            </div>
            </>
            ) : null}
            </>
            )}
            </div>
            </div>
          )}
        </div>
      </section>
        </div>
      </div>

      {/* Sticky Unsaved CMS Save Bar */}
      {isCmsTabActive && isHomeCmsDirty ? (
        <div className="admin-native-surface fixed inset-x-0 bottom-4 z-50 px-4 lg:left-[260px]">
          <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/35 bg-[#121216]/95 px-4 py-3 shadow-[0_18px_48px_rgba(0,0,0,0.65)] backdrop-blur-md">
            <div className="flex items-center gap-2.5 text-sm text-zinc-200">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              <span>Ada perubahan CMS yang belum disimpan.</span>
            </div>
            <button
              type="button"
              onClick={() => void handleSaveHomeCms()}
              disabled={cmsSubmitting}
              className="admin-native-surface inline-flex h-9 items-center gap-2 rounded-xl bg-red-600 px-4 text-xs font-bold text-white transition hover:bg-red-500 disabled:opacity-60"
            >
              <FloppyDisk aria-hidden="true" weight="duotone" className="h-4 w-4" />
              <span>{cmsSubmitting ? "Menyimpan..." : "Simpan Perubahan CMS"}</span>
            </button>
          </div>
        </div>
      ) : null}

      {confirmDialog.isOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[200] flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm"
              onClick={() => resolveConfirmation(false)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={confirmDialog.title}
                className="admin-native-surface w-full max-w-md rounded-2xl border border-white/15 bg-[#121216] p-6 text-zinc-100 shadow-[0_30px_80px_rgba(0,0,0,0.65)]"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="inline-flex rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-zinc-300">
                  Konfirmasi Aksi
                </div>
                <h3 className="mt-3 text-lg font-bold text-white">{confirmDialog.title}</h3>
                <p className="mt-2 text-sm leading-6 text-zinc-400">{confirmDialog.description}</p>
                <div className="mt-6 flex flex-wrap justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => resolveConfirmation(false)}
                    className="admin-native-surface rounded-xl border border-white/15 bg-[#18181f] px-4 py-2 text-sm font-semibold text-zinc-200 transition hover:bg-white/10"
                  >
                    {confirmDialog.cancelLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => resolveConfirmation(true)}
                    className={`admin-native-surface rounded-xl px-4 py-2 text-sm font-semibold text-white transition ${confirmButtonClassName}`}
                  >
                    {confirmDialog.confirmLabel}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
      {actionFeedback && typeof document !== "undefined"
        ? createPortal(
            <div className="pointer-events-none fixed right-4 top-4 z-[190] w-[min(24rem,calc(100vw-2rem))]">
              <div
                role={actionFeedback.tone === "error" ? "alert" : "status"}
                aria-live="polite"
                className={`admin-native-surface pointer-events-auto rounded-2xl border p-4 shadow-[0_24px_60px_rgba(0,0,0,0.55)] ${actionFeedbackAccentClassName}`}
              >
                <div className="flex items-start gap-3">
                  <span
                    className={`mt-1 h-3 w-3 shrink-0 rounded-full ${actionFeedbackDotClassName} ${
                      actionFeedback.tone === "loading" ? "animate-pulse" : ""
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">{actionFeedback.title}</p>
                    {actionFeedback.description ? (
                      <p className="mt-1 text-xs font-medium leading-5 opacity-80">{actionFeedback.description}</p>
                    ) : null}
                    {actionFeedback.tone === "loading" ? (
                      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/70">
                        <div className="h-full w-1/2 animate-pulse rounded-full bg-current" />
                      </div>
                    ) : null}
                  </div>
                  {actionFeedback.tone !== "loading" ? (
                    <button
                      type="button"
                      onClick={clearActionFeedback}
                      className="rounded-full px-2 py-1 text-xs font-bold opacity-70 transition hover:bg-white/70 hover:opacity-100"
                    >
                      Tutup
                    </button>
                  ) : null}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
      {selectedReviewQueueItem?.paymentProof.imageDataUrl ? (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/70 px-4 py-6">
          <div className="max-h-[92vh] w-full max-w-6xl overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_30px_80px_rgba(15,23,42,0.32)]">
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-400">Bukti Pembayaran</p>
                <h3 className="truncate text-lg font-semibold text-slate-950">{selectedReviewQueueItem.order.id}</h3>
                <p className="truncate text-sm text-slate-500">{selectedReviewQueueItem.order.customerEmail}</p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewProofZoom((current) => Math.max(0.5, Number((current - 0.25).toFixed(2))))}
                  className="rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Zoom out
                </button>
                <button
                  type="button"
                  onClick={() => setReviewProofZoom(1)}
                  className="rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  {Math.round(reviewProofZoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setReviewProofZoom((current) => Math.min(3, Number((current + 0.25).toFixed(2))))}
                  className="rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Zoom in
                </button>
                <button
                  type="button"
                  onClick={closeReviewProofPreview}
                  className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Tutup
                </button>
              </div>
            </div>
            <div className="grid max-h-[calc(92vh-5.5rem)] gap-0 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_22rem]">
              <div className="bg-slate-950/5 p-4 sm:p-6">
                <div className="max-h-[68vh] overflow-auto rounded-[24px] bg-slate-100 p-3">
                  <div className="flex min-h-full min-w-full items-start justify-center">
                  <img
                    src={selectedReviewQueueItem.paymentProof.imageDataUrl}
                    alt={`Bukti pembayaran ${selectedReviewQueueItem.order.id}`}
                    className="block h-auto max-w-full rounded-[18px] shadow-sm"
                    style={{
                      transform: `scale(${reviewProofZoom})`,
                      transformOrigin: "top center",
                    }}
                  />
                  </div>
                </div>
                <a
                  href={selectedReviewQueueItem.paymentProof.imageDataUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-4 inline-flex rounded-full border border-sky-200 bg-sky-50 px-4 py-2 text-sm font-semibold text-sky-700 transition hover:border-sky-300 hover:bg-sky-100"
                >
                  Buka gambar penuh
                </a>
              </div>
              <div className="border-t border-slate-200 bg-white p-5 lg:border-l lg:border-t-0 sm:p-6">
                <div className="space-y-3">
                  <div className="rounded-[20px] bg-slate-50 px-4 py-3">
                    <span className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Status review</span>
                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      {getReviewStatusLabel(selectedReviewQueueItem.paymentProof.reviewStatus)}
                    </p>
                  </div>
                  <div className="rounded-[20px] bg-slate-50 px-4 py-3">
                    <span className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Nominal yang diharapkan</span>
                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      {formatCurrency(selectedReviewQueueItem.paymentSession.expectedAmount)}
                    </p>
                  </div>
                  <div className="rounded-[20px] bg-slate-50 px-4 py-3">
                    <span className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Diagnostik OCR</span>
                    <div className="mt-2 space-y-2 text-xs text-slate-600">
                      <div className="grid grid-cols-2 gap-2">
                        <span>Bahasa</span>
                        <strong className="text-right text-slate-900">
                          {selectedReviewQueueItem.paymentProof.ocrDiagnostics?.languages ?? "-"}
                        </strong>
                        <span>Varian</span>
                        <strong className="text-right text-slate-900">
                          {selectedReviewQueueItem.paymentProof.ocrDiagnostics?.variantCount ?? "-"}
                        </strong>
                        <span>Best confidence</span>
                        <strong className="text-right text-slate-900">
                          {selectedReviewQueueItem.paymentProof.ocrDiagnostics
                            ? `${Math.round(selectedReviewQueueItem.paymentProof.ocrDiagnostics.bestConfidence)}%`
                            : "-"}
                        </strong>
                      </div>
                      <div className="border-t border-slate-200 pt-2">
                        <div className="flex justify-between gap-3">
                          <span>Nominal terbaca</span>
                          <strong className="text-right text-slate-900">
                            {typeof selectedReviewQueueItem.paymentProof.proofDetectedAmount === "number"
                              ? formatCurrency(selectedReviewQueueItem.paymentProof.proofDetectedAmount)
                              : "-"}
                          </strong>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {selectedReviewQueueItem.paymentProof.ocrDiagnostics?.fieldSources.amount?.source ?? "Tidak ada sumber nominal"}
                        </p>
                      </div>
                      <div className="border-t border-slate-200 pt-2">
                        <div className="flex justify-between gap-3">
                          <span>Merchant</span>
                          <strong className="text-right text-slate-900">
                            {selectedReviewQueueItem.paymentProof.proofDetectedMerchantName ?? "-"}
                          </strong>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-400">
                          Expected: {selectedReviewQueueItem.paymentSession.expectedMerchantName || "-"}
                        </p>
                      </div>
                      <div className="border-t border-slate-200 pt-2">
                        <div className="flex justify-between gap-3">
                          <span>Merchant PAN</span>
                          <strong className="text-right text-slate-900">
                            {selectedReviewQueueItem.paymentProof.extractedMerchantPan ?? "-"}
                          </strong>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-400">
                          Expected: {selectedReviewQueueItem.paymentSession.expectedMerchantPan || "-"}
                        </p>
                      </div>
                      <div className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-2">
                        <span>Kota</span>
                        <strong className="text-right text-slate-900">
                          {selectedReviewQueueItem.paymentProof.proofDetectedMerchantCity ?? "-"}
                        </strong>
                        <span>Waktu</span>
                        <strong className="text-right text-slate-900">
                          {selectedReviewQueueItem.paymentProof.proofDetectedTimestamp
                            ? formatDateTime(selectedReviewQueueItem.paymentProof.proofDetectedTimestamp)
                            : "-"}
                        </strong>
                        <span>Referensi</span>
                        <strong className="break-all text-right text-slate-900">
                          {selectedReviewQueueItem.paymentProof.proofDetectedReference ?? "-"}
                        </strong>
                      </div>
                      {selectedReviewQueueItem.paymentProof.riskFlags.length > 0 ? (
                        <div className="flex flex-wrap gap-1 border-t border-slate-200 pt-2">
                          {selectedReviewQueueItem.paymentProof.riskFlags.map((flag) => (
                            <span key={flag} className="rounded-full bg-amber-100 px-2 py-1 font-semibold text-amber-700">
                              {flag}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {selectedReviewQueueItem.paymentProof.extractedText ? (
                        <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded-2xl bg-white p-3 text-[11px] leading-5 text-slate-500">
                          {selectedReviewQueueItem.paymentProof.extractedText.slice(0, 1400)}
                        </pre>
                      ) : null}
                    </div>
                  </div>
                  <div className="rounded-[20px] bg-slate-50 px-4 py-3">
                    <span className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Waktu order</span>
                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      {formatDateTime(selectedReviewQueueItem.order.createdAt)}
                    </p>
                  </div>
                  {selectedReviewQueueItem.order.verificationMessage ? (
                    <div className="rounded-[20px] bg-amber-50 px-4 py-3">
                      <span className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-700">Catatan sistem</span>
                      <p className="mt-1 text-sm text-amber-900">
                        {selectedReviewQueueItem.order.verificationMessage}
                      </p>
                    </div>
                  ) : null}
                </div>
                <div className="mt-5 flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleReviewDecision(selectedReviewQueueItem.order.id, "approve")}
                    className="rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                  >
                    {isSubmitting ? "Memproses..." : "Terima pembayaran"}
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleReviewDecision(selectedReviewQueueItem.order.id, "reject")}
                    className="rounded-full border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition hover:border-red-300 hover:bg-red-100 disabled:opacity-60"
                  >
                    {isSubmitting ? "Memproses..." : "Tolak pembayaran"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
