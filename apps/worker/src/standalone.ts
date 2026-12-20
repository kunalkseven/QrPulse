import { parseEncryptionKeyRing } from "@qrpulse/shared";
import { Pool } from "pg";
import { createWhatsAppProvider } from "./providers/index.js";
import { createQueueClients } from "./queues/enqueue.js";
import { createWorkerRuntime } from "./runtime.js";

const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
const databaseUrl = process.env.DATABASE_URL ?? "";
const keyRingRaw = process.env.TOKEN_ENCRYPTION_KEYS ?? "";
const providerMode = process.env.WHATSAPP_PROVIDER_MODE === "meta" ? "meta" : "mock";

if (!databaseUrl || !keyRingRaw) {
  throw new Error("DATABASE_URL and TOKEN_ENCRYPTION_KEYS are required to run standalone worker");
}

const pool = new Pool({ connectionString: databaseUrl });
const queues = createQueueClients(redisUrl);
const provider = createWhatsAppProvider({
  mode: providerMode,
  graphApiVersion: process.env.META_GRAPH_API_VERSION,
  appId: process.env.META_APP_ID,
  appSecret: process.env.META_APP_SECRET,
});
const runtime = createWorkerRuntime({
  redisUrl,
  pool,
  provider,
  keyRing: parseEncryptionKeyRing(keyRingRaw),
  queues,
  platformFallback:
    process.env.PLATFORM_META_PHONE_NUMBER_ID && process.env.PLATFORM_META_ACCESS_TOKEN
      ? {
          phoneNumberId: process.env.PLATFORM_META_PHONE_NUMBER_ID,
          accessToken: process.env.PLATFORM_META_ACCESS_TOKEN,
        }
      : undefined,
});

queues
  .registerRepeatableSchedules()
  .then(() => console.info("[QrPulse Worker] Repeatable schedules registered (automation_tick, owner_digest)"))
  .catch((err) => console.warn("[QrPulse Worker] Failed to register repeatable schedules:", err.message));

console.info(`[QrPulse Worker] Standalone worker started (provider=${providerMode})`);

const shutdown = async () => {
  console.info("[QrPulse Worker] Graceful shutdown started...");
  await runtime.close();
  await queues.close();
  await pool.end();
  process.exit(0);
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
