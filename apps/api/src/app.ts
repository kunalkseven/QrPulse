import type { QueueClients, WhatsAppProvider } from "@qrpulse/worker";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { Pool } from "pg";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppConfig } from "./config/env.js";
import { createAuthMiddleware } from "./middleware/auth.js";
import { errorHandler } from "./middleware/error-handler.js";
import { createAdminRouter } from "./routes/admin.routes.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createPublicRouter } from "./routes/public.routes.js";
import { createTenantRouter } from "./routes/tenant.routes.js";
import { createRazorpayWebhookRouter } from "./webhooks/razorpay.webhook.js";
import { createWhatsAppWebhookRouter } from "./webhooks/whatsapp.webhook.js";

export interface AppDependencies {
  config: AppConfig;
  pool: Pool;
  supabase: SupabaseClient;
  queues: QueueClients | null;
  provider: WhatsAppProvider;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  app.use(helmet());
  app.use(
    cors({
      origin: deps.config.CORS_ORIGIN.split(",").map((s) => s.trim()),
      credentials: true,
    })
  );

  // Capture raw body for HMAC-SHA256 webhook verification (Meta & Razorpay)
  app.use(
    express.json({
      limit: "2mb",
      verify: (req, _res, buf) => {
        (req as express.Request).rawBody = Buffer.from(buf);
      },
    })
  );

  app.get("/health", async (_req, res) => {
    res.json({
      service: "qrpulse-api",
      status: "ok",
      providerMode: deps.provider.mode,
      inlineWorker: deps.config.RUN_WORKER_INLINE,
      timestamp: new Date().toISOString(),
    });
  });

  // Webhooks (mounted outside /api/v1 auth)
  app.use("/webhooks/whatsapp", createWhatsAppWebhookRouter(deps));
  app.use("/webhooks/razorpay", createRazorpayWebhookRouter(deps));

  const authMw = createAuthMiddleware({
    supabase: deps.supabase,
    pool: deps.pool,
    appJwtSecret: deps.config.APP_JWT_SECRET,
  });

  app.use("/api/v1/public", createPublicRouter(deps));
  app.use("/api/v1/auth", createAuthRouter({ pool: deps.pool, config: deps.config, requireAuth: authMw.requireAuth }));
  app.use("/api/v1/tenant", createTenantRouter({ ...deps, ...authMw }));
  app.use("/api/v1/admin", createAdminRouter({ ...deps, ...authMw }));

  app.use(errorHandler);
  return app;
}
