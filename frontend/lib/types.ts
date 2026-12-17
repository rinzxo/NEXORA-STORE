export type Category = {
  id: string;
  name: string;
  slug: string;
};

export type StoreMode = "production" | "sandbox";
export type UserRole = "owner" | "developer" | "stocker" | "reseller" | "customer";
export type ViewerRole = UserRole | "guest";
export type PaymentGatewayProvider = "manual_qris" | "sayabayar" | "pakasir" | "kitapay" | "deposit";

export type Product = {
  id: string;
  name: string;
  category: string;
  sellerName: string;
  active?: boolean;
  price: number;
  costPrice?: number | null;
  modal?: number | null;
  compareAtPrice: number;
  billingPeriod: string;
  deliverySpeed: string;
  stockStatus: "ready" | "limited";
  stockCount: number;
  rating: number;
  reviewCount: number;
  purchaseCount: number;
  resellerPrice?: number | null;
  featured: boolean;
  highlight: string;
  iconKey: string;
  productLogoUrl?: string | null;
  description: string;
  outputDescription?: string | null;
  stockSource?: "database" | "api";
  apiSupplierId?: string | null;
  apiProductId?: string | null;
};

export type ExternalSupplierProvider = "rofers" | "preflix" | "vipsupply";

export type ExternalSupplierPublicConfig = {
  id: string;
  name: string;
  provider: ExternalSupplierProvider;
  baseUrl: string;
  userId?: string | null;
  enabled: boolean;
  hasApiKey: boolean;
  apiKeyPreview: string;
  updatedAt: string;
};

export type ExternalSupplierProduct = {
  id: string;
  name: string;
  category: string;
  price: number;
  stock: number;
};

export type CartItem = {
  id: string;
  productId: string;
  quantity: number;
  lineTotal: number;
  product: Product;
};

export type Cart = {
  id: string;
  items: CartItem[];
  subtotal: number;
  serviceFee: number;
  total: number;
};

export type QrisSource = {
  id: string;
  imageDataUrl: string;
  merchantName: string;
  merchantPan: string;
  sourceMerchantPan: string;
  previewMerchantPan: string;
  merchantPanCandidates: string[];
  provider: string;
  active: boolean;
  qrPayload: string;
  previewQrPayload: string;
  createdAt: string;
};

export type InventoryAccount = {
  id: string;
  productId: string;
  email: string;
  password: string;
  inviteLink?: string | null;
  username?: string | null;
  description?: string | null;
  soldAt?: string | null;
  status: "available" | "reserved" | "delivered";
  reservedForOrderId: string | null;
  createdAt: string;
};

export type StockSnapshot = {
  productId: string;
  available: number;
  reserved: number;
  delivered: number;
  total: number;
  updatedAt: string;
};

export type VoucherType = "fixed" | "percentage";

