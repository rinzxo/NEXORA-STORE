import { normalizeOrder } from "../lib/order-state";
import { nowIso } from "../lib/utils";
import type { AdminRevenueSummary, FinancePeriodOption, Order, RuntimeMode } from "../types";

const JAKARTA_DATE_PARTS_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const MONTH_LABEL_FORMATTER = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  month: "long",
  year: "numeric",
});

const RESELLER_TRANSACTION_DEDUCTION = 0;
const POLICY_RATE = 0.2;
const DEFAULT_ADMIN_FINANCE_START_AT = "2026-05-27T05:13:00.000Z";

export const EMPTY_ADMIN_REVENUE_SUMMARY: AdminRevenueSummary = {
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

export type AdminRevenuePeriodType = "month" | "fortnight";

export type AdminFinanceSummaryDocument = {
  overallRevenueSummary: AdminRevenueSummary;
  availableMonthKeys: string[];
  availableFortnightKeys: string[];
  updatedAt: string | null;
  stale?: boolean;
  staleAt?: string | null;
  staleReason?: string | null;
};

function parseAdminFinanceStartAt() {
  const rawValue = String(process.env.ADMIN_FINANCE_START_AT ?? DEFAULT_ADMIN_FINANCE_START_AT).trim();
  if (!rawValue) {
    return null;
  }

  const parsed = new Date(rawValue);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
}

const ADMIN_FINANCE_START_AT_MS = parseAdminFinanceStartAt();

function getJakartaDateParts(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  const values = JAKARTA_DATE_PARTS_FORMATTER
    .formatToParts(parsed)
    .reduce<Record<string, string>>((result, part) => {
      if (part.type !== "literal") {
        result[part.type] = part.value;
      }
      return result;
    }, {});

  const year = Number(values.year);
  const month = Number(values.month);
  const day = Number(values.day);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }

  return {
    year,
    month,
    day,
  };
}

function getMonthKeyFromCreatedAt(value: string) {
  const parts = getJakartaDateParts(value);
  if (!parts) {
    return null;
  }

  return `${parts.year}-${String(parts.month).padStart(2, "0")}`;
}

