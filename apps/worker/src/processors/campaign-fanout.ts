import {
  buildIdempotencyKey,
  estimateMessageCostPaise,
  generateCouponCode,
  getLocalHhmm,
  getQuietHoursDelayMs,
  type MessageCategory,
  type MessagingPolicy,
} from "@qrpulse/shared";
import type { Pool } from "pg";
import type { DispatchMessageJob } from "../queues/names.js";

export interface CampaignFanoutDeps {
  pool: Pool;
  enqueueBulk: (job: DispatchMessageJob, delayMs?: number) => Promise<void>;
}

export interface CampaignFanoutResult {
  status: "completed" | "paused" | "skipped";
  enqueued: number;
  estimatedCostPaise: number;
  reason?: string;
}

interface AudienceFilter {
  minVisits?: number;
  inactiveDays?: number;
  qrCodeId?: string;
  tags?: string[];
  consentPurpose?: "offers" | "birthday" | "anniversary" | "new_launches" | "weekly_updates";
}

const CONSENT_COLUMN_MAP = {
  offers: "c.pref_offers",
  birthday: "c.pref_birthday",
  anniversary: "c.pref_anniversary",
  new_launches: "c.pref_new_launches",
  weekly_updates: "c.pref_weekly_updates",
} as const;

/**
 * Fans out a campaign to all active, opted-in customers matching `audience_filter`.
 * Respects RED quality-rating pause, quiet-hour deferral, and deterministic idempotency keys.
 */
