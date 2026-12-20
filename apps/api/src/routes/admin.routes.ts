import {
  calculateInvoiceTotals,
  createInvoiceSchema,
  encryptSecret,
  recordPaymentSchema,
  updateServiceRequestSchema,
  upsertContractSchema,
  upsertEntitlementsSchema,
} from "@qrpulse/shared";
import type { QueueClients } from "@qrpulse/worker";
import { Router } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { withTransaction } from "../config/db.js";
import type { AppConfig } from "../config/env.js";
import { generateInvoicePdfBuffer } from "../lib/invoice-pdf.js";
import { createRazorpayPaymentLink } from "../lib/razorpay.js";
import { signAppToken } from "../middleware/auth.js";

/**
 * Super Admin & Managed-Ops Control Room:
 * - Negotiation-based custom contracts & per-business entitlements
 * - Custom line-item invoices + manual UPI/NEFT UTR & Razorpay payments
 * - BullMQ queue health & DLQ retry
 * - 15-minute audit-logged ops impersonation
 */
export function createAdminRouter(deps: {
  pool: Pool;
  queues: QueueClients | null;
  config: AppConfig;
  requireAuth: (req: any, res: any, next: any) => Promise<void>;
  requirePlatformAdmin: (req: any, res: any, next: any) => void;
}): Router {
  const router = Router();
  router.use(deps.requireAuth, deps.requirePlatformAdmin);

  router.get("/overview", async (_req, res, next) => {
    try {
      const [biz, contracts, invoices, leads] = await Promise.all([
        deps.pool.query(`SELECT COUNT(*)::int AS total_businesses FROM public.businesses`),
        deps.pool.query(
          `SELECT COALESCE(SUM(
             CASE billing_cycle
               WHEN 'annual' THEN recurring_fee_paise / 12
               WHEN 'quarterly' THEN recurring_fee_paise / 3
               ELSE recurring_fee_paise
             END
           ), 0)::text AS normalized_mrr_paise
           FROM public.business_contracts WHERE status = 'active'`
        ),
        deps.pool.query(
          `SELECT
             COALESCE(SUM(amount_paid_paise), 0)::text AS collected_paise,
             COALESCE(SUM(total_paise - amount_paid_paise) FILTER (WHERE status IN ('sent','partially_paid','overdue')), 0)::text AS outstanding_paise
           FROM public.invoices`
        ),
        deps.pool.query(`SELECT COUNT(*)::int AS open_leads FROM public.demo_leads WHERE status = 'new'`),
      ]);
      res.json({
        totalBusinesses: biz.rows[0].total_businesses,
        normalizedMrrPaise: Number(contracts.rows[0].normalized_mrr_paise),
        collectedPaise: Number(invoices.rows[0].collected_paise),
        outstandingPaise: Number(invoices.rows[0].outstanding_paise),
        openDemoLeads: leads.rows[0].open_leads,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/businesses", async (_req, res, next) => {
    try {
      const result = await deps.pool.query(
        `SELECT b.id, b.name, b.slug, b.industry, b.status, b.onboarding_state,
                w.quality_rating, w.status AS whatsapp_status,
                c.setup_fee_paise, c.recurring_fee_paise, c.billing_cycle, c.status AS contract_status
         FROM public.businesses b
         LEFT JOIN public.whatsapp_accounts w ON w.business_id = b.id
         LEFT JOIN public.business_contracts c ON c.business_id = b.id AND c.status = 'active'
         ORDER BY b.created_at DESC`
      );
      res.json(result.rows);
    } catch (err) {
      next(err);
    }
  });

  // Set custom negotiated deal for a business (zero hardcoded tiers)
  router.put("/businesses/:id/contract", async (req, res, next) => {
    try {
      const parsed = upsertContractSchema.parse(req.body);
      const businessId = req.params.id;

      const row = await withTransaction(deps.pool, async (client) => {
        if (parsed.status === "active") {
          await client.query(
            `UPDATE public.business_contracts SET status = 'ended' WHERE business_id = $1 AND status = 'active'`,
            [businessId]
          );
        }
        const inserted = await client.query(
          `INSERT INTO public.business_contracts (
             business_id, setup_fee_paise, recurring_fee_paise, billing_cycle,
             discount_paise, whatsapp_pass_through, status, starts_at, renews_at, notes, created_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz, now()),$9::timestamptz,$10,$11)
           RETURNING *`,
          [
            businessId,
            parsed.setupFeePaise,
            parsed.recurringFeePaise,
            parsed.billingCycle,
            parsed.discountPaise,
            parsed.whatsappPassThrough,
            parsed.status,
            parsed.startsAt ?? null,
            parsed.renewsAt ?? null,
            parsed.notes ?? null,
            req.auth!.userId,
          ]
        );
        await client.query(
          `INSERT INTO public.audit_logs (business_id, actor_id, action, entity_type, entity_id, metadata)
           VALUES ($1,$2,'contract_upsert','business_contract',$3,$4::jsonb)`,
          [businessId, req.auth!.userId, inserted.rows[0].id, JSON.stringify(parsed)]
        );
        return inserted.rows[0];
      });

      res.json(row);
    } catch (err) {
      next(err);
    }
  });

  // Set custom feature access & usage limits per negotiated deal
  router.put("/businesses/:id/entitlements", async (req, res, next) => {
    try {
      const parsed = upsertEntitlementsSchema.parse(req.body);
      const result = await deps.pool.query(
        `INSERT INTO public.business_entitlements (
           business_id, max_customers, max_qr_codes, max_branches, max_staff,
           included_monthly_campaigns, features, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
         ON CONFLICT (business_id) DO UPDATE SET
           max_customers = EXCLUDED.max_customers,
           max_qr_codes = EXCLUDED.max_qr_codes,
           max_branches = EXCLUDED.max_branches,
           max_staff = EXCLUDED.max_staff,
           included_monthly_campaigns = EXCLUDED.included_monthly_campaigns,
           features = EXCLUDED.features,
           updated_by = EXCLUDED.updated_by,
           updated_at = now()
         RETURNING *`,
        [
          req.params.id,
          parsed.maxCustomers,
          parsed.maxQrCodes,
          parsed.maxBranches,
          parsed.maxStaff,
          parsed.includedMonthlyCampaigns,
          JSON.stringify(parsed.features),
          req.auth!.userId,
        ]
      );
      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  });

  // Create custom line-item invoice (setup + retainer + QR print + WA pass-through + GST)
  router.post("/businesses/:id/invoices", async (req, res, next) => {
    try {
      const parsed = createInvoiceSchema.parse(req.body);
      const totals = calculateInvoiceTotals({
        items: parsed.items,
        discountPaise: parsed.discountPaise,
        gstRatePercent: parsed.gstRatePercent,
      });

      const created = await withTransaction(deps.pool, async (client) => {
        const seqRes = await client.query<{ cnt: string }>(`SELECT (COUNT(*) + 1)::text AS cnt FROM public.invoices`);
        const invoiceNo = `QRP-${new Date().getFullYear()}-${seqRes.rows[0].cnt.padStart(4, "0")}`;

        const invRes = await client.query(
          `INSERT INTO public.invoices (
             invoice_no, business_id, contract_id, subtotal_paise, discount_paise, tax_paise,
             total_paise, gst_rate_percent, due_date, status, notes, created_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::date,'sent',$10,$11)
           RETURNING *`,
          [
            invoiceNo,
            req.params.id,
            parsed.contractId ?? null,
            totals.subtotalPaise,
            totals.discountPaise,
            totals.taxPaise,
            totals.totalPaise,
            parsed.gstRatePercent,
            parsed.dueDate,
            parsed.notes ?? null,
            req.auth!.userId,
          ]
        );
        const invoice = invRes.rows[0];

        for (const item of parsed.items) {
          const lineTotal = Math.round(item.quantity * item.unitAmountPaise);
          await client.query(
            `INSERT INTO public.invoice_line_items (invoice_id, description, item_type, quantity, unit_amount_paise, line_total_paise)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [invoice.id, item.description, item.itemType, item.quantity, item.unitAmountPaise, lineTotal]
          );
        }
        return invoice;
      });

      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  // Record manual UPI / NEFT / Bank / Cash payment against invoice
  router.post("/invoices/:invoiceId/payments", async (req, res, next) => {
    try {
      const parsed = recordPaymentSchema.parse(req.body);
      const updated = await withTransaction(deps.pool, async (client) => {
        const invRes = await client.query<{ id: string; business_id: string; total_paise: string }>(
          `SELECT id, business_id, total_paise FROM public.invoices WHERE id = $1`,
          [req.params.invoiceId]
        );
        const inv = invRes.rows[0];
        if (!inv) return null;

        await client.query(
          `INSERT INTO public.payments (
             business_id, invoice_id, method, amount_paise, provider_payment_id, utr_reference, notes, recorded_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            inv.business_id,
            inv.id,
            parsed.method,
            parsed.amountPaise,
            parsed.providerPaymentId ?? null,
            parsed.utrReference ?? null,
            parsed.notes ?? null,
            req.auth!.userId,
          ]
        );

        const sumRes = await client.query<{ paid: string }>(
          `SELECT COALESCE(SUM(amount_paise), 0)::text AS paid FROM public.payments WHERE invoice_id = $1 AND status = 'captured'`,
          [inv.id]
        );
        const paid = Number(sumRes.rows[0].paid);
        const total = Number(inv.total_paise);
        const status = paid >= total ? "paid" : paid > 0 ? "partially_paid" : "sent";

        const out = await client.query(
          `UPDATE public.invoices SET amount_paid_paise = $2, status = $3 WHERE id = $1 RETURNING *`,
          [inv.id, paid, status]
        );
        return out.rows[0];
      });

      if (!updated) {
        res.status(404).json({ error: "Invoice not found" });
        return;
      }
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  router.get("/invoices", async (_req, res, next) => {
    try {
      const result = await deps.pool.query(
        `SELECT i.*, b.name AS business_name, b.slug AS business_slug
         FROM public.invoices i
         JOIN public.businesses b ON b.id = i.business_id
         ORDER BY i.created_at DESC
         LIMIT 100`
      );
      res.json(result.rows);
    } catch (err) {
      next(err);
    }
  });

  router.get("/invoices/:id/pdf", async (req, res, next) => {
    try {
      const invRes = await deps.pool.query(
        `SELECT i.*, b.name AS business_name, b.slug AS business_slug, c.billing_cycle
         FROM public.invoices i
         JOIN public.businesses b ON b.id = i.business_id
         LEFT JOIN public.business_contracts c ON c.id = i.contract_id
         WHERE i.id = $1`,
        [req.params.id]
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

  router.get("/demo-leads", async (_req, res, next) => {
    try {
      const result = await deps.pool.query(
        `SELECT id, business_name, contact_name, phone_e164, industry, city, source, status, created_at
         FROM public.demo_leads ORDER BY created_at DESC LIMIT 100`
      );
      res.json(result.rows);
    } catch (err) {
      next(err);
    }
  });

  router.post("/invoices/:id/pay-link", async (req, res, next) => {
    try {
      const invRes = await deps.pool.query<{
        id: string;
        invoice_no: string;
        business_name: string;
        total_paise: string;
        amount_paid_paise: string;
        status: string;
      }>(
        `SELECT i.id, i.invoice_no, b.name AS business_name, i.total_paise, i.amount_paid_paise, i.status
         FROM public.invoices i
         JOIN public.businesses b ON b.id = i.business_id
         WHERE i.id = $1`,
        [req.params.id]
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
      res.json(link);
    } catch (err) {
      next(err);
    }
  });

  // Managed Service Requests Ops Queue
  router.get("/service-requests", async (_req, res, next) => {
    try {
      const result = await deps.pool.query(
        `SELECT s.*, b.name AS business_name
         FROM public.service_requests s
         JOIN public.businesses b ON b.id = s.business_id
         ORDER BY s.created_at DESC LIMIT 100`
      );
      res.json(result.rows);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/service-requests/:id", async (req, res, next) => {
    try {
      const parsed = updateServiceRequestSchema.parse(req.body);
      const result = await deps.pool.query(
        `UPDATE public.service_requests
         SET status = COALESCE($2, status),
             assigned_to = CASE WHEN $3::boolean THEN $4::uuid ELSE assigned_to END,
             billable_paise = COALESCE($5, billable_paise)
         WHERE id = $1
         RETURNING *`,
        [
          req.params.id,
          parsed.status ?? null,
          parsed.assignedTo !== undefined,
          parsed.assignedTo ?? null,
          parsed.billablePaise ?? null,
        ]
      );
      if (!result.rows[0]) {
        res.status(404).json({ error: "Service request not found" });
        return;
      }
      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  });

  router.post("/scheduler/tick", async (req, res, next) => {
    try {
      if (!deps.queues) {
        res.status(400).json({ error: "Queues not initialized" });
        return;
      }
      const kind = req.body?.kind === "owner_digest" ? "owner_digest" : "automation_tick";
      const jobId =
        kind === "owner_digest"
          ? await deps.queues.enqueueOwnerDigest({
              businessId: req.body?.businessId,
              force: Boolean(req.body?.force),
            })
          : await deps.queues.enqueueAutomationTick({ businessId: req.body?.businessId });
      res.status(202).json({ queued: true, kind, jobId });
    } catch (err) {
      next(err);
    }
  });

  // Admin-managed WhatsApp sender config (Platform Shared WABA or Dedicated per-business WABA)
  router.get("/whatsapp/platform-status", async (_req, res) => {
    const configured = Boolean(deps.config.PLATFORM_META_PHONE_NUMBER_ID && deps.config.PLATFORM_META_ACCESS_TOKEN);
    res.json({
      configured,
      providerMode: deps.config.WHATSAPP_PROVIDER_MODE,
      wabaId: deps.config.PLATFORM_META_WABA_ID ?? null,
      phoneNumberId: deps.config.PLATFORM_META_PHONE_NUMBER_ID ?? null,
      displayPhoneNumber: deps.config.PLATFORM_META_DISPLAY_PHONE ?? null,
    });
  });

  router.put("/businesses/:id/whatsapp", async (req, res, next) => {
    try {
      const schema = z.discriminatedUnion("mode", [
        z.object({
          mode: z.literal("platform_shared"),
        }),
        z.object({
          mode: z.literal("dedicated"),
          wabaId: z.string().trim().min(3),
          phoneNumberId: z.string().trim().min(3),
          displayPhoneNumber: z.string().trim().min(6),
          accessToken: z.string().trim().min(10),
        }),
      ]);
      const parsed = schema.parse(req.body);
      const businessId = req.params.id;

      if (parsed.mode === "platform_shared") {
        await deps.pool.query(
          `INSERT INTO public.whatsapp_accounts (
             business_id, mode, waba_id, phone_number_id, display_phone_number,
             access_token_enc, status, quality_rating, last_synced_at
           ) VALUES ($1,'mock',NULL,NULL,$2,NULL,'connected','GREEN',now())
           ON CONFLICT (business_id) DO UPDATE SET
             mode = 'mock',
             waba_id = NULL,
             phone_number_id = NULL,
             display_phone_number = EXCLUDED.display_phone_number,
             access_token_enc = NULL,
             status = 'connected',
             last_synced_at = now()`,
          [businessId, deps.config.PLATFORM_META_DISPLAY_PHONE ?? null]
        );
      } else {
        const tokenEnc = encryptSecret(
          parsed.accessToken,
          deps.config.ACTIVE_ENCRYPTION_KEY_ID,
          deps.config.keyRing
        );
        await deps.pool.query(
          `INSERT INTO public.whatsapp_accounts (
             business_id, mode, waba_id, phone_number_id, display_phone_number,
             access_token_enc, status, quality_rating, last_synced_at
           ) VALUES ($1,$2,$3,$4,$5,$6,'connected','GREEN',now())
           ON CONFLICT (business_id) DO UPDATE SET
             mode = EXCLUDED.mode,
             waba_id = EXCLUDED.waba_id,
             phone_number_id = EXCLUDED.phone_number_id,
             display_phone_number = EXCLUDED.display_phone_number,
             access_token_enc = EXCLUDED.access_token_enc,
             status = 'connected',
             last_synced_at = now()`,
          [
            businessId,
            deps.config.WHATSAPP_PROVIDER_MODE === "meta" ? "sandbox" : "mock",
            parsed.wabaId,
            parsed.phoneNumberId,
            parsed.displayPhoneNumber,
            tokenEnc,
          ]
        );
      }

      await deps.pool.query(
        `UPDATE public.businesses
         SET onboarding_state = jsonb_set(onboarding_state, '{wabaConnected}', 'true'::jsonb)
         WHERE id = $1`,
        [businessId]
      );
      await deps.pool.query(
        `INSERT INTO public.audit_logs (business_id, actor_id, action, entity_type, entity_id, metadata)
         VALUES ($1,$2,'whatsapp_sender_update','business',$1::text,$3::jsonb)`,
        [businessId, req.auth!.userId, JSON.stringify({ mode: parsed.mode })]
      );

      res.json({ updated: true, mode: parsed.mode });
    } catch (err) {
      next(err);
    }
  });

  // Queue health & DLQ monitoring
  router.get("/queues/health", async (_req, res, next) => {
    try {
      if (!deps.queues) {
        res.json({ enabled: false, queues: {} });
        return;
      }
      res.json({ enabled: true, queues: await deps.queues.getHealth() });
    } catch (err) {
      next(err);
    }
  });

  router.post("/queues/retry/:queueName/:jobId", async (req, res, next) => {
    try {
      if (!deps.queues) {
        res.status(400).json({ error: "Queues not initialized" });
        return;
      }
      const ok = await deps.queues.retryFailed(req.params.queueName, req.params.jobId);
      res.json({ retried: ok });
    } catch (err) {
      next(err);
    }
  });

  // 15-minute audit-logged ops impersonation
  router.post("/impersonate/:businessId", async (req, res, next) => {
    try {
      const token = signAppToken(
        {
          kind: "ops_impersonate",
          actorId: req.auth!.userId,
          businessId: req.params.businessId,
        },
        deps.config.APP_JWT_SECRET,
        15 * 60
      );
      await deps.pool.query(
        `INSERT INTO public.audit_logs (business_id, actor_id, action, entity_type, entity_id)
         VALUES ($1,$2,'ops_impersonate','business',$1::text)`,
        [req.params.businessId, req.auth!.userId]
      );
      res.json({ token, expiresInSeconds: 900 });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
