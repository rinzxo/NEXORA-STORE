import {
  DEFAULT_SUPPLIER_BASE_URLS,
  fetchExternalSupplierProducts,
  testExternalSupplierConnection,
  toPublicExternalSupplier,
} from "../services/external-supplier-service";
import { createHash } from "node:crypto";
import { Router } from "express";
import { calculateCart } from "../data";
import { asyncHandler } from "../lib/async-handler";
import { adjustUserDepositBalance, normalizeDepositBalance, withUserDepositLock } from "../lib/deposit";
import {
  normalizeBoundedText,
} from "../lib/request-guards";
import {
  createId,
  nowIso,
  sanitizeImageUrl,
  sanitizePlainText,
  sanitizeSafeHref,
} from "../lib/utils";
import {
  getAdminAccessRole,
  isOwnerLikeAdminAccessRole,
  requireAdminPanelAccess,
  requireOwnerAdminAccess,
  requireStockImportAccess,
} from "../middleware/admin-auth";
import type {
  AuthenticatedUser,
  AdminCmsBootstrap,
  AdminFinanceBootstrap,
  AdminStatusCounts,
  AdminStockBootstrap,
  AdminTransactionDetail,
  AdminTransactionSummary,
  AdminTransactionsBootstrap,
  ExternalSupplierConfig,
  ExternalSupplierProvider,
  HomeCmsConfig,
  InventoryAccount,
  Order,
  PaymentProof,
  PaymentSession,
  Product,
  ReviewQueueSummaryItem,
  StockPreviewItem,
  Voucher,
} from "../types";
import {
  finalizeSuccessfulOrder,
  findProduct,
  persistOrder,
  restoreArchivedPaymentSession,
  serializeError,
  type Runtime,
} from "../lib/helpers";
import { normalizeOrder } from "../lib/order-state";
import { previewOrderRecovery, runOrderRecovery } from "../services/order-recovery";
import {
  EMPTY_ADMIN_REVENUE_SUMMARY,
  buildAdminFinanceAnalyticsFromOrders,
  buildFinancePeriodOptions,
  buildRevenueSummaryFromOrdersForPeriod,
} from "../services/admin-finance";

