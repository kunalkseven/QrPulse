import { Queue } from "bullmq";
import { createRedisConnection } from "./connection.js";
import { QUEUE_NAMES, type DispatchMessageJob, type SchedulerJob } from "./names.js";

export interface QueueClients {
  transactional: Queue<DispatchMessageJob>;
  bulk: Queue<DispatchMessageJob>;
  scheduler: Queue<SchedulerJob>;
  enqueueTransactional(job: DispatchMessageJob): Promise<void>;
  enqueueBulk(job: DispatchMessageJob, delayMs?: number): Promise<void>;
  enqueueAutomationTick(payload?: { atIso?: string; businessId?: string }): Promise<string>;
  enqueueOwnerDigest(payload?: { atIso?: string; businessId?: string; force?: boolean }): Promise<string>;
  enqueueCampaignFanout(campaignId: string, businessId: string): Promise<string>;
  registerRepeatableSchedules(): Promise<void>;
  getHealth(): Promise<Record<string, { waiting: number; active: number; delayed: number; failed: number }>>;
  retryFailed(queueName: string, jobId: string): Promise<boolean>;
  close(): Promise<void>;
}

export function createQueueClients(redisUrl: string): QueueClients {
  const connection = createRedisConnection(redisUrl);
  const transactional = new Queue<DispatchMessageJob>(QUEUE_NAMES.TRANSACTIONAL, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 500 },
    },
  });

  const bulk = new Queue<DispatchMessageJob>(QUEUE_NAMES.BULK, {
    connection,
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: "exponential", delay: 10000 },
      removeOnComplete: { count: 2000 },
      removeOnFail: { count: 1000 },
    },
  });

  const scheduler = new Queue<SchedulerJob>(QUEUE_NAMES.SCHEDULER, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 15000 },
      removeOnComplete: { count: 200 },
      removeOnFail: { count: 200 },
    },
  });

  const mapCounts = async (q: Queue) => {
    const counts = await q.getJobCounts("waiting", "active", "delayed", "failed");
    return {
      waiting: counts.waiting ?? 0,
      active: counts.active ?? 0,
      delayed: counts.delayed ?? 0,
      failed: counts.failed ?? 0,
    };
  };

  const safeJobId = (id: string) => id.replace(/:/g, "_");

  return {
    transactional,
    bulk,
    scheduler,
    async enqueueTransactional(job) {
      await transactional.add("dispatch", job, { jobId: safeJobId(job.idempotencyKey) });
    },
    async enqueueBulk(job, delayMs = 0) {
      await bulk.add("dispatch", job, { jobId: safeJobId(job.idempotencyKey), delay: delayMs });
    },
    async enqueueAutomationTick(payload = {}) {
      const id = `automation_tick_${payload.businessId ?? "all"}_${Date.now()}`;
      const job = await scheduler.add("automation_tick", { kind: "automation_tick", ...payload }, { jobId: id });
      return String(job.id ?? id);
    },
    async enqueueOwnerDigest(payload = {}) {
      const id = `owner_digest_${payload.businessId ?? "all"}_${Date.now()}`;
      const job = await scheduler.add("owner_digest", { kind: "owner_digest", ...payload }, { jobId: id });
      return String(job.id ?? id);
    },
    async enqueueCampaignFanout(campaignId, businessId) {
      const id = `campaign_fanout_${campaignId}`;
      const job = await scheduler.add(
        "campaign_fanout",
        { kind: "campaign_fanout", campaignId, businessId },
        { jobId: id }
      );
      return String(job.id ?? id);
    },
    async registerRepeatableSchedules() {
      // Repeatable planner tick every 15 minutes (birthday -7d/0d/+3d, anniversary, weekly specials, inactive 30/45d)
      await scheduler.upsertJobScheduler(
        "qrpulse-automation-tick",
        { pattern: "*/15 * * * *" },
        { name: "automation_tick", data: { kind: "automation_tick" } }
      );
      // Hourly check for Monday 10 AM Owner WhatsApp Digest in each business's local timezone
      await scheduler.upsertJobScheduler(
        "qrpulse-owner-digest",
        { pattern: "0 * * * *" },
        { name: "owner_digest", data: { kind: "owner_digest" } }
      );
    },
    async getHealth() {
      return {
        [QUEUE_NAMES.TRANSACTIONAL]: await mapCounts(transactional),
        [QUEUE_NAMES.BULK]: await mapCounts(bulk),
        [QUEUE_NAMES.SCHEDULER]: await mapCounts(scheduler),
      };
    },
    async retryFailed(queueName, jobId) {
      const target =
        queueName === QUEUE_NAMES.TRANSACTIONAL
          ? transactional
          : queueName === QUEUE_NAMES.SCHEDULER
            ? scheduler
            : bulk;
      const job = await target.getJob(jobId);
      if (!job) return false;
      await job.retry();
      return true;
    },
    async close() {
      await Promise.all([transactional.close(), bulk.close(), scheduler.close()]);
      await connection.quit();
    },
  };
}