export type Voucher = {
  id: string;
  code: string;
  description: string | null;
  type: VoucherType;
  value: number;
  minSubtotal: number;
  maxDiscount: number | null;
  usageLimit: number | null;
  usedCount: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PaymentProof = {
  id: string;
  orderId: string;
  imageDataUrl: string;
  fileName: string;
  extractedMerchantPan: string | null;
  extractedText: string;
  proofDetectedAmount: number | null;
  proofDetectedMerchantName: string | null;
  proofDetectedMerchantCity: string | null;
  proofDetectedTimestamp: string | null;
  proofDetectedReference: string | null;
  riskFlags: string[];
  reviewStatus: "pending" | "auto_verified" | "needs_review" | "rejected" | "approved";
  verificationResult: "pending" | "matched" | "needs_review" | "mismatched" | "approved";
  ocrDiagnostics?: OcrDiagnostics | null;
  createdAt: string;
  verifiedAt?: string | null;
};

export type OcrFieldSource = {
  value: string | number | null;
  source: string;
  confidence: "high" | "medium" | "low";
};

export type OcrDiagnostics = {
  languages: string;
  variantCount: number;
  bestVariant: string;
  bestConfidence: number;
  fieldSources: {
    amount?: OcrFieldSource;
    merchantName?: OcrFieldSource;
    merchantCity?: OcrFieldSource;
    merchantPan?: OcrFieldSource;
    timestamp?: OcrFieldSource;
    reference?: OcrFieldSource;
  };
  candidateSummaries: Array<{
    variant: string;
    psm: string;
    confidence: number;
    score: number;
    detectedAmount: number | null;
    detectedMerchantName: string | null;
    extractedMerchantPan: string | null;
    detectedReference: string | null;
  }>;
  notes: string[];
};

export type PaymentSession = {
  id: string;
  cartId: string;
  orderId: string;
  qrisSourceId: string;
  paymentGateway?: PaymentGatewayProvider;
  gatewayReference: string;
  gatewayStatus?: string | null;
  gatewayPaymentUrl?: string | null;
  gatewayStatusUrl?: string | null;
  voucherId: string | null;
  voucherCode: string | null;
  subtotalAmount: number;
  discountAmount: number;
  baseAmount: number;
  serviceFee: number;
  amount: number;
  gatewayAmount?: number;
  uniqueCode: number;
  qrImageDataUrl: string;
  qrPayload: string;
  expiresAt: string;
  status:
    | "awaiting_payment"
    | "proof_uploaded"
    | "ocr_checking"
    | "payment_verified"
    | "needs_review"
    | "rejected_proof"
    | "failed_verification"
    | "expired";
  expectedAmount: number;
  expectedMerchantPan: string;
  expectedMerchantName: string;
  expectedMerchantCity: string;
  reviewStatus: "pending" | "auto_verified" | "needs_review" | "rejected" | "approved";
  createdAt: string;
  mode?: StoreMode;
  customerUserId?: string | null;
  guestCartKey?: string | null;
};

export type PaymentSessionArchive = Omit<PaymentSession, "gatewayPaymentUrl" | "gatewayStatusUrl" | "qrImageDataUrl" | "qrPayload"> & {
  archivedAt: string;
};

export type DeliveredCredential = {
  productId: string;
  email: string;
  password: string;
  inviteLink?: string | null;
  username?: string | null;
  description?: string | null;
  soldAt?: string | null;
};

export type DeliveredAccount = {
  productId: string;
  account: string;
};

export type ProductRating = {
  productId: string;
  rating: number;
  createdAt: string;
};

export type UserProfileStatus = "active" | "disabled";

export type AuthenticatedUser = {
  uid: string;
  email: string;
  displayName: string | null;
  whatsappNumber: string | null;
  role: UserRole;
  resellerActivatedAt?: string | null;
  resellerExpiresAt?: string | null;
  depositBalance?: number;
  status: UserProfileStatus;
};

export type Order = {
  id: string;
  cartId: string;
  createdAt: string;
  customerName: string | null;
  customerEmail: string;
  customerWhatsapp: string | null;
  customerUserId?: string | null;
  guestCartKey?: string | null;
  paymentMethod: "QRIS" | "DEPOSIT";
  paymentSessionId: string | null;
  qrisSourceId: string | null;
  proofId: string | null;
  voucherId: string | null;
  voucherCode: string | null;
  subtotal: number;
  discountAmount: number;
  total: number;
  items: CartItem[];
  status:
    | "cart_active"
    | "awaiting_payment"
    | "proof_uploaded"
    | "ocr_checking"
    | "payment_verified"
    | "needs_review"
    | "delivery_in_progress"
    | "success"
    | "refund"
    | "rejected_proof"
    | "failed_verification"
    | "expired";
  verificationStatus:
    | "pending_payment"
    | "proof_uploaded"
    | "ocr_checking"
    | "payment_verified"
    | "needs_review"
    | "refunded"
    | "rejected_proof"
    | "failed_verification";
  deliveryStatus: "queued" | "delivery_in_progress" | "delivered" | "unavailable";
  deliveryEmail: string | null;
  deliveredAccounts: DeliveredAccount[];
  deliveredCredentials: DeliveredCredential[];
  productRatings: ProductRating[];
  emailSentAt: string | null;
  verificationMessage: string | null;
  salesChannel?: "public" | "reseller";
  orderType?: "product_purchase" | "reseller_upgrade" | "reseller_deposit";
  resellerDurationDays?: number | null;
  depositTopUpAmount?: number | null;
  depositCreditedAt?: string | null;
  depositDeductedAmount?: number | null;
  depositRefundedAt?: string | null;
  paymentSessionArchive?: PaymentSessionArchive | null;
  mode?: StoreMode;
};

export type PaymentSandboxConfig = {
  enabled: boolean;
  updatedAt: string | null;
};

export type HomeCmsStatsConfig = {
  orderCount: number | null;
  productCount: number | null;
  activeCategoryCount: number | null;
};

export type HomeCmsHeroConfig = {
  eyebrow: string;
  title: string;
  copy: string;
  primaryCtaLabel: string;
  primaryCtaHref: string;
  secondaryCtaLabel: string;
  secondaryCtaHref: string;
  imageUrl: string | null;
  imageUrls?: string[];
};

export type HomeCmsPromoBannerConfig = {
  enabled: boolean;
  title: string;
  imageUrl: string | null;
  targetHref: string;
};

export type HomeCmsOfferBannerConfig = {
  enabled: boolean;
  imageUrl: string | null;
  targetHref: string;
};

export type HomeCmsSupportConfig = {
  whatsappEnabled: boolean;
  whatsappLabel: string;
  whatsappHref: string;
  helpLabel: string;
  helpHref: string;
  helpText: string;
};

export type HomeCmsFooterConfig = {
  copyrightText: string;
  poweredByLabel: string;
  poweredByHref: string;
  instagramUrl: string;
  linkedinUrl: string;
  tiktokUrl: string;
  visitorLabel: string;
};

export type HomeCmsResellerUpgradeConfig = {
  enabled: boolean;
  title: string;
  copy: string;
  price: number | null;
  durationDays: number | null;
};

export type HomeCmsLeaderboardRewardConfig = {
  rank1VoucherValue: number;
  rank2VoucherValue: number;
  rank3VoucherValue: number;
  rank4To10VoucherValue: number;
  rank1ProductId: string | null;
  rank2ProductId: string | null;
  rank3ProductId: string | null;
  rank4To10ProductId: string | null;
  
  allTimeRank1VoucherValue: number;
  allTimeRank2VoucherValue: number;
  allTimeRank3VoucherValue: number;
  allTimeRank4To10VoucherValue: number;
  allTimeRank1ProductId: string | null;
  allTimeRank2ProductId: string | null;
  allTimeRank3ProductId: string | null;
  allTimeRank4To10ProductId: string | null;
};

export type HomeCmsConfig = {
  hero: HomeCmsHeroConfig;
  stats: HomeCmsStatsConfig;
  promoBanner: HomeCmsPromoBannerConfig;
  offerBanner?: HomeCmsOfferBannerConfig;
  support: HomeCmsSupportConfig;
  footer: HomeCmsFooterConfig;
  resellerUpgrade: HomeCmsResellerUpgradeConfig;
  leaderboardReward?: HomeCmsLeaderboardRewardConfig;
  updatedAt: string | null;
};

export type AdminRevenueSummary = {
  successfulOrderCount: number;
  resellerTransactionCount: number;
  resellerTransactionDeduction: number;
  grossRevenue: number;
  revenueAfterResellerDeduction: number;
  totalProductCost: number;
  grossProfit: number;
  policyFee: number;
  netProfit: number;
};

export type FinancePeriodOption = {
  key: string;
  label: string;
  description: string;
  periodType: "month" | "fortnight";
};

export type AdminStatusCounts = {
  pendingReviewCount: number;
  awaitingPaymentCount: number;
  activePaymentSourceCount: number;
  totalAvailableStock: number;
};

export type AdminTransactionSummary = {
  id: string;
  createdAt: string;
  customerName: string | null;
  customerEmail: string;
  customerWhatsapp: string | null;
  total: number;
  status: Order["status"];
  verificationStatus: Order["verificationStatus"];
  deliveryStatus: Order["deliveryStatus"];
  salesChannel?: Order["salesChannel"];
  orderType?: Order["orderType"];
  paymentMethod?: Order["paymentMethod"];
  itemCount: number;
  itemPreview: Array<{
    productName: string;
    quantity: number;
    lineTotal: number;
  }>;
  hasReviewQueueItem: boolean;
};

export type ReviewQueueSummaryItem = {
  orderId: string;
  customerEmail: string;
  createdAt: string;
  expectedAmount: number;
  reviewStatus: PaymentProof["reviewStatus"];
  verificationMessage: string | null;
  hasImage: boolean;
};

export type ReviewQueueDetail = ReviewQueueItem;

export type StockPreviewItem = {
  productId: string;
  productName: string;
  available: number;
  reserved: number;
  delivered: number;
  total: number;
};

export type AdminFinanceBootstrap = {
  overallRevenueSummary: AdminRevenueSummary;
  financePeriodOptions: {
    months: FinancePeriodOption[];
    fortnights: FinancePeriodOption[];
  };
  statusCounts: AdminStatusCounts;
  reviewQueuePreview: ReviewQueueSummaryItem[];
  recentTransactionPreview: AdminTransactionSummary[];
  stockPreview: StockPreviewItem[];
  updatedAt: string | null;
};

export type AdminStockBootstrap = {
  products: Product[];
  stockSnapshots: StockSnapshot[];
};

export type AdminTransactionsBootstrap = {
  transactionSummaries: AdminTransactionSummary[];
  transactionDetails: AdminTransactionDetail[];
  reviewQueueSummaries: ReviewQueueSummaryItem[];
  qrisSourceSummaries: QrisSource[];
  statusCounts: AdminStatusCounts;
  stockPreview: StockPreviewItem[];
};

export type AdminCmsBootstrap = {
  products: Product[];
  vouchers: Voucher[];
  paymentSandboxConfig: PaymentSandboxConfig;
  homeCms: HomeCmsConfig;
};

export type AdminTransactionDetail = {
  order: Order;
  paymentSession: PaymentSession | null;
  paymentProof: PaymentProof | null;
};

export type AdminBootstrap = {
  qrisSources?: QrisSource[];
  stockSnapshots?: StockSnapshot[];
  products: Product[];
  vouchers?: Voucher[];
  reviewQueue?: ReviewQueueItem[];
  transactions?: Order[];
  revenueSummary: AdminRevenueSummary;
  paymentSandboxConfig: PaymentSandboxConfig;
  homeCms: HomeCmsConfig;
};

export type VoucherPreview = {
  voucher: Voucher;
  subtotal: number;
  discountAmount: number;
  discountedSubtotal: number;
};

export type CheckoutPaymentPreview = {
  paymentGateway: PaymentGatewayProvider;
  paymentMethod?: "QRIS" | "DEPOSIT";
  depositBalance?: number;
  sufficientDeposit?: boolean;
  voucher: Voucher | null;
  voucherCode: string | null;
  subtotal: number;
  discountAmount: number;
  discountedSubtotal: number;
  baseAmount: number;
  serviceFee: number;
  uniqueCode: number;
  total: number;
};

export type StorefrontBootstrap = {
  categories: Category[];
  products: Product[];
  cart: Cart;
  viewerRole: ViewerRole;
  stats: {
    orderCount: number;
    productCount: number;
    activeCategoryCount: number;
    visitorCount: number;
  };
  homeCms: HomeCmsConfig;
};

export type ReviewQueueItem = {
  paymentProof: PaymentProof;
  paymentSession: PaymentSession;
  order: Order;
};

export type LeaderboardPeriod = "monthly" | "alltime";

export type LeaderboardEntry = {
  rank: number;
  userId: string;
  displayName: string;
  totalSpent: number;
  orderCount: number;
};

export type UserLeaderboardStatus = {
  rank: number | null;
  totalSpent: number;
  orderCount: number;
  gapToNext: number;
  gapToTop3: number;
};

export type LeaderboardResponse = {
  ok: boolean;
  period: LeaderboardPeriod;
  entries: LeaderboardEntry[];
  userStatus: UserLeaderboardStatus | null;
};
