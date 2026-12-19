import {
  buildIdempotencyKey,
  generateCouponCode,
  getLocalDateParts,
  getQuietHoursDelayMs,
  matchesRecurringDateOffset,
  type LocalDateParts,
  type MessageCategory,
  type MessagingPolicy,
} from "@qrpulse/shared";
import type { Pool } from "pg";
import type { DispatchMessageJob } from "../queues/names.js";

export interface AutomationPlannerDeps {
  pool: Pool;
  enqueueBulk: (job: DispatchMessageJob, delayMs?: number) => Promise<void>;
}

export interface AutomationTickOptions {
  at?: Date;
  businessId?: string;
}

export interface AutomationTickSummary {
  automationsEvaluated: number;
  jobsEnqueued: number;
  couponsIssued: number;
  skippedBusinesses: number;
}

interface AutomationRow {
  id: string;
  business_id: string;
  business_name: string;
  branch_id: string | null;
  timezone: string;
  messaging_policy: MessagingPolicy;
  quality_rating: string | null;
  name: string;
  trigger_type: string;
  trigger_config: Record<string, unknown>;
  coupon_config: Record<string, unknown>;
  template_id: string | null;
  template_meta_name: string | null;
  template_language: string | null;
  template_category: MessageCategory | null;
  template_status: string | null;
}

interface CustomerCandidate {
  id: string;
  name: string;
  wa_id: string;
  dob_month: number | null;
  dob_day: number | null;
  anniversary_month: number | null;
  anniversary_day: number | null;
}

/**
 * Extracts birthday/anniversary offsets from trigger_config.
 * Supports `offsetsDays: [-7, 0, 3]` or single `offsetDays: -7`.
 * Defaults to QrPulse standard cadence: [-7, 0, 3].
 */
export function parseOffsetDays(triggerConfig: Record<string, unknown>): number[] {
  const arr = triggerConfig.offsetsDays;
  if (Array.isArray(arr)) {
    const nums = arr.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n >= -30 && n <= 30);
    if (nums.length > 0) return Array.from(new Set(nums));
  }
  const single = triggerConfig.offsetDays;
  if (single !== undefined && single !== null) {
    const n = Number(single);
    if (Number.isInteger(n) && n >= -30 && n <= 30) return [n];
  }
  return [-7, 0, 3];
}

/**
 * Checks whether a weekly cron automation should trigger at the given business-local calendar parts.
 * Matches `dayOfWeek` (0=Sun..6=Sat, default 5=Fri) and local hour from `timeLocal` ("HH:mm", default "12:00").
 */
export function shouldRunWeeklyCron(triggerConfig: Record<string, unknown>, local: LocalDateParts): boolean {
  const targetDay = typeof triggerConfig.dayOfWeek === "number" ? triggerConfig.dayOfWeek : 5;
  const timeLocal = typeof triggerConfig.timeLocal === "string" ? triggerConfig.timeLocal : "12:00";
  const targetHour = Number(timeLocal.split(":")[0] ?? 12);
  return local.dayOfWeek === targetDay && local.hour === targetHour;
}

/**
 * Repeatable planner tick (every 15 min) that queues:
 * - Birthday (-7d, 0d, +3d with Feb 29 -> Feb 28 mapping)
 * - Anniversary (-7d, 0d, +3d with Feb 29 -> Feb 28 mapping)
 * - Weekly specials (`weekly_cron` in business-local timezone)
 * - Inactive customer win-back (30/45d since last visit/join)
 *
 * Strictly idempotent: running the tick multiple times in the same window produces zero duplicate sends.
 */
