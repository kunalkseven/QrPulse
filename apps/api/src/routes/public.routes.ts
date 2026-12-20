import {
  buildConsentWording,
  buildIdempotencyKey,
  buildWhatsAppJoinLink,
  CURRENT_CONSENT_WORDING_VERSION,
  demoLeadSchema,
  generateCouponCode,
  generateOpaqueToken,
  joinStep1Schema,
  joinStep2ProfileSchema,
  normalizePhone,
  sha256Hex,
  updatePreferencesSchema,
} from "@qrpulse/shared";
import type { QueueClients } from "@qrpulse/worker";
import { Router } from "express";
import type { Pool } from "pg";
import { withTransaction } from "../config/db.js";
import type { AppConfig } from "../config/env.js";
import { publicRateLimit } from "../middleware/rate-limit.js";

export function createPublicRouter(deps: {
  pool: Pool;
  queues: QueueClients | null;
  config: AppConfig;
}): Router {
  const router = Router();
  router.use(publicRateLimit(45, 60_000));

  // Public QR landing config (increments scan_count)
  router.get("/join/:businessSlug/:qrSlug", async (req, res, next) => {
    try {
      const { businessSlug, qrSlug } = req.params;
      const result = await deps.pool.query<{
        qr_id: string;
        business_id: string;
        business_name: string;
        primary_color: string;
        welcome_headline: string | null;
        privacy_policy_url: string | null;
        industry: string;
        branch_name: string;
        mode: "web_form" | "whatsapp_first";
        offer_headline: string | null;
        display_phone_number: string | null;
      }>(
        `SELECT q.id AS qr_id, b.id AS business_id, b.name AS business_name,
                b.primary_color, b.welcome_headline, b.privacy_policy_url, b.industry,
                br.name AS branch_name, q.mode, q.offer_headline,
                w.display_phone_number
         FROM public.qr_codes q
         JOIN public.businesses b ON b.id = q.business_id
         JOIN public.branches br ON br.id = q.branch_id
         LEFT JOIN public.whatsapp_accounts w ON w.business_id = b.id
         WHERE b.slug = $1 AND q.code_slug = $2 AND q.is_active = true
         LIMIT 1`,
        [businessSlug, qrSlug]
      );

      const row = result.rows[0];
      if (!row) {
        res.status(404).json({ error: "QR code not found or inactive" });
        return;
      }

      await deps.pool.query(`UPDATE public.qr_codes SET scan_count = scan_count + 1 WHERE id = $1`, [row.qr_id]);

      res.json({
        businessName: row.business_name,
        businessSlug,
        branchName: row.branch_name,
        industry: row.industry,
        primaryColor: row.primary_color,
        offerHeadline: row.offer_headline ?? row.welcome_headline ?? "Get 10% OFF your next visit",
        privacyPolicyUrl: row.privacy_policy_url,
        mode: row.mode,
        whatsappJoinUrl: row.display_phone_number
          ? buildWhatsAppJoinLink(row.display_phone_number, businessSlug, qrSlug)
          : null,
        consentWordingVersion: CURRENT_CONSENT_WORDING_VERSION,
        consentWording: buildConsentWording(row.business_name),
      });
    } catch (err) {
      next(err);
    }
  });

  // Progressive QR Registration — Step 1 (<15s)
  router.post("/join/:businessSlug/:qrSlug", async (req, res, next) => {
    try {
      const parsed = joinStep1Schema.parse(req.body);
      const { businessSlug, qrSlug } = req.params;
      const { phoneE164, waId } = normalizePhone(parsed.phone);
      const ipHash = sha256Hex(req.ip ?? "unknown");
      const userAgent = String(req.headers["user-agent"] ?? "").slice(0, 250);

      const outcome = await withTransaction(deps.pool, async (client) => {
        const qrRes = await client.query<{
          qr_id: string;
          business_id: string;
          business_name: string;
          branch_id: string;
          offer_headline: string | null;
          welcome_headline: string | null;
        }>(
          `SELECT q.id AS qr_id, b.id AS business_id, b.name AS business_name,
                  q.branch_id, q.offer_headline, b.welcome_headline
           FROM public.qr_codes q
           JOIN public.businesses b ON b.id = q.business_id
           WHERE b.slug = $1 AND q.code_slug = $2 AND q.is_active = true
           LIMIT 1`,
          [businessSlug, qrSlug]
        );
        const qr = qrRes.rows[0];
        if (!qr) return null;

        const prefs = parsed.preferences ?? {
          offers: true,
          birthday: true,
          anniversary: false,
          newLaunches: true,
          weeklyUpdates: true,
        };

        const rawToken = generateOpaqueToken(24);
        const tokenHash = sha256Hex(rawToken);

        const custRes = await client.query<{ id: string; welcome_coupon_issued_at: Date | null }>(
          `INSERT INTO public.customers (
             business_id, branch_id, source_qr_id, name, phone_e164, wa_id,
             pref_offers, pref_birthday, pref_anniversary, pref_new_launches, pref_weekly_updates,
             preferences_token_hash, last_engaged_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now())
           ON CONFLICT (business_id, phone_e164) DO UPDATE SET
             name = EXCLUDED.name,
             pref_offers = EXCLUDED.pref_offers,
             pref_birthday = EXCLUDED.pref_birthday,
             pref_anniversary = EXCLUDED.pref_anniversary,
             pref_new_launches = EXCLUDED.pref_new_launches,
             pref_weekly_updates = EXCLUDED.pref_weekly_updates,
             opted_out_all = false,
             status = 'active',
             preferences_token_hash = COALESCE(public.customers.preferences_token_hash, EXCLUDED.preferences_token_hash),
             last_engaged_at = now()
           RETURNING id, welcome_coupon_issued_at`,
          [
            qr.business_id,
            qr.branch_id,
            qr.qr_id,
            parsed.name,
            phoneE164,
            waId,
            prefs.offers,
            prefs.birthday,
            prefs.anniversary,
            prefs.newLaunches,
            prefs.weeklyUpdates,
            tokenHash,
          ]
        );
        const customer = custRes.rows[0];

        // Append-only DPDP consent ledger entries
        const wording = buildConsentWording(qr.business_name);
        const grantedPurposes: Array<string> = [];
        if (prefs.offers) grantedPurposes.push("offers");
        if (prefs.birthday) grantedPurposes.push("birthday");
        if (prefs.anniversary) grantedPurposes.push("anniversary");
        if (prefs.newLaunches) grantedPurposes.push("new_launches");
        if (prefs.weeklyUpdates) grantedPurposes.push("weekly_updates");

        for (const purpose of grantedPurposes) {
          await client.query(
            `INSERT INTO public.consents (
               business_id, customer_id, channel, purpose, action,
               wording_version, wording_snapshot, source_type, source_qr_id, ip_hash, user_agent
             ) VALUES ($1,$2,'whatsapp',$3,'granted',$4,$5,'qr_form',$6,$7,$8)`,
            [
              qr.business_id,
              customer.id,
              purpose,
              CURRENT_CONSENT_WORDING_VERSION,
              wording,
              qr.qr_id,
              ipHash,
              userAgent,
            ]
          );
        }

        await client.query(`UPDATE public.qr_codes SET join_count = join_count + 1 WHERE id = $1`, [qr.qr_id]);

        // Prevent unlimited welcome coupon farming
        let coupon: { code: string; offerSummary: string; expiresAt: string } | null = null;
        if (!customer.welcome_coupon_issued_at) {
          const code = generateCouponCode("WLCM");
          const offerSummary = qr.offer_headline ?? qr.welcome_headline ?? "10% OFF your next visit";
          const cRes = await client.query<{ expires_at: Date }>(
            `INSERT INTO public.coupons (business_id, branch_id, customer_id, code, offer_summary, expires_at)
             VALUES ($1,$2,$3,$4,$5, now() + interval '14 days')
             RETURNING expires_at`,
            [qr.business_id, qr.branch_id, customer.id, code, offerSummary]
          );
          await client.query(`UPDATE public.customers SET welcome_coupon_issued_at = now() WHERE id = $1`, [customer.id]);
          coupon = { code, offerSummary, expiresAt: cRes.rows[0].expires_at.toISOString() };
        }

        return { qr, customerId: customer.id, rawToken, coupon };
      });

      if (!outcome) {
        res.status(404).json({ error: "QR code not found" });
        return;
      }

      // Enqueue welcome message on high-priority transactional queue (non-blocking)
      if (outcome.coupon && deps.queues) {
        let templateName = "welcome_reward_v1";
        let languageCode = "en";
        let bodyParameters = [parsed.name, outcome.qr.business_name, outcome.coupon.offerSummary, outcome.coupon.code];
        let category: "marketing" | "utility" = "marketing";

        if (deps.config.WHATSAPP_PROVIDER_MODE === "meta") {
          const tplRes = await deps.pool.query<{ meta_name: string; language: string }>(
            `SELECT meta_name, language FROM public.message_templates
             WHERE business_id = $1 AND meta_name = 'welcome_reward_v1' AND status = 'approved' AND meta_template_id IS NOT NULL
             LIMIT 1`,
            [outcome.qr.business_id]
          );
          if (!tplRes.rows[0]) {
            // Fall back to Meta's default pre-approved hello_world until welcome_reward_v1 is approved
            templateName = "hello_world";
            languageCode = "en_US";
            bodyParameters = [];
            category = "utility";
          } else {
            languageCode = tplRes.rows[0].language;
          }
        }

        await deps.queues.enqueueTransactional({
          kind: "template",
          businessId: outcome.qr.business_id,
          customerId: outcome.customerId,
          idempotencyKey: buildIdempotencyKey({
            kind: "welcome",
            businessId: outcome.qr.business_id,
            recipientId: outcome.customerId,
            windowKey: "initial",
          }),
          toWaId: waId,
          templateName,
          languageCode,
          bodyParameters,
          category,
          isFreeServiceWindow: false,
          isPromotional: false,
          requiredConsent: "offers",
        });
      }

      res.status(201).json({
        registered: true,
        alreadyClaimedWelcome: outcome.coupon === null,
        coupon: outcome.coupon,
        profileToken: outcome.rawToken,
        preferencesUrl: `${deps.config.WEB_APP_URL}/preferences/${outcome.rawToken}`,
      });
    } catch (err) {
      next(err);
    }
  });

  // Progressive QR Registration — Step 2 (optional DOB / Anniversary / Favorite Category)
  router.patch("/join/profile/:profileToken", async (req, res, next) => {
    try {
      const parsed = joinStep2ProfileSchema.parse(req.body);
      const tokenHash = sha256Hex(req.params.profileToken);

      const dobParts = parsed.dob ? parsed.dob.split("-").map(Number) : null;
      const annivParts = parsed.anniversary ? parsed.anniversary.split("-").map(Number) : null;

      const updated = await deps.pool.query(
        `UPDATE public.customers
         SET dob = COALESCE($2::date, dob),
             dob_month = COALESCE($3::smallint, dob_month),
             dob_day = COALESCE($4::smallint, dob_day),
             anniversary = COALESCE($5::date, anniversary),
             anniversary_month = COALESCE($6::smallint, anniversary_month),
             anniversary_day = COALESCE($7::smallint, anniversary_day),
             pref_anniversary = CASE WHEN $5 IS NOT NULL THEN true ELSE pref_anniversary END,
             favorite_category = COALESCE($8, favorite_category)
         WHERE preferences_token_hash = $1 AND status != 'anonymized'
         RETURNING id`,
        [
          tokenHash,
          parsed.dob ?? null,
          dobParts ? dobParts[1] : null,
          dobParts ? dobParts[2] : null,
          parsed.anniversary ?? null,
          annivParts ? annivParts[1] : null,
          annivParts ? annivParts[2] : null,
          parsed.favoriteCategory ?? null,
        ]
      );

      if (updated.rowCount === 0) {
        res.status(404).json({ error: "Profile token not found" });
        return;
      }

      res.json({ updated: true });
    } catch (err) {
      next(err);
    }
  });

  // Customer self-service preference & opt-out view
  router.get("/preferences/:token", async (req, res, next) => {
    try {
      const tokenHash = sha256Hex(req.params.token);
      const result = await deps.pool.query(
        `SELECT b.name AS business_name, c.name, c.pref_offers, c.pref_birthday,
                c.pref_anniversary, c.pref_new_launches, c.pref_weekly_updates, c.opted_out_all
         FROM public.customers c
         JOIN public.businesses b ON b.id = c.business_id
         WHERE c.preferences_token_hash = $1 AND c.status != 'anonymized'`,
        [tokenHash]
      );
      if (!result.rows[0]) {
        res.status(404).json({ error: "Preferences link invalid or expired" });
        return;
      }
      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/preferences/:token", async (req, res, next) => {
    try {
      const parsed = updatePreferencesSchema.parse(req.body);
      const tokenHash = sha256Hex(req.params.token);

      const updated = await withTransaction(deps.pool, async (client) => {
        const resCust = await client.query<{ id: string; business_id: string }>(
          `SELECT id, business_id FROM public.customers
           WHERE preferences_token_hash = $1 AND status != 'anonymized'`,
          [tokenHash]
        );
        const cust = resCust.rows[0];
        if (!cust) return false;

        if (parsed.optedOutAll) {
          await client.query(
            `UPDATE public.customers
             SET opted_out_all = true, pref_offers = false, pref_birthday = false,
                 pref_anniversary = false, pref_new_launches = false, pref_weekly_updates = false,
                 status = 'unsubscribed'
             WHERE id = $1`,
            [cust.id]
          );
          await client.query(
            `INSERT INTO public.consents (
               business_id, customer_id, channel, purpose, action, wording_version, wording_snapshot, source_type
             ) VALUES ($1,$2,'whatsapp','all','withdrawn',$3,'Self-service opt-out all','preferences_page')`,
            [cust.business_id, cust.id, CURRENT_CONSENT_WORDING_VERSION]
          );
        } else {
          await client.query(
            `UPDATE public.customers
             SET pref_offers = COALESCE($2, pref_offers),
                 pref_birthday = COALESCE($3, pref_birthday),
                 pref_anniversary = COALESCE($4, pref_anniversary),
                 pref_new_launches = COALESCE($5, pref_new_launches),
                 pref_weekly_updates = COALESCE($6, pref_weekly_updates),
                 opted_out_all = false,
                 status = 'active'
             WHERE id = $1`,
            [
              cust.id,
              parsed.offers ?? null,
              parsed.birthday ?? null,
              parsed.anniversary ?? null,
              parsed.newLaunches ?? null,
              parsed.weeklyUpdates ?? null,
            ]
          );
        }
        return true;
      });

      if (!updated) {
        res.status(404).json({ error: "Preferences link invalid" });
        return;
      }
      res.json({ updated: true });
    } catch (err) {
      next(err);
    }
  });

  // Public demo / custom-quote lead capture (replaces fixed public pricing page)
  router.post("/demo-leads", async (req, res, next) => {
    try {
      const parsed = demoLeadSchema.parse(req.body);
      const { phoneE164 } = normalizePhone(parsed.phone);
      const result = await deps.pool.query<{ id: string }>(
        `INSERT INTO public.demo_leads (business_name, contact_name, phone_e164, industry, city, source)
         VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING id`,
        [parsed.businessName, parsed.contactName, phoneE164, parsed.industry, parsed.city ?? null, parsed.source]
      );
      res.status(201).json({ id: result.rows[0].id, message: "Thanks! Our team will reach out on WhatsApp shortly." });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
