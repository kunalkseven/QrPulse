import {
  classifyMetaError,
  decryptSecret,
  estimateMessageCostPaise,
  getLocalHhmm,
  getQuietHoursDelayMs,
  isUnengagedForSunset,
  isWithinPromoCooldown,
  type MessagingPolicy,
} from "@qrpulse/shared";
import type { Job } from "bullmq";
import type { Pool } from "pg";
import type { WhatsAppProvider } from "../providers/types.js";
import type { DispatchMessageJob } from "../queues/names.js";

export interface PlatformWhatsAppFallback {
  phoneNumberId?: string;
  accessToken?: string;
}

export interface DispatchDeps {
  pool: Pool;
  provider: WhatsAppProvider;
  keyRing: Record<string, Buffer>;
  platformFallback?: PlatformWhatsAppFallback;
}

/**
 * Core message dispatcher shared by both inline pilot worker and standalone worker.
 * Enforces consent, quality-rating pause, quiet hours, 4-day promo cooldown,
 * sunsetting, and Meta error classification (never blindly retrying 131049).
 */
export async function processMessageDispatch(job: Job<DispatchMessageJob>, deps: DispatchDeps): Promise<void> {
  const data = job.data;
  const { pool, provider, keyRing } = deps;

  // 1. Load business policy & WhatsApp account
  const bizRes = await pool.query<{
    timezone: string;
    messaging_policy: MessagingPolicy;
    wa_mode: string;
    phone_number_id: string | null;
    access_token_enc: string | null;
    quality_rating: string;
    wa_status: string;
  }>(
    `SELECT b.timezone, b.messaging_policy,
            w.mode AS wa_mode, w.phone_number_id, w.access_token_enc, w.quality_rating, w.status AS wa_status
     FROM public.businesses b
     LEFT JOIN public.whatsapp_accounts w ON w.business_id = b.id
     WHERE b.id = $1`,
    [data.businessId]
  );

  const biz = bizRes.rows[0];
  if (!biz) return;

  // Auto-paused or RED quality rating blocks promotional bulk sends immediately
  if (data.isPromotional && (biz.quality_rating === "RED" || biz.messaging_policy?.autoPausedReason)) {
    await upsertLog(pool, data, "skipped", null, biz.messaging_policy?.autoPausedReason ?? "Quality rating RED");
    return;
  }

  // 2. Re-check customer consent, cooldown & sunsetting at send time
  if (data.customerId) {
    const custRes = await pool.query<{
      status: string;
      opted_out_all: boolean;
      pref_offers: boolean;
      pref_birthday: boolean;
      pref_anniversary: boolean;
      pref_new_launches: boolean;
      pref_weekly_updates: boolean;
      last_promo_sent_at: Date | null;
      last_engaged_at: Date | null;
      created_at: Date;
    }>(
      `SELECT status, opted_out_all, pref_offers, pref_birthday, pref_anniversary,
              pref_new_launches, pref_weekly_updates, last_promo_sent_at, last_engaged_at, created_at
       FROM public.customers WHERE id = $1 AND business_id = $2`,
      [data.customerId, data.businessId]
    );
    const cust = custRes.rows[0];
    if (!cust || cust.status !== "active" || cust.opted_out_all) {
      await upsertLog(pool, data, "skipped", null, "Customer opted out or inactive");
      return;
    }

    if (data.requiredConsent) {
      const consentMap = {
        offers: cust.pref_offers,
        birthday: cust.pref_birthday,
        anniversary: cust.pref_anniversary,
        new_launches: cust.pref_new_launches,
        weekly_updates: cust.pref_weekly_updates,
      };
      if (!consentMap[data.requiredConsent]) {
        await upsertLog(pool, data, "skipped", null, `Missing ${data.requiredConsent} consent`);
        return;
      }
    }

    if (data.isPromotional) {
      const cooldownDays = biz.messaging_policy?.promoCooldownDays ?? 4;
      if (isWithinPromoCooldown(cust.last_promo_sent_at, cooldownDays)) {
        await upsertLog(pool, data, "skipped_cooldown", null, `Within ${cooldownDays}-day promo cooldown`);
        return;
      }

      const sunsetDays = biz.messaging_policy?.sunsetAfterInactiveDays ?? 90;
      if (
        data.requiredConsent === "weekly_updates" &&
        isUnengagedForSunset(cust.last_engaged_at, cust.created_at, sunsetDays)
      ) {
        await upsertLog(pool, data, "skipped_sunset", null, `Unengaged for ${sunsetDays}+ days`);
        return;
      }

      // Quiet hours deferral
      const localHhmm = getLocalHhmm(new Date(), biz.timezone || "Asia/Kolkata");
      const delayMs = getQuietHoursDelayMs(
        localHhmm,
        biz.messaging_policy?.quietHoursStart ?? "20:30",
        biz.messaging_policy?.quietHoursEnd ?? "10:00"
      );
      if (delayMs > 0) {
        await job.moveToDelayed(Date.now() + delayMs, job.token);
        return;
      }
    }
  }

  // 3. Resolve WhatsApp credentials (dedicated business WABA -> platform shared WABA fallback -> mock)
  let accessToken = "mock-token";
  let phoneNumberId = biz.phone_number_id ?? deps.platformFallback?.phoneNumberId ?? "mock-phone-id";

  if (provider.mode === "meta") {
    if (biz.wa_status === "restricted") {
      await upsertLog(pool, data, "failed", "190", "WhatsApp account is restricted");
      return;
    }
    if (biz.access_token_enc && biz.phone_number_id) {
      accessToken = decryptSecret(biz.access_token_enc, keyRing);
      phoneNumberId = biz.phone_number_id;
    } else if (deps.platformFallback?.phoneNumberId && deps.platformFallback?.accessToken) {
      phoneNumberId = deps.platformFallback.phoneNumberId;
      accessToken = deps.platformFallback.accessToken;
    } else {
      await upsertLog(pool, data, "failed", "190", "WhatsApp account disconnected and no platform WABA fallback configured");
      return;
    }
  }

  // 4. Send via Mock or direct Meta Cloud API
  const result =
    data.kind === "service_text"
      ? await provider.sendServiceText({
          phoneNumberId,
          accessToken,
          toWaId: data.toWaId,
          text: data.serviceText ?? "",
        })
      : await provider.sendTemplate({
          phoneNumberId,
          accessToken,
          toWaId: data.toWaId,
          templateName: data.templateName ?? "welcome_reward_v1",
          languageCode: data.languageCode ?? "en",
          bodyParameters: data.bodyParameters ?? [],
        });

  if (result.ok) {
    const costPaise = estimateMessageCostPaise(data.category, data.isFreeServiceWindow);
    await upsertLog(pool, data, "sent", null, null, result.wamid ?? null, costPaise);

    if (data.customerId && data.isPromotional) {
      await pool.query(
        `UPDATE public.customers
         SET last_promo_sent_at = now(),
             promos_sent_this_month = promos_sent_this_month + 1,
             consecutive_failures = 0
         WHERE id = $1 AND business_id = $2`,
        [data.customerId, data.businessId]
      );
    }
    return;
  }

  // 5. Classify Meta error matrix strictly
  const classified = classifyMetaError(result.errorCode ?? null, result.httpStatus);
  await upsertLog(pool, data, classified.status, String(result.errorCode ?? ""), classified.reason);

  if (classified.action === "pause_tenant_auth") {
    await pool.query(
      `UPDATE public.whatsapp_accounts SET status = 'restricted' WHERE business_id = $1`,
      [data.businessId]
    );
    await pool.query(
      `UPDATE public.businesses
       SET messaging_policy = jsonb_set(messaging_policy, '{autoPausedReason}', to_jsonb($2::text))
       WHERE id = $1`,
      [data.businessId, classified.reason]
    );
    return;
  }

  if (classified.action === "delay_10m") {
    await job.moveToDelayed(Date.now() + 10 * 60 * 1000, job.token);
    return;
  }

  if (classified.action === "retry_backoff") {
    throw new Error(classified.reason);
  }

  if (data.customerId && result.errorCode === 131026) {
    await pool.query(
      `UPDATE public.customers SET consecutive_failures = consecutive_failures + 1 WHERE id = $1 AND business_id = $2`,
      [data.customerId, data.businessId]
    );
  }
}

