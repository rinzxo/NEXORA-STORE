import type {
  Cart,
  CartItem,
  AuthenticatedUser,
  ExternalSupplierConfig,
  InventoryAccount,
  Order,
  PaymentSandboxConfig,
  PaymentProof,
  PaymentSession,
  Product,
  QrisSource,
  HomeCmsConfig,
  RuntimeMode,
  StockSnapshot,
  UserProfile,
  UserRole,
  Voucher,
} from "../types";

export type AppState = {
  cart: Cart;
  products: Product[];
  qrisSources: QrisSource[];
  inventoryAccounts: InventoryAccount[];
  orders: Order[];
  paymentSessions: PaymentSession[];
  paymentProofs: PaymentProof[];
  vouchers: Voucher[];
};

export type DataStoreMode = RuntimeMode;

export type DataStore = {
  mode: DataStoreMode;
  getState(): Promise<AppState>;
  getProducts(): Promise<Product[]>;
  getProductsByIds(ids: string[]): Promise<Product[]>;
  getQrisSources(): Promise<QrisSource[]>;
  getCart(): Promise<Cart>;
  getScopedCart(scopeKey: string): Promise<Cart>;
  getOrders(): Promise<Order[]>;
  getRecentOrders(limit: number): Promise<Order[]>;
  getOrdersPage(options: {
    offset?: number;
    limit?: number;
    status?: string;
    hideUnpaid?: boolean;
    dateFromIso?: string | null;
    dateToIso?: string | null;
  }): Promise<Order[]>;
  getPaymentSessions(): Promise<PaymentSession[]>;
  getPaymentProofs(): Promise<PaymentProof[]>;
  getPaymentProofsByReviewStatus(reviewStatus: PaymentProof["reviewStatus"]): Promise<PaymentProof[]>;
  getPaymentSessionByGatewayReference(gatewayReference: string): Promise<PaymentSession | null>;
  getPaymentSessionsByOrderIds(orderIds: string[]): Promise<PaymentSession[]>;
  getOrdersByIds(orderIds: string[]): Promise<Order[]>;
  getOrdersByStatus(status: Order["status"]): Promise<Order[]>;
  getOrdersByCustomerUserId(customerUserId: string): Promise<Order[]>;
  getOrdersByGuestKey(guestKey: string): Promise<Order[]>;
  getOrderById(id: string): Promise<Order | null>;
  getOrderByPaymentSessionId(paymentSessionId: string): Promise<Order | null>;
  getOrderByArchivedGatewayReference(gatewayReference: string): Promise<Order | null>;
  getPaymentSessionById(id: string): Promise<PaymentSession | null>;
  getPaymentProofById(id: string): Promise<PaymentProof | null>;
  getPaymentProofByOrderId(orderId: string): Promise<PaymentProof | null>;
  getOrderCount(): Promise<number>;
  getOrderCountByStatus(status: Order["status"]): Promise<number>;
  getVisitorCount(): Promise<number>;
  getPaymentSandboxConfig(): Promise<PaymentSandboxConfig>;
  getHomeCmsConfig(): Promise<HomeCmsConfig>;
  getExternalSuppliers(): Promise<ExternalSupplierConfig[]>;
  getUserProfile(uid: string): Promise<UserProfile | null>;
  getUserProfileAnyMode(uid: string): Promise<UserProfile | null>;
  getUserProfileByEmail(email: string): Promise<UserProfile | null>;
  getStockSnapshots(): Promise<StockSnapshot[]>;
  getInventoryAccounts(): Promise<InventoryAccount[]>;
  getInventoryAccountsByIds(ids: string[]): Promise<InventoryAccount[]>;
  getReservedInventoryForOrder(orderId: string): Promise<InventoryAccount[]>;
  getVouchers(): Promise<Voucher[]>;
  setCart(cart: Cart): Promise<void>;
  setScopedCart(scopeKey: string, cart: Cart): Promise<void>;
  saveProduct(product: Product): Promise<void>;
  deleteProduct(productId: string): Promise<void>;
  saveQrisSource(qrisSource: QrisSource): Promise<void>;
  saveInventoryAccount(account: InventoryAccount): Promise<void>;
  deleteInventoryAccountsByProductId(productId: string): Promise<void>;
  deleteInventoryAccountsByIds(ids: string[]): Promise<void>;
  removeAvailableInventoryAccounts(
    productId: string,
    options?: {
      count?: number;
    },
  ): Promise<{
    removedCount: number;
    stockSnapshot: StockSnapshot;
  }>;
  saveOrder(order: Order): Promise<void>;
  deleteOrder(orderId: string): Promise<void>;
  savePaymentSession(session: PaymentSession): Promise<void>;
  deletePaymentSession(sessionId: string): Promise<void>;
  savePaymentProof(proof: PaymentProof): Promise<void>;
  saveInventoryAccounts(accounts: InventoryAccount[]): Promise<void>;
  upsertInventoryAccounts(accounts: InventoryAccount[]): Promise<void>;
  reserveInventoryForOrder(
    orderId: string,
    items: CartItem[],
  ): Promise<
    | { ok: true; accounts: InventoryAccount[] }
    | { ok: false; message: string }
  >;
  commitReservedInventoryForOrder(orderId: string): Promise<InventoryAccount[]>;
  releaseReservedInventoryForOrder(orderId: string): Promise<void>;
  savePaymentSandboxConfig(config: PaymentSandboxConfig): Promise<void>;
  saveHomeCmsConfig(config: HomeCmsConfig): Promise<void>;
  saveExternalSuppliers(suppliers: ExternalSupplierConfig[]): Promise<void>;
  saveVoucher(voucher: Voucher): Promise<void>;
  deleteVoucher(voucherId: string): Promise<void>;
  incrementVisitorCount(): Promise<number>;
  saveUserProfile(profile: UserProfile): Promise<void>;
  setUserRole(
    uid: string,
    role: UserRole,
    options?: {
      resellerActivatedAt?: string | null;
      resellerExpiresAt?: string | null;
    },
  ): Promise<UserProfile>;
  setUserRoleByEmail(
    email: string,
    role: UserRole,
    options?: {
      resellerActivatedAt?: string | null;
      resellerExpiresAt?: string | null;
    },
  ): Promise<UserProfile>;
  claimInventoryForOrder(
    orderId: string,
    items: CartItem[],
  ): Promise<
    | {
        ok: true;
        credentials: {
          productId: string;
          email: string;
          password: string;
          inviteLink?: string | null;
          username?: string | null;
          description?: string | null;
          soldAt?: string | null;
        }[];
      }
    | { ok: false; message: string }
  >;
};

