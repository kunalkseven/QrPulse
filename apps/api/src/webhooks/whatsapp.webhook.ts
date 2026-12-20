import {
  buildIdempotencyKey,
  buildWhatsAppJoinLink,
  CURRENT_CONSENT_WORDING_VERSION,
  generateCouponCode,
  generateOpaqueToken,
  isOptOutMessage,
  parseWhatsAppJoinCode,
  sha256Hex,
  timingSafeEqualString,
  verifyHmacSha256,
} from "@qrpulse/shared";
import type { QueueClients } from "@qrpulse/worker";
import { Router } from "express";
import type { Pool } from "pg";
import type { AppConfig } from "../config/env.js";

interface MetaWebhookPayload {
  entry?: Array<{
    changes?: Array<{
      field?: string;
      value?: {
        event?: string;
        current_quality_rating?: string;
        metadata?: { phone_number_id?: string };
        statuses?: Array<{
          id: string;
          status: string;
          timestamp?: string;
          errors?: Array<{ code?: number; title?: string }>;
        }>;
        messages?: Array<{
          id: string;
          from: string; // wa_id (digits-only)
          type: string;
          text?: { body?: string };
        }>;
        contacts?: Array<{ wa_id: string; profile?: { name?: string } }>;
      };
    }>;
  }>;
}