export async function processCampaignFanout(
  deps: CampaignFanoutDeps,
  payload: { campaignId: string; businessId: string; at?: Date }
): Promise<CampaignFanoutResult> {
  const { pool } = deps;
  const now = payload.at ?? new Date();

  const res = await pool.query<{
    id: string;
    business_id: string;
    business_name: string;
    branch_id: string | null;
    timezone: string;
    messaging_policy: MessagingPolicy;
    quality_rating: string | null;
    status: string;
    audience_filter: AudienceFilter;
    variable_values: Record<string, string>;
    coupon_config: Record<string, unknown>;
    template_id: string | null;
    template_meta_name: string | null;
    template_language: string | null;
    template_category: MessageCategory | null;
  }>(
    `SELECT ca.id, ca.business_id, b.name AS business_name, ca.branch_id, b.timezone,
            b.messaging_policy, w.quality_rating, ca.status, ca.audience_filter,
            ca.variable_values, ca.coupon_config, ca.template_id,
            t.meta_name AS template_meta_name, t.language AS template_language, t.category AS template_category
     FROM public.campaigns ca
     JOIN public.businesses b ON b.id = ca.business_id
     LEFT JOIN public.whatsapp_accounts w ON w.business_id = b.id
     LEFT JOIN public.message_templates t ON t.id = ca.template_id
     WHERE ca.id = $1 AND ca.business_id = $2`,
    [payload.campaignId, payload.businessId]
  );

  const camp = res.rows[0];
  if (!camp) return { status: "skipped", enqueued: 0, estimatedCostPaise: 0, reason: "Campaign not found" };
  if (!["draft", "scheduled", "sending"].includes(camp.status)) {
    return { status: "skipped", enqueued: 0, estimatedCostPaise: 0, reason: `Status is ${camp.status}` };
  }

  if (camp.quality_rating === "RED" || camp.messaging_policy?.autoPausedReason) {
    const reason = camp.messaging_policy?.autoPausedReason ?? "WhatsApp quality rating is RED";
    await pool.query(
      `UPDATE public.campaigns SET status = 'paused', pause_reason = $2 WHERE id = $1`,
      [camp.id, reason]
    );
    return { status: "paused", enqueued: 0, estimatedCostPaise: 0, reason };
  }

  const filter = camp.audience_filter ?? {};
  const consentPurpose = filter.consentPurpose ?? "offers";
  const consentCol = CONSENT_COLUMN_MAP[consentPurpose] ?? "c.pref_offers";

  const where: string[] = [
    "c.business_id = $1",
    "c.status = 'active'",
    "c.opted_out_all = false",
    `${consentCol} = true`,
  ];
  const params: unknown[] = [camp.business_id];

  if (typeof filter.minVisits === "number" && filter.minVisits > 0) {
    params.push(filter.minVisits);
    where.push(`c.total_visits >= $${params.length}`);
  }
  if (typeof filter.inactiveDays === "number" && filter.inactiveDays > 0) {
    params.push(now.toISOString(), filter.inactiveDays);
    where.push(`COALESCE(c.last_visit_at, c.created_at) <= ($${params.length - 1}::timestamptz - make_interval(days => $${params.length}))`);
  }
  if (filter.qrCodeId) {
    params.push(filter.qrCodeId);
    where.push(`c.source_qr_id = $${params.length}`);
  }
  if (Array.isArray(filter.tags) && filter.tags.length > 0) {
    params.push(filter.tags);
    where.push(
      `EXISTS (SELECT 1 FROM public.customer_tags ct WHERE ct.business_id = c.business_id AND ct.customer_id = c.id AND ct.tag = ANY($${params.length}::text[]))`
    );
  }

  const customers = await pool.query<{ id: string; name: string; wa_id: string }>(
    `SELECT c.id, c.name, c.wa_id FROM public.customers c WHERE ${where.join(" AND ")} ORDER BY c.created_at ASC`,
    params
  );

  const category = camp.template_category ?? "marketing";
  const estimatedCostPaise = customers.rows.length * estimateMessageCostPaise(category, false);

  await pool.query(
    `UPDATE public.campaigns
     SET status = 'sending', estimated_recipients = $2, estimated_cost_paise = $3, pause_reason = NULL
     WHERE id = $1`,
    [camp.id, customers.rows.length, estimatedCostPaise]
  );

  const localHhmm = getLocalHhmm(now, camp.timezone || "Asia/Kolkata");
  const delayMs = getQuietHoursDelayMs(
    localHhmm,
    camp.messaging_policy?.quietHoursStart ?? "20:30",
    camp.messaging_policy?.quietHoursEnd ?? "10:00"
  );

  const offerSummary =
    typeof camp.coupon_config?.offerSummary === "string" ? camp.coupon_config.offerSummary.trim() : "";
  const couponPrefix = typeof camp.coupon_config?.prefix === "string" ? camp.coupon_config.prefix : "CMP";
  const validDays = Math.max(1, Math.min(90, Number(camp.coupon_config?.validDays ?? 7)));
  const extraVars = Object.values(camp.variable_values ?? {}).filter((v) => typeof v === "string");

  for (const cust of customers.rows) {
    const idempotencyKey = buildIdempotencyKey({
      kind: "campaign",
      businessId: camp.business_id,
      recipientId: cust.id,
      windowKey: camp.id,
    });

    let couponCode: string | null = null;
    if (offerSummary) {
      couponCode = generateCouponCode(couponPrefix);
      await pool.query(
        `INSERT INTO public.coupons (business_id, branch_id, customer_id, campaign_id, code, offer_summary, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(days => $7))
         ON CONFLICT (business_id, code) DO NOTHING`,
        [camp.business_id, camp.branch_id, cust.id, camp.id, couponCode, offerSummary, validDays]
      );
    }

    await deps.enqueueBulk(
      {
        kind: "template",
        businessId: camp.business_id,
        customerId: cust.id,
        campaignId: camp.id,
        templateId: camp.template_id,
        idempotencyKey,
        toWaId: cust.wa_id,
        templateName: camp.template_meta_name ?? "campaign_promo_v1",
        languageCode: camp.template_language ?? "en",
        bodyParameters: [cust.name, camp.business_name, ...extraVars, ...(couponCode ? [couponCode] : [])],
        category,
        isFreeServiceWindow: false,
        isPromotional: true,
        requiredConsent: consentPurpose,
      },
      delayMs
    );
  }

  await pool.query(`UPDATE public.campaigns SET status = 'completed' WHERE id = $1`, [camp.id]);

  return {
    status: "completed",
    enqueued: customers.rows.length,
    estimatedCostPaise,
  };
}