export function createAdminRouter(runtime: Runtime) {
  const router = Router();
  const LATE_PROOF_AFTER_EXPIRY_FLAG = "late_proof_after_expiry";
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

  function sanitizeHomeCmsConfig(config: HomeCmsConfig): HomeCmsConfig {
    const normalizedHeroImageUrls = Array.isArray(config.hero.imageUrls)
      ? config.hero.imageUrls
          .map((entry) => sanitizeImageUrl(entry))
          .filter((entry): entry is string => Boolean(entry))
      : [];

    const primaryHeroImageUrl = sanitizeImageUrl(config.hero.imageUrl);
    const heroImageUrls = primaryHeroImageUrl
      ? [primaryHeroImageUrl, ...normalizedHeroImageUrls.filter((entry) => entry !== primaryHeroImageUrl)]
      : normalizedHeroImageUrls;

    const promoBannerImageUrl = sanitizeImageUrl(config.promoBanner.imageUrl);
    const offerBannerImageUrl = sanitizeImageUrl(config.offerBanner?.imageUrl);

    return {
      ...config,
      hero: {
        ...config.hero,
        eyebrow: sanitizePlainText(config.hero.eyebrow, { maxLength: 120 }),
        title: sanitizePlainText(config.hero.title, { maxLength: 180 }),
        copy: sanitizePlainText(config.hero.copy, { maxLength: 600, preserveNewlines: true }),
        primaryCtaLabel: sanitizePlainText(config.hero.primaryCtaLabel, { maxLength: 80 }),
        primaryCtaHref: sanitizeSafeHref(config.hero.primaryCtaHref, "/catalog"),
        secondaryCtaLabel: sanitizePlainText(config.hero.secondaryCtaLabel, { maxLength: 80 }),
        secondaryCtaHref: sanitizeSafeHref(config.hero.secondaryCtaHref, "/checkout"),
        imageUrl: heroImageUrls[0] ?? null,
        imageUrls: heroImageUrls,
      },
      promoBanner: {
        ...config.promoBanner,
        title: sanitizePlainText(config.promoBanner.title, { maxLength: 140 }),
        imageUrl: promoBannerImageUrl,
        targetHref: sanitizeSafeHref(config.promoBanner.targetHref, "/catalog"),
      },
      offerBanner: {
        enabled: Boolean(config.offerBanner?.enabled),
        imageUrl: offerBannerImageUrl,
        targetHref: sanitizeSafeHref(config.offerBanner?.targetHref, "#catalog-section", { allowExternal: true }),
      },
      support: {
        ...config.support,
        whatsappLabel: sanitizePlainText(config.support.whatsappLabel, { maxLength: 80 }),
        whatsappHref: sanitizeSafeHref(config.support.whatsappHref, "https://wa.me/6281234567890"),
        helpLabel: sanitizePlainText(config.support.helpLabel, { maxLength: 80 }),
        helpHref: sanitizeSafeHref(config.support.helpHref, "https://wa.me/6281234567890"),
        helpText: sanitizePlainText(config.support.helpText, { maxLength: 300, preserveNewlines: true }),
      },
      footer: {
        ...config.footer,
        copyrightText: sanitizePlainText(config.footer.copyrightText, { maxLength: 180 }),
        poweredByLabel: sanitizePlainText(config.footer.poweredByLabel, { maxLength: 80 }),
        poweredByHref: sanitizeSafeHref(config.footer.poweredByHref, "https://rinzgroup.web.id"),
        instagramUrl: sanitizeSafeHref(config.footer.instagramUrl, "", { allowExternal: true }),
        linkedinUrl: sanitizeSafeHref(config.footer.linkedinUrl, "", { allowExternal: true }),
        tiktokUrl: sanitizeSafeHref(config.footer.tiktokUrl, "", { allowExternal: true }),
        visitorLabel: sanitizePlainText(config.footer.visitorLabel, { maxLength: 80 }),
      },
      resellerUpgrade: {
        ...config.resellerUpgrade,
        title: sanitizePlainText(config.resellerUpgrade.title, { maxLength: 120 }),
        copy: sanitizePlainText(config.resellerUpgrade.copy, { maxLength: 300, preserveNewlines: true }),
      },
    };
  }
  type AdminTransactionTargetStatus = "success" | "refund";
  type ImportedStockItem = {
    nama?: string;
    nama_produk?: string;
    namaProduct?: string;
    name?: string;
    productName?: string;
    product_name?: string;
    produk?: string;
    produkNama?: string;
    product?: string;
    id?: string;
    desk?: string | null;
    descriptionText?: string | null;
    harga?: string | number | null;
    productId?: string | null;
    forceCreateProduct?: boolean | null;
    allowDuplicateSharingAccounts?: boolean | null;
    durasi?: string | null;
    duration?: string | null;
    billingPeriod?: string | null;
    terjual?: string | number | null;
    sold?: string | number | null;
    soldCount?: string | number | null;
    akun?: unknown[];
    username?: string | null;
    password?: string | null;
    pw?: string | null;
    pass?: string | null;
    email?: string | null;
    inviteLink?: string | unknown[] | null;
    InviteLink?: string | unknown[] | null;
    invite?: string | unknown[] | null;
    Invite?: string | unknown[] | null;
    linkInvite?: string | unknown[] | null;
    link_invite?: string | unknown[] | null;
    url?: string | unknown[] | null;
    link?: string | unknown[] | null;
    deskripsi?: string | null;
    description?: string | null;
    tanggalTerjual?: string | null;
    soldAt?: string | null;
  };

  type ParsedImportedAccount = {
    email: string;
    password: string;
    inviteLink: string | null;
    username: string | null;
    description: string | null;
    billingPeriod: string | null;
    soldAt: string | null;
    dedupeKey: string;
  };

  function normalizeStockProductName(value: string) {
    return value.trim().toLowerCase().replace(/\s+/g, " ");
  }

  function slugifyStockProductName(value: string) {
    return normalizeStockProductName(value)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function tokenizeStockProductName(value: string) {
    return normalizeStockProductName(value)
      .split(/[^a-z0-9]+/g)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  function resolveImportedProduct(products: Product[], rawName: string) {
    const normalizedImportName = normalizeStockProductName(rawName);
    const importSlug = slugifyStockProductName(rawName);
    const importTokens = tokenizeStockProductName(rawName);

    let bestMatch: { product: Product; score: number } | null = null;
    for (const product of products) {
      const candidateTexts = [
        product.name,
        product.id,
        product.category,
        product.sellerName,
      ];
      const normalizedCandidates = candidateTexts.map((text) => normalizeStockProductName(text));
      const slugCandidates = candidateTexts.map((text) => slugifyStockProductName(text));
      const exactMatch =
        normalizedCandidates.includes(normalizedImportName) ||
        slugCandidates.includes(importSlug);
      if (exactMatch) {
        return product;
      }

      const containsMatch = normalizedCandidates.some(
        (candidate) =>
          candidate.includes(normalizedImportName) || normalizedImportName.includes(candidate),
      ) || slugCandidates.some(
        (candidate) =>
          candidate.includes(importSlug) || importSlug.includes(candidate),
      );

      let score = containsMatch ? 80 : 0;
      if (score === 0 && importTokens.length > 0) {
        const candidateTokenSet = new Set(
          candidateTexts.flatMap((text) => tokenizeStockProductName(text)),
        );
        const matchedTokenCount = importTokens.filter((token) => candidateTokenSet.has(token)).length;
        const ratio = matchedTokenCount / importTokens.length;
        if (ratio >= 0.6) {
          score = Math.round(ratio * 100);
        }
      }

      if (!bestMatch || score > bestMatch.score) {
        bestMatch = score > 0 ? { product, score } : bestMatch;
      }
    }

    return bestMatch?.score && bestMatch.score >= 60 ? bestMatch.product : null;
  }

  function buildImportedInventoryId(productId: string, identity: string, secret: string) {
    const digest = createHash("sha256")
      .update(`${productId}::${identity.trim().toLowerCase()}::${secret.trim()}`)
      .digest("hex")
      .slice(0, 20);
    return `inventory-import-${digest}`;
  }

  function isSharingAccountCategory(category: string | null | undefined) {
    const normalizedCategory = String(category ?? "")
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, "-");

    return (
      normalizedCategory === "sharing-account" ||
      normalizedCategory === "sharing" ||
      normalizedCategory.includes("sharing")
    );
  }

  function stripImportedListPrefix(value: string) {
    return value
      .replace(/^\s*[-*]\s+/, "")
      .replace(/^\s*\[?\d+\]?[.)-]\s+/, "")
      .trim();
  }

  function parseImportedAccountLine(line: string) {
    const rawLine = String(line ?? "")
      .replace(/\r/g, "\n")
      .trim();
    if (!rawLine) {
      return null;
    }

    const labeledLines = rawLine
      .split("\n")
      .map((entry) => entry.trim())
      .filter(Boolean);
    let email = "";
    let username = "";
    let password = "";

    for (const labeledLine of labeledLines) {
      const normalizedLine = stripImportedListPrefix(labeledLine);
      const emailMatch = normalizedLine.match(/^(?:email|mail)\s*:\s*(.+)$/i);
      if (emailMatch) {
        email = emailMatch[1]?.trim() ?? "";
        continue;
      }

      const usernameMatch = normalizedLine.match(/^(?:username|user)\s*:\s*(.+)$/i);
      if (usernameMatch) {
        username = usernameMatch[1]?.trim() ?? "";
        continue;
      }

      const passwordMatch = normalizedLine.match(/^(?:password|pass|pw)\s*:\s*(.+)$/i);
      if (passwordMatch) {
        password = passwordMatch[1]?.trim() ?? "";
      }
    }

    if ((email || username) && password) {
      return {
        email: email || username,
        username: username || null,
        password,
      };
    }

    const normalizedLine = stripImportedListPrefix(rawLine);
    const delimiters = ["|", ",", ";", "\t"];

    for (const delimiter of delimiters) {
      if (!normalizedLine.includes(delimiter)) {
        continue;
      }

      const parts = normalizedLine
        .split(delimiter)
        .map((entry) => entry.trim())
        .filter(Boolean);
      if (parts.length < 2) {
        continue;
      }

      const identifier = parts[0] ?? "";
      const secret = parts[1] ?? "";
      if (!identifier || !secret) {
        continue;
      }

      return {
        email: identifier,
        username: identifier.includes("@") ? null : identifier,
        password: secret,
      };
    }

    const colonMatch = normalizedLine.match(/^([^:\s][^:]*)\s*:\s*(.+)$/);
    if (!colonMatch) {
      return null;
    }

    const identifier = colonMatch[1]?.trim() ?? "";
    const secret = colonMatch[2]?.trim() ?? "";
    if (!identifier || !secret) {
      return null;
    }

    return {
      email: identifier,
      username: identifier.includes("@") ? null : identifier,
      password: secret,
    };
  }

  function sanitizeImportedText(value: unknown) {
    const text = String(value ?? "").trim();
    return text || null;
  }

  function parseImportedInviteLinksText(value: unknown) {
    const text = String(value ?? "")
      .replace(/\r/g, "\n")
      .trim();
    if (!text) {
      return [];
    }

    return text
      .split(/\n|,/g)
      .map((entry) => entry.trim())
      .map((entry) => stripImportedListPrefix(entry))
      .filter(Boolean);
  }

  function parseImportedInviteLinksValue(value: unknown) {
    if (Array.isArray(value)) {
      return value.flatMap((entry) => parseImportedInviteLinksText(entry));
    }

    return parseImportedInviteLinksText(value);
  }

  function normalizeImportedSoldAt(value: unknown) {
    const text = sanitizeImportedText(value);
    if (!text) {
      return null;
    }

    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? text : parsed.toISOString();
  }

  function parseStructuredImportedAccount(source: ImportedStockItem): ParsedImportedAccount | null {
    const email = sanitizeImportedText(source.email) ?? "";
    const username = sanitizeImportedText(source.username);
    const password = sanitizeImportedText(source.password) ?? sanitizeImportedText(source.pw) ?? sanitizeImportedText(source.pass) ?? "";
    const inviteLink =
      sanitizeImportedText(source.inviteLink) ??
      sanitizeImportedText(source.InviteLink) ??
      sanitizeImportedText(source.linkInvite) ??
      sanitizeImportedText(source.link_invite) ??
      sanitizeImportedText(source.invite) ??
      sanitizeImportedText(source.Invite) ??
      sanitizeImportedText(source.url) ??
      sanitizeImportedText(source.link);
    const description =
      sanitizeImportedText(source.deskripsi) ?? sanitizeImportedText(source.description);
    const billingPeriod =
      sanitizeImportedText(source.durasi) ??
      sanitizeImportedText(source.duration) ??
      sanitizeImportedText(source.billingPeriod);
    const soldAt =
      normalizeImportedSoldAt(source.tanggalTerjual) ?? normalizeImportedSoldAt(source.soldAt);
    const identifier = email || username || inviteLink || "";

    if (!identifier || (!password && !inviteLink)) {
      return null;
    }

    return {
      email: email || username || "",
      password,
      inviteLink,
      username,
      description,
      billingPeriod,
      soldAt,
      dedupeKey: `${(email || "").toLowerCase()}::${(username || "").toLowerCase()}::${inviteLink || ""}::${password}`,
    };
  }

  function parseImportedAccountEntry(entry: unknown): ParsedImportedAccount | null {
    if (typeof entry === "string") {
      const parsed = parseImportedAccountLine(entry);
      if (!parsed) {
        return null;
      }

      return {
        email: parsed.email,
        password: parsed.password,
        inviteLink: null,
        username: parsed.username,
        description: null,
        billingPeriod: null,
        soldAt: null,
        dedupeKey: `${parsed.email.toLowerCase()}::${(parsed.username || "").toLowerCase()}::${parsed.password}`,
      };
    }

    if (!entry || typeof entry !== "object") {
      return null;
    }

    return parseStructuredImportedAccount(entry as ImportedStockItem);
  }

  function buildInviteLinkAccountEntries(item: ImportedStockItem) {
    const inviteLinks = parseImportedInviteLinksValue(
      item.inviteLink ??
      item.InviteLink ??
      item.linkInvite ??
      item.link_invite ??
      item.invite ??
      item.Invite ??
      item.url ??
      item.link,
    );

    return inviteLinks.map((inviteLink) => ({
      inviteLink,
    }));
  }

  function getImportedItemProductName(item: ImportedStockItem) {
    return String(
      item.nama ??
      item.nama_produk ??
      item.namaProduct ??
      item.name ??
      item.productName ??
      item.product_name ??
      item.produk ??
      item.produkNama ??
      item.product ??
      item.id ??
      "",
    ).trim();
  }

  function extractImportedItems(payload: unknown) {
    if (Array.isArray(payload)) {
      return payload as ImportedStockItem[];
    }

    if (!payload || typeof payload !== "object") {
      return null;
    }

    const source =
      (payload as { items?: unknown; data?: unknown; stocks?: unknown; result?: unknown }).items ??
      (payload as { data?: unknown }).data ??
      (payload as { stocks?: unknown }).stocks ??
      (payload as { result?: unknown }).result ??
      (payload as { produk?: unknown }).produk;

    return Array.isArray(source) ? (source as ImportedStockItem[]) : null;
  }

  function readImportedPrice(value: string | number | null | undefined) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return null;
    }

    return Number(parsed.toFixed(2));
  }

  function ensureUniqueProductId(baseId: string, existingProducts: Product[]) {
    if (!existingProducts.some((product) => product.id === baseId)) {
      return baseId;
    }

    let attempt = 2;
    while (existingProducts.some((product) => product.id === `${baseId}-${attempt}`)) {
      attempt += 1;
    }

    return `${baseId}-${attempt}`;
  }

  function readImportedBillingPeriod(item: ImportedStockItem) {
    return sanitizeImportedText(item.durasi) ??
      sanitizeImportedText(item.duration) ??
      sanitizeImportedText(item.billingPeriod);
  }

  function readImportedSoldCount(item: ImportedStockItem) {
    const parsed = Number(item.terjual ?? item.sold ?? item.soldCount ?? 0);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return 0;
    }

    return Math.max(0, Math.floor(parsed));
  }

  function buildImportedProduct(
    rawName: string,
    importedPrice: number | null,
    importedBillingPeriod: string | null,
    importedDescription: string | null,
    existingProducts: Product[],
  ) {
    const baseId = slugifyStockProductName(rawName) || createId("product");
    const productId = ensureUniqueProductId(baseId, existingProducts);
    const price = importedPrice ?? 0;
    const compareAtPrice = importedPrice ? Number((importedPrice * 1.15).toFixed(2)) : 0;

    return {
      id: productId,
      name: rawName,
      category: "lainnya",
      sellerName: "Imported Stock",
      price,
      costPrice: null,
      modal: null,
      compareAtPrice: compareAtPrice > 0 ? compareAtPrice : price,
      active: true,
      resellerPrice: importedPrice ? Number((importedPrice * 0.92).toFixed(2)) : null,
      billingPeriod: importedBillingPeriod ?? "manual",
      deliverySpeed: "Instan",
      stockStatus: "limited" as const,
      stockCount: 0,
      rating: 5,
      reviewCount: 0,
      purchaseCount: 0,
      featured: false,
      highlight: "Imported stock",
      iconKey: "box",
      productLogoUrl: null,
      description:
        importedDescription ??
        `Produk ${rawName} diimpor dari file stok dan siap dipakai untuk sinkron stok katalog.`,
      outputDescription: null,
    } satisfies Product;
  }
  const DEFAULT_HOME_CMS_CONFIG: HomeCmsConfig = {
    hero: {
      eyebrow: "Layanan Instan",
      title: "Langganan digital premium dengan pembayaran cepat dan pengiriman otomatis.",
      copy:
        "Nexora Store menghadirkan pengalaman belanja yang ringkas, mulai dari katalog terkurasi, pembayaran gateway yang cepat, hingga pengiriman akun yang terstruktur.",
      primaryCtaLabel: "Lihat Katalog",
      primaryCtaHref: "/catalog",
      secondaryCtaLabel: "Mulai Belanja",
      secondaryCtaHref: "/checkout",
      imageUrl: null,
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
      imageUrl: null,
      targetHref: "/catalog",
    },
    offerBanner: {
      enabled: false,
      imageUrl: null,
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
    updatedAt: null,
  };

  function buildReviewQueue(
    paymentProofs: PaymentProof[],
    orders: Order[],
    paymentSessions: PaymentSession[],
  ) {
    return paymentProofs
      .filter((proof) => proof.reviewStatus === "needs_review")
      .map((proof) => {
        const order = orders.find((entry) => entry.id === proof.orderId) ?? null;
        const paymentSession =
          paymentSessions.find((entry) => entry.orderId === proof.orderId) ?? null;
        return {
          paymentProof: proof,
          order,
          paymentSession,
        };
      })
      .filter((entry): entry is { paymentProof: PaymentProof; order: Order; paymentSession: PaymentSession } =>
        Boolean(entry.order && entry.paymentSession),
      );
  }

  async function loadReviewQueueEntries() {
    const reviewProofs = await runtime.store.getPaymentProofsByReviewStatus("needs_review");
    const reviewOrderIds = reviewProofs.map((proof) => proof.orderId).filter(Boolean);
    const [reviewOrders, reviewSessions] = await Promise.all([
      runtime.store.getOrdersByIds(reviewOrderIds),
      runtime.store.getPaymentSessionsByOrderIds(reviewOrderIds),
    ]);
    return buildReviewQueue(reviewProofs, reviewOrders, reviewSessions);
  }

  async function loadOrderWithPaymentArtifacts(orderId: string) {
    const order = await runtime.store.getOrderById(orderId);
    if (!order) {
      return {
        order: null,
        paymentSession: null,
        paymentProof: null,
      };
    }

    const [storedPaymentSession, paymentProof] = await Promise.all([
      order.paymentSessionId
        ? runtime.store.getPaymentSessionById(order.paymentSessionId)
        : runtime.store.getPaymentSessionsByOrderIds([order.id]).then((entries) => entries[0] ?? null),
      order.proofId
        ? runtime.store.getPaymentProofById(order.proofId)
        : runtime.store.getPaymentProofByOrderId(order.id),
    ]);
    const paymentSession = storedPaymentSession ?? restoreArchivedPaymentSession(order);

    return {
      order,
      paymentSession,
      paymentProof,
    };
  }

  function mapOrderToTransactionSummary(
    order: Order,
    reviewOrderIds: ReadonlySet<string> = new Set<string>(),
  ): AdminTransactionSummary {
    return {
      id: order.id,
      createdAt: order.createdAt,
      customerName: order.customerName ?? null,
      customerEmail: order.customerEmail,
      customerWhatsapp: order.customerWhatsapp ?? null,
      total: Number(order.total ?? 0),
      status: order.status,
      verificationStatus: order.verificationStatus,
      deliveryStatus: order.deliveryStatus,
      salesChannel: order.salesChannel,
      orderType: order.orderType,
      paymentMethod: order.paymentMethod,
      itemCount: order.items.length,
      itemPreview: order.items.slice(0, 3).map((item) => ({
        productName: item.product?.name ?? "Produk Dihapus",
        quantity: Math.max(0, Number(item.quantity ?? 0)),
        lineTotal: Number(item.lineTotal ?? 0),
      })),
      hasReviewQueueItem: reviewOrderIds.has(order.id),
    };
  }

  async function loadReviewQueueSummaries(limitCount?: number) {
    const reviewProofs = await runtime.store.getPaymentProofsByReviewStatus("needs_review");
    const sortedReviewProofs = reviewProofs
      .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
    const limitedProofs =
      typeof limitCount === "number" && limitCount > 0
        ? sortedReviewProofs.slice(0, limitCount)
        : sortedReviewProofs;
    const reviewOrderIds = limitedProofs.map((proof) => proof.orderId).filter(Boolean);

    if (reviewOrderIds.length === 0) {
      return [];
    }

    const [reviewOrders, reviewSessions] = await Promise.all([
      runtime.store.getOrdersByIds(reviewOrderIds),
      runtime.store.getPaymentSessionsByOrderIds(reviewOrderIds),
    ]);
    const orderById = new Map(reviewOrders.map((order) => [order.id, order] as const));
    const sessionByOrderId = new Map(reviewSessions.map((session) => [session.orderId, session] as const));

    return limitedProofs.flatMap((proof) => {
      const order = orderById.get(proof.orderId);
      const session = sessionByOrderId.get(proof.orderId);
      if (!order || !session) {
        return [];
      }

      return [{
        orderId: order.id,
        customerEmail: order.customerEmail,
        createdAt: order.createdAt,
        expectedAmount: Number(session.expectedAmount ?? order.total ?? 0),
        reviewStatus: proof.reviewStatus,
        verificationMessage: order.verificationMessage ?? null,
        hasImage: Boolean(proof.fileName),
      }];
    });
  }

  function matchesTransactionQuery(order: Order, normalizedQuery: string) {
    if (!normalizedQuery) {
      return true;
    }

    if (
      order.id.toLowerCase().includes(normalizedQuery) ||
      (order.customerName ?? "").toLowerCase().includes(normalizedQuery) ||
      order.customerEmail.toLowerCase().includes(normalizedQuery) ||
      (order.customerWhatsapp ?? "").toLowerCase().includes(normalizedQuery) ||
      (order.voucherCode ?? "").toLowerCase().includes(normalizedQuery)
    ) {
      return true;
    }

    return order.items.some((item) =>
      (item.product?.name ?? "").toLowerCase().includes(normalizedQuery) ||
      item.productId.toLowerCase().includes(normalizedQuery) ||
      (item.product?.category ?? "").toLowerCase().includes(normalizedQuery),
    );
  }

  function matchesTransactionStatusFilter(order: Order, statusFilter: string, hideUnpaid = false) {
    if (hideUnpaid && order.status === "awaiting_payment") {
      return false;
    }
    if (!statusFilter || statusFilter === "all") {
      return true;
    }
    if (statusFilter === "pending_payment") {
      return ["awaiting_payment", "proof_uploaded", "ocr_checking"].includes(order.status);
    }
    if (statusFilter === "failed") {
      return ["rejected_proof", "failed_verification", "expired"].includes(order.status);
    }
    return order.status === statusFilter;
  }

  async function loadRecentTransactionOrders(limitCount = 100) {
    const normalizedLimit = Math.max(1, Math.min(100, Math.floor(limitCount) || 20));
    return (await runtime.store.getRecentOrders(normalizedLimit))
      .filter((order) => order.status !== "cart_active");
  }

  function parseJakartaDateBoundIso(rawDate: string, bound: "start" | "end"): string | null {
    const trimmed = rawDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return null;
    }
    const suffix = bound === "start" ? "T00:00:00.000+07:00" : "T23:59:59.999+07:00";
    const parsed = new Date(`${trimmed}${suffix}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }

  async function loadTransactionSummaries(
    limitCount = 50,
    reviewOrderIds: ReadonlySet<string> = new Set<string>(),
    options?: {
      offset?: number;
      query?: string;
      status?: string;
      hideUnpaid?: boolean;
      dateFrom?: string;
      dateTo?: string;
    },
  ) {
    const normalizedQuery = String(options?.query ?? "").trim().toLowerCase().slice(0, 120);
    const normalizedStatus = String(options?.status ?? "").trim().toLowerCase();
    const hideUnpaid = Boolean(options?.hideUnpaid);
    const normalizedLimit = Math.max(1, Math.min(100, Math.floor(limitCount) || 50));
    const normalizedOffset = Math.max(0, Math.floor(options?.offset ?? 0));
    const dateFromIso = options?.dateFrom ? parseJakartaDateBoundIso(options.dateFrom, "start") : null;
    const dateToIso = options?.dateTo ? parseJakartaDateBoundIso(options.dateTo, "end") : null;

    if (!normalizedQuery) {
      const orders = await runtime.store.getOrdersPage({
        offset: normalizedOffset,
        limit: normalizedLimit,
        status: normalizedStatus,
        hideUnpaid,
        dateFromIso,
        dateToIso,
      });
      return orders.map((order) => mapOrderToTransactionSummary(order, reviewOrderIds));
    }

    const exactStatuses = new Set([
      "success",
      "refund",
      "needs_review",
      "expired",
      "rejected_proof",
      "failed_verification",
    ]);
    const sourceOrders = exactStatuses.has(normalizedStatus)
      ? await runtime.store.getOrdersByStatus(normalizedStatus as Order["status"])
      : await runtime.store.getOrders();

    const fromMs = dateFromIso ? new Date(dateFromIso).getTime() : Number.NaN;
    const toMs = dateToIso ? new Date(dateToIso).getTime() : Number.NaN;

    const matchedOrders = sourceOrders
      .filter((order) => order.status !== "cart_active")
      .filter((order) => matchesTransactionStatusFilter(order, normalizedStatus, hideUnpaid))
      .filter((order) => {
        const createdMs = new Date(order.createdAt).getTime();
        if (Number.isFinite(fromMs) && (!Number.isFinite(createdMs) || createdMs < fromMs)) return false;
        if (Number.isFinite(toMs) && (!Number.isFinite(createdMs) || createdMs > toMs)) return false;
        return true;
      })
      .filter((order) => matchesTransactionQuery(order, normalizedQuery))
      .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
      .slice(normalizedOffset, normalizedOffset + normalizedLimit);

    return matchedOrders.map((order) => mapOrderToTransactionSummary(order, reviewOrderIds));
  }

  async function buildTransactionDetailsFromOrders(orders: Order[]): Promise<AdminTransactionDetail[]> {
    const paymentSessions = await runtime.store.getPaymentSessionsByOrderIds(orders.map((order) => order.id));
    const sessionByOrderId = new Map(paymentSessions.map((session) => [session.orderId, session] as const));

    return orders.map((order) => ({
      order,
      paymentSession: sessionByOrderId.get(order.id) ?? restoreArchivedPaymentSession(order),
      paymentProof: null,
    }));
  }

  function buildStockPreview(products: Product[], stockSnapshots: Awaited<ReturnType<typeof runtime.store.getStockSnapshots>>) {
    const productsById = new Map(products.map((product) => [product.id, product] as const));
    return [...stockSnapshots]
      .map((snapshot) => {
        const product = productsById.get(snapshot.productId);
        if (!product) {
          return null;
        }

        return {
          productId: product.id,
          productName: product.name,
          available: snapshot.available,
          reserved: snapshot.reserved,
          delivered: snapshot.delivered,
          total: snapshot.total,
        } satisfies StockPreviewItem;
      })
      .filter((entry): entry is StockPreviewItem => Boolean(entry))
      .sort((left, right) => right.total - left.total)
      .slice(0, 8);
  }

  async function loadAdminStatusCounts(): Promise<AdminStatusCounts> {
    const [reviewQueueSummaries, awaitingPaymentCount, stockSnapshots] = await Promise.all([
      loadReviewQueueSummaries(),
      runtime.store.getOrderCountByStatus("awaiting_payment"),
      runtime.store.getStockSnapshots(),
    ]);

    return {
      pendingReviewCount: reviewQueueSummaries.length,
      awaitingPaymentCount,
      activePaymentSourceCount: runtime.paymentGateway.isEnabled() ? 1 : 0,
      totalAvailableStock: stockSnapshots.reduce((sum, snapshot) => sum + Math.max(0, Number(snapshot.available ?? 0)), 0),
    };
  }

  async function loadAdminFinanceAnalytics() {
    const successfulOrders = await runtime.store.getOrdersByStatus("success");
    return buildAdminFinanceAnalyticsFromOrders(successfulOrders);
  }

  async function loadAdminRevenueSummaryForPeriod(
    period: "overall" | "month" | "fortnight",
    key?: string,
  ) {
    const successfulOrders = await runtime.store.getOrdersByStatus("success");
    return buildRevenueSummaryFromOrdersForPeriod(successfulOrders, period, key);
  }

  async function rebuildAdminFinanceAnalyticsForRuntime() {
    const successfulOrders = await runtime.store.getOrdersByStatus("success");
    return buildAdminFinanceAnalyticsFromOrders(successfulOrders);
  }

  async function buildFinanceBootstrapForOwnerLikeAccess(): Promise<AdminFinanceBootstrap> {
    const analytics = await loadAdminFinanceAnalytics();
    const reviewQueuePreview = await loadReviewQueueSummaries(6);
    const reviewOrderIds = new Set(reviewQueuePreview.map((item) => item.orderId));
    const [statusCounts, recentTransactionPreview, stockPreview] = await Promise.all([
      loadAdminStatusCounts(),
      loadTransactionSummaries(8, reviewOrderIds),
      Promise.all([runtime.store.getProducts(), runtime.store.getStockSnapshots()])
        .then(([products, stockSnapshots]) => buildStockPreview(products, stockSnapshots)),
    ]);

    return {
      overallRevenueSummary: analytics.overallRevenueSummary,
      financePeriodOptions: buildFinancePeriodOptions(analytics),
      statusCounts,
      reviewQueuePreview,
      recentTransactionPreview,
      stockPreview,
      updatedAt: analytics.updatedAt,
    };
  }

  async function buildFinanceBootstrapForStocker(): Promise<AdminFinanceBootstrap> {
    const [products, stockSnapshots] = await Promise.all([
      runtime.store.getProducts(),
      runtime.store.getStockSnapshots(),
    ]);
    const totalAvailableStock = stockSnapshots.reduce((sum, snapshot) => sum + Math.max(0, Number(snapshot.available ?? 0)), 0);

    return {
      overallRevenueSummary: EMPTY_ADMIN_REVENUE_SUMMARY,
      financePeriodOptions: {
        months: [],
        fortnights: [],
      },
      statusCounts: {
        pendingReviewCount: 0,
        awaitingPaymentCount: 0,
        activePaymentSourceCount: runtime.paymentGateway.isEnabled() ? 1 : 0,
        totalAvailableStock,
      },
      reviewQueuePreview: [],
      recentTransactionPreview: [],
      stockPreview: buildStockPreview(products, stockSnapshots),
      updatedAt: null,
    };
  }

  router.use(requireAdminPanelAccess(runtime));

  router.get("/bootstrap", asyncHandler(async (request, response) => {
    const lite = String(request.query?.lite ?? "").trim() === "1";
    const view = String(request.query?.view ?? "").trim().toLowerCase();
    const accessRole = getAdminAccessRole(response);
    if (view === "finance") {
      response.json(
        accessRole === "stocker"
          ? await buildFinanceBootstrapForStocker()
          : await buildFinanceBootstrapForOwnerLikeAccess(),
      );
      return;
    }

    if (view === "stock") {
      const [products, stockSnapshots] = await Promise.all([
        runtime.store.getProducts(),
        runtime.store.getStockSnapshots(),
      ]);
      const payload: AdminStockBootstrap = {
        products: sortProductsByName(products),
        stockSnapshots,
      };
      response.json(payload);
      return;
    }

    if (view === "transactions") {
      if (!isOwnerLikeAdminAccessRole(accessRole)) {
        response.status(403).json({ message: "Owner access required." });
        return;
      }

      const reviewQueueSummaries = await loadReviewQueueSummaries(100);
      const reviewOrderIds = new Set(reviewQueueSummaries.map((item) => item.orderId));
      const recentTransactionOrders = await loadRecentTransactionOrders(100);
      const [statusCounts, stockPreview] = await Promise.all([
        loadAdminStatusCounts(),
        Promise.all([runtime.store.getProducts(), runtime.store.getStockSnapshots()])
          .then(([products, stockSnapshots]) => buildStockPreview(products, stockSnapshots)),
      ]);
      const payload: AdminTransactionsBootstrap = {
        transactionSummaries: recentTransactionOrders.map((order) =>
          mapOrderToTransactionSummary(order, reviewOrderIds),
        ),
        transactionDetails: [],
        reviewQueueSummaries,
        qrisSourceSummaries: [],
        statusCounts,
        stockPreview,
      };
      response.json(payload);
      return;
    }

    if (view === "cms") {
      if (!isOwnerLikeAdminAccessRole(accessRole)) {
        response.status(403).json({ message: "Owner access required." });
        return;
      }

      const [products, vouchers, paymentSandboxConfig, homeCms] = await Promise.all([
        runtime.store.getProducts(),
        runtime.store.getVouchers(),
        runtime.store.getPaymentSandboxConfig(),
        runtime.store.getHomeCmsConfig(),
      ]);
      const payload: AdminCmsBootstrap = {
        products: sortProductsByName(products),
        vouchers,
        paymentSandboxConfig,
        homeCms,
      };
      response.json(payload);
      return;
    }

    if (accessRole === "stocker") {
      const products = await runtime.store.getProducts();
      response.json({
        products: sortProductsByName(products),
        vouchers: [],
        revenueSummary: EMPTY_ADMIN_REVENUE_SUMMARY,
        paymentSandboxConfig: {
          enabled: false,
          updatedAt: null,
        },
        homeCms: DEFAULT_HOME_CMS_CONFIG,
      });
      return;
    }

    if (lite) {
      const [products, vouchers, paymentSandboxConfig, homeCms, recentOrders, reviewQueue, analytics] = await Promise.all([
        runtime.store.getProducts(),
        runtime.store.getVouchers(),
        runtime.store.getPaymentSandboxConfig(),
        runtime.store.getHomeCmsConfig(),
        runtime.store.getRecentOrders(60),
        loadReviewQueueEntries(),
        loadAdminFinanceAnalytics(),
      ]);

      response.json({
        qrisSources: [],
        products: sortProductsByName(products),
        vouchers,
        reviewQueue,
        transactions: recentOrders.filter((order) => order.status !== "cart_active"),
        revenueSummary: analytics.overallRevenueSummary,
        paymentSandboxConfig,
        homeCms,
      });
      return;
    }

    const [products, vouchers, stockSnapshots, paymentSandboxConfig, homeCms, recentOrders, reviewQueue, analytics] = await Promise.all([
      runtime.store.getProducts(),
      runtime.store.getVouchers(),
      runtime.store.getStockSnapshots(),
      runtime.store.getPaymentSandboxConfig(),
      runtime.store.getHomeCmsConfig(),
      runtime.store.getRecentOrders(100),
      loadReviewQueueEntries(),
      loadAdminFinanceAnalytics(),
    ]);

    response.json({
      qrisSources: [],
      stockSnapshots,
      products: sortProductsByName(products),
      vouchers,
      reviewQueue,
      transactions: recentOrders.filter((order) => order.status !== "cart_active"),
      revenueSummary: analytics.overallRevenueSummary,
      paymentSandboxConfig,
      homeCms,
    });
  }));

  router.get("/revenue-summary", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const period = String(request.query?.period ?? "overall").trim().toLowerCase();
    if (!["overall", "month", "fortnight"].includes(period)) {
      response.status(400).json({ message: "Period tidak valid." });
      return;
    }

    response.json(
      await loadAdminRevenueSummaryForPeriod(
        period as "overall" | "month" | "fortnight",
        String(request.query?.key ?? "").trim(),
      ),
    );
  }));

  router.post("/revenue-summary/rebuild", requireOwnerAdminAccess, asyncHandler(async (_request, response) => {
    response.json(await rebuildAdminFinanceAnalyticsForRuntime());
  }));

  router.patch("/users/role/by-email", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const email = String(request.body.email ?? "").trim().toLowerCase();
    const nextRole = String(request.body.role ?? "").trim();
    if (!email) {
      response.status(400).json({ message: "Valid email is required." });
      return;
    }
    if (!["owner", "developer", "stocker", "reseller", "customer"].includes(nextRole)) {
      response.status(400).json({ message: "Valid role is required." });
      return;
    }

    const profile = await runtime.store.setUserRoleByEmail(
      email,
      nextRole as "owner" | "developer" | "stocker" | "reseller" | "customer",
    );
    response.json(profile);
  }));

  router.post("/developer/impersonation/resolve", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const email = String(request.body?.email ?? "").trim().toLowerCase();
    if (!email) {
      response.status(400).json({ message: "Valid email is required." });
      return;
    }

    const profile = await runtime.store.getUserProfileByEmail(email);
    if (!profile || profile.status !== "active") {
      response.status(404).json({ message: "User Supabase tidak ditemukan atau statusnya tidak aktif." });
      return;
    }

    const resolvedUser: AuthenticatedUser = {
      uid: profile.uid,
      email: profile.email || email,
      displayName: profile.displayName ?? null,
      whatsappNumber: profile.whatsappNumber ?? null,
      role: profile.role,
      resellerActivatedAt: profile.resellerActivatedAt ?? null,
      resellerExpiresAt: profile.resellerExpiresAt ?? null,
      depositBalance: normalizeDepositBalance(profile.depositBalance),
      status: profile.status,
    };
    response.json({ user: resolvedUser });
  }));

  router.patch("/home-cms", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const body = request.body as Partial<HomeCmsConfig> | undefined;
    const currentConfig = await runtime.store.getHomeCmsConfig();
    const nextConfig = sanitizeHomeCmsConfig({
      ...DEFAULT_HOME_CMS_CONFIG,
      ...currentConfig,
      ...body,
      hero: {
        ...DEFAULT_HOME_CMS_CONFIG.hero,
        ...currentConfig.hero,
        ...(body?.hero ?? {}),
        imageUrls: Array.isArray(body?.hero?.imageUrls)
          ? body.hero.imageUrls
              .map((entry) => String(entry ?? "").trim())
              .filter(Boolean)
          : Array.isArray(currentConfig.hero.imageUrls)
            ? currentConfig.hero.imageUrls
                .map((entry) => String(entry ?? "").trim())
                .filter(Boolean)
            : currentConfig.hero.imageUrl
              ? [String(currentConfig.hero.imageUrl).trim()]
              : [],
      },
      stats: {
        ...DEFAULT_HOME_CMS_CONFIG.stats,
        ...currentConfig.stats,
        ...(body?.stats ?? {}),
      },
      promoBanner: {
        ...DEFAULT_HOME_CMS_CONFIG.promoBanner,
        ...currentConfig.promoBanner,
        ...(body?.promoBanner ?? {}),
      },
      offerBanner: {
        enabled: false,
        imageUrl: null,
        targetHref: "#catalog-section",
        ...(currentConfig.offerBanner ?? {}),
        ...(body?.offerBanner ?? {}),
      },
      support: {
        ...DEFAULT_HOME_CMS_CONFIG.support,
        ...currentConfig.support,
        ...(body?.support ?? {}),
      },
      footer: {
        ...DEFAULT_HOME_CMS_CONFIG.footer,
        ...currentConfig.footer,
        ...(body?.footer ?? {}),
      },
      resellerUpgrade: {
        ...DEFAULT_HOME_CMS_CONFIG.resellerUpgrade,
        ...currentConfig.resellerUpgrade,
        ...(body?.resellerUpgrade ?? {}),
      },
      updatedAt: nowIso(),
    });

    if (
      !nextConfig.hero.eyebrow.trim() ||
      !nextConfig.hero.title.trim() ||
      !nextConfig.hero.copy.trim() ||
      !nextConfig.hero.primaryCtaLabel.trim() ||
      !nextConfig.hero.primaryCtaHref.trim() ||
      !nextConfig.hero.secondaryCtaLabel.trim() ||
      !nextConfig.hero.secondaryCtaHref.trim()
    ) {
      response.status(400).json({ message: "Konten hero beranda wajib diisi lengkap." });
      return;
    }

    if (
      nextConfig.hero.imageUrl &&
      !nextConfig.hero.imageUrls?.includes(nextConfig.hero.imageUrl)
    ) {
      nextConfig.hero.imageUrls = [nextConfig.hero.imageUrl, ...(nextConfig.hero.imageUrls ?? [])];
    }

    if (!nextConfig.hero.imageUrl && (nextConfig.hero.imageUrls?.length ?? 0) > 0) {
      nextConfig.hero.imageUrl = nextConfig.hero.imageUrls?.[0] ?? null;
    }

    if (nextConfig.stats.orderCount != null && (!Number.isFinite(nextConfig.stats.orderCount) || nextConfig.stats.orderCount < 0)) {
      response.status(400).json({ message: "Override jumlah transaksi harus berupa angka valid." });
      return;
    }

    if (nextConfig.stats.productCount != null && (!Number.isFinite(nextConfig.stats.productCount) || nextConfig.stats.productCount < 0)) {
      response.status(400).json({ message: "Override jumlah produk harus berupa angka valid." });
      return;
    }

    if (nextConfig.stats.activeCategoryCount != null && (!Number.isFinite(nextConfig.stats.activeCategoryCount) || nextConfig.stats.activeCategoryCount < 0)) {
      response.status(400).json({ message: "Override jumlah kategori aktif harus berupa angka valid." });
      return;
    }

    if (
      nextConfig.resellerUpgrade.enabled &&
      (!Number.isFinite(nextConfig.resellerUpgrade.price) ||
        Number(nextConfig.resellerUpgrade.price ?? 0) <= 0 ||
        !Number.isFinite(nextConfig.resellerUpgrade.durationDays) ||
        Number(nextConfig.resellerUpgrade.durationDays ?? 0) <= 0)
    ) {
      response.status(400).json({ message: "Harga dan durasi reseller wajib diisi dengan angka valid." });
      return;
    }

    await runtime.store.saveHomeCmsConfig(nextConfig);
    response.json(nextConfig);
  }));

  router.get("/products", asyncHandler(async (_request, response) => {
    response.json(sortProductsByName(await runtime.store.getProducts()));
  }));

  router.get("/vouchers", requireOwnerAdminAccess, asyncHandler(async (_request, response) => {
    response.json(await runtime.store.getVouchers());
  }));

  router.post("/vouchers", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const code = String(request.body.code ?? "").trim().toUpperCase();
    const description = String(request.body.description ?? "").trim() || null;
    const type = request.body.type === "percentage" ? "percentage" : "fixed";
    const value = Number(request.body.value ?? 0);
    const minSubtotal = Number(request.body.minSubtotal ?? 0);
    const maxDiscount =
      request.body.maxDiscount == null || request.body.maxDiscount === ""
        ? null
        : Number(request.body.maxDiscount);
    const usageLimit =
      request.body.usageLimit == null || request.body.usageLimit === ""
        ? null
        : Number(request.body.usageLimit);

    if (!code) {
      response.status(400).json({ message: "Kode voucher wajib diisi." });
      return;
    }

    if (!Number.isFinite(value) || value <= 0) {
      response.status(400).json({ message: "Nilai voucher harus lebih dari 0." });
      return;
    }

    if (!Number.isFinite(minSubtotal) || minSubtotal < 0) {
      response.status(400).json({ message: "Minimum subtotal tidak valid." });
      return;
    }

    if (maxDiscount != null && (!Number.isFinite(maxDiscount) || maxDiscount <= 0)) {
      response.status(400).json({ message: "Maksimum diskon tidak valid." });
      return;
    }

    if (usageLimit != null && (!Number.isFinite(usageLimit) || usageLimit <= 0)) {
      response.status(400).json({ message: "Limit penggunaan tidak valid." });
      return;
    }

    if (type === "percentage" && value > 100) {
      response.status(400).json({ message: "Voucher persen maksimal 100." });
      return;
    }

    const existingVouchers = await runtime.store.getVouchers();
    if (existingVouchers.some((entry) => entry.code.toUpperCase() === code)) {
      response.status(409).json({ message: "Kode voucher sudah dipakai." });
      return;
    }

    const voucher: Voucher = {
      id: createId("voucher"),
      code,
      description,
      type,
      value: Number(value.toFixed(2)),
      minSubtotal: Number(minSubtotal.toFixed(2)),
      maxDiscount: maxDiscount == null ? null : Number(maxDiscount.toFixed(2)),
      usageLimit: usageLimit == null ? null : Math.floor(usageLimit),
      usedCount: 0,
      active: true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    await runtime.store.saveVoucher(voucher);
    response.status(201).json(voucher);
  }));

  router.patch("/vouchers/:id", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const vouchers = await runtime.store.getVouchers();
    const currentVoucher = vouchers.find((entry) => entry.id === request.params.id);

    if (!currentVoucher) {
      response.status(404).json({ message: "Voucher tidak ditemukan." });
      return;
    }

    const nextVoucher: Voucher = {
      ...currentVoucher,
      active: typeof request.body.active === "boolean" ? request.body.active : currentVoucher.active,
      description:
        request.body.description == null
          ? currentVoucher.description
          : String(request.body.description ?? "").trim() || null,
      usageLimit:
        request.body.usageLimit == null || request.body.usageLimit === ""
          ? currentVoucher.usageLimit
          : Math.max(1, Math.floor(Number(request.body.usageLimit))),
      updatedAt: nowIso(),
    };

    await runtime.store.saveVoucher(nextVoucher);
    response.json(nextVoucher);
  }));

  router.delete("/vouchers/:id", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const vouchers = await runtime.store.getVouchers();
    const currentVoucher = vouchers.find((entry) => entry.id === request.params.id);

    if (!currentVoucher) {
      response.status(404).json({ message: "Voucher tidak ditemukan." });
      return;
    }

    if (currentVoucher.active) {
      response.status(400).json({ message: "Voucher aktif tidak bisa dihapus. Nonaktifkan dulu voucher ini." });
      return;
    }

    await runtime.store.deleteVoucher(currentVoucher.id);
    response.json({ ok: true });
  }));

  router.patch("/products/:id", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const products = await runtime.store.getProducts();
    const currentProduct = products.find((entry) => entry.id === request.params.id);

    if (!currentProduct) {
      response.status(404).json({ message: "Product not found" });
      return;
    }

    const hasExplicitPrice = request.body.price != null;
    const hasExplicitCostPrice = request.body.costPrice != null;
    const hasExplicitCompareAtPrice = request.body.compareAtPrice != null;
    const requestedPrice = hasExplicitPrice ? Number(request.body.price) : currentProduct.price;
    const requestedCostPrice =
      hasExplicitCostPrice
        ? (request.body.costPrice === "" || request.body.costPrice == null ? null : Number(request.body.costPrice))
        : currentProduct.costPrice ?? currentProduct.modal ?? null;
    const requestedCompareAtPrice =
      hasExplicitCompareAtPrice ? Number(request.body.compareAtPrice) : currentProduct.compareAtPrice;
    const nextResellerPrice =
      request.body.resellerPrice == null ? currentProduct.resellerPrice ?? null : Number(request.body.resellerPrice);
    const nextName = String(request.body.name ?? currentProduct.name).trim();
    const nextCategory = String(request.body.category ?? currentProduct.category).trim().toLowerCase();
    const nextSellerName = String(request.body.sellerName ?? currentProduct.sellerName).trim();
    const nextBillingPeriod = String(request.body.billingPeriod ?? currentProduct.billingPeriod).trim();
    const nextDeliverySpeed = String(request.body.deliverySpeed ?? currentProduct.deliverySpeed).trim();
    const nextHighlight = String(request.body.highlight ?? currentProduct.highlight).trim();
    const nextIconKey = String(request.body.iconKey ?? currentProduct.iconKey).trim().toLowerCase();
    const nextProductLogoUrl = String(request.body.productLogoUrl ?? currentProduct.productLogoUrl ?? "").trim();
    const nextDescription = String(request.body.description ?? currentProduct.description).trim();
    const nextOutputDescription =
      request.body.outputDescription == null
        ? currentProduct.outputDescription ?? null
        : String(request.body.outputDescription ?? "").trim() || null;
    const nextActive =
      typeof request.body.active === "boolean" ? request.body.active : currentProduct.active ?? true;
    const nextFeatured =
      typeof request.body.featured === "boolean" ? request.body.featured : currentProduct.featured;
    const nextStockSource: Product["stockSource"] =
      request.body.stockSource === "api"
        ? "api"
        : request.body.stockSource === "database"
          ? "database"
          : currentProduct.stockSource ?? "database";
    const nextApiSupplierId =
      request.body.apiSupplierId !== undefined
        ? String(request.body.apiSupplierId ?? "").trim() || null
        : currentProduct.apiSupplierId ?? null;
    const nextApiProductId =
      request.body.apiProductId != null
        ? String(request.body.apiProductId).trim() || null
        : currentProduct.apiProductId ?? null;

    if (hasExplicitPrice && (!Number.isFinite(requestedPrice) || requestedPrice <= 0)) {
      response.status(400).json({ message: "Valid price is required" });
      return;
    }

    if (hasExplicitCompareAtPrice && (!Number.isFinite(requestedCompareAtPrice) || requestedCompareAtPrice < 0)) {
      response.status(400).json({ message: "Valid compareAtPrice is required" });
      return;
    }

    if (
      hasExplicitCostPrice &&
      requestedCostPrice != null &&
      (!Number.isFinite(requestedCostPrice) || requestedCostPrice < 0)
    ) {
      response.status(400).json({ message: "Valid costPrice is required" });
      return;
    }

    if (!nextName || !nextCategory || !nextSellerName || !nextBillingPeriod || !nextDeliverySpeed || !nextDescription) {
      response.status(400).json({ message: "Nama, kategori, seller, billing period, delivery speed, dan deskripsi wajib diisi." });
      return;
    }

    const resolvedPrice =
      Number.isFinite(requestedPrice) && requestedPrice > 0 ? Number(requestedPrice.toFixed(2)) : currentProduct.price;
    const resolvedCompareAtPrice =
      Number.isFinite(requestedCompareAtPrice) && requestedCompareAtPrice > 0
        ? Number(requestedCompareAtPrice.toFixed(2))
        : resolvedPrice > 0
          ? Number(
              Math.max(
                resolvedPrice,
                !hasExplicitCompareAtPrice && currentProduct.compareAtPrice > 0
                  ? currentProduct.compareAtPrice
                  : resolvedPrice,
              ).toFixed(2),
            )
          : currentProduct.compareAtPrice;

    const updatedProduct: Product = {
      ...currentProduct,
      name: nextName,
      category: nextCategory,
      sellerName: nextSellerName,
      active: nextActive,
      price: resolvedPrice,
      costPrice:
        requestedCostPrice == null || !Number.isFinite(requestedCostPrice) || requestedCostPrice < 0
          ? null
          : Number(requestedCostPrice.toFixed(2)),
      modal:
        requestedCostPrice == null || !Number.isFinite(requestedCostPrice) || requestedCostPrice < 0
          ? null
          : Number(requestedCostPrice.toFixed(2)),
      compareAtPrice: resolvedCompareAtPrice,
      billingPeriod: nextBillingPeriod,
      deliverySpeed: nextDeliverySpeed,
      resellerPrice:
        nextResellerPrice == null || !Number.isFinite(nextResellerPrice) || nextResellerPrice <= 0
          ? null
          : Number(nextResellerPrice.toFixed(2)),
      featured: nextFeatured,
      highlight: nextHighlight || currentProduct.highlight,
      iconKey: nextIconKey || currentProduct.iconKey,
      productLogoUrl: nextProductLogoUrl || null,
      description: nextDescription,
      outputDescription: nextOutputDescription,
      stockSource: nextStockSource,
      apiSupplierId: nextApiSupplierId,
      apiProductId: nextApiProductId,
    };

    await runtime.store.saveProduct(updatedProduct);
    response.json(updatedProduct);
  }));

  router.delete("/products/:id", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const products = await runtime.store.getProducts();
    const currentProduct = products.find((entry) => entry.id === request.params.id);

    if (!currentProduct) {
      response.status(404).json({ message: "Product not found" });
      return;
    }

    await Promise.all([
      runtime.store.deleteInventoryAccountsByProductId(currentProduct.id),
      runtime.store.deleteProduct(currentProduct.id),
    ]);

    response.json({ ok: true });
  }));

  router.get("/inventory", requireOwnerAdminAccess, asyncHandler(async (_request, response) => {
    response.json(await runtime.store.getInventoryAccounts());
  }));

  router.get("/transactions", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const view = String(request.query?.view ?? "").trim().toLowerCase();
    if (view === "summary") {
      const limitCount = Number(request.query?.limit ?? 50);
      const offsetCount = Number(request.query?.offset ?? 0);
      const query = String(request.query?.q ?? "").trim();
      const status = String(request.query?.status ?? "").trim();
      const hideUnpaid = String(request.query?.hideUnpaid ?? "").trim() === "1";
      const dateFrom = String(request.query?.dateFrom ?? "").trim();
      const dateTo = String(request.query?.dateTo ?? "").trim();
      const reviewQueueSummaries = await loadReviewQueueSummaries();
      const reviewOrderIds = new Set(reviewQueueSummaries.map((item) => item.orderId));
      response.json(
        await loadTransactionSummaries(limitCount, reviewOrderIds, {
          offset: offsetCount,
          query,
          status,
          hideUnpaid,
          dateFrom,
          dateTo,
        }),
      );
      return;
    }

    const orders = await runtime.store.getRecentOrders(100);
    response.json(
      [...orders]
        .filter((order) => order.status !== "cart_active")
        .sort(
          (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
        ),
    );
  }));

  router.get("/transactions/:orderId", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const detail = await loadOrderWithPaymentArtifacts(String(request.params.orderId ?? "").trim());
    if (!detail.order) {
      response.status(404).json({ message: "Order not found" });
      return;
    }

    const payload: AdminTransactionDetail = {
      order: detail.order,
      paymentSession: detail.paymentSession,
      paymentProof: detail.paymentProof,
    };
    response.json(payload);
  }));

  router.post("/transactions/:orderId/status", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const accessRole = getAdminAccessRole(response);
    if (!isOwnerLikeAdminAccessRole(accessRole)) {
      response.status(403).json({ message: "Owner access required." });
      return;
    }

    const targetStatus = String(request.body?.status ?? "").trim() as AdminTransactionTargetStatus;
    if (!["success", "refund"].includes(targetStatus)) {
      response.status(400).json({ message: "Status target tidak valid." });
      return;
    }

    const orderId = String(request.params.orderId ?? "").trim();
    const order = await runtime.store.getOrderById(orderId);
    if (!order) {
      response.status(404).json({ message: "Order not found" });
      return;
    }

    const storedPaymentSession = order.paymentSessionId
      ? await runtime.store.getPaymentSessionById(order.paymentSessionId)
      : null;
    const paymentSession = storedPaymentSession ?? restoreArchivedPaymentSession(order);

    if (targetStatus === "refund") {
      await runtime.store.releaseReservedInventoryForOrder(order.id);

      let depositRefundedAt = order.depositRefundedAt ?? null;
      if (
        order.customerUserId &&
        !depositRefundedAt &&
        order.paymentMethod === "DEPOSIT" &&
        Number(order.depositDeductedAmount ?? 0) > 0
      ) {
        const refundAmount = Math.max(0, Math.round(Number(order.depositDeductedAmount ?? 0)));
        await withUserDepositLock(order.customerUserId, async () => {
          const latestOrder = await runtime.store.getOrderById(order.id);
          if (latestOrder?.depositRefundedAt) {
            depositRefundedAt = latestOrder.depositRefundedAt;
            return;
          }
          await adjustUserDepositBalance(runtime, order.customerUserId!, refundAmount, order.customerEmail);
          depositRefundedAt = nowIso();
        });
      } else if (
        order.customerUserId &&
        !depositRefundedAt &&
        order.orderType === "reseller_deposit" &&
        order.depositCreditedAt
      ) {
        const topUpAmount = Math.max(0, Math.round(Number(order.depositTopUpAmount ?? order.subtotal ?? 0)));
        await withUserDepositLock(order.customerUserId, async () => {
          const latestOrder = await runtime.store.getOrderById(order.id);
          if (latestOrder?.depositRefundedAt) {
            depositRefundedAt = latestOrder.depositRefundedAt;
            return;
          }
          const profile = await runtime.store.getUserProfile(order.customerUserId!);
          const reversibleAmount = Math.min(normalizeDepositBalance(profile?.depositBalance), topUpAmount);
          if (reversibleAmount > 0) {
            await adjustUserDepositBalance(runtime, order.customerUserId!, -reversibleAmount, order.customerEmail);
          }
          depositRefundedAt = nowIso();
        });
      }

      const refundedOrder: Order = {
        ...order,
        status: "refund",
        verificationStatus: "refunded",
        deliveryStatus: "unavailable",
        deliveredAccounts: [],
        deliveredCredentials: [],
        fulfillmentStatus: "failed",
        claimedInventoryIds: [],
        depositRefundedAt,
        verificationMessage:
          order.paymentMethod === "DEPOSIT"
            ? "Transaksi ditandai refund oleh admin dan saldo deposit reseller telah dikembalikan."
            : "Transaksi ditandai refund oleh admin dan dikeluarkan dari perhitungan panel keuangan.",
      };

      const saveOperations: Promise<unknown>[] = [persistOrder(runtime, refundedOrder)];
      const refundedSession = paymentSession
        ? {
            ...paymentSession,
            status: "expired" as const,
          }
        : null;

      if (refundedSession && storedPaymentSession) {
        saveOperations.push(runtime.store.savePaymentSession(refundedSession));
      }

      await Promise.all(saveOperations);

      response.json({
        order: refundedOrder,
        paymentSession: refundedSession,
      });
      return;
    }

    if (!paymentSession) {
      response.status(404).json({ message: "Payment session not found" });
      return;
    }

    const proof =
      (order.proofId ? await runtime.store.getPaymentProofById(order.proofId) : null) ??
      await runtime.store.getPaymentProofByOrderId(order.id) ??
      ({
        id: order.proofId ?? createId("proof"),
        orderId: order.id,
        imageDataUrl: "",
        fileName: "manual-admin-approval.txt",
        extractedMerchantPan: paymentSession.expectedMerchantPan ?? null,
        extractedText: "Transaction marked successful manually by admin.",
        proofDetectedAmount: paymentSession.expectedAmount ?? Number(order.total),
        proofDetectedMerchantName: paymentSession.expectedMerchantName ?? null,
        proofDetectedMerchantCity: paymentSession.expectedMerchantCity ?? null,
        proofDetectedTimestamp: nowIso(),
        proofDetectedReference: paymentSession.gatewayReference ?? null,
        riskFlags: ["manual_admin_success"],
        reviewStatus: "approved" as const,
        verificationResult: "approved" as const,
        createdAt: nowIso(),
        verifiedAt: nowIso(),
      } satisfies PaymentProof);

    const approvedProof: PaymentProof = {
      ...proof,
      reviewStatus: "approved",
      verificationResult: "approved",
      verifiedAt: nowIso(),
      riskFlags: [...new Set([...(proof.riskFlags ?? []), "manual_admin_success"])],
    };

    const approvedSession: PaymentSession = {
      ...paymentSession,
      status: "payment_verified",
      reviewStatus: "approved",
    };

    const activeCart = order.cartId.startsWith("cart-")
      ? await runtime.store.getScopedCart(order.cartId.slice(5))
      : await runtime.store.getCart();
    const result = await finalizeSuccessfulOrder(
      runtime,
      activeCart,
      approvedSession,
      {
        ...order,
        proofId: approvedProof.id,
      },
      approvedProof,
    );
    response.status(result.statusCode).json(result.body);
  }));

  const DELETABLE_UNPAID_ORDER_STATUSES = new Set([
    "awaiting_payment",
    "expired",
    "rejected_proof",
    "failed_verification",
  ]);

  router.delete("/transactions/:orderId", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const orderId = String(request.params.orderId ?? "").trim();
    if (!orderId) {
      response.status(400).json({ message: "orderId is required." });
      return;
    }

    const order = await runtime.store.getOrderById(orderId);
    if (!order) {
      response.status(404).json({ message: "Order not found." });
      return;
    }

    if (!DELETABLE_UNPAID_ORDER_STATUSES.has(order.status) || (order.deliveredCredentials?.length ?? 0) > 0) {
      response.status(409).json({
        message: "Hanya transaksi belum dibayar / kedaluwarsa / gagal yang dapat dihapus.",
      });
      return;
    }

    await runtime.store.releaseReservedInventoryForOrder(order.id);
    if (order.paymentSessionId) {
      await runtime.store.deletePaymentSession(order.paymentSessionId);
    }
    await runtime.store.deleteOrder(order.id);
    response.json({ ok: true, deletedOrderId: order.id });
  }));

  router.post("/transactions/cleanup-unpaid", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const rawMinAgeMinutes = Number(request.body?.minAgeMinutes ?? 0);
    const minAgeMinutes = Number.isFinite(rawMinAgeMinutes) && rawMinAgeMinutes > 0 ? rawMinAgeMinutes : 0;
    const cutoffMs = Date.now() - minAgeMinutes * 60 * 1000;

    const orders = await runtime.store.getOrders();
    const targets = orders.filter((order) => {
      if (!DELETABLE_UNPAID_ORDER_STATUSES.has(order.status)) {
        return false;
      }
      if ((order.deliveredCredentials?.length ?? 0) > 0 || (order.deliveredAccounts?.length ?? 0) > 0) {
        return false;
      }
      if (minAgeMinutes > 0) {
        const createdAtMs = new Date(order.createdAt).getTime();
        if (Number.isFinite(createdAtMs) && createdAtMs > cutoffMs) {
          return false;
        }
      }
      return true;
    });

    for (const order of targets) {
      await runtime.store.releaseReservedInventoryForOrder(order.id);
      if (order.paymentSessionId) {
        await runtime.store.deletePaymentSession(order.paymentSessionId);
      }
      await runtime.store.deleteOrder(order.id);
    }

    response.json({
      ok: true,
      deletedCount: targets.length,
      deletedOrderIds: targets.map((entry) => entry.id),
    });
  }));

  router.get("/review-queue", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const includeImage = String(request.query?.includeImage ?? "1").trim() !== "0";
    if (!includeImage) {
      response.json(await loadReviewQueueSummaries());
      return;
    }

    response.json(await loadReviewQueueEntries());
  }));

  router.get("/review-queue/:orderId", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const detail = await loadOrderWithPaymentArtifacts(String(request.params.orderId ?? "").trim());
    if (!detail.order || !detail.paymentSession || !detail.paymentProof) {
      response.status(404).json({ message: "Review queue item not found" });
      return;
    }

    response.json(detail);
  }));

  router.get("/recovery/preview", requireOwnerAdminAccess, asyncHandler(async (_request, response) => {
    response.json(await previewOrderRecovery(runtime));
  }));

  router.post("/recovery/run", requireOwnerAdminAccess, asyncHandler(async (_request, response) => {
    response.json(await runOrderRecovery(runtime));
  }));

  router.post("/review-queue/:orderId/approve", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const {
      order,
      paymentSession,
      paymentProof: proof,
    } = await loadOrderWithPaymentArtifacts(String(request.params.orderId ?? "").trim());

    if (!order || !paymentSession || !proof) {
      response.status(404).json({ message: "Review queue item not found" });
      return;
    }

    const approvedProof: PaymentProof = {
      ...proof,
      reviewStatus: "approved",
      verificationResult: "approved",
      verifiedAt: nowIso(),
    };

    const approvedSession: PaymentSession = {
      ...paymentSession,
      status: "payment_verified",
      reviewStatus: "approved",
    };

    const activeCart = order.cartId.startsWith("cart-")
      ? await runtime.store.getScopedCart(order.cartId.slice(5))
      : await runtime.store.getCart();

    const result = await finalizeSuccessfulOrder(
      runtime,
      activeCart,
      approvedSession,
      order,
      approvedProof,
    );
    response.status(result.statusCode).json(result.body);
  }));

  router.post("/review-queue/:orderId/reject", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const {
      order,
      paymentSession,
      paymentProof: proof,
    } = await loadOrderWithPaymentArtifacts(String(request.params.orderId ?? "").trim());

    if (!order || !paymentSession || !proof) {
      response.status(404).json({ message: "Review queue item not found" });
      return;
    }

    const rejectedProof: PaymentProof = {
      ...proof,
      reviewStatus: "rejected",
      verificationResult: "mismatched",
      riskFlags: [...new Set([...proof.riskFlags, "admin_rejected"])],
      verifiedAt: nowIso(),
    };
    const rejectedSession: PaymentSession = {
      ...paymentSession,
      status: "rejected_proof",
      reviewStatus: "rejected",
    };
    const rejectedOrder: Order = {
      ...order,
      status: "rejected_proof",
      verificationStatus: "rejected_proof",
      verificationMessage: proof.riskFlags.includes(LATE_PROOF_AFTER_EXPIRY_FLAG)
        ? "Bukti bayar yang diunggah setelah session expired ditolak oleh admin."
        : "Pembayaran belum dapat dikonfirmasi setelah ditinjau admin.",
    };

    await runtime.store.releaseReservedInventoryForOrder(order.id);
    await Promise.all([
      runtime.store.savePaymentProof(rejectedProof),
      runtime.store.savePaymentSession(rejectedSession),
      persistOrder(runtime, rejectedOrder),
    ]);

    response.json({
      paymentProof: rejectedProof,
      paymentSession: rejectedSession,
      order: rejectedOrder,
    });
  }));

  router.post("/inventory", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const productId = String(request.body.productId ?? "");
    const email = String(request.body.email ?? "").trim();
    const password = String(request.body.password ?? "").trim();
    const inviteLink = String(request.body.inviteLink ?? "").trim();

    if (!productId || (!email && !inviteLink) || (!password && !inviteLink)) {
      response.status(400).json({ message: "productId and either login credentials or inviteLink are required" });
      return;
    }

    const products = await runtime.store.getProducts();
    const product = findProduct(products, productId);
    if (!product) {
      response.status(404).json({ message: "Product not found" });
      return;
    }

    const account: InventoryAccount = {
      id: createId("inventory"),
      productId,
      email,
      password,
      inviteLink: inviteLink || null,
      status: "available",
      reservedForOrderId: null,
      createdAt: nowIso(),
    };

    await runtime.store.saveInventoryAccount(account);
    response.status(201).json(account);
  }));

  router.post("/inventory/import", requireStockImportAccess, asyncHandler(async (request, response) => {
    const payload = extractImportedItems(request.body?.items ?? request.body);
    if (!Array.isArray(payload)) {
      response.status(400).json({ message: "items harus berupa array JSON stock." });
      return;
    }

    const importedItems = payload as ImportedStockItem[];
    const initialProducts = await runtime.store.getProducts();
    const nextProducts = [...initialProducts];
    const productSaveMap = new Map<string, Product>();
    const matchedProductIds = new Set<string>();
    const skippedProducts: string[] = [];
    const invalidAccounts: string[] = [];
    const upsertedAccounts = new Map<string, InventoryAccount>();
    const sharingOccurrenceByProductCredential = new Map<string, number>();
    const occurrenceByProductCredential = new Map<string, number>();
    const forcedProductByName = new Map<string, Product>();

    for (const item of importedItems) {
      const rawName = getImportedItemProductName(item);
      if (!rawName) {
        continue;
      }

      const importedPrice = readImportedPrice(item.harga);
      const importedBillingPeriod = readImportedBillingPeriod(item);
      const importedDescription =
        sanitizeImportedText(item.desk) ??
        sanitizeImportedText(item.descriptionText) ??
        sanitizeImportedText(item.deskripsi) ??
        sanitizeImportedText(item.description);
      const normalizedRawName = normalizeStockProductName(rawName);
      const forceCreateProduct = Boolean(item.forceCreateProduct);
      const explicitProductId = sanitizeImportedText(item.productId);
      let product: Product | null = null;

      if (!forceCreateProduct && explicitProductId) {
        product = nextProducts.find((entry) => entry.id === explicitProductId) ?? null;
      }

      if (!product && !forceCreateProduct) {
        product = resolveImportedProduct(nextProducts, rawName);
      }

      if (!product) {
        product = forcedProductByName.get(normalizedRawName) ?? null;
      }

      if (!product) {
        product = buildImportedProduct(
          rawName,
          importedPrice,
          importedBillingPeriod,
          importedDescription,
          nextProducts,
        );
        nextProducts.push(product);
        productSaveMap.set(product.id, product);
        if (forceCreateProduct) {
          forcedProductByName.set(normalizedRawName, product);
        }
      } else if ((importedPrice && importedPrice > 0) || importedBillingPeriod) {
        const updatedProduct: Product = {
          ...product,
          price: importedPrice && importedPrice > 0 ? importedPrice : product.price,
          compareAtPrice:
            Number(product.compareAtPrice) > 0
              ? product.compareAtPrice
              : importedPrice && importedPrice > 0
                ? Number((importedPrice * 1.15).toFixed(2))
                : product.compareAtPrice,
          resellerPrice:
            product.resellerPrice && product.resellerPrice > 0
              ? product.resellerPrice
              : importedPrice && importedPrice > 0
                ? Number((importedPrice * 0.92).toFixed(2))
                : product.resellerPrice,
          billingPeriod: importedBillingPeriod ?? product.billingPeriod,
          description: importedDescription ?? product.description,
        };
        productSaveMap.set(updatedProduct.id, updatedProduct);
        const productIndex = nextProducts.findIndex((entry) => entry.id === updatedProduct.id);
        if (productIndex >= 0) {
          nextProducts[productIndex] = updatedProduct;
        }
        product = updatedProduct;
      }

      matchedProductIds.add(product.id);
      const flatStructuredAccount = parseStructuredImportedAccount(item);
      const inviteLinkAccountEntries = buildInviteLinkAccountEntries(item);
      const accountEntries = Array.isArray(item.akun)
        ? item.akun
        : inviteLinkAccountEntries.length > 0
          ? inviteLinkAccountEntries
          : flatStructuredAccount
            ? [item]
            : [];
      const soldQuota = readImportedSoldCount(item);
      const allowDuplicateSharingAccounts =
        Boolean(item.allowDuplicateSharingAccounts) || isSharingAccountCategory(product.category);

      for (const [accountIndex, accountEntry] of accountEntries.entries()) {
        const parsed = parseImportedAccountEntry(accountEntry);
        if (!parsed) {
          invalidAccounts.push(`${rawName}: ${String(accountEntry ?? "").trim() || "(kosong)"}`);
          continue;
        }

        const accountIdentity = parsed.email || parsed.username || parsed.inviteLink || parsed.description || parsed.password;
        const sharingOccurrenceKey = `${product.id}::${parsed.dedupeKey}`;
        const occurrence =
          allowDuplicateSharingAccounts
            ? (sharingOccurrenceByProductCredential.get(sharingOccurrenceKey) ?? 0) + 1
            : (occurrenceByProductCredential.get(sharingOccurrenceKey) ?? 0) + 1;

        if (allowDuplicateSharingAccounts) {
          sharingOccurrenceByProductCredential.set(sharingOccurrenceKey, occurrence);
        } else {
          occurrenceByProductCredential.set(sharingOccurrenceKey, occurrence);
        }
        const occurrenceSuffix = occurrence > 1 ? `::${occurrence}` : "";
        const accountSecret = parsed.inviteLink || parsed.password || accountIdentity;
        const accountId = buildImportedInventoryId(
          product.id,
          `${accountIdentity}${occurrenceSuffix}`,
          accountSecret,
        );
        const shouldMarkAsDelivered = Boolean(parsed.soldAt) || accountIndex < soldQuota;
        upsertedAccounts.set(accountId, {
          id: accountId,
          productId: product.id,
          email: parsed.email,
          password: parsed.password,
          inviteLink: parsed.inviteLink,
          username: parsed.username,
          description: parsed.description,
          soldAt: shouldMarkAsDelivered ? parsed.soldAt ?? nowIso() : parsed.soldAt,
          status: shouldMarkAsDelivered ? "delivered" : "available",
          reservedForOrderId: null,
          createdAt: nowIso(),
        });
      }
    }
    const existingAccounts = await runtime.store.getInventoryAccountsByIds([...upsertedAccounts.keys()]);
    const existingById = new Map(existingAccounts.map((account) => [account.id, account] as const));
    const nextAccounts = [...upsertedAccounts.values()].map((account) => {
      const existingAccount = existingById.get(account.id);
      if (!existingAccount) {
        return account;
      }

      if (account.status === "delivered" && existingAccount.status === "available") {
        return {
          ...existingAccount,
          inviteLink: account.inviteLink ?? existingAccount.inviteLink ?? null,
          username: account.username ?? existingAccount.username ?? null,
          description: account.description ?? existingAccount.description ?? null,
          soldAt: account.soldAt ?? existingAccount.soldAt ?? nowIso(),
          status: "delivered" as const,
          reservedForOrderId: existingAccount.reservedForOrderId ?? null,
        };
      }

      return {
        ...existingAccount,
        inviteLink: account.inviteLink ?? existingAccount.inviteLink ?? null,
        username: account.username ?? existingAccount.username ?? null,
        description: account.description ?? existingAccount.description ?? null,
        soldAt: account.soldAt ?? existingAccount.soldAt ?? null,
      };
    });
    await Promise.all([...productSaveMap.values()].map((product) => runtime.store.saveProduct(product)));
    await runtime.store.upsertInventoryAccounts(nextAccounts);
    const stockSnapshots = await runtime.store.getStockSnapshots();
    const totalInventoryCount = stockSnapshots.reduce((sum, snapshot) => sum + snapshot.total, 0);

    response.status(201).json({
      importedProductCount: matchedProductIds.size,
      importedAccountCount: [...upsertedAccounts.values()].filter((account) => !existingById.has(account.id)).length,
      skippedProducts,
      invalidAccounts,
      totalInventoryCount,
      createdProductCount: [...productSaveMap.values()].filter(
        (product) => !initialProducts.some((entry) => entry.id === product.id),
      ).length,
      message:
        matchedProductIds.size > 0
          ? "Stock JSON berhasil diimport. Akun baru ditambahkan, akun sold ditandai delivered, dan stok lama tetap aman."
          : "Tidak ada data stock yang berhasil diimport.",
    });
  }));

  router.patch("/inventory/:id", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const [currentAccount] = await runtime.store.getInventoryAccountsByIds([String(request.params.id ?? "")]);

    if (!currentAccount) {
      response.status(404).json({ message: "Inventory account not found" });
      return;
    }

    const nextStatus = request.body.status as InventoryAccount["status"] | undefined;
    if (!nextStatus || !["available", "reserved", "delivered"].includes(nextStatus)) {
      response.status(400).json({ message: "Valid inventory status is required" });
      return;
    }

    const updatedAccount: InventoryAccount = {
      ...currentAccount,
      status: nextStatus,
      reservedForOrderId: nextStatus === "available" ? null : currentAccount.reservedForOrderId,
    };

    await runtime.store.saveInventoryAccount(updatedAccount);
    response.json(updatedAccount);
  }));

  router.delete("/inventory/:id", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const accountId = String(request.params.id ?? "");
    const [existingAccount] = await runtime.store.getInventoryAccountsByIds([accountId]);

    if (!existingAccount) {
      response.status(404).json({ message: "Inventory account not found" });
      return;
    }

    await runtime.store.deleteInventoryAccountsByIds([accountId]);
    response.json({ ok: true });
  }));

  router.post("/inventory/available-adjust", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const productId = String(request.body.productId ?? "").trim();
    const action = String(request.body.action ?? "").trim();
    const requestedCount = Number(request.body.count ?? 0);

    if (!productId) {
      response.status(400).json({ message: "productId is required" });
      return;
    }

    if (!["clear", "reduce"].includes(action)) {
      response.status(400).json({ message: "Valid action is required" });
      return;
    }

    if (action === "reduce" && (!Number.isFinite(requestedCount) || requestedCount <= 0)) {
      response.status(400).json({ message: "Count must be greater than 0 for reduce action" });
      return;
    }

    const result = await runtime.store.removeAvailableInventoryAccounts(
      productId,
      action === "reduce" ? { count: Math.floor(requestedCount) } : undefined,
    );

    response.json({
      ok: true,
      removedCount: result.removedCount,
      remainingAvailable: result.stockSnapshot.available,
      stockSnapshot: result.stockSnapshot,
    });
  }));

  // External Supplier API Management (Rofers, Preflix, VIP Supply)
  router.get("/suppliers", requireAdminPanelAccess, asyncHandler(async (_request, response) => {
    const suppliers = await runtime.store.getExternalSuppliers();
    response.json({
      suppliers: suppliers.map(toPublicExternalSupplier),
    });
  }));

  router.post("/suppliers", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const rawProvider = String(request.body?.provider ?? "").trim().toLowerCase();
    if (rawProvider !== "rofers" && rawProvider !== "preflix" && rawProvider !== "vipsupply") {
      response.status(400).json({ message: "Provider tidak valid. Pilih rofers, preflix, atau vipsupply." });
      return;
    }
    const provider = rawProvider as ExternalSupplierProvider;
    const name = sanitizePlainText(request.body?.name, { maxLength: 80 });
    if (!name) {
      response.status(400).json({ message: "Nama koneksi API wajib diisi." });
      return;
    }
    const baseUrl = sanitizePlainText(request.body?.baseUrl, { maxLength: 240 }) || DEFAULT_SUPPLIER_BASE_URLS[provider];
    if (!/^https?:\/\//i.test(baseUrl)) {
      response.status(400).json({ message: "Base URL harus diawali http:// atau https://." });
      return;
    }

    const existingList = await runtime.store.getExternalSuppliers();
    const requestedId = String(request.body?.id ?? "").trim();
    const existing = requestedId ? existingList.find((entry) => entry.id === requestedId) : null;
    const rawApiKey = String(request.body?.apiKey ?? "").trim();
    const apiKey = rawApiKey || existing?.apiKey || "";
    if (!apiKey) {
      response.status(400).json({ message: "API Key wajib diisi." });
      return;
    }
    const userId = sanitizePlainText(request.body?.userId, { maxLength: 120 }) || null;
    if (provider === "preflix" && !userId) {
      response.status(400).json({ message: "ID User (id_user) wajib diisi untuk API Preflix." });
      return;
    }

    const nextSupplier: ExternalSupplierConfig = {
      id: existing?.id || createId("sup"),
      name,
      provider,
      baseUrl,
      apiKey,
      userId,
      enabled: request.body?.enabled === undefined ? true : Boolean(request.body.enabled),
      updatedAt: nowIso(),
    };

    const nextList = existing
      ? existingList.map((entry) => (entry.id === existing.id ? nextSupplier : entry))
      : [...existingList, nextSupplier];

    await runtime.store.saveExternalSuppliers(nextList);
    response.status(existing ? 200 : 201).json({
      supplier: toPublicExternalSupplier(nextSupplier),
      suppliers: nextList.map(toPublicExternalSupplier),
    });
  }));

  router.delete("/suppliers/:id", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const supplierId = String(request.params.id ?? "").trim();
    const existingList = await runtime.store.getExternalSuppliers();
    const nextList = existingList.filter((entry) => entry.id !== supplierId);
    if (nextList.length === existingList.length) {
      response.status(404).json({ message: "Supplier API tidak ditemukan." });
      return;
    }
    await runtime.store.saveExternalSuppliers(nextList);
    response.json({ ok: true, suppliers: nextList.map(toPublicExternalSupplier) });
  }));

  router.post("/suppliers/:id/test", requireAdminPanelAccess, asyncHandler(async (request, response) => {
    const supplierId = String(request.params.id ?? "").trim();
    const suppliers = await runtime.store.getExternalSuppliers();
    const supplier = suppliers.find((entry) => entry.id === supplierId);
    if (!supplier) {
      response.status(404).json({ message: "Supplier API tidak ditemukan." });
      return;
    }
    const result = await testExternalSupplierConnection(supplier);
    response.status(result.ok ? 200 : 400).json(result);
  }));

  router.get("/suppliers/:id/products", requireAdminPanelAccess, asyncHandler(async (request, response) => {
    const supplierId = String(request.params.id ?? "").trim();
    const query = sanitizePlainText(request.query.q, { maxLength: 80 });
    const forceRefresh = request.query.refresh === "1" || request.query.refresh === "true";
    const suppliers = await runtime.store.getExternalSuppliers();
    const supplier = suppliers.find((entry) => entry.id === supplierId);
    if (!supplier) {
      response.status(404).json({ message: "Supplier API tidak ditemukan." });
      return;
    }
    const result = await fetchExternalSupplierProducts(supplier, query, { forceRefresh });
    if (!result.ok) {
      response.status(400).json({ message: result.message });
      return;
    }
    response.json({ products: result.products, cached: result.cached });
  }));

  router.post("/suppliers/:id/import-product", requireOwnerAdminAccess, asyncHandler(async (request, response) => {
    const supplierId = String(request.params.id ?? "").trim();
    const suppliers = await runtime.store.getExternalSuppliers();
    const supplier = suppliers.find((entry) => entry.id === supplierId);
    if (!supplier) {
      response.status(404).json({ message: "Supplier API tidak ditemukan." });
      return;
    }

    const apiProductId = sanitizePlainText(request.body?.apiProductId, { maxLength: 120 });
    const name = sanitizePlainText(request.body?.name, { maxLength: 140 });
    const category = sanitizePlainText(request.body?.category, { maxLength: 60 }) || "Digital";
    const costPrice = Math.max(0, Math.round(Number(request.body?.costPrice ?? 0) || 0));
    const sellPrice = Math.max(0, Math.round(Number(request.body?.price ?? 0) || 0));
    const stockCount = Math.max(0, Math.floor(Number(request.body?.stock ?? 0) || 0));

    if (!apiProductId || !name || sellPrice <= 0) {
      response.status(400).json({ message: "ID produk supplier, nama, dan harga jual valid wajib diisi." });
      return;
    }

    const products = await runtime.store.getProducts();
    const existing = products.find(
      (p) => p.stockSource === "api" && p.apiSupplierId === supplier.id && p.apiProductId === apiProductId,
    );

    const nextProduct: Product = existing
      ? {
          ...existing,
          name,
          category,
          price: sellPrice,
          costPrice,
          modal: costPrice,
          compareAtPrice: Math.max(existing.compareAtPrice, sellPrice),
          stockSource: "api",
          apiSupplierId: supplier.id,
          apiProductId,
          stockCount: Math.max(stockCount, 1),
          stockStatus: stockCount > 3 ? "ready" : "limited",
          active: true,
        }
      : {
          id: createId("prod"),
          name,
          category,
          sellerName: "Nexora Store",
          active: true,
          price: sellPrice,
          costPrice,
          modal: costPrice,
          compareAtPrice: sellPrice,
          billingPeriod: "1 Bulan",
          deliverySpeed: "Instan otomatis",
          stockStatus: stockCount > 3 ? "ready" : "limited",
          stockCount: Math.max(stockCount, 1),
          rating: 4.9,
          reviewCount: 0,
          purchaseCount: 0,
          resellerPrice: null,
          featured: false,
          highlight: `Stok otomatis via ${supplier.name}`,
          iconKey: "package",
          productLogoUrl: null,
          description: `${name} diproses otomatis setelah pembayaran lunas.`,
          outputDescription: null,
          stockSource: "api",
          apiSupplierId: supplier.id,
          apiProductId,
        };

    await runtime.store.saveProduct(nextProduct);
    response.status(existing ? 200 : 201).json({
      ok: true,
      updated: Boolean(existing),
      product: nextProduct,
    });
  }));

  return router;
}
