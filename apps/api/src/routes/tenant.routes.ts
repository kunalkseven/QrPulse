import {
  buildWhatsAppJoinLink,
  createCampaignSchema,
  createQrCodeSchema,
  createServiceRequestSchema,
  decryptSecret,
  encryptSecret,
  redeemCouponSchema,
  updateAutomationSchema,
} from "@qrpulse/shared";
import { processOwnerDigest, type QueueClients, type WhatsAppProvider } from "@qrpulse/worker";
import { Router } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { withTransaction } from "../config/db.js";
import type { AppConfig } from "../config/env.js";
import { generateInvoicePdfBuffer } from "../lib/invoice-pdf.js";
import { renderQrPngBuffer, renderQrSvg } from "../lib/qr-svg.js";
import { createRazorpayPaymentLink } from "../lib/razorpay.js";

export function createTenantRouter(deps: {
  pool: Pool;
  config: AppConfig;
  provider: WhatsAppProvider;
  queues: QueueClients | null;
  requireAuth: (req: any, res: any, next: any) => Promise<void>;
  requireTenant: (roles?: any) => (req: any, res: any, next: any) => void;
}): Router {
  const router = Router();
  router.use(deps.requireAuth);

  // Business profile & onboarding readiness checklist
  router.get("/business", deps.requireTenant(), async (req, res, next) => {
    try {
      const result = await deps.pool.query(
        `SELECT id, name, slug, industry, timezone, currency, logo_storage_path, primary_color,
                welcome_headline, privacy_policy_url, onboarding_state, messaging_policy, owner_digest, status
         FROM public.businesses WHERE id = $1`,
        [req.auth!.businessId]
      );
      res.json(result.rows[0] ?? null);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/onboarding", deps.requireTenant(["owner", "manager"]), async (req, res, next) => {
    try {
      const patch = z.record(z.boolean()).parse(req.body);
      const result = await deps.pool.query(
        `UPDATE public.businesses
         SET onboarding_state = onboarding_state || $2::jsonb
         WHERE id = $1
         RETURNING onboarding_state`,
        [req.auth!.businessId, JSON.stringify(patch)]
      );
      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  });

  // Branches
  router.get("/branches", deps.requireTenant(), async (req, res, next) => {
    try {
      const result = await deps.pool.query(
        `SELECT id, name, slug, address, city, google_review_url, is_primary FROM public.branches WHERE business_id = $1 ORDER BY is_primary DESC, created_at ASC`,
        [req.auth!.businessId]
      );
      res.json(result.rows);
    } catch (err) {
      next(err);
    }
  });

  // Dynamic QR Codes (Mode A: Web Form & Mode B: WhatsApp-First)
  router.get("/qr-codes", deps.requireTenant(), async (req, res, next) => {
    try {
      const result = await deps.pool.query(
        `SELECT q.*, b.slug AS business_slug, br.name AS branch_name, w.display_phone_number
         FROM public.qr_codes q
         JOIN public.businesses b ON b.id = q.business_id
         JOIN public.branches br ON br.id = q.branch_id
         LEFT JOIN public.whatsapp_accounts w ON w.business_id = b.id
         WHERE q.business_id = $1
         ORDER BY q.created_at DESC`,
        [req.auth!.businessId]
      );
      const rows = result.rows.map((r) => ({
        ...r,
        webUrl: `${deps.config.WEB_APP_URL}/join/${r.business_slug}/${r.code_slug}`,
        whatsappUrl: r.display_phone_number
          ? buildWhatsAppJoinLink(r.display_phone_number, r.business_slug, r.code_slug)
          : null,
      }));
      res.json(rows);
    } catch (err) {
      next(err);
    }
  });

  router.post("/qr-codes", deps.requireTenant(["owner", "manager", "staff"]), async (req, res, next) => {
    try {
      const parsed = createQrCodeSchema.parse(req.body);
      // Enforce dynamic per-business entitlement limit
      const limitRes = await deps.pool.query<{ max_qr_codes: number; current_count: string }>(
        `SELECT e.max_qr_codes,
                (SELECT COUNT(*) FROM public.qr_codes WHERE business_id = $1)::text AS current_count
         FROM public.business_entitlements e WHERE e.business_id = $1`,
        [req.auth!.businessId]
      );
      const limit = limitRes.rows[0];
      if (limit && Number(limit.current_count) >= limit.max_qr_codes) {
        res.status(403).json({ error: `QR limit reached (${limit.max_qr_codes}). Contact QrPulse to expand your limit.` });
        return;
      }

      const result = await deps.pool.query(
        `INSERT INTO public.qr_codes (business_id, branch_id, label, code_slug, placement, mode, offer_headline)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING *`,
        [
          req.auth!.businessId,
          parsed.branchId,
          parsed.label,
          parsed.codeSlug,
          parsed.placement,
          parsed.mode,
          parsed.offerHeadline ?? null,
        ]
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  });

  router.get("/qr-codes/:id/download", deps.requireTenant(), async (req, res, next) => {
    try {
      const format = req.query.format === "png" ? "png" : "svg";
      const result = await deps.pool.query<{
        code_slug: string;
        mode: string;
        business_slug: string;
        primary_color: string;
        display_phone_number: string | null;
      }>(
        `SELECT q.code_slug, q.mode, b.slug AS business_slug, b.primary_color, w.display_phone_number
         FROM public.qr_codes q
         JOIN public.businesses b ON b.id = q.business_id
         LEFT JOIN public.whatsapp_accounts w ON w.business_id = b.id
         WHERE q.id = $1 AND q.business_id = $2`,
        [req.params.id, req.auth!.businessId]
      );
      const qr = result.rows[0];
      if (!qr) {
        res.status(404).json({ error: "QR code not found" });
        return;
      }
      const url =
        qr.mode === "whatsapp_first" && qr.display_phone_number
          ? buildWhatsAppJoinLink(qr.display_phone_number, qr.business_slug, qr.code_slug)
          : `${deps.config.WEB_APP_URL}/join/${qr.business_slug}/${qr.code_slug}`;

      if (format === "png") {
        const png = await renderQrPngBuffer(url, qr.primary_color || "#0F766E");
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Content-Disposition", `attachment; filename="${qr.code_slug}.png"`);
        res.send(png);
        return;
      }
      const svg = await renderQrSvg(url, qr.primary_color || "#0F766E");
      res.setHeader("Content-Type", "image/svg+xml");
      res.setHeader("Content-Disposition", `attachment; filename="${qr.code_slug}.svg"`);
      res.send(svg);
    } catch (err) {
      next(err);
    }
  });

  // Customers CRM + DPDP right-to-erasure
  router.get("/customers", deps.requireTenant(["owner", "manager", "staff"]), async (req, res, next) => {
    try {
      const q = String(req.query.q ?? "").trim();
      const result = await deps.pool.query(
        `SELECT id, name, phone_e164, phone_verified, dob, anniversary, favorite_category,
                pref_offers, pref_birthday, pref_weekly_updates, opted_out_all,
                total_visits, last_visit_at, status, created_at
         FROM public.customers
         WHERE business_id = $1
           AND ($2 = '' OR name ILIKE '%' || $2 || '%' OR phone_e164 ILIKE '%' || $2 || '%')
         ORDER BY created_at DESC
         LIMIT 100`,
        [req.auth!.businessId, q]
      );
      res.json(result.rows);
    } catch (err) {
      next(err);
    }
  });

  router.post("/customers/:id/forget", deps.requireTenant(["owner"]), async (req, res, next) => {
    try {
      await withTransaction(deps.pool, async (client) => {
        const upd = await client.query<{ id: string }>(
          `UPDATE public.customers
           SET name = 'Anonymized Customer',
               phone_e164 = 'erased:' || id::text,
               wa_id = 'erased:' || id::text,
               dob = NULL, dob_month = NULL, dob_day = NULL,
               anniversary = NULL, anniversary_month = NULL, anniversary_day = NULL,
               favorite_category = NULL, preferences_token_hash = NULL,
               opted_out_all = true, pref_offers = false, pref_birthday = false,
               pref_anniversary = false, pref_new_launches = false, pref_weekly_updates = false,
               status = 'anonymized'
           WHERE id = $1 AND business_id = $2
           RETURNING id`,
          [req.params.id, req.auth!.businessId]
        );
        if (!upd.rows[0]) throw new Error("Customer not found");
        await client.query(
          `INSERT INTO public.consents (business_id, customer_id, channel, purpose, action, wording_version, wording_snapshot, source_type)
           VALUES ($1,$2,'whatsapp','all','withdrawn','dpdp-erasure','Right to erasure executed','admin_erasure')`,
          [req.auth!.businessId, req.params.id]
        );
        await client.query(
          `INSERT INTO public.audit_logs (business_id, actor_id, action, entity_type, entity_id)
           VALUES ($1,$2,'customer_forget','customer',$3)`,
          [req.auth!.businessId, req.auth!.userId, req.params.id]
        );
      });
      res.json({ anonymized: true });
    } catch (err) {
      next(err);
    }
  });

  // WhatsApp connection status & Embedded Signup
  router.get("/whatsapp/status", deps.requireTenant(), async (req, res, next) => {
    try {
      const result = await deps.pool.query<{
        mode: string;
        waba_id: string | null;
        phone_number_id: string | null;
        display_phone_number: string | null;
        quality_rating: string;
        messaging_tier: string;
        status: string;
        last_synced_at: Date | null;
      }>(
        `SELECT mode, waba_id, phone_number_id, display_phone_number, quality_rating, messaging_tier, status, last_synced_at
         FROM public.whatsapp_accounts WHERE business_id = $1`,
        [req.auth!.businessId]
      );
      const row = result.rows[0];
      const hasPlatformFallback = Boolean(
        deps.config.PLATFORM_META_PHONE_NUMBER_ID && deps.config.PLATFORM_META_ACCESS_TOKEN
      );
      const isDedicated = Boolean(row?.phone_number_id);
      const usingPlatformSender = !isDedicated && (hasPlatformFallback || deps.provider.mode === "mock");

      res.json({
        mode: row?.mode ?? deps.provider.mode,
        status: isDedicated ? row.status : usingPlatformSender ? "connected" : "disconnected",
        display_phone_number: isDedicated
          ? row.display_phone_number
          : deps.config.PLATFORM_META_DISPLAY_PHONE ?? row?.display_phone_number ?? null,
        quality_rating: row?.quality_rating ?? "GREEN",
        messaging_tier: row?.messaging_tier ?? "TIER_250",
        usingPlatformSender,
        last_synced_at: row?.last_synced_at ?? null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/whatsapp/embedded-signup", deps.requireTenant(["owner"]), async (req, res, next) => {
    try {
      const body = z
        .object({
          code: z.string().min(4),
          wabaId: z.string().min(3),
          phoneNumberId: z.string().min(3),
          displayPhoneNumber: z.string().min(6),
        })
        .parse(req.body);

      const exchanged = await deps.provider.exchangeEmbeddedSignupCode(body.code);
      const tokenEnc = encryptSecret(exchanged.accessToken, deps.config.ACTIVE_ENCRYPTION_KEY_ID, deps.config.keyRing);

      await deps.pool.query(
        `INSERT INTO public.whatsapp_accounts (
           business_id, mode, waba_id, phone_number_id, display_phone_number,
           access_token_enc, status, last_synced_at
         ) VALUES ($1,$2,$3,$4,$5,$6,'connected',now())
         ON CONFLICT (business_id) DO UPDATE SET
           mode = EXCLUDED.mode,
           waba_id = EXCLUDED.waba_id,
           phone_number_id = EXCLUDED.phone_number_id,
           display_phone_number = EXCLUDED.display_phone_number,
           access_token_enc = EXCLUDED.access_token_enc,
           status = 'connected',
           last_synced_at = now()`,
        [
          req.auth!.businessId,
          deps.provider.mode === "meta" ? "embedded_signup" : "mock",
          body.wabaId,
          body.phoneNumberId,
          body.displayPhoneNumber,
          tokenEnc,
        ]
      );

      await deps.pool.query(
        `UPDATE public.businesses
         SET onboarding_state = jsonb_set(onboarding_state, '{wabaConnected}', 'true'::jsonb)
         WHERE id = $1`,
        [req.auth!.businessId]
      );

      res.json({ connected: true, mode: deps.provider.mode });
    } catch (err) {
      next(err);
    }
  });

  // Direct per-owner WABA connection (System User / Cloud API token)
  router.post("/whatsapp/connect", deps.requireTenant(["owner"]), async (req, res, next) => {
    try {
      const body = z
        .object({
          wabaId: z.string().trim().min(3),
          phoneNumberId: z.string().trim().min(3),
          displayPhoneNumber: z.string().trim().min(6),
          accessToken: z.string().trim().min(10),
        })
        .parse(req.body);

      const tokenEnc = encryptSecret(body.accessToken, deps.config.ACTIVE_ENCRYPTION_KEY_ID, deps.config.keyRing);

      await deps.pool.query(
        `INSERT INTO public.whatsapp_accounts (
           business_id, mode, waba_id, phone_number_id, display_phone_number,
           access_token_enc, status, last_synced_at
         ) VALUES ($1,$2,$3,$4,$5,$6,'connected',now())
         ON CONFLICT (business_id) DO UPDATE SET
           mode = EXCLUDED.mode,
           waba_id = EXCLUDED.waba_id,
           phone_number_id = EXCLUDED.phone_number_id,
           display_phone_number = EXCLUDED.display_phone_number,
           access_token_enc = EXCLUDED.access_token_enc,
           status = 'connected',
           last_synced_at = now()`,
        [
          req.auth!.businessId,
          deps.provider.mode === "meta" ? "sandbox" : "mock",
          body.wabaId,
          body.phoneNumberId,
          body.displayPhoneNumber,
          tokenEnc,
        ]
      );

      await deps.pool.query(
        `UPDATE public.businesses
         SET onboarding_state = jsonb_set(onboarding_state, '{wabaConnected}', 'true'::jsonb)
         WHERE id = $1`,
        [req.auth!.businessId]
      );

      res.json({ connected: true, displayPhoneNumber: body.displayPhoneNumber, mode: deps.provider.mode });
    } catch (err) {
      next(err);
    }
  });

  // Templates list & Meta Cloud API sync
  router.get("/templates", deps.requireTenant(), async (req, res, next) => {
    try {
      const result = await deps.pool.query(
        `SELECT id, meta_template_id, meta_name, display_name, language, category, status, body_text, rejection_reason, updated_at
         FROM public.message_templates
         WHERE business_id = $1
         ORDER BY created_at DESC`,
        [req.auth!.businessId]
      );
      res.json(result.rows);
    } catch (err) {
      next(err);
    }
  });

  router.post("/templates/sync", deps.requireTenant(["owner", "manager"]), async (req, res, next) => {
    try {
      const acctRes = await deps.pool.query<{ waba_id: string | null; access_token_enc: string | null; mode: string }>(
        `SELECT waba_id, access_token_enc, mode FROM public.whatsapp_accounts WHERE business_id = $1`,
        [req.auth!.businessId]
      );
      const acct = acctRes.rows[0];
      let accessToken = "mock-token";
      let wabaId = acct?.waba_id ?? "mock-waba";
      if (deps.provider.mode === "meta") {
        if (acct?.waba_id && acct?.access_token_enc) {
          wabaId = acct.waba_id;
          accessToken = decryptSecret(acct.access_token_enc, deps.config.keyRing);
        } else if (deps.config.PLATFORM_META_WABA_ID && deps.config.PLATFORM_META_ACCESS_TOKEN) {
          wabaId = deps.config.PLATFORM_META_WABA_ID;
          accessToken = deps.config.PLATFORM_META_ACCESS_TOKEN;
        } else {
          res.status(400).json({ error: "WhatsApp sender not configured yet. Contact QrPulse support." });
          return;
        }
      }

      const synced = await deps.provider.syncTemplates(wabaId, accessToken);
      for (const tpl of synced) {
        await deps.pool.query(
          `INSERT INTO public.message_templates (
             business_id, meta_template_id, meta_name, display_name, language, category, status, body_text, components_json
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
           ON CONFLICT (business_id, meta_name, language) DO UPDATE SET
             meta_template_id = EXCLUDED.meta_template_id,
             category = EXCLUDED.category,
             status = EXCLUDED.status,
             body_text = EXCLUDED.body_text,
             components_json = EXCLUDED.components_json`,
          [
            req.auth!.businessId,
            tpl.metaTemplateId,
            tpl.metaName,
            tpl.metaName.replace(/_/g, " "),
            tpl.language,
            tpl.category,
            tpl.status,
            tpl.bodyText,
            JSON.stringify(tpl.componentsJson),
          ]
        );
      }

      await deps.pool.query(
        `UPDATE public.whatsapp_accounts SET last_synced_at = now() WHERE business_id = $1`,
        [req.auth!.businessId]
      );
      if (synced.some((t) => t.status === "approved")) {
        await deps.pool.query(
          `UPDATE public.businesses SET onboarding_state = jsonb_set(onboarding_state, '{templatesApproved}', 'true'::jsonb) WHERE id = $1`,
          [req.auth!.businessId]
        );
      }
      res.json({ synced: synced.length, mode: deps.provider.mode });
    } catch (err) {
      next(err);
    }
  });

  // Automations, Templates & Message Logs
  router.get("/automations", deps.requireTenant(), async (req, res, next) => {
    try {
      const result = await deps.pool.query(
        `SELECT a.*, t.meta_name AS template_name, t.status AS template_status
         FROM public.automations a
         LEFT JOIN public.message_templates t ON t.id = a.template_id
         WHERE a.business_id = $1 ORDER BY a.created_at ASC`,
        [req.auth!.businessId]
      );
      res.json(result.rows);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/automations/:id", deps.requireTenant(["owner", "manager"]), async (req, res, next) => {
    try {
      const parsed = updateAutomationSchema.parse(req.body);
      const result = await deps.pool.query(
        `UPDATE public.automations
         SET name = COALESCE($3, name),
             is_enabled = COALESCE($4, is_enabled),
             template_id = CASE WHEN $5::boolean THEN $6::uuid ELSE template_id END,
             trigger_config = CASE WHEN $7::jsonb IS NOT NULL THEN trigger_config || $7::jsonb ELSE trigger_config END,
             coupon_config = CASE WHEN $8::jsonb IS NOT NULL THEN coupon_config || $8::jsonb ELSE coupon_config END
         WHERE id = $1 AND business_id = $2
         RETURNING *`,
        [
          req.params.id,
          req.auth!.businessId,
          parsed.name ?? null,
          parsed.isEnabled ?? null,
          parsed.templateId !== undefined,
          parsed.templateId ?? null,
          parsed.triggerConfig ? JSON.stringify(parsed.triggerConfig) : null,
          parsed.couponConfig ? JSON.stringify(parsed.couponConfig) : null,
        ]
      );
      if (!result.rows[0]) {
        res.status(404).json({ error: "Automation not found" });
        return;
      }
      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  });

  // Campaigns CRUD & Fan-out Queue Launch
  router.get("/campaigns", deps.requireTenant(["owner", "manager", "staff"]), async (req, res, next) => {
    try {
      const result = await deps.pool.query(
        `SELECT c.*, t.meta_name AS template_name, t.category AS template_category
         FROM public.campaigns c
         LEFT JOIN public.message_templates t ON t.id = c.template_id
         WHERE c.business_id = $1
         ORDER BY c.created_at DESC
         LIMIT 50`,
        [req.auth!.businessId]
      );
      res.json(result.rows);
    } catch (err) {
      next(err);
    }
  });

  router.post("/campaigns", deps.requireTenant(["owner", "manager"]), async (req, res, next) => {
    try {
      const parsed = createCampaignSchema.parse(req.body);
      const status = parsed.scheduledAt ? "scheduled" : "draft";
      const result = await deps.pool.query(
        `INSERT INTO public.campaigns (
           business_id, branch_id, name, template_id, audience_filter,
           variable_values, coupon_config, scheduled_at, status, created_by
         ) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8::timestamptz,$9,$10)
         RETURNING *`,
        [
          req.auth!.businessId,
          parsed.branchId ?? null,
          parsed.name,
          parsed.templateId ?? null,
          JSON.stringify(parsed.audienceFilter),
          JSON.stringify(parsed.variableValues),
          JSON.stringify(parsed.couponConfig),
          parsed.scheduledAt ?? null,
          status,
          req.auth!.userId,
        ]
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  });

  router.post("/campaigns/:id/send", deps.requireTenant(["owner", "manager"]), async (req, res, next) => {
    try {
      const campRes = await deps.pool.query<{ id: string; status: string }>(
        `SELECT id, status FROM public.campaigns WHERE id = $1 AND business_id = $2`,
        [req.params.id, req.auth!.businessId]
      );
      const camp = campRes.rows[0];
      if (!camp) {
        res.status(404).json({ error: "Campaign not found" });
        return;
      }
      if (!["draft", "scheduled", "paused"].includes(camp.status)) {
        res.status(409).json({ error: `Campaign cannot be launched from status "${camp.status}"` });
        return;
      }
      if (!deps.queues) {
        res.status(503).json({ error: "Background queue is unavailable" });
        return;
      }

      await deps.pool.query(`UPDATE public.campaigns SET status = 'sending', pause_reason = NULL WHERE id = $1`, [camp.id]);
      const jobId = await deps.queues.enqueueCampaignFanout(camp.id, req.auth!.businessId!);
      res.status(202).json({ queued: true, campaignId: camp.id, jobId });
    } catch (err) {
      next(err);
    }
  });

  // Manual Monday Owner Digest preview / test-send
  router.post("/digest/trigger", deps.requireTenant(["owner", "manager"]), async (req, res, next) => {
    try {
      const send = Boolean(req.body?.send);
      if (send && deps.queues) {
        const jobId = await deps.queues.enqueueOwnerDigest({
          businessId: req.auth!.businessId!,
          force: true,
        });
        res.status(202).json({ queued: true, jobId });
        return;
      }
      const result = await processOwnerDigest(
        {
          pool: deps.pool,
          enqueueTransactional: async (job) => {
            if (deps.queues) await deps.queues.enqueueTransactional(job);
          },
        },
        { businessId: req.auth!.businessId!, force: true }
      );
      res.json({ sent: result.sent, preview: result.previews[0] ?? null });
    } catch (err) {
      next(err);
    }
  });

  router.get("/message-logs", deps.requireTenant(["owner", "manager", "staff"]), async (req, res, next) => {
    try {
      const result = await deps.pool.query(
        `SELECT id, customer_id, category, is_free_service_window, wamid, status,
                meta_error_code, meta_error_reason, estimated_cost_paise, sent_at, delivered_at, read_at, created_at
         FROM public.message_logs WHERE business_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [req.auth!.businessId]
      );
      res.json(result.rows);
    } catch (err) {
      next(err);
    }
  });

  // ATOMIC Coupon Redemption (accessible to Cashier PIN JWT + Owner/Manager/Staff)
  router.post("/coupons/redeem", deps.requireTenant(["owner", "manager", "staff", "cashier"]), async (req, res, next) => {
    try {
      const parsed = redeemCouponSchema.parse(req.body);

      const outcome = await withTransaction(deps.pool, async (client) => {
        const upd = await client.query<{
          id: string;
          customer_id: string | null;
          branch_id: string | null;
          code: string;
          offer_summary: string;
        }>(
          `UPDATE public.coupons
           SET status = 'redeemed',
               redeemed_at = now(),
               redeemed_by = NULLIF($3, '')::uuid,
               branch_id = COALESCE($4::uuid, branch_id),
               bill_amount_paise = COALESCE($5::bigint, bill_amount_paise)
           WHERE business_id = $1
             AND code = $2
             AND status = 'issued'
             AND expires_at > now()
           RETURNING id, customer_id, branch_id, code, offer_summary`,
          [
            req.auth!.businessId,
            parsed.code,
            req.auth!.isCashierPinSession ? "" : req.auth!.userId,
            parsed.branchId ?? null,
            parsed.billAmountPaise ?? null,
          ]
        );

        const coupon = upd.rows[0];
        if (!coupon) {
          const check = await client.query<{ status: string; expires_at: Date }>(
            `SELECT status, expires_at FROM public.coupons WHERE business_id = $1 AND code = $2`,
            [req.auth!.businessId, parsed.code]
          );
          if (!check.rows[0]) return { status: 404 as const, error: "Invalid coupon code" };
          if (check.rows[0].status === "redeemed") return { status: 409 as const, error: "Coupon already redeemed" };
          return { status: 410 as const, error: "Coupon has expired" };
        }

        if (coupon.customer_id) {
          await client.query(
            `INSERT INTO public.visits (business_id, branch_id, customer_id, coupon_id, bill_amount_paise)
             VALUES ($1,$2,$3,$4,$5)`,
            [req.auth!.businessId, coupon.branch_id, coupon.customer_id, coupon.id, parsed.billAmountPaise ?? null]
          );
          await client.query(
            `UPDATE public.customers
             SET total_visits = total_visits + 1, last_visit_at = now(), last_engaged_at = now()
             WHERE id = $1 AND business_id = $2`,
            [coupon.customer_id, req.auth!.businessId]
          );
        }

        // Fetch neutral Google Review URL (never review-gated!)
        const brRes = await client.query<{ google_review_url: string | null }>(
          `SELECT google_review_url FROM public.branches WHERE business_id = $1 ORDER BY is_primary DESC LIMIT 1`,
          [req.auth!.businessId]
        );

        return {
          status: 200 as const,
          coupon,
          billAmountPaise: parsed.billAmountPaise ?? 0,
          googleReviewUrl: brRes.rows[0]?.google_review_url ?? null,
        };
      });

      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  });

  // Analytics Overview (Verified Campaign Revenue strictly from redeemed coupon bills)
  router.get("/analytics/overview", deps.requireTenant(["owner", "manager", "staff"]), async (req, res, next) => {
    try {
      const bizId = req.auth!.businessId;
      const [cust, bday, coupons, msgs] = await Promise.all([
        deps.pool.query(
          `SELECT
             COUNT(*)::int AS total_customers,
             COUNT(*) FILTER (WHERE created_at >= date_trunc('month', now()))::int AS new_this_month,
             COUNT(*) FILTER (WHERE total_visits >= 2)::int AS returning_customers
           FROM public.customers WHERE business_id = $1 AND status = 'active'`,
          [bizId]
        ),
        deps.pool.query(
          `SELECT COUNT(*)::int AS birthdays_this_month
           FROM public.customers WHERE business_id = $1 AND status = 'active'
           AND dob_month = EXTRACT(MONTH FROM now())`,
          [bizId]
        ),
        deps.pool.query(
          `SELECT
             COUNT(*) FILTER (WHERE status = 'redeemed')::int AS coupons_redeemed,
             COALESCE(SUM(bill_amount_paise) FILTER (WHERE status = 'redeemed'), 0)::text AS verified_revenue_paise
           FROM public.coupons WHERE business_id = $1`,
          [bizId]
        ),
        deps.pool.query(
          `SELECT
             COUNT(*)::int AS total_messages,
             COUNT(*) FILTER (WHERE is_free_service_window = true)::int AS free_window_messages,
             COALESCE(SUM(estimated_cost_paise), 0)::text AS estimated_meta_cost_paise
           FROM public.message_logs WHERE business_id = $1`,
          [bizId]
        ),
      ]);

      res.json({
        ...cust.rows[0],
        ...bday.rows[0],
        couponsRedeemed: coupons.rows[0].coupons_redeemed,
        verifiedRevenuePaise: Number(coupons.rows[0].verified_revenue_paise),
        totalMessages: msgs.rows[0].total_messages,
        freeWindowMessages: msgs.rows[0].free_window_messages,
        estimatedMetaCostPaise: Number(msgs.rows[0].estimated_meta_cost_paise),
      });
    } catch (err) {
      next(err);
    }
  });

  // Read-only negotiated contract, entitlements & invoices for Owner
  router.get("/contract", deps.requireTenant(["owner"]), async (req, res, next) => {
    try {
      const [contract, entitlements] = await Promise.all([
        deps.pool.query(
          `SELECT id, setup_fee_paise, recurring_fee_paise, billing_cycle, discount_paise,
                  whatsapp_pass_through, status, starts_at, renews_at, notes
           FROM public.business_contracts WHERE business_id = $1 ORDER BY created_at DESC LIMIT 1`,
          [req.auth!.businessId]
        ),
        deps.pool.query(`SELECT * FROM public.business_entitlements WHERE business_id = $1`, [req.auth!.businessId]),
      ]);
      res.json({
        contract: contract.rows[0] ?? null,
        entitlements: entitlements.rows[0] ?? null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/invoices", deps.requireTenant(["owner"]), async (req, res, next) => {
    try {
      const result = await deps.pool.query(
        `SELECT * FROM public.invoices WHERE business_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [req.auth!.businessId]
      );
      res.json(result.rows);
    } catch (err) {
      next(err);
    }
  });

  router.get("/invoices/:id/pdf", deps.requireTenant(["owner"]), async (req, res, next) => {
    try {
      const invRes = await deps.pool.query(
        `SELECT i.*, b.name AS business_name, b.slug AS business_slug, c.billing_cycle
         FROM public.invoices i
         JOIN public.businesses b ON b.id = i.business_id
         LEFT JOIN public.business_contracts c ON c.id = i.contract_id
         WHERE i.id = $1 AND i.business_id = $2`,
        [req.params.id, req.auth!.businessId]
      );
      const inv = invRes.rows[0];
      if (!inv) {
        res.status(404).json({ error: "Invoice not found" });
        return;
      }
      const itemsRes = await deps.pool.query(
        `SELECT description, item_type, quantity, unit_amount_paise, line_total_paise
         FROM public.invoice_line_items WHERE invoice_id = $1 ORDER BY created_at ASC`,
        [inv.id]
      );
      const pdf = await generateInvoicePdfBuffer({
        invoiceNo: inv.invoice_no,
        status: inv.status,
        issueDate: new Date(inv.created_at).toISOString().slice(0, 10),
        dueDate: new Date(inv.due_date).toISOString().slice(0, 10),
        businessName: inv.business_name,
        businessSlug: inv.business_slug,
        billingCycle: inv.billing_cycle ?? null,
        subtotalPaise: Number(inv.subtotal_paise),
        discountPaise: Number(inv.discount_paise),
        taxPaise: Number(inv.tax_paise),
        gstRatePercent: Number(inv.gst_rate_percent),
        totalPaise: Number(inv.total_paise),
        amountPaidPaise: Number(inv.amount_paid_paise),
        notes: inv.notes ?? null,
        lineItems: itemsRes.rows.map((item) => ({
          description: item.description,
          itemType: item.item_type,
          quantity: Number(item.quantity),
          unitAmountPaise: Number(item.unit_amount_paise),
          lineTotalPaise: Number(item.line_total_paise),
        })),
      });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${inv.invoice_no}.pdf"`);
      res.send(pdf);
    } catch (err) {
      next(err);
    }
  });

  router.post("/invoices/:id/pay-link", deps.requireTenant(["owner"]), async (req, res, next) => {
    try {
      const invRes = await deps.pool.query<{
        id: string;
        invoice_no: string;
        business_name: string;
        total_paise: string;
        amount_paid_paise: string;
        status: string;
        razorpay_payment_link_id: string | null;
        razorpay_short_url: string | null;
      }>(
        `SELECT i.id, i.invoice_no, b.name AS business_name, i.total_paise, i.amount_paid_paise,
                i.status, i.razorpay_payment_link_id, i.razorpay_short_url
         FROM public.invoices i
         JOIN public.businesses b ON b.id = i.business_id
         WHERE i.id = $1 AND i.business_id = $2`,
        [req.params.id, req.auth!.businessId]
      );
      const inv = invRes.rows[0];
      if (!inv) {
        res.status(404).json({ error: "Invoice not found" });
        return;
      }
      if (inv.status === "paid" || inv.status === "void") {
        res.status(409).json({ error: `Invoice is already ${inv.status}` });
        return;
      }
      if (inv.razorpay_short_url && inv.razorpay_payment_link_id) {
        res.json({
          paymentLinkId: inv.razorpay_payment_link_id,
          shortUrl: inv.razorpay_short_url,
          mode: deps.config.RAZORPAY_KEY_ID ? "live" : "mock",
          reused: true,
        });
        return;
      }
      const balancePaise = Math.max(0, Number(inv.total_paise) - Number(inv.amount_paid_paise));
      const link = await createRazorpayPaymentLink({
        keyId: deps.config.RAZORPAY_KEY_ID,
        keySecret: deps.config.RAZORPAY_KEY_SECRET,
        amountPaise: balancePaise,
        invoiceNo: inv.invoice_no,
        businessName: inv.business_name,
        description: `QrPulse custom invoice for ${inv.business_name}`,
        callbackUrl: deps.config.WEB_APP_URL,
      });
      await deps.pool.query(
        `UPDATE public.invoices SET razorpay_payment_link_id = $2, razorpay_short_url = $3 WHERE id = $1`,
        [inv.id, link.paymentLinkId, link.shortUrl]
      );
      res.json({ ...link, reused: false });
    } catch (err) {
      next(err);
    }
  });

  // Managed Service Requests (QR design/print packs, DFY campaigns, support)
  router.get("/service-requests", deps.requireTenant(["owner", "manager"]), async (req, res, next) => {
    try {
      const result = await deps.pool.query(
        `SELECT id, title, description, type, status, billable_paise, due_at, created_at, updated_at
         FROM public.service_requests
         WHERE business_id = $1
         ORDER BY created_at DESC LIMIT 50`,
        [req.auth!.businessId]
      );
      res.json(result.rows);
    } catch (err) {
      next(err);
    }
  });

  router.post("/service-requests", deps.requireTenant(["owner", "manager"]), async (req, res, next) => {
    try {
      const parsed = createServiceRequestSchema.parse(req.body);
      const result = await deps.pool.query(
        `INSERT INTO public.service_requests (business_id, title, description, type, created_by)
         VALUES ($1,$2,$3,$4,$5)
         RETURNING *`,
        [req.auth!.businessId, parsed.title, parsed.description ?? null, parsed.type, req.auth!.userId]
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
