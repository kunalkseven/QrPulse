import { verifyHmacSha256 } from "@qrpulse/shared";
import { Router } from "express";
import type { Pool } from "pg";
import { withTransaction } from "../config/db.js";
import type { AppConfig } from "../config/env.js";

export function createRazorpayWebhookRouter(deps: { pool: Pool; config: AppConfig }): Router {
  const router = Router();

  router.post("/", async (req, res, next) => {
    try {
      const secret = deps.config.RAZORPAY_WEBHOOK_SECRET;
      if (secret) {
        const sig = req.headers["x-razorpay-signature"] as string | undefined;
        if (!req.rawBody || !verifyHmacSha256(req.rawBody, secret, sig)) {
          res.status(401).json({ error: "Invalid Razorpay webhook signature" });
          return;
        }
      }

      const event = req.body as {
        event?: string;
        payload?: {
          payment?: { entity?: { id?: string; amount?: number; status?: string; notes?: { invoice_id?: string } } };
          payment_link?: { entity?: { id?: string } };
        };
      };

      if (event.event === "payment.captured" || event.event === "payment_link.paid") {
        const payment = event.payload?.payment?.entity;
        const linkId = event.payload?.payment_link?.entity?.id;
        if (payment?.id && payment.amount) {
          await withTransaction(deps.pool, async (client) => {
            const invRes = await client.query<{
              id: string;
              business_id: string;
              total_paise: string;
              amount_paid_paise: string;
            }>(
              linkId
                ? `SELECT id, business_id, total_paise, amount_paid_paise FROM public.invoices WHERE razorpay_payment_link_id = $1`
                : `SELECT id, business_id, total_paise, amount_paid_paise FROM public.invoices WHERE id = $1`,
              [linkId ?? payment.notes?.invoice_id ?? null]
            );
            const inv = invRes.rows[0];
            if (!inv) return;

            await client.query(
              `INSERT INTO public.payments (business_id, invoice_id, method, amount_paise, provider_payment_id, status)
               VALUES ($1,$2,'razorpay',$3,$4,'captured')
               ON CONFLICT (provider_payment_id) WHERE provider_payment_id IS NOT NULL DO NOTHING`,
              [inv.business_id, inv.id, payment.amount, payment.id]
            );

            const sumRes = await client.query<{ paid: string }>(
              `SELECT COALESCE(SUM(amount_paise), 0)::text AS paid FROM public.payments WHERE invoice_id = $1 AND status = 'captured'`,
              [inv.id]
            );
            const newPaid = Number(sumRes.rows[0].paid);
            const total = Number(inv.total_paise);
            const status = newPaid >= total ? "paid" : newPaid > 0 ? "partially_paid" : "sent";
            await client.query(
              `UPDATE public.invoices SET amount_paid_paise = $2, status = $3 WHERE id = $1`,
              [inv.id, newPaid, status]
            );
          });
        }
      }

      res.status(200).json({ received: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
