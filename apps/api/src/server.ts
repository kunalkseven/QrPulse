import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

// Load monorepo root .env when launched via `npm run dev -w @qrpulse/api` (CWD = apps/api)
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });
dotenv.config();

import { createQueueClients, createWhatsAppProvider, createWorkerRuntime, type WorkerRuntime } from "@qrpulse/worker";
import { createApp } from "./app.js";
import { createDbPool } from "./config/db.js";
import { loadConfig } from "./config/env.js";
import { createSupabaseAdminClient } from "./config/supabase.js";

async function main() {
  const config = loadConfig();
  const pool = createDbPool(config.DATABASE_URL);
  const supabase = createSupabaseAdminClient(config);
  const provider = createWhatsAppProvider({
    mode: config.WHATSAPP_PROVIDER_MODE,
    graphApiVersion: config.META_GRAPH_API_VERSION,
    appId: config.META_APP_ID,
    appSecret: config.META_APP_SECRET,
  });

  const queues = createQueueClients(config.REDIS_URL);

  // Pilot deployment mode: run BullMQ worker inline inside the API process
  let inlineWorker: WorkerRuntime | null = null;
  if (config.RUN_WORKER_INLINE) {
    inlineWorker = createWorkerRuntime({
      redisUrl: config.REDIS_URL,
      pool,
      provider,
      keyRing: config.keyRing,
      queues,
      platformFallback:
        config.PLATFORM_META_PHONE_NUMBER_ID && config.PLATFORM_META_ACCESS_TOKEN
          ? {
              phoneNumberId: config.PLATFORM_META_PHONE_NUMBER_ID,
              accessToken: config.PLATFORM_META_ACCESS_TOKEN,
            }
          : undefined,
    });
    console.info("[QrPulse API] Inline BullMQ worker started (RUN_WORKER_INLINE=true)");

    queues
      .registerRepeatableSchedules()
      .then(() => console.info("[QrPulse API] Repeatable schedules registered (automation_tick, owner_digest)"))
      .catch((err: Error) =>
        console.warn("[QrPulse API] Could not register repeatable schedules (Redis reachable?):", err.message)
      );
  }

  const app = createApp({ config, pool, supabase, queues, provider });
  const server = app.listen(config.PORT, () => {
    console.info(
      `[QrPulse API] Listening on http://localhost:${config.PORT} (provider=${provider.mode}, inlineWorker=${config.RUN_WORKER_INLINE})`
    );
  });

  // Graceful shutdown: stop HTTP -> drain worker -> close Redis & PG pool
  const shutdown = async () => {
    console.info("[QrPulse API] Graceful shutdown initiated...");
    server.close(async () => {
      if (inlineWorker) await inlineWorker.close();
      await queues.close();
      await pool.end();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 20_000).unref();
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  console.error("[QrPulse API] Fatal startup error:", err);
  process.exit(1);
});