export function createWhatsAppWebhookRouter(deps: {
  pool: Pool;
  queues: QueueClients | null;
  config: AppConfig;
}): Router {
  const router = Router();

  // Meta webhook verification challenge
  router.get("/", (req, res) => {
    const mode = String(req.query["hub.mode"] ?? "");
    const token = String(req.query["hub.verify_token"] ?? "");
    const challenge = String(req.query["hub.challenge"] ?? "");

    if (mode === "subscribe" && timingSafeEqualString(token, deps.config.META_WEBHOOK_VERIFY_TOKEN)) {
      res.status(200).send(challenge);
      return;
    }
    res.sendStatus(403);
  });

  // Meta webhook event handler (HMAC verified on raw body)
  router.post("/", async (req, res, next) => {
    try {
      const secret = deps.config.META_APP_SECRET;
      if (secret) {
        const sig = req.headers["x-hub-signature-256"] as string | undefined;
        if (!req.rawBody || !verifyHmacSha256(req.rawBody, secret, sig, "sha256=")) {
          res.status(401).json({ error: "Invalid Meta webhook signature" });
          return;
        }
      }

      const payload = req.body as MetaWebhookPayload;
      for (const entry of payload.entry ?? []) {
        for (const change of entry.changes ?? []) {
          const val = change.value;
          if (!val) continue;

          // Resolve tenant strictly from metadata.phone_number_id (never global wa_id lookup)
          const phoneNumberId = val.metadata?.phone_number_id;
          if (!phoneNumberId) continue;

          const acctRes = await deps.pool.query<{ business_id: string; name: string; slug: string }>(
            `SELECT w.business_id, b.name, b.slug
             FROM public.whatsapp_accounts w
             JOIN public.businesses b ON b.id = w.business_id
             WHERE w.phone_number_id = $1`,
            [phoneNumberId]
          );
          const dedicatedTenant = acctRes.rows[0] ?? null;
          const isPlatformShared =
            !dedicatedTenant &&
            Boolean(deps.config.PLATFORM_META_PHONE_NUMBER_ID) &&
            phoneNumberId === deps.config.PLATFORM_META_PHONE_NUMBER_ID;

          if (!dedicatedTenant && !isPlatformShared) continue;

          // 1. Quality rating updates (YELLOW throttles, RED auto-pauses bulk promos)
          if (dedicatedTenant && change.field === "phone_number_quality_update" && val.current_quality_rating) {
            const rating = val.current_quality_rating.toUpperCase();
            await deps.pool.query(
              `UPDATE public.whatsapp_accounts SET quality_rating = $2 WHERE business_id = $1`,
              [dedicatedTenant.business_id, rating]
            );
            if (rating === "RED") {
              await deps.pool.query(
                `UPDATE public.businesses
                 SET messaging_policy = jsonb_set(messaging_policy, '{autoPausedReason}', '"Meta quality rating dropped to RED — bulk promos auto-paused"'::jsonb)
                 WHERE id = $1`,
                [dedicatedTenant.business_id]
              );
            }
          }

          // 2. Delivery / read / failure status updates
          for (const st of val.statuses ?? []) {
            const mapped =
              st.status === "delivered" || st.status === "read" || st.status === "sent" || st.status === "failed"
                ? st.status
                : null;
            if (!mapped) continue;

            const err = st.errors?.[0];
            if (dedicatedTenant) {
              await deps.pool.query(
                `UPDATE public.message_logs
                 SET status = $3,
                     delivered_at = CASE WHEN $3 = 'delivered' THEN now() ELSE delivered_at END,
                     read_at = CASE WHEN $3 = 'read' THEN now() ELSE read_at END,
                     meta_error_code = COALESCE($4, meta_error_code),
                     meta_error_reason = COALESCE($5, meta_error_reason)
                 WHERE wamid = $1 AND business_id = $2`,
                [st.id, dedicatedTenant.business_id, mapped, err?.code ? String(err.code) : null, err?.title ?? null]
              );

              if (mapped === "read") {
                await deps.pool.query(
                  `UPDATE public.customers c SET last_engaged_at = now()
                   FROM public.message_logs m
                   WHERE m.wamid = $1 AND m.business_id = $2 AND c.id = m.customer_id`,
                  [st.id, dedicatedTenant.business_id]
                );
              }
            } else {
              // Platform-shared WABA: wamid is globally unique across message_logs
              await deps.pool.query(
                `UPDATE public.message_logs
                 SET status = $2,
                     delivered_at = CASE WHEN $2 = 'delivered' THEN now() ELSE delivered_at END,
                     read_at = CASE WHEN $2 = 'read' THEN now() ELSE read_at END,
                     meta_error_code = COALESCE($3, meta_error_code),
                     meta_error_reason = COALESCE($4, meta_error_reason)
                 WHERE wamid = $1`,
                [st.id, mapped, err?.code ? String(err.code) : null, err?.title ?? null]
              );
            }
          }

          // 3. Inbound messages: STOP opt-out & Mode B wa.me deep-link joins
          const contactNameMap = new Map(
            (val.contacts ?? []).map((c) => [c.wa_id, c.profile?.name ?? "Guest"])
          );

          for (const msg of val.messages ?? []) {
            const bodyText = msg.text?.body ?? "";
            const waId = msg.from;
            const phoneE164 = waId.startsWith("+") ? waId : `+${waId}`;

            // Resolve business for inbound message (dedicated WABA or Mode B slug / latest outbound log)
            let tenant = dedicatedTenant;
            const joinInfo = parseWhatsAppJoinCode(bodyText);
            if (!tenant && isPlatformShared && joinInfo) {
              const slugRes = await deps.pool.query<{ business_id: string; name: string; slug: string }>(
                `SELECT id AS business_id, name, slug FROM public.businesses WHERE slug = $1 LIMIT 1`,
                [joinInfo.businessSlug]
              );
              tenant = slugRes.rows[0] ?? null;
            }
            if (!tenant && isPlatformShared && isOptOutMessage(bodyText)) {
              const lastRes = await deps.pool.query<{ business_id: string; name: string; slug: string }>(
                `SELECT b.id AS business_id, b.name, b.slug
                 FROM public.customers c
                 JOIN public.businesses b ON b.id = c.business_id
                 WHERE c.wa_id = $1 AND c.status = 'active'
                 ORDER BY c.last_promo_sent_at DESC NULLS LAST, c.created_at DESC
                 LIMIT 1`,
                [waId]
              );
              tenant = lastRes.rows[0] ?? null;
            }
            if (!tenant) continue;

            // Immediate STOP / UNSUBSCRIBE opt-out
            if (isOptOutMessage(bodyText)) {
              const custRes = await deps.pool.query<{ id: string }>(
                `UPDATE public.customers
                 SET opted_out_all = true, pref_offers = false, pref_birthday = false,
                     pref_anniversary = false, pref_new_launches = false, pref_weekly_updates = false,
                     status = 'unsubscribed'
                 WHERE business_id = $1 AND wa_id = $2
                 RETURNING id`,
                [tenant.business_id, waId]
              );
              if (custRes.rows[0]) {
                await deps.pool.query(
                  `INSERT INTO public.consents (
                     business_id, customer_id, channel, purpose, action,
                     wording_version, wording_snapshot, source_type
                   ) VALUES ($1,$2,'whatsapp','all','withdrawn',$3,$4,'whatsapp_keyword')`,
                  [tenant.business_id, custRes.rows[0].id, CURRENT_CONSENT_WORDING_VERSION, bodyText]
                );
              }
              if (deps.queues) {
                await deps.queues.enqueueTransactional({
                  kind: "service_text",
                  businessId: tenant.business_id,
                  customerId: custRes.rows[0]?.id ?? null,
                  idempotencyKey: `optout:${tenant.business_id}:${msg.id}`,
                  toWaId: waId,
                  serviceText: `You have been unsubscribed from promotional WhatsApp messages from ${tenant.name}.`,
                  category: "service",
                  isFreeServiceWindow: true,
                  isPromotional: false,
                });
              }
              continue;
            }

            // Mode B: WhatsApp-First Join (opens FREE 24h customer service window!)
            if (joinInfo && joinInfo.businessSlug === tenant.slug) {
              const qrRes = await deps.pool.query<{ id: string; branch_id: string; offer_headline: string | null }>(
                `SELECT id, branch_id, offer_headline FROM public.qr_codes
                 WHERE business_id = $1 AND code_slug = $2 AND is_active = true
                 LIMIT 1`,
                [tenant.business_id, joinInfo.qrSlug]
              );
              const qr = qrRes.rows[0];
              if (!qr) continue;

              const guestName = contactNameMap.get(waId) ?? "Friend";
              const prefsToken = generateOpaqueToken(24);
              const custRes = await deps.pool.query<{ id: string; welcome_coupon_issued_at: Date | null }>(
                `INSERT INTO public.customers (
                   business_id, branch_id, source_qr_id, name, phone_e164, wa_id,
                   phone_verified, pref_offers, pref_birthday, pref_new_launches, pref_weekly_updates,
                   preferences_token_hash, last_engaged_at
                 ) VALUES ($1,$2,$3,$4,$5,$6,true,true,true,true,true,$7,now())
                 ON CONFLICT (business_id, phone_e164) DO UPDATE SET
                   phone_verified = true,
                   opted_out_all = false,
                   status = 'active',
                   last_engaged_at = now()
                 RETURNING id, welcome_coupon_issued_at`,
                [tenant.business_id, qr.branch_id, qr.id, guestName, phoneE164, waId, sha256Hex(prefsToken)]
              );
              const cust = custRes.rows[0];

              await deps.pool.query(
                `UPDATE public.qr_codes SET scan_count = scan_count + 1, join_count = join_count + 1 WHERE id = $1`,
                [qr.id]
              );

              let replyText = `Welcome back to ${tenant.name}, ${guestName}!`;
              if (!cust.welcome_coupon_issued_at) {
                const code = generateCouponCode("WLCM");
                const offer = qr.offer_headline ?? "10% OFF your next visit";
                await deps.pool.query(
                  `INSERT INTO public.coupons (business_id, branch_id, customer_id, code, offer_summary, expires_at)
                   VALUES ($1,$2,$3,$4,$5, now() + interval '14 days')`,
                  [tenant.business_id, qr.branch_id, cust.id, code, offer]
                );
                await deps.pool.query(
                  `UPDATE public.customers SET welcome_coupon_issued_at = now() WHERE id = $1`,
                  [cust.id]
                );
                replyText = `Hi ${guestName}! Welcome to ${tenant.name}.\nYour reward: ${offer}\nCode: ${code}\nShow at counter to redeem. Manage prefs: ${deps.config.WEB_APP_URL}/preferences/${prefsToken}\nReply STOP anytime to opt out.`;
              }

              await deps.pool.query(
                `INSERT INTO public.consents (
                   business_id, customer_id, channel, purpose, action,
                   wording_version, wording_snapshot, source_type, source_qr_id
                 ) VALUES ($1,$2,'whatsapp','offers','granted',$3,$4,'whatsapp_join',$5)`,
                [
                  tenant.business_id,
                  cust.id,
                  CURRENT_CONSENT_WORDING_VERSION,
                  `WhatsApp-initiated join via ${buildWhatsAppJoinLink(phoneE164, tenant.slug, joinInfo.qrSlug)}`,
                  qr.id,
                ]
              );

              if (deps.queues) {
                await deps.queues.enqueueTransactional({
                  kind: "service_text",
                  businessId: tenant.business_id,
                  customerId: cust.id,
                  idempotencyKey: buildIdempotencyKey({
                    kind: "welcome",
                    businessId: tenant.business_id,
                    recipientId: cust.id,
                    windowKey: msg.id,
                  }),
                  toWaId: waId,
                  serviceText: replyText,
                  category: "service",
                  isFreeServiceWindow: true, // FREE 24h customer-initiated window!
                  isPromotional: false,
                });
              }
            }
          }
        }
      }

      res.status(200).json({ received: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
