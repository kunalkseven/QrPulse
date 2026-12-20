import { Worker } from "bullmq";
import type { Pool } from "pg";
import { processAutomationTick } from "./processors/automation-planner.js";
import { processCampaignFanout } from "./processors/campaign-fanout.js";
import { processMessageDispatch, type PlatformWhatsAppFallback } from "./processors/message-dispatch.js";
import { processOwnerDigest } from "./processors/owner-digest.js";
import type { WhatsAppProvider } from "./providers/types.js";
import { createRedisConnection } from "./queues/connection.js";
import { createQueueClients, type QueueClients } from "./queues/enqueue.js";
import { QUEUE_NAMES, type DispatchMessageJob, type SchedulerJob } from "./queues/names.js";

export interface WorkerRuntimeOptions {
  redisUrl: string;
  pool: Pool;
  provider: WhatsAppProvider;
  keyRing: Record<string, Buffer>;
  queues?: QueueClients;
  platformFallback?: PlatformWhatsAppFallback;
}

export interface WorkerRuntime {
  close(): Promise<void>;
}

/**
 * Starts BullMQ workers for all three queues (`transactional`, `bulk`, `scheduler`).
 * Designed to run inline in @qrpulse/api during pilot (`RUN_WORKER_INLINE=true`)
 * OR standalone via `apps/worker/src/standalone.ts` when scaling.
 */
export function createWorkerRuntime(options: WorkerRuntimeOptions): WorkerRuntime {
  const transactionalConn = createRedisConnection(options.redisUrl);
  const bulkConn = createRedisConnection(options.redisUrl);
  const schedulerConn = createRedisConnection(options.redisUrl);

  const ownsQueues = !options.queues;
  const queues = options.queues ?? createQueueClients(options.redisUrl);

  const transactionalWorker = new Worker<DispatchMessageJob>(
    QUEUE_NAMES.TRANSACTIONAL,
    (job) => processMessageDispatch(job, options),
    { connection: transactionalConn, concurrency: 10 }
  );

  const bulkWorker = new Worker<DispatchMessageJob>(
    QUEUE_NAMES.BULK,
    (job) => processMessageDispatch(job, options),
    {
      connection: bulkConn,
      concurrency: 5,
      limiter: { max: 20, duration: 1000 },
    }
  );

  const schedulerWorker = new Worker<SchedulerJob>(
    QUEUE_NAMES.SCHEDULER,
    async (job) => {
      if (job.data.kind === "automation_tick") {
        const summary = await processAutomationTick(
          { pool: options.pool, enqueueBulk: queues.enqueueBulk },
          { at: job.data.atIso ? new Date(job.data.atIso) : undefined, businessId: job.data.businessId }
        );
        console.info("[QrPulse Scheduler] automation_tick:", summary);
        return;
      }
      if (job.data.kind === "owner_digest") {
        const result = await processOwnerDigest(
          { pool: options.pool, enqueueTransactional: queues.enqueueTransactional },
          {
            at: job.data.atIso ? new Date(job.data.atIso) : undefined,
            businessId: job.data.businessId,
            force: job.data.force,
          }
        );
        console.info("[QrPulse Scheduler] owner_digest:", { sent: result.sent });
        return;
      }
      if (job.data.kind === "campaign_fanout") {
        const result = await processCampaignFanout(
          { pool: options.pool, enqueueBulk: queues.enqueueBulk },
          { campaignId: job.data.campaignId, businessId: job.data.businessId }
        );
        console.info("[QrPulse Scheduler] campaign_fanout:", result);
      }
    },
    { connection: schedulerConn, concurrency: 2 }
  );

  for (const [label, worker] of [
    ["transactional", transactionalWorker],
    ["bulk", bulkWorker],
    ["scheduler", schedulerWorker],
  ] as const) {
    worker.on("failed", (job, err) => {
      console.error(`[QrPulse Worker:${label}] job=${job?.id} failed:`, err.message);
    });
    worker.on("completed", (job) => {
      console.info(`[QrPulse Worker:${label}] job=${job.id} completed`);
    });
  }

  return {
    async close() {
      await Promise.all([transactionalWorker.close(), bulkWorker.close(), schedulerWorker.close()]);
      if (ownsQueues) await queues.close();
      await Promise.all([transactionalConn.quit(), bulkConn.quit(), schedulerConn.quit()]);
    },
  };
}
