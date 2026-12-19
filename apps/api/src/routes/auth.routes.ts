import { INDUSTRY_PRESETS, normalizePhone, onboardBusinessSchema } from "@qrpulse/shared";
import { Router } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { withTransaction } from "../config/db.js";
import type { AppConfig } from "../config/env.js";
import { signAppToken, verifyPin } from "../middleware/auth.js";

const cashierPinLoginSchema = z.object({
  businessSlug: z.string().trim().min(2),
  pin: z.string().trim().regex(/^\d{4,6}$/, "Enter a 4–6 digit Cashier PIN"),
});

export function createAuthRouter(deps: {
  pool: Pool;
  config: AppConfig;
  requireAuth: (req: any, res: any, next: any) => Promise<void>;
}): Router {
  const router = Router();

  router.get("/me", deps.requireAuth, (req, res) => {
    res.json({ auth: req.auth });
  });

  // Onboard new business for authenticated Supabase user (seeds industry preset templates + disabled automations)
  router.post("/onboard", deps.requireAuth, async (req, res, next) => {
    try {
      const parsed = onboardBusinessSchema.parse(req.body);
      const userId = req.auth!.userId;
      const preset = INDUSTRY_PRESETS[parsed.industry];
      const ownerPhone = parsed.ownerPhone ? normalizePhone(parsed.ownerPhone).phoneE164 : null;

      const created = await withTransaction(deps.pool, async (client) => {
        await client.query(
          `INSERT INTO public.profiles (id, full_name, phone_e164)
           VALUES ($1,$2,$3)
           ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, phone_e164 = COALESCE(EXCLUDED.phone_e164, public.profiles.phone_e164)`,
          [userId, parsed.ownerName, ownerPhone]
        );

        const bizRes = await client.query<{ id: string; slug: string }>(
          `INSERT INTO public.businesses (name, slug, industry, timezone, welcome_headline, owner_digest)
           VALUES ($1,$2,$3,$4,$5, jsonb_build_object('enabled', true, 'whatsappPhoneE164', $6::text, 'dayOfWeek', 1, 'timeLocal', '10:00'))
           RETURNING id, slug`,
          [parsed.businessName, parsed.slug, parsed.industry, parsed.timezone, preset.defaultOfferHook, ownerPhone]
        );
        const biz = bizRes.rows[0];

        const brRes = await client.query<{ id: string }>(
          `INSERT INTO public.branches (business_id, name, slug, is_primary)
           VALUES ($1, 'Main Branch', 'main', true)
           RETURNING id`,
          [biz.id]
        );
        const branchId = brRes.rows[0].id;

        await client.query(
          `INSERT INTO public.business_memberships (business_id, user_id, role, status)
           VALUES ($1,$2,'owner','active')`,
          [biz.id, userId]
        );

        await client.query(
          `INSERT INTO public.whatsapp_accounts (business_id, mode, status)
           VALUES ($1, $2, 'disconnected')`,
          [biz.id, deps.config.WHATSAPP_PROVIDER_MODE === "meta" ? "embedded_signup" : "mock"]
        );

        await client.query(
          `INSERT INTO public.business_entitlements (business_id) VALUES ($1)`,
          [biz.id]
        );

        // Seed starter QR code
        await client.query(
          `INSERT INTO public.qr_codes (business_id, branch_id, label, code_slug, placement, mode, offer_headline)
           VALUES ($1,$2,'Table 01','table-01','table','web_form',$3)`,
          [biz.id, branchId, preset.defaultOfferHook]
        );

        // Seed industry preset templates & disabled starter automations
        const templateIdMap = new Map<string, string>();
        for (const tpl of preset.templates) {
          const tRes = await client.query<{ id: string }>(
            `INSERT INTO public.message_templates (business_id, meta_name, display_name, category, status, body_text)
             VALUES ($1,$2,$3,$4,'draft',$5)
             RETURNING id`,
            [biz.id, tpl.metaName, tpl.displayName, tpl.category, tpl.bodyText]
          );
          templateIdMap.set(tpl.metaName, tRes.rows[0].id);
        }

        for (const auto of preset.automations) {
          await client.query(
            `INSERT INTO public.automations (
               business_id, name, trigger_type, trigger_config, conditions, template_id, coupon_config, is_enabled
             ) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7::jsonb,false)`,
            [
              biz.id,
              auto.name,
              auto.triggerType,
              JSON.stringify(auto.triggerConfig),
              JSON.stringify({ requiredConsent: auto.requiredConsent }),
              templateIdMap.get(auto.templateMetaName) ?? null,
              JSON.stringify({
                enabled: Boolean(auto.couponLabel),
                label: auto.couponLabel,
                prefix: auto.couponPrefix,
                validDays: auto.couponValidDays,
              }),
            ]
          );
        }

        return { businessId: biz.id, slug: biz.slug, branchId };
      });

      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  // 1-Screen Cashier PIN login (issues short-lived restricted JWT scoped to coupon redemption)
  router.post("/cashier-pin", async (req, res, next) => {
    try {
      const parsed = cashierPinLoginSchema.parse(req.body);
      const result = await deps.pool.query<{
        business_id: string;
        business_name: string;
        user_id: string;
        pin_hash: string;
        branch_scope_ids: string[] | null;
      }>(
        `SELECT m.business_id, b.name AS business_name, m.user_id, m.pin_hash, m.branch_scope_ids
         FROM public.business_memberships m
         JOIN public.businesses b ON b.id = m.business_id
         WHERE b.slug = $1 AND m.status = 'active' AND m.pin_hash IS NOT NULL`,
        [parsed.businessSlug]
      );

      const matched = result.rows.find((row) => verifyPin(parsed.pin, row.pin_hash));
      if (!matched) {
        res.status(401).json({ error: "Invalid business slug or Cashier PIN" });
        return;
      }

      const token = signAppToken(
        {
          kind: "cashier_pin",
          userId: matched.user_id,
          businessId: matched.business_id,
          branchScopeIds: matched.branch_scope_ids,
        },
        deps.config.APP_JWT_SECRET,
        60 * 60 * 12 // 12-hour shift token
      );

      res.json({ token, businessName: matched.business_name });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
