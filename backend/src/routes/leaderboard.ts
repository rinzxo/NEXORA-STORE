import { Router } from "express";
import crypto from "crypto";
import { resolveRequestAuth, isOwner, isDeveloper } from "../lib/auth";
import type { Runtime } from "../lib/helpers";

export function createLeaderboardRouter(runtime: Runtime) {
  const router = Router();
  const { store } = runtime;

  router.get("/", async (req, res, next) => {
    try {
      const auth = await resolveRequestAuth(runtime, req);
      const period = req.query.period === "alltime" ? "alltime" : "monthly";
      const yearStr = req.query.year as string;
      const monthStr = req.query.month as string;
      const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);

      const orders = await store.getOrders();
      // Filter for successful product/upgrade orders (exclude deposit top-ups to prevent double counting)
      const validOrders = orders.filter(
        (o: any) =>
          o.orderType !== "reseller_deposit" &&
          (o.status === "success" || o.status === "delivery_in_progress" || o.paymentStatus === "paid"),
      );

      // Apply period filter
      let filteredOrders = validOrders;
      if (period === "monthly") {
        const now = new Date();
        const targetYear = yearStr ? parseInt(yearStr, 10) : now.getFullYear();
        const targetMonth = monthStr ? parseInt(monthStr, 10) : now.getMonth() + 1;

        filteredOrders = validOrders.filter((o: any) => {
          const d = new Date(o.createdAt);
          return d.getFullYear() === targetYear && (d.getMonth() + 1) === targetMonth;
        });
      }

      // Aggregate by customerUserId
      const userStats = new Map<string, { userId: string; name: string; totalSpent: number; orderCount: number }>();
      for (const o of filteredOrders) {
        if (!o.customerUserId) continue; // Skip anonymous orders
        const stats = userStats.get(o.customerUserId) || {
          userId: o.customerUserId,
          name: o.customerName || "Pelanggan",
          totalSpent: 0,
          orderCount: 0,
        };
        stats.totalSpent += o.total;
        stats.orderCount += 1;
        userStats.set(o.customerUserId, stats);
      }

      // Sort by totalSpent desc
      const sortedUsers = Array.from(userStats.values()).sort((a, b) => b.totalSpent - a.totalSpent);

      // Mask names and format response
      const entries = sortedUsers.slice(0, limit).map((u, index) => {
        const isCurrentUser = auth.user?.uid === u.userId;
        let displayName = u.name;
        if (!isCurrentUser) {
          // Name masking removed as per user request
        }
        return {
          rank: index + 1,
          userId: u.userId,
          displayName,
          totalSpent: u.totalSpent,
          orderCount: u.orderCount,
        };
      });

      // Find user status
      let userStatus = null;
      if (auth.user) {
        const userIndex = sortedUsers.findIndex((u) => u.userId === auth.user!.uid);
        if (userIndex >= 0) {
          const userStat = sortedUsers[userIndex];
          const rank = userIndex + 1;
          const gapToNext = rank > 1 ? sortedUsers[userIndex - 1].totalSpent - userStat.totalSpent : 0;
          const gapToTop3 = rank > 3 ? sortedUsers[2].totalSpent - userStat.totalSpent : 0;
          userStatus = {
            rank,
            totalSpent: userStat.totalSpent,
            orderCount: userStat.orderCount,
            gapToNext,
            gapToTop3,
          };
        } else {
          userStatus = {
            rank: null,
            totalSpent: 0,
            orderCount: 0,
            gapToNext: sortedUsers.length > 0 ? sortedUsers[0].totalSpent : 0,
            gapToTop3: sortedUsers.length >= 3 ? sortedUsers[2].totalSpent : (sortedUsers.length > 0 ? sortedUsers[sortedUsers.length - 1].totalSpent : 0),
          };
        }
      }

      res.json({
        ok: true,
        period,
        entries,
        userStatus,
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/claim", async (req, res, next) => {
    try {
      const auth = await resolveRequestAuth(runtime, req);
      if (!auth.user) {
        res.status(401).json({ ok: false, message: "Unauthorized" });
        return;
      }
      
      const type = req.body.type || "monthly";
      const now = new Date();
      const targetYear = req.body.year ? parseInt(req.body.year, 10) : now.getFullYear();
      const targetMonth = req.body.month ? parseInt(req.body.month, 10) : now.getMonth() + 1;
      
      const orders = await store.getOrders();
      const validOrders = orders.filter(
        (o: any) => o.status === "success" || o.status === "delivery_in_progress" || o.paymentStatus === "paid"
      );
      
      let filteredOrders = validOrders;
      if (type === "monthly") {
        if (targetYear > now.getFullYear() || (targetYear === now.getFullYear() && targetMonth >= now.getMonth() + 1)) {
          res.status(400).json({ ok: false, message: `Reward untuk bulan ${targetMonth}/${targetYear} baru bisa diklaim setelah bulan tersebut berakhir.` });
          return;
        }

        filteredOrders = validOrders.filter((o: any) => {
          const d = new Date(o.createdAt);
          return d.getFullYear() === targetYear && (d.getMonth() + 1) === targetMonth;
        });
      }
      
      const userStats = new Map<string, { userId: string; name: string; totalSpent: number; orderCount: number }>();
      for (const o of filteredOrders) {
        if (!o.customerUserId) continue;
        const stats = userStats.get(o.customerUserId) || {
          userId: o.customerUserId,
          name: o.customerName || "Pelanggan",
          totalSpent: 0,
          orderCount: 0,
        };
        stats.totalSpent += o.total;
        stats.orderCount += 1;
        userStats.set(o.customerUserId, stats);
      }
      
      const sortedUsers = Array.from(userStats.values()).sort((a, b) => b.totalSpent - a.totalSpent);
      const userIndex = sortedUsers.findIndex((u) => u.userId === auth.user!.uid);
      
      if (userIndex < 0 || userIndex > 9) {
        res.status(400).json({ ok: false, message: `Kamu tidak memenuhi syarat (Peringkat 1-10) untuk ${type === "allTime" ? "sepanjang masa" : "bulan ini"}.` });
        return;
      }
      
      const rank = userIndex + 1;
      const expectedCode = type === "allTime"
        ? `RWD-ALLTIME-${auth.user.uid.substring(0, 5)}`.toUpperCase()
        : `RWD-${targetMonth}-${targetYear}-${auth.user.uid.substring(0, 5)}`.toUpperCase();
      
      const allVouchers = await store.getVouchers();
      const alreadyClaimed = allVouchers.find((v: any) => v.code === expectedCode);
      if (alreadyClaimed) {
        res.status(400).json({ ok: false, message: `Reward untuk ${type === "allTime" ? "sepanjang masa" : "bulan ini"} sudah pernah kamu klaim!` });
        return;
      }
      
      const cmsConfig = await store.getHomeCmsConfig();
      const rewardConfig = cmsConfig.leaderboardReward || {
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
      };

      const rank1VoucherValue = type === "allTime" ? rewardConfig.allTimeRank1VoucherValue : rewardConfig.rank1VoucherValue;
      const rank2VoucherValue = type === "allTime" ? rewardConfig.allTimeRank2VoucherValue : rewardConfig.rank2VoucherValue;
      const rank3VoucherValue = type === "allTime" ? rewardConfig.allTimeRank3VoucherValue : rewardConfig.rank3VoucherValue;
      const rank4To10VoucherValue = type === "allTime" ? rewardConfig.allTimeRank4To10VoucherValue : rewardConfig.rank4To10VoucherValue;
      const rank1ProductId = type === "allTime" ? rewardConfig.allTimeRank1ProductId : rewardConfig.rank1ProductId;
      const rank2ProductId = type === "allTime" ? rewardConfig.allTimeRank2ProductId : rewardConfig.rank2ProductId;
      const rank3ProductId = type === "allTime" ? rewardConfig.allTimeRank3ProductId : rewardConfig.rank3ProductId;
      const rank4To10ProductId = type === "allTime" ? rewardConfig.allTimeRank4To10ProductId : rewardConfig.rank4To10ProductId;
      
      let rewardAmount = rank === 1 ? rank1VoucherValue : rank === 2 ? rank2VoucherValue : rank === 3 ? rank3VoucherValue : rank4To10VoucherValue;
      const voucher: any = {
        id: crypto.randomUUID(),
        code: expectedCode,
        description: `Reward Leaderboard Peringkat ${rank} (${type === "allTime" ? "Sepanjang Masa" : `${targetMonth}/${targetYear}`})`,
        type: "fixed",
        value: rewardAmount,
        minSubtotal: 0,
        maxDiscount: null,
        usageLimit: 1,
        usedCount: 0,
        active: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      
      await store.saveVoucher(voucher);
      
      let deliveredApp: any = null;
      const targetProductId = rank === 1 ? rank1ProductId : rank === 2 ? rank2ProductId : rank === 3 ? rank3ProductId : rank4To10ProductId;
      
      if (targetProductId) {
        const allInventoryAccounts = await store.getInventoryAccounts();
        const availableAccounts = allInventoryAccounts.filter((a: any) => a.productId === targetProductId && a.status === "available");
        if (availableAccounts.length > 0) {
          const account = availableAccounts[0];
          const orderId = `RWD-${expectedCode}`;
          
          account.status = "delivered";
          account.reservedForOrderId = orderId;
          account.soldAt = new Date().toISOString();
          await store.saveInventoryAccount(account);
          
          const allProducts = await store.getProducts();
          const product = allProducts.find((p: any) => p.id === targetProductId);
          
          const credential = {
            productId: targetProductId,
            email: account.email || "",
            password: account.password || "",
          };
          
          deliveredApp = credential;
          
          const order: any = {
            id: orderId,
            cartId: "REWARD",
            createdAt: new Date().toISOString(),
            customerName: auth.user.displayName,
            customerEmail: auth.user.email,
            customerWhatsapp: auth.user.whatsappNumber,
            customerUserId: auth.user.uid,
            paymentMethod: "QRIS",
            paymentSessionId: null,
            qrisSourceId: null,
            proofId: null,
            voucherId: null,
            voucherCode: null,
            subtotal: 0,
            discountAmount: 0,
            total: 0,
            items: [
              {
                productId: targetProductId,
                productName: product?.name || "Reward App",
                productLogoUrl: product?.productLogoUrl || null,
                unitPrice: 0,
                quantity: 1,
                subtotal: 0,
                requiresShipping: false,
              }
            ],
            status: "success",
            verificationStatus: "payment_verified",
            deliveryStatus: "delivered",
            deliveryEmail: auth.user.email,
            deliveredAccounts: [],
            deliveredCredentials: [credential],
            productRatings: [],
            emailSentAt: null,
            verificationMessage: "Hadiah Leaderboard",
            fulfillmentStatus: "delivered",
            claimedInventoryIds: [account.id],
            recoveryAttemptCount: 0,
            lastRecoveryError: null,
            lastRecoveryAt: null,
            salesChannel: "public",
            orderType: "product_purchase"
          };
          await store.saveOrder(order);
        }
      }
      
      res.json({
        ok: true,
        message: "Reward berhasil diklaim!",
        voucher,
        rank,
        deliveredApp,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/admin/summary", async (req, res, next) => {
    try {
      const auth = await resolveRequestAuth(runtime, req);
      if (!isOwner(auth) && !isDeveloper(auth)) {
        res.status(403).json({ ok: false, message: "Forbidden" });
        return;
      }
      res.json({ ok: true, summary: [] });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
