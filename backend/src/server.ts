import { existsSync } from "node:fs";
import { resolve } from "node:path";
import cors from "cors";
import io from '@pm2/io';
import express from "express";
import { createRuntime } from "./services/runtime";
import { createHealthRouter } from "./routes/health";
import { createCatalogRouter } from "./routes/catalog";
import { createCartRouter } from "./routes/cart";
import { createOrdersRouter } from "./routes/orders";
import { createCheckoutRouter } from "./routes/checkout";
import { createAdminRouter } from "./routes/admin";
import { createAuthRouter } from "./routes/auth";
import { createWebhookRouter } from "./routes/webhooks";
import { createLeaderboardRouter } from "./routes/leaderboard";
import { createRinzFinanceRouter } from "./routes/rinz-finance";
import { startOrderRecovery } from "./services/order-recovery";

const rootEnvPath = resolve(__dirname, "..", "..", ".env");
if (process.env.NODE_ENV !== "production" && typeof process.loadEnvFile === "function" && existsSync(rootEnvPath)) {
  process.loadEnvFile(rootEnvPath);
}

const app = express();
app.set("trust proxy", 1);
const port = Number(process.env.PORT ?? 4000);
const runtime = createRuntime("production");
const sandboxRuntime = createRuntime("sandbox");
const nexoraReqMeter = io.meter({
  name: 'Requests/min'
});

io.metric({
  name: 'Active Port',
  value: () => Number(process.env.PORT ?? 4002)
});

const corsOptions: cors.CorsOptions = {
  origin(origin, callback) {
    // Allow all origins dynamically to avoid CORS issues with Netlify preview/environment URLs
    callback(null, true);
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "x-admin-key",
    "x-guest-cart-key",
    "x-developer-impersonate-email",
  ],
  optionsSuccessStatus: 204,
};

process.on("unhandledRejection", (error) => {
  console.error("Unhandled promise rejection:", error);
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error);
});

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: false, limit: "1mb" }));
app.use((req, res, next) => {
  nexoraReqMeter.mark();
  next();
});

app.use((error: unknown, request: express.Request, response: express.Response, next: express.NextFunction) => {
  const isWebhookPath = /(^|\/)(sandbox\/)?webhooks?(\/|$)/.test(request.path);
  if (!isWebhookPath) {
    next(error);
    return;
  }

  console.error("[webhook] request body parse failed; provider acknowledged", {
    at: new Date().toISOString(),
    path: request.originalUrl,
    contentType: request.headers["content-type"] ?? null,
    error: error instanceof Error ? error.message : "Unknown request body parse error.",
  });

  response.status(200).json({
    ok: true,
    accepted: true,
    parseFailed: true,
  });
});

function redactSensitiveResponse(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactSensitiveResponse);
  }

  if (!value || typeof value !== "object") {
    return value;
  }

  const entries = Object.entries(value as Record<string, unknown>).map(([key, entry]) => {
    if (key === "gatewayStatusUrl" || key === "statusUrl" || key === "api_key" || key === "apiKey") {
      return [key, null] as const;
    }

    return [key, redactSensitiveResponse(entry)] as const;
  });

  return Object.fromEntries(entries);
}

app.use((_request, response, next) => {
  const json = response.json.bind(response);

  response.json = (body?: unknown) => json(redactSensitiveResponse(body));

  next();
});

// Mount route modules
app.use(createHealthRouter(runtime));
app.use(createAuthRouter(runtime));
app.use(createCatalogRouter(runtime, "public"));
app.use(createCartRouter(runtime));
app.use(createOrdersRouter(runtime));
app.use(createCheckoutRouter(runtime, "public"));
app.use(createWebhookRouter(runtime));
app.use("/leaderboard", createLeaderboardRouter(runtime));
app.use("/reseller", createCatalogRouter(runtime, "reseller"));
app.use("/reseller", createCartRouter(runtime));
app.use("/reseller", createOrdersRouter(runtime));
app.use("/reseller", createCheckoutRouter(runtime, "reseller"));
app.use("/admin", createAdminRouter(runtime));
app.use("/api/rinz-finance", createRinzFinanceRouter(runtime));
app.use("/sandbox", createAuthRouter(sandboxRuntime));
app.use("/sandbox", createCatalogRouter(sandboxRuntime, "public"));
app.use("/sandbox", createCartRouter(sandboxRuntime));
app.use("/sandbox", createOrdersRouter(sandboxRuntime));
app.use("/sandbox", createCheckoutRouter(sandboxRuntime, "public"));
app.use("/sandbox", createWebhookRouter(sandboxRuntime));
app.use("/sandbox/leaderboard", createLeaderboardRouter(sandboxRuntime));
app.use("/sandbox/admin", createAdminRouter(sandboxRuntime));

app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
  console.error("Express route error:", error);
  response.status(500).json({
    message: error instanceof Error ? `Backend Error: ${error.message}` : "Internal server error",
  });
});

const server = app.listen(port, () => { // trigger build
  console.log(`Nexora backend listening on http://localhost:${port}`);
});

const productionRecoveryTimer = startOrderRecovery(runtime);
const sandboxRecoveryTimer = startOrderRecovery(sandboxRuntime);
productionRecoveryTimer.unref?.();
sandboxRecoveryTimer.unref?.();

server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. Stop the existing backend or change PORT in .env.`);
    process.exit(1);
  }

  throw error;
});