function getFortnightKeyFromCreatedAt(value: string) {
  const parts = getJakartaDateParts(value);
  if (!parts) {
    return null;
  }

  const half = parts.day <= 14 ? "f1" : "f2";
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${half}`;
}

function isInsideAdminFinanceWindow(order: Order) {
  if (ADMIN_FINANCE_START_AT_MS == null) {
    return true;
  }

  const createdAtMs = new Date(order.createdAt).getTime();
  return Number.isFinite(createdAtMs) && createdAtMs >= ADMIN_FINANCE_START_AT_MS;
}

function getFinanceEligibleSuccessfulOrders(orders: Order[]) {
  return orders
    .map((order) => normalizeOrder(order))
    .filter(
      (order) =>
        order.status === "success" &&
        order.orderType !== "reseller_deposit" &&
        isInsideAdminFinanceWindow(order),
    );
}

function formatMonthLabel(key: string) {
  const [yearText, monthText] = key.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return key;
  }

  return MONTH_LABEL_FORMATTER.format(new Date(Date.UTC(year, month - 1, 1)));
}

function formatFortnightLabel(key: string) {
  const [yearText, monthText, halfText] = key.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return key;
  }

  const baseLabel = MONTH_LABEL_FORMATTER.format(new Date(Date.UTC(year, month - 1, 1)));
  return halfText === "f1" ? `1-14 ${baseLabel}` : `15-akhir ${baseLabel}`;
}

function buildFinanceComparableSnapshot(order: Order | null | undefined) {
  if (
    !order ||
    order.status !== "success" ||
    order.orderType === "reseller_deposit" ||
    !isInsideAdminFinanceWindow(order)
  ) {
    return { success: false };
  }

  return {
    success: true,
    createdAt: String(order.createdAt ?? ""),
    subtotal: Number(order.subtotal ?? 0),
    discountAmount: Number(order.discountAmount ?? 0),
    salesChannel: order.salesChannel ?? null,
    orderType: order.orderType ?? null,
    items: [...order.items]
      .map((item) => ({
        productId: item.productId,
        quantity: Math.max(0, Number(item.quantity ?? 0)),
        lineTotal: Number(item.lineTotal ?? 0),
        costPrice: Math.max(0, Number(item.product?.costPrice ?? item.product?.modal ?? 0)),
        price: Number(item.product?.price ?? 0),
        resellerPrice: Number(item.product?.resellerPrice ?? 0),
      }))
      .sort((left, right) =>
        JSON.stringify(left).localeCompare(JSON.stringify(right)),
      ),
  };
}

function isResellerTransaction(order: Order) {
  if (order.salesChannel === "reseller") {
    return true;
  }

  if (order.orderType === "reseller_upgrade") {
    return false;
  }

  return order.items.length > 0 && order.items.every((item) => {
    const resellerPrice = Number(item.product?.resellerPrice ?? 0);
    return resellerPrice > 0 && Number(item.product?.price ?? 0) === resellerPrice;
  });
}

export function buildRevenueSummaryFromOrders(orders: Order[]): AdminRevenueSummary {
  const successfulOrders = getFinanceEligibleSuccessfulOrders(orders);
  const resellerTransactions = successfulOrders.filter((order) => isResellerTransaction(order));
  const resellerTransactionDeduction = 0;
  const grossRevenue = Number(
    successfulOrders.reduce((sum, order) => (
      sum + Math.max(0, Number(order.subtotal ?? 0) - Number(order.discountAmount ?? 0))
    ), 0).toFixed(2),
  );
  const revenueAfterResellerDeduction = grossRevenue;
  const totalProductCost = Number(
    successfulOrders.reduce((sum, order) => (
      sum + order.items.reduce((orderCost, item) => {
        const itemCostPrice = Math.max(0, Number(item.product?.costPrice ?? item.product?.modal ?? 0));
        return orderCost + (itemCostPrice * Math.max(0, Number(item.quantity ?? 0)));
      }, 0)
    ), 0).toFixed(2),
  );
  const grossProfit = Number((grossRevenue - totalProductCost).toFixed(2));
  const policyFee = Number((Math.max(0, grossProfit) * POLICY_RATE).toFixed(2));
  const netProfit = Number((grossProfit - policyFee).toFixed(2));

  return {
    successfulOrderCount: successfulOrders.length,
    resellerTransactionCount: resellerTransactions.length,
    resellerTransactionDeduction,
    grossRevenue,
    revenueAfterResellerDeduction,
    totalProductCost,
    grossProfit,
    policyFee,
    netProfit,
  };
}

export function buildAdminFinanceAnalyticsFromOrders(orders: Order[]): AdminFinanceSummaryDocument {
  const successfulOrders = getFinanceEligibleSuccessfulOrders(orders);
  const monthBuckets = new Map<string, Order[]>();
  const fortnightBuckets = new Map<string, Order[]>();

  for (const order of successfulOrders) {
    const monthKey = getMonthKeyFromCreatedAt(order.createdAt);
    if (monthKey) {
      const currentBucket = monthBuckets.get(monthKey) ?? [];
      currentBucket.push(order);
      monthBuckets.set(monthKey, currentBucket);
    }

    const fortnightKey = getFortnightKeyFromCreatedAt(order.createdAt);
    if (fortnightKey) {
      const currentBucket = fortnightBuckets.get(fortnightKey) ?? [];
      currentBucket.push(order);
      fortnightBuckets.set(fortnightKey, currentBucket);
    }
  }

  return {
    overallRevenueSummary: buildRevenueSummaryFromOrders(successfulOrders),
    availableMonthKeys: [...monthBuckets.keys()].sort((left, right) => right.localeCompare(left)),
    availableFortnightKeys: [...fortnightBuckets.keys()].sort((left, right) => right.localeCompare(left)),
    updatedAt: nowIso(),
    stale: false,
    staleAt: null,
    staleReason: null,
  };
}

export function buildRevenueSummaryFromOrdersForPeriod(
  orders: Order[],
  period: "overall" | AdminRevenuePeriodType,
  key?: string,
) {
  const successfulOrders = getFinanceEligibleSuccessfulOrders(orders);

  if (period === "overall") {
    return buildRevenueSummaryFromOrders(successfulOrders);
  }

  const normalizedKey = String(key ?? "").trim();
  if (!normalizedKey) {
    return EMPTY_ADMIN_REVENUE_SUMMARY;
  }

  return buildRevenueSummaryFromOrders(
    successfulOrders.filter((order) => (
      period === "month"
        ? getMonthKeyFromCreatedAt(order.createdAt) === normalizedKey
        : getFortnightKeyFromCreatedAt(order.createdAt) === normalizedKey
    )),
  );
}

export function buildFinancePeriodOptions(summary: AdminFinanceSummaryDocument): {
  months: FinancePeriodOption[];
  fortnights: FinancePeriodOption[];
} {
  return {
    months: [...summary.availableMonthKeys]
      .sort((left, right) => right.localeCompare(left))
      .map((key) => ({
        key,
        label: formatMonthLabel(key),
        description: "Ringkasan transaksi sukses dalam 1 bulan",
        periodType: "month" as const,
      })),
    fortnights: [...summary.availableFortnightKeys]
      .sort((left, right) => right.localeCompare(left))
      .map((key) => ({
        key,
        label: formatFortnightLabel(key),
        description: key.endsWith("f1") ? "Periode tanggal 1-14" : "Periode tanggal 15 sampai akhir bulan",
        periodType: "fortnight" as const,
      })),
  };
}

export async function rebuildAdminFinanceAnalytics(mode: RuntimeMode) {
  void mode;
  return buildAdminFinanceAnalyticsFromOrders([]);
}

export function scheduleAdminFinanceAnalyticsRebuild(mode: RuntimeMode) {
  return rebuildAdminFinanceAnalytics(mode);
}

export async function getAdminFinanceAnalytics(mode: RuntimeMode) {
  void mode;
  return buildAdminFinanceAnalyticsFromOrders([]);
}

export async function getAdminRevenueSummaryForPeriod(
  mode: RuntimeMode,
  period: "overall" | AdminRevenuePeriodType,
  key?: string,
) {
  void mode;
  void period;
  void key;
  return EMPTY_ADMIN_REVENUE_SUMMARY;
}

export async function markAdminFinanceAnalyticsStale(mode: RuntimeMode, reason: string) {
  void mode;
  void reason;
}

export function hasFinanceRelevantOrderChange(previousOrder: Order | null, nextOrder: Order) {
  return JSON.stringify(buildFinanceComparableSnapshot(previousOrder)) !==
    JSON.stringify(buildFinanceComparableSnapshot(nextOrder));
}
