# Walkthrough: QrPulse Phase 1–6 Implementation

The **QrPulse** (`@qrpulse/*`) multi-tenant platform is built, typechecked, tested, and connected to live **Supabase (`qrpulse`, `ap-south-1`)** and local **Redis (`8.12.2`)** in [White-Lable-Marketing-Agency](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency), following [implementation_plan.md](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/implementation_plan.md).

## What Was Built

### 1. Shared Domain Package (`@qrpulse/shared`)
- [types.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/packages/shared/src/types.ts), [phone.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/packages/shared/src/phone.ts), [presets.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/packages/shared/src/presets.ts), [whatsapp.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/packages/shared/src/whatsapp.ts), [billing.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/packages/shared/src/billing.ts), [crypto.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/packages/shared/src/crypto.ts).
- [scheduling.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/packages/shared/src/scheduling.ts): Timezone-aware `getLocalDateParts()` (with ISO week key), `matchesRecurringDateOffset()` (**Feb 29 → Feb 28** non-leap mapping & Dec/Jan rollover), quiet hours, 4-day cooldown, 90-day sunsetting, and idempotency keys.
- [schemas.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/packages/shared/src/schemas.ts): Zod schemas including progressive join, contracts, invoices, payments, `audienceFilterSchema`, `createCampaignSchema`, `updateAutomationSchema`, `createServiceRequestSchema`, and `updateServiceRequestSchema`.

### 2. Live Supabase PostgreSQL Schema, Hardened RLS & Storage
- **Project**: `qrpulse` (`zmjktimwsmihtcnnuimf`) in `ap-south-1` (Mumbai) — `ACTIVE_HEALTHY`.
- [202612190001_initial_schema.sql](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/supabase/migrations/202612190001_initial_schema.sql) — **23 normalized UUID tables**, append-only `consents` trigger, `WHERE wamid IS NOT NULL` partial unique index, and `SET search_path = public` on trigger functions.
- [202612190002_rls_and_storage.sql](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/supabase/migrations/202612190002_rls_and_storage.sql) — RLS on all 23 tables, anti-self-escalation `profiles_self_update` policy, 4 Storage buckets, and `UPDATE` storage policy for logo/attachment upserts.
- [202612190003_revoke_anon_helper_execute.sql](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/supabase/migrations/202612190003_revoke_anon_helper_execute.sql) — Revokes `PUBLIC`/`anon` `EXECUTE` on `is_platform_admin()` and `is_business_member(...)`.
- [seed.sql](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/supabase/seed.sql) — Seeded on live DB (`The Coffee Corner`, Mode A & B QR codes, active ₹7,000 + ₹5,000/mo contract, GST invoice `QRP-2026-0001`).

### 3. BullMQ Worker & Phase 3–4 Schedulers (`@qrpulse/worker`)
- Providers: [mock.provider.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/worker/src/providers/mock.provider.ts) and [meta-cloud.provider.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/worker/src/providers/meta-cloud.provider.ts).
- Queues: `qrpulse-transactional`, `qrpulse-bulk`, and `qrpulse-scheduler` in [names.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/worker/src/queues/names.ts) & [enqueue.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/worker/src/queues/enqueue.ts) with repeatable `*/15 * * * *` automation tick & `0 * * * *` owner digest check.
- Processors: [message-dispatch.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/worker/src/processors/message-dispatch.ts), [automation-planner.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/worker/src/processors/automation-planner.ts) (birthday `-7d`/`0d`/`+3d`, anniversary, weekly specials, 30/45d win-back), [campaign-fanout.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/worker/src/processors/campaign-fanout.ts), and [owner-digest.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/worker/src/processors/owner-digest.ts) (Monday 10 AM Owner WhatsApp Digest).
- Runtimes: [runtime.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/worker/src/runtime.ts) (inline or standalone) and [standalone.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/worker/src/standalone.ts).

