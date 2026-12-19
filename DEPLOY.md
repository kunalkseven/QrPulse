# QrPulse — Production Deployment & Live WhatsApp Go-Live Guide

## 1. Backend API + Inline BullMQ Worker (`Dockerfile` / Render / Railway)

Your backend runs **Express API + inline BullMQ worker + repeatable schedulers** in one container (`RUN_WORKER_INLINE=true`).

- **Render (Blueprint ready)**: Connect this repo in Render and pick [render.yaml](render.yaml). It provisions:
  - `qrpulse-api` (Docker, health check `/health`, port `4000`)
  - `qrpulse-redis` (managed Key Value / Redis wired automatically into `REDIS_URL`)
- **Railway / Any Docker Host**: Deploy [Dockerfile](Dockerfile) directly with `PORT=4000`, `RUN_WORKER_INLINE=true`, and a managed Redis URL.
- **Required backend env vars** *(rotate secrets fresh for production)*:
  - `WEB_APP_URL` & `CORS_ORIGIN` → your deployed Vercel URL (e.g., `https://qrpulse.in`)
  - `SUPABASE_URL`, `SUPABASE_ANON_KEY` (publishable key), `SUPABASE_SERVICE_ROLE_KEY` (secret — **backend only!**)
  - `DATABASE_URL` → Supabase Transaction pooler URI (`aws-1-ap-south-1.pooler.supabase.com:6543`, URL-encoded password)
  - `REDIS_URL` → managed Redis URI
  - `APP_JWT_SECRET`, `TOKEN_ENCRYPTION_KEYS` (`k1:<64-hex>`), `META_WEBHOOK_VERIFY_TOKEN` *(generate with `openssl rand -hex 32`)*
  - `WHATSAPP_PROVIDER_MODE=mock` initially (flip to `meta` once Meta verifies your app/WABA)

> **Scaling later**: Set `RUN_WORKER_INLINE=false` on the API service and run a separate container with `node apps/worker/dist/standalone.js`.

---

## 2. Frontend Web App (`apps/web` on Vercel)

1. Import this repo in Vercel and set **Root Directory** to `apps/web`.
2. Vercel auto-detects Next.js 15 and applies [apps/web/vercel.json](apps/web/vercel.json) security headers.
3. Add **only these 3 public env vars** *(never add service-role or encryption keys to Vercel!)*:
   - `NEXT_PUBLIC_API_URL=https://<your-api-domain>/api/v1`
   - `NEXT_PUBLIC_SUPABASE_URL=https://zmjktimwsmihtcnnuimf.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY=<sb_publishable_...>`
4. Deploy → confirm `/`, `/for/cafes-restaurants`, `/login`, `/dashboard/standee`, and `/join/coffee-corner/table-01` load cleanly.

---

## 3. Connect Live Meta WhatsApp Business Cloud API

Meta requires a **public HTTPS webhook URL**, which you now have from Step 1.

1. In [Meta Developers](https://developers.facebook.com/) → your App → **WhatsApp → Configuration → Webhook**:
   - **Callback URL**: `https://<your-api-domain>/webhooks/whatsapp`
   - **Verify Token**: exact value of `META_WEBHOOK_VERIFY_TOKEN`
   - Subscribe to: **`messages`** and **`phone_number_quality_update`**
2. Set `META_APP_ID`, `META_APP_SECRET`, and `WHATSAPP_PROVIDER_MODE=meta` on the backend service and redeploy.
3. For each business owner, connect their own WhatsApp Business number via Embedded Signup (stores `waba_id`, `phone_number_id`, and AES-256-GCM encrypted token in `public.whatsapp_accounts`).
4. Click **Sync WA Templates** in `/dashboard` once templates (`welcome_reward_v1`, `birthday_offer_v1`, `weekly_special_v1`, `comeback_offer_v1`) are approved.

---

## 4. Connect Live Razorpay (Optional — Manual UPI/NEFT Works Anytime)

1. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` on the backend.
2. In Razorpay Dashboard → **Webhooks**, add: `https://<your-api-domain>/webhooks/razorpay` (subscribe to `payment_link.paid` / `payment.captured`).

---

## 5. Pre-Launch Security Checklist

- [ ] Enable **Leaked Password Protection** in Supabase Dashboard → *Authentication → Password Security*
- [ ] Run `npx supabase` / Supabase MCP `get_advisors` (`security`) → confirm **0 DB/RLS errors**
- [ ] Keep `SUPABASE_SERVICE_ROLE_KEY` and `TOKEN_ENCRYPTION_KEYS` strictly out of `apps/web` and Git
- [ ] Print & test your live billing-counter QR standee (`/dashboard/standee`) with a real phone before onboarding clients