export type MailPayload = {
  to: string;
  subject: string;
  html: string;
};

export type Mailer = {
  send(payload: MailPayload): Promise<void>;
};

export type AccountReleasePayload = {
  productName: string;
};

export type AccountReleaseSuccess = {
  ok: true;
  account: string;
};

export type AccountReleaseFailure = {
  ok: false;
  message: string;
  reason: "bot_unreachable" | "out_of_stock";
};

export type AccountReleaser = {
  releaseAccount(payload: AccountReleasePayload): Promise<AccountReleaseSuccess | AccountReleaseFailure>;
};

export type QrisGenerationPayload = {
  orderId: string;
  amount: number;
  merchantPan: string;
  provider: string;
  sourceQrPayload: string;
};

export type QrisGenerationResult = {
  gatewayReference: string;
  amount: number;
  uniqueCode: number;
  qrPayload: string;
  qrImageDataUrl: string;
  paymentUrl?: string | null;
  statusUrl?: string | null;
  expiresAt: string;
};

export type QrisProvider = {
  generateDynamicQris(payload: QrisGenerationPayload): Promise<QrisGenerationResult>;
};

export type PaymentGatewayProvider = "manual_qris" | "sayabayar" | "pakasir" | "kitapay";

export type PaymentGatewayCreatePayload = {
  orderId: string;
  amount: number;
  baseAmount: number;
  customerName: string | null;
  customerEmail: string;
  customerWhatsapp: string | null;
  description: string;
  mode: DataStoreMode;
};

export type PaymentGatewayCreateResult = {
  provider: PaymentGatewayProvider;
  gatewayReference: string;
  amount: number;
  gatewayAmount?: number;
  uniqueCode: number;
  qrPayload: string;
  qrImageDataUrl: string;
  paymentUrl: string | null;
  statusUrl: string | null;
  expiresAt: string;
  rawResponse?: unknown;
};

export type PaymentGatewayStatusResult = {
  provider: PaymentGatewayProvider;
  gatewayReference: string | null;
  orderId: string | null;
  amount?: number | null;
  paid: boolean;
  expired: boolean;
  status: string | null;
  rawResponse?: unknown;
};

export type PaymentGateway = {
  provider: PaymentGatewayProvider;
  isEnabled(): boolean;
  estimateFee?(baseAmount: number): Promise<{
    baseAmount: number;
    serviceFee: number;
    payableAmount: number;
  }>;
  createPayment(payload: PaymentGatewayCreatePayload): Promise<PaymentGatewayCreateResult>;
  checkStatus?(session: PaymentSession, options?: { amount?: number | null }): Promise<PaymentGatewayStatusResult | null>;
  parseWebhook?(payload: unknown, headers: Record<string, string | string[] | undefined>): PaymentGatewayStatusResult;
};

export type OcrResult = {
  extractedText: string;
  extractedMerchantPan: string | null;
  detectedAmount: number | null;
  detectedMerchantName: string | null;
  detectedMerchantCity: string | null;
  detectedTimestamp: string | null;
  detectedReference: string | null;
  diagnostics?: OcrDiagnostics;
};

export type OcrExtractionHints = {
  expectedAmount?: number | null;
  expectedMerchantName?: string | null;
  expectedMerchantCity?: string | null;
  expectedMerchantPan?: string | null;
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

export type OcrService = {
  extractFromProof(imageDataUrl: string, fileName: string, hints?: OcrExtractionHints): Promise<OcrResult>;
  extractFromQrisImage(imageDataUrl: string): Promise<OcrResult>;
};