### 4. Express REST API, PDF Invoices & Razorpay (`@qrpulse/api`)
- [db.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/api/src/config/db.ts): Automatic TLS for remote Postgres pooler (`aws-1-ap-south-1.pooler.supabase.com:6543`).
- [invoice-pdf.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/api/src/lib/invoice-pdf.ts): Pure `pdf-lib` GST/non-GST invoice PDF generator.
- [razorpay.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/api/src/lib/razorpay.ts): Razorpay Payment Links client with deterministic mock fallback when keys are unset.
- [tenant.routes.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/api/src/routes/tenant.routes.ts): Added `GET /templates`, `POST /templates/sync`, `PATCH /automations/:id`, `GET/POST /campaigns`, `POST /campaigns/:id/send`, `POST /digest/trigger`, `GET /invoices/:id/pdf`, `POST /invoices/:id/pay-link`, and `GET/POST /service-requests`.
- [admin.routes.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/api/src/routes/admin.routes.ts): Added `GET /invoices`, `GET /invoices/:id/pdf`, `POST /invoices/:id/pay-link`, `GET /demo-leads`, `POST /scheduler/tick`, and `GET/PATCH /service-requests`.

### 5. Next.js Web App (`@qrpulse/web`)
- [supabase.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/web/src/lib/supabase.ts) & [api.ts](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/web/src/lib/api.ts): Browser-safe anon/publishable-key Supabase Auth client, auto-attached `Authorization: Bearer <token>`, and `openAuthenticatedPdf()`.
- [login/page.tsx](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/web/src/app/login/page.tsx): Live `signInWithPassword` / `signOut` flow.
- [dashboard/page.tsx](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/web/src/app/dashboard/page.tsx): Live tenant analytics, interactive onboarding checklist, automation toggles, campaign creation/launch, Monday digest preview, template sync, invoice PDF/Pay buttons, and managed service requests.
- [admin/page.tsx](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/web/src/app/admin/page.tsx): Live overview, **Custom Contract Builder**, **Custom Invoice Builder**, Razorpay pay links, UPI/NEFT UTR mark-paid, PDF downloads, **Managed Service Queue**, demo leads, and manual scheduler triggers.
- [for/[industry]/page.tsx](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/web/src/app/for/[industry]/page.tsx): Pre-rendered vertical landing pages for `cafes-restaurants`, `salons`, `gyms`, `bakeries`, and `retail` (linked from [page.tsx](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/web/src/app/page.tsx)).

## Local Environment Status
- **`.env`** (gitignored): Configured with `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, URL-encoded `DATABASE_URL` (`aws-1-ap-south-1.pooler.supabase.com:6543`), `REDIS_URL`, and generated `APP_JWT_SECRET`, `TOKEN_ENCRYPTION_KEYS`, `META_WEBHOOK_VERIFY_TOKEN`.
- **[apps/web/.env.local](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency/apps/web/.env.local)** (gitignored): Public `NEXT_PUBLIC_*` vars only.
- **Redis**: `redis 8.12.2` running via Homebrew (`sh.brew.redis`, `PONG` on `127.0.0.1:6379`).

## Verification Results
| Check | Result |
| --- | --- |
| Backend build (`npm run build:backend`) | Passed (`@qrpulse/shared`, `@qrpulse/worker`, `@qrpulse/api`) |
| Workspace typecheck (`npm run typecheck`) | Passed (4/4 packages, zero errors) |
| Automated tests (`npm test`) | Passed (**3/3 files, 17/17 tests**) |
| Web production build (`npm run build -w @qrpulse/web`) | Passed (Next.js 15.5.31, **13/13 pages**) |
| Live DB query (`public.businesses`) | Passed (`The Coffee Corner`) |
| Live join route test (`GET /api/v1/public/join/coffee-corner/table-01`) | Passed (`200 OK`) |
| Supabase security advisors (`get_advisors`) | **0 errors**, **0 `anon` warnings** (2 expected `authenticated` RLS helper warnings) |
| `npm audit` | 11 advisories (`bullmq`/`semver` pinned upstream; remaining 10 require major bumps `vitest@4`, `next@16`, `zod@4`) |

## Remaining Launch Checklist
1. Restart your `npm run dev:api` terminal so port `4000` loads the updated `.env` (verified live DB read).
2. Create your first Auth user in Supabase Authentication, then promote them to `is_platform_admin = true` in `public.profiles` and add an `owner` row in `public.business_memberships` for `The Coffee Corner`.
3. When moving off mock mode: set `WHATSAPP_PROVIDER_MODE=meta` + Meta credentials, and set `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET`.