export async function processAutomationTick(
  deps: AutomationPlannerDeps,
  options: AutomationTickOptions = {}
): Promise<AutomationTickSummary> {
  const now = options.at ?? new Date();
  const params: unknown[] = [];
  let bizFilter = "";
  if (options.businessId) {
    params.push(options.businessId);
    bizFilter = `AND a.business_id = $1`;
  }

  const res = await deps.pool.query<AutomationRow>(
    `SELECT a.id, a.business_id, b.name AS business_name, a.branch_id, b.timezone,
            b.messaging_policy, w.quality_rating,
            a.name, a.trigger_type, a.trigger_config, a.coupon_config,
            a.template_id, t.meta_name AS template_meta_name,
            t.language AS template_language, t.category AS template_category, t.status AS template_status
     FROM public.automations a
     JOIN public.businesses b ON b.id = a.business_id
     LEFT JOIN public.whatsapp_accounts w ON w.business_id = b.id
     LEFT JOIN public.message_templates t ON t.id = a.template_id
     WHERE a.is_enabled = true
       AND b.status IN ('trial', 'active')
       AND a.trigger_type IN ('birthday', 'anniversary', 'weekly_cron', 'inactive_days')
       ${bizFilter}`,
    params
  );

  const summary: AutomationTickSummary = {
    automationsEvaluated: res.rows.length,
    jobsEnqueued: 0,
    couponsIssued: 0,
    skippedBusinesses: 0,
  };

  for (const auto of res.rows) {
    if (auto.quality_rating === "RED" || auto.messaging_policy?.autoPausedReason) {
      summary.skippedBusinesses += 1;
      continue;
    }

    const tz = auto.timezone || "Asia/Kolkata";
    const local = getLocalDateParts(now, tz);
    const delayMs = getQuietHoursDelayMs(
      local.hhmm,
      auto.messaging_policy?.quietHoursStart ?? "20:30",
      auto.messaging_policy?.quietHoursEnd ?? "10:00"
    );

    if (auto.trigger_type === "birthday" || auto.trigger_type === "anniversary") {
      const isBday = auto.trigger_type === "birthday";
      const offsets = parseOffsetDays(auto.trigger_config);
      const custRes = await deps.pool.query<CustomerCandidate>(
        isBday
          ? `SELECT id, name, wa_id, dob_month, dob_day, anniversary_month, anniversary_day
             FROM public.customers
             WHERE business_id = $1 AND status = 'active' AND opted_out_all = false
               AND pref_birthday = true AND dob_month IS NOT NULL AND dob_day IS NOT NULL`
          : `SELECT id, name, wa_id, dob_month, dob_day, anniversary_month, anniversary_day
             FROM public.customers
             WHERE business_id = $1 AND status = 'active' AND opted_out_all = false
               AND pref_anniversary = true AND anniversary_month IS NOT NULL AND anniversary_day IS NOT NULL`,
        [auto.business_id]
      );

      for (const cust of custRes.rows) {
        const month = isBday ? cust.dob_month : cust.anniversary_month;
        const day = isBday ? cust.dob_day : cust.anniversary_day;
        if (!month || !day) continue;

        for (const offset of offsets) {
          const matches = matchesRecurringDateOffset({
            month,
            day,
            localYear: local.year,
            localMonth: local.month,
            localDay: local.day,
            offsetDays: offset,
          });
          if (!matches) continue;

          const windowKey = `${local.year}:d${offset}`;
          const idempotencyKey = buildIdempotencyKey({
            kind: isBday ? "birthday" : "anniversary",
            businessId: auto.business_id,
            recipientId: cust.id,
            windowKey,
          });

          const couponCode = await maybeIssueCoupon(deps.pool, auto, cust.id, idempotencyKey);
          if (couponCode) summary.couponsIssued += 1;

          await deps.enqueueBulk(
            {
              kind: "template",
              businessId: auto.business_id,
              customerId: cust.id,
              automationId: auto.id,
              templateId: auto.template_id,
              idempotencyKey,
              toWaId: cust.wa_id,
              templateName: auto.template_meta_name ?? (isBday ? "birthday_reward_v1" : "anniversary_reward_v1"),
              languageCode: auto.template_language ?? "en",
              bodyParameters: [cust.name, auto.business_name, ...(couponCode ? [couponCode] : [])],
              category: auto.template_category ?? "marketing",
              isFreeServiceWindow: false,
              isPromotional: true,
              requiredConsent: isBday ? "birthday" : "anniversary",
            },
            delayMs
          );
          summary.jobsEnqueued += 1;
        }
      }
      continue;
    }

    if (auto.trigger_type === "weekly_cron") {
      if (!shouldRunWeeklyCron(auto.trigger_config, local)) continue;

      const custRes = await deps.pool.query<Pick<CustomerCandidate, "id" | "name" | "wa_id">>(
        `SELECT id, name, wa_id FROM public.customers
         WHERE business_id = $1 AND status = 'active' AND opted_out_all = false AND pref_weekly_updates = true`,
        [auto.business_id]
      );

      for (const cust of custRes.rows) {
        const idempotencyKey = buildIdempotencyKey({
          kind: "weekly",
          businessId: auto.business_id,
          recipientId: cust.id,
          windowKey: local.isoWeekKey,
        });

        const couponCode = await maybeIssueCoupon(deps.pool, auto, cust.id, idempotencyKey);
        if (couponCode) summary.couponsIssued += 1;

        await deps.enqueueBulk(
          {
            kind: "template",
            businessId: auto.business_id,
            customerId: cust.id,
            automationId: auto.id,
            templateId: auto.template_id,
            idempotencyKey,
            toWaId: cust.wa_id,
            templateName: auto.template_meta_name ?? "weekly_special_v1",
            languageCode: auto.template_language ?? "en",
            bodyParameters: [cust.name, auto.business_name, ...(couponCode ? [couponCode] : [])],
            category: auto.template_category ?? "marketing",
            isFreeServiceWindow: false,
            isPromotional: true,
            requiredConsent: "weekly_updates",
          },
          delayMs
        );
        summary.jobsEnqueued += 1;
      }
      continue;
    }

    if (auto.trigger_type === "inactive_days") {
      const inactiveDays = Math.max(7, Math.min(365, Number(auto.trigger_config.inactiveDays ?? 30)));
      const custRes = await deps.pool.query<Pick<CustomerCandidate, "id" | "name" | "wa_id">>(
        `SELECT id, name, wa_id FROM public.customers
         WHERE business_id = $1 AND status = 'active' AND opted_out_all = false AND pref_offers = true
           AND COALESCE(last_visit_at, created_at) <= ($2::timestamptz - make_interval(days => $3))
         LIMIT 500`,
        [auto.business_id, now.toISOString(), inactiveDays]
      );

      const monthKey = `${local.isoDate.slice(0, 7)}:${inactiveDays}d`;
      for (const cust of custRes.rows) {
        const idempotencyKey = buildIdempotencyKey({
          kind: "inactive",
          businessId: auto.business_id,
          recipientId: cust.id,
          windowKey: monthKey,
        });

        const couponCode = await maybeIssueCoupon(deps.pool, auto, cust.id, idempotencyKey);
        if (couponCode) summary.couponsIssued += 1;

        await deps.enqueueBulk(
          {
            kind: "template",
            businessId: auto.business_id,
            customerId: cust.id,
            automationId: auto.id,
            templateId: auto.template_id,
            idempotencyKey,
            toWaId: cust.wa_id,
            templateName: auto.template_meta_name ?? "comeback_offer_v1",
            languageCode: auto.template_language ?? "en",
            bodyParameters: [cust.name, auto.business_name, ...(couponCode ? [couponCode] : [])],
            category: auto.template_category ?? "marketing",
            isFreeServiceWindow: false,
            isPromotional: true,
            requiredConsent: "offers",
          },
          delayMs
        );
        summary.jobsEnqueued += 1;
      }
    }
  }

  return summary;
}

async function maybeIssueCoupon(
  pool: Pool,
  auto: AutomationRow,
  customerId: string,
  idempotencyKey: string
): Promise<string | null> {
  const offerSummary = typeof auto.coupon_config?.offerSummary === "string" ? auto.coupon_config.offerSummary.trim() : "";
  if (!offerSummary) return null;

  // Avoid issuing duplicate coupons if the planner runs again inside the same window
  const existing = await pool.query<{ id: string }>(
    `SELECT id FROM public.message_logs WHERE idempotency_key = $1`,
    [idempotencyKey]
  );
  if (existing.rows[0]) return null;

  const prefix = typeof auto.coupon_config?.prefix === "string" ? auto.coupon_config.prefix : "QRP";
  const validDays = Math.max(1, Math.min(90, Number(auto.coupon_config?.validDays ?? 7)));
  const code = generateCouponCode(prefix);

  await pool.query(
    `INSERT INTO public.coupons (business_id, branch_id, customer_id, automation_id, code, offer_summary, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(days => $7))
     ON CONFLICT (business_id, code) DO NOTHING`,
    [auto.business_id, auto.branch_id, customerId, auto.id, code, offerSummary, validDays]
  );
  return code;
}
