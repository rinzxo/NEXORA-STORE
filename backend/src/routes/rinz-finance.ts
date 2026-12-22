import crypto from "node:crypto";
import { Router } from "express";
import { asyncHandler } from "../lib/async-handler";
import {
  buildAdminFinanceAnalyticsFromOrders,
  buildRevenueSummaryFromOrdersForPeriod,
} from "../services/admin-finance";
import type { createRuntime } from "../services/runtime";

type Runtime = ReturnType<typeof createRuntime>;

function verifyRinzFinanceKey(rawProvided: unknown): boolean {
  const expected = String(process.env.RINZ_FINANCE_API_KEY || "").trim();
  if (!expected) return false;
  const provided = String(rawProvided || "").trim();
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

function getJakartaTodayAndMonth() {
  const nowWib = new Date(Date.now() + 7 * 3600 * 1000);
  const todayStr = nowWib.toISOString().slice(0, 10);
  const monthKey = todayStr.slice(0, 7);
  const yearKey = todayStr.slice(0, 4);
  return { todayStr, monthKey, yearKey };
}

export function createRinzFinanceRouter(runtime: Runtime) {
  const router = Router();

  router.get(
    "/summary",
    asyncHandler(async (request, response) => {
      if (!verifyRinzFinanceKey(request.headers["x-rinz-finance-key"])) {
        response.status(401).json({ error: "Unauthorized Rinz Finance API key." });
        return;
      }

      const orders = await runtime.store.getOrders();
      const analytics = buildAdminFinanceAnalyticsFromOrders(orders);
      const { todayStr, monthKey, yearKey } = getJakartaTodayAndMonth();

      const thisMonthSummary = buildRevenueSummaryFromOrdersForPeriod(orders, "month", monthKey);
      const thisYearOrders = orders.filter((order) => {
        const dt = new Date(order.createdAt);
        if (Number.isNaN(dt.getTime())) return false;
        const wibYear = new Date(dt.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 4);
        return wibYear === yearKey;
      });
      const thisYearSummary = buildAdminFinanceAnalyticsFromOrders(thisYearOrders).overallRevenueSummary;
      const todayOrders = orders.filter((order) => {
        const dt = new Date(order.createdAt);
        if (Number.isNaN(dt.getTime())) return false;
        const wibDate = new Date(dt.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
        return wibDate === todayStr;
      });
      const todaySummary = buildAdminFinanceAnalyticsFromOrders(todayOrders).overallRevenueSummary;

      response.json({
        ticker: "NEXORA",
        name: "NEXORA-STORE",
        ownership_pct: 20,
        profit_source: "20% Bagi Hasil NEXORA-STORE",
        currency: "IDR",
        all_time: {
          tx_count: analytics.overallRevenueSummary.successfulOrderCount,
          gross_revenue_idr: analytics.overallRevenueSummary.grossRevenue,
          net_profit_idr: analytics.overallRevenueSummary.grossProfit,
          rinz_share_idr: analytics.overallRevenueSummary.policyFee,
        },
        this_year: {
          tx_count: thisYearSummary.successfulOrderCount,
          gross_revenue_idr: thisYearSummary.grossRevenue,
          net_profit_idr: thisYearSummary.grossProfit,
          rinz_share_idr: thisYearSummary.policyFee,
        },
        this_month: {
          tx_count: thisMonthSummary.successfulOrderCount,
          gross_revenue_idr: thisMonthSummary.grossRevenue,
          net_profit_idr: thisMonthSummary.grossProfit,
          rinz_share_idr: thisMonthSummary.policyFee,
        },
        today: {
          tx_count: todaySummary.successfulOrderCount,
          gross_revenue_idr: todaySummary.grossRevenue,
          net_profit_idr: todaySummary.grossProfit,
          rinz_share_idr: todaySummary.policyFee,
        },
        updated_at: new Date().toISOString(),
      });
    }),
  );

  return router;
}
