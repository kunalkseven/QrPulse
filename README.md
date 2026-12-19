# QrPulse

Multi-tenant **QR-first customer database, WhatsApp retention automation, and managed marketing platform** for Indian local businesses (restaurants, cafés, salons, gyms, bakeries, and retail).

## Architecture Overview

- **`packages/shared` (`@qrpulse/shared`)** — Zod schemas, E.164/`wa_id` phone normalization, industry presets, Meta Cloud API error matrix, quiet-hours & leap-year birthday utilities, paise-safe invoice math, and key-versioned AES-256-GCM encryption.
- **`supabase/`** — 22 normalized PostgreSQL tables (UUID PKs, FKs, `bigint` paise, partial unique indexes, immutable `consents` trigger), tenant-aware Row Level Security (`public.is_business_member`), and 4 Storage buckets.
- **`apps/worker` (`@qrpulse/worker`)** — BullMQ `transactional` & `bulk` queues with `MockWhatsAppProvider` and `MetaCloudProvider`. Runs **inline** in `@qrpulse/api` during pilot (`RUN_WORKER_INLINE=true`) and can run standalone later.
- **`apps/api` (`@qrpulse/api`)** — Express REST API with Supabase Auth JWT verification, Cashier PIN JWT, raw-body HMAC-SHA256 webhooks (`X-Hub-Signature-256`, `X-Razorpay-Signature`), atomic coupon redemption, custom contracts/invoices/payments, and Super Admin controls.
- **`apps/web` (`@qrpulse/web`)** — Next.js App Router + TypeScript + Tailwind CSS + shadcn/ui components covering the demo-first marketing site, 2-step progressive QR registration, customer preference page, 1-screen Cashier PIN Mode, Owner Dashboard, and Super Admin Custom Pricing Control Room.

## Quick Start

```bash
# 1. Start local Redis
docker compose up -d

# 2. Copy environment variables
cp .env.example .env

# 3. Install dependencies
npm install

# 4. Apply Supabase SQL migrations (via Supabase CLI or SQL Editor)
#    supabase/migrations/202612190001_initial_schema.sql
#    supabase/migrations/202612190002_rls_and_storage.sql
#    supabase/seed.sql (optional sample café data)

# 5. Run unit tests & build
npm test
npm run typecheck
npm run build

# 6. Start API (with inline BullMQ worker + MockWhatsAppProvider) & Web
npm run dev:api
npm run dev:web
```

## Pricing Model

QrPulse uses **negotiation-based custom pricing** stored strictly in `business_contracts`, `business_entitlements`, `invoices`, and `payments` — zero hardcoded public tiers. Internal target anchor: **₹7,000 setup + ₹5,000/month** managed services.
