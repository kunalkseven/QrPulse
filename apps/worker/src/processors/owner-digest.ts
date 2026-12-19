import {
  buildIdempotencyKey,
  formatInrFromPaise,
  getLocalDateParts,
  normalizePhone,
  type LocalDateParts,
  type OwnerDigestConfig,
} from "@qrpulse/shared";
import type { Pool } from "pg";
import type { DispatchMessageJob } from "../queues/names.js";

export interface OwnerDigestDeps {
  pool: Pool;
  enqueueTransactional: (job: DispatchMessageJob) => Promise<void>;
}

export interface OwnerDigestMetrics {
  businessName: string;
  weekKey: string;
  newCustomers: number;
  totalCustomers: number;
  couponsRedeemed: number;
  verifiedRevenuePaise: number;
  messagesSent: number;
  freeWindowMessages: number;
  estimatedMetaCostPaise: number;
  topQrLabel: string | null;
}

export function shouldSendOwnerDigestNow(config: OwnerDigestConfig | null | undefined, local: LocalDateParts): boolean {
  if (!config || !config.enabled || !config.whatsappPhoneE164) return false;
  const targetDay = typeof config.dayOfWeek === "number" ? config.dayOfWeek : 1; // Monday default
  const targetTime = typeof config.timeLocal === "string" ? config.timeLocal : "10:00";
  const targetHour = Number(targetTime.split(":")[0] ?? 10);
  return local.dayOfWeek === targetDay && local.hour === targetHour;
}

export function formatOwnerDigestText(m: OwnerDigestMetrics): string {
  const lines = [
    `*${m.businessName} — Weekly QrPulse Digest (${m.weekKey})*`,
    ``,
    `• New opted-in customers: *+${m.newCustomers}* (Total: ${m.totalCustomers})`,
    `• Coupons redeemed: *${m.couponsRedeemed}*`,
    `• Verified campaign sales: *${formatInrFromPaise(m.verifiedRevenuePaise)}*`,
    `• WhatsApp messages sent: ${m.messagesSent} (${m.freeWindowMessages} free 24h window)`,
    `• Est. Meta spend: ${formatInrFromPaise(m.estimatedMetaCostPaise)}`,
  ];
  if (m.topQrLabel) {
    lines.push(`• Top QR placement: *${m.topQrLabel}*`);
  }
  lines.push(``, `Reply anytime to review campaigns with your QrPulse team.`);
  return lines.join("\n");
}

export async function computeWeeklyDigestMetrics(
  pool: Pool,
  businessId: string,
  businessName: string,
  weekKey: string
): Promise<OwnerDigestMetrics> {
  const [cust, coupons, msgs, qr] = await Promise.all([
    pool.query<{ total: number; added: number }>(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS added
       FROM public.customers
       WHERE business_id = $1 AND status = 'active'`,
      [businessId]
    ),
    pool.query<{ redeemed: number; revenue_paise: string }>(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'redeemed' AND redeemed_at >= now() - interval '7 days')::int AS redeemed,
         COALESCE(SUM(bill_amount_paise) FILTER (WHERE status = 'redeemed' AND redeemed_at >= now() - interval '7 days'), 0)::text AS revenue_paise
       FROM public.coupons
       WHERE business_id = $1`,
      [businessId]
    ),
    pool.query<{ sent: number; free_window: number; cost_paise: string }>(
      `SELECT
         COUNT(*) FILTER (WHERE status IN ('sent','delivered','read') AND created_at >= now() - interval '7 days')::int AS sent,
         COUNT(*) FILTER (WHERE is_free_service_window = true AND created_at >= now() - interval '7 days')::int AS free_window,
         COALESCE(SUM(estimated_cost_paise) FILTER (WHERE created_at >= now() - interval '7 days'), 0)::text AS cost_paise
       FROM public.message_logs
       WHERE business_id = $1`,
      [businessId]
    ),
    pool.query<{ label: string }>(
      `SELECT label FROM public.qr_codes
       WHERE business_id = $1
       ORDER BY join_count DESC, scan_count DESC
       LIMIT 1`,
      [businessId]
    ),
  ]);

  return {
    businessName,
    weekKey,
    newCustomers: cust.rows[0]?.added ?? 0,
    totalCustomers: cust.rows[0]?.total ?? 0,
    couponsRedeemed: coupons.rows[0]?.redeemed ?? 0,
    verifiedRevenuePaise: Number(coupons.rows[0]?.revenue_paise ?? 0),
    messagesSent: msgs.rows[0]?.sent ?? 0,
    freeWindowMessages: msgs.rows[0]?.free_window ?? 0,
    estimatedMetaCostPaise: Number(msgs.rows[0]?.cost_paise ?? 0),
    topQrLabel: qr.rows[0]?.label ?? null,
  };
}

/**
 * Evaluates all active businesses for the Monday 10 AM Owner WhatsApp Digest.
 * Set `force: true` with a specific `businessId` to send an immediate test/demo digest.
 */
export async function processOwnerDigest(
  deps: OwnerDigestDeps,
  options: { at?: Date; businessId?: string; force?: boolean } = {}
): Promise<{ sent: number; previews: OwnerDigestMetrics[] }> {
  const now = options.at ?? new Date();
  const params: unknown[] = [];
  let bizFilter = "";
  if (options.businessId) {
    params.push(options.businessId);
    bizFilter = `AND id = $1`;
  }

  const res = await deps.pool.query<{
    id: string;
    name: string;
    timezone: string;
    owner_digest: OwnerDigestConfig;
  }>(
    `SELECT id, name, timezone, owner_digest
     FROM public.businesses
     WHERE status IN ('trial', 'active') ${bizFilter}`,
    params
  );

  let sent = 0;
  const previews: OwnerDigestMetrics[] = [];

  for (const biz of res.rows) {
    const local = getLocalDateParts(now, biz.timezone || "Asia/Kolkata");
    if (!options.force && !shouldSendOwnerDigestNow(biz.owner_digest, local)) continue;

    const metrics = await computeWeeklyDigestMetrics(deps.pool, biz.id, biz.name, local.isoWeekKey);
    previews.push(metrics);

    const phone = biz.owner_digest?.whatsappPhoneE164;
    if (!phone) continue;
    let toWaId: string;
    try {
      toWaId = normalizePhone(phone).waId;
    } catch {
      continue;
    }

    const idempotencyKey = buildIdempotencyKey({
      kind: "digest",
      businessId: biz.id,
      recipientId: toWaId,
      windowKey: options.force ? `${local.isoWeekKey}:manual:${Date.now()}` : local.isoWeekKey,
    });

    await deps.enqueueTransactional({
      kind: "template",
      businessId: biz.id,
      customerId: null,
      idempotencyKey,
      toWaId,
      templateName: "owner_weekly_digest_v1",
      languageCode: "en",
      bodyParameters: [
        metrics.businessName,
        String(metrics.newCustomers),
        String(metrics.couponsRedeemed),
        formatInrFromPaise(metrics.verifiedRevenuePaise),
        formatInrFromPaise(metrics.estimatedMetaCostPaise),
      ],
      serviceText: formatOwnerDigestText(metrics),
      category: "utility",
      isFreeServiceWindow: false,
      isPromotional: false,
    });
    sent += 1;
  }

  return { sent, previews };
}