async function upsertLog(
  pool: Pool,
  data: DispatchMessageJob,
  status: string,
  errorCode: string | null,
  errorReason: string | null,
  wamid: string | null = null,
  estimatedCostPaise = 0
): Promise<void> {
  await pool.query(
    `INSERT INTO public.message_logs (
       business_id, customer_id, campaign_id, automation_id, template_id,
       idempotency_key, direction, category, is_free_service_window,
       wamid, status, meta_error_code, meta_error_reason, estimated_cost_paise,
       sent_at
     ) VALUES ($1,$2,$3,$4,$5,$6,'outbound',$7,$8,$9,$10,$11,$12,$13, CASE WHEN $10 = 'sent' THEN now() ELSE NULL END)
     ON CONFLICT (idempotency_key) DO UPDATE SET
       wamid = COALESCE(EXCLUDED.wamid, public.message_logs.wamid),
       status = EXCLUDED.status,
       meta_error_code = EXCLUDED.meta_error_code,
       meta_error_reason = EXCLUDED.meta_error_reason,
       estimated_cost_paise = EXCLUDED.estimated_cost_paise,
       sent_at = COALESCE(EXCLUDED.sent_at, public.message_logs.sent_at)`,
    [
      data.businessId,
      data.customerId,
      data.campaignId ?? null,
      data.automationId ?? null,
      data.templateId ?? null,
      data.idempotencyKey,
      data.category,
      data.isFreeServiceWindow,
      wamid,
      status,
      errorCode,
      errorReason,
      estimatedCostPaise,
    ]
  );
}
