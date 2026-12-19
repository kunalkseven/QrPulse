# QrPulse — Implementation Plan (v3 Final Architecture)

> [!NOTE]
> **All 7 Final Product Decisions Applied**:
> 1. **Brand**: **QrPulse** (`@qrpulse/*`), independent SaaS branding, `"Powered by QrPulse"` footer (domain TBD after availability & trademark check).
> 2. **Pilot Deployment**: **Inline BullMQ worker** (`RUN_WORKER_INLINE=true`) inside the API deployment; processors cleanly separated so they extract to `apps/worker` later.
> 3. **UI Stack**: **Next.js + TypeScript + Tailwind CSS + shadcn/ui** (mobile-first, ultra-fast public QR pages).
> 4. **WhatsApp**: Dual **`MockWhatsAppProvider`** + **`MetaCloudProvider`** + Meta Embedded Signup + webhooks + template sync (development never blocked on Meta approval).
> 5. **Pricing**: **Negotiation-based custom pricing** (target anchor: **₹7,000 setup + ₹5,000/mo managed**; **no hardcoded/public fixed tiers**; full DB-driven custom contracts, entitlements, invoices & payments).
> 6. **White-Label**: **Deferred until after Phase 5** (business-level logo/branding from Phase 1; schema kept clean for future agency/reseller support).
> 7. **Database & Infra**: **Supabase PostgreSQL** (replacing MongoDB) + **Supabase Auth** + **Supabase Storage** + **Row Level Security (RLS)** + **Redis + BullMQ**.

---

## Goal Description

Build **QrPulse** — a multi-tenant **QR-First Customer Database, Retention & Managed WhatsApp Marketing Platform** for Indian local businesses (restaurants & cafés as the initial sales wedge, plus industry-configurable presets for salons, gyms, bakeries, and retail). Customers scan dynamic QR codes to register in <15s (or join via WhatsApp-first `wa.me` deep links), consents are stored in an immutable DPDP audit ledger, automated BullMQ workflows deliver approved Meta WhatsApp Cloud API offers, cashiers redeem coupons atomically for **Verified Campaign Revenue**, and your team closes deals via personalized sales pitches with custom contracts, invoices, and usage limits.

The workspace [White-Lable-Marketing-Agency](file:///Users/kunalkumar/Documents/Clients/White-Lable-Marketing-Agency) is currently empty. Approving this plan will scaffold the **QrPulse** monorepo and execute **Phase 1**.

---

## User Review Required

> [!IMPORTANT]
> **Key Technical & Compliance Boundaries**:
> - **Supabase Service-Role Isolation**: `SUPABASE_SERVICE_ROLE_KEY` lives **strictly** in backend env (`apps/api` / worker) — never exposed to `apps/web` or `NEXT_PUBLIC_*`. All tenant tables enable **PostgreSQL Row Level Security (RLS)** with UUID foreign keys and membership-verified helper functions.
> - **Zero Hardcoded Pricing**: All fees, billing cycles, discounts, feature flags, and usage limits live in `business_contracts`, `business_entitlements`, `invoices`, and `payments`. Public marketing pages show **Book a Demo / Get Custom Quote** (not fixed tier tables).
> - **Meta WhatsApp Policy & Rate Reality**: Welcome messages with promo codes are often classified as `MARKETING` (~₹0.86/delivered in India) rather than `UTILITY` (~₹0.115). Using **Mode B (`wa.me` QR join)** opens a free 24h customer-initiated service window to cut welcome-message cost to **₹0**. Always confirm live Meta rate cards + GST.
> - **DPDP Act Compliance**: Unchecked consent checkboxes, append-only `consents` ledger (DB triggers block `UPDATE`/`DELETE`), instant `STOP` opt-out, right-to-erasure anonymization, and legal review of Privacy Policy, Terms & DPA before paid launch.

---

## Remaining Minor Confirmations (Non-Blocking Defaults Applied)

| Item | Default Applied | Notes |
| --- | --- | --- |
| **DB Access Layer** | `supabase/migrations/*.sql` + `@supabase/supabase-js` (Auth/Storage) + `drizzle-orm` over `pg` pooled connection | Gives typed SQL transactions for atomic coupon redemption & billing while keeping Supabase CLI migrations as source of truth |
| **API Auth Verification** | Supabase Auth JWT verified server-side via JWKS/`supabase.auth.getUser()`; Cashier PIN issues a short-lived signed app JWT scoped only to redeem | Avoids storing plain passwords or rolling custom auth while supporting 30-second cashier PIN login |
| **Manual B2B Payment Support** | Razorpay Payment Links/Orders **+** manual UPI / NEFT / Bank Transfer recording (with UTR & receipt PDF) | Essential in India for negotiated ₹5,000–₹20,000 setup & monthly retainer deals |
| **First Coding Milestone** | **Phase 1–2 vertical slice** (Auth + RLS + CRM + Dual QR + Progressive Form + Mock/Meta WhatsApp + Webhooks + Welcome) | Fast path to a live phone demo for walk-in sales pitches |

---

## 1. Product Requirements Document (PRD)

### 1.1 Positioning & Hybrid Operating Model
- **Internal Positioning**: *QrPulse — QR-first customer database, WhatsApp retention automation, and measurable repeat-business platform for local businesses.*
- **External Sales Motion**: Close owners through **personalized walk-in/video demos** showing live QR→WhatsApp→Redeem→Monday ROI digest, priced per deal rather than forcing rigid self-serve tiers.
- **Operating Model**:
  - **Client Dashboard**: Business owners & staff manage CRM, QR codes, automations, campaigns, coupons, analytics, invoices, and service requests.
  - **Managed Services Console (Super Admin / Ops)**: Your team manages onboarding checklists, custom pricing/contracts, invoices, Meta WABA setup, QR standee designs, and done-for-you monthly campaigns (audit-logged).

### 1.2 Target Market & Industry Presets
One platform with configurable `industry` presets, paired with **vertical-specific marketing pages** (`/for/cafes-restaurants`, `/for/salons`, `/for/gyms`, `/for/bakeries`, `/for/retail`):

| Industry Preset | QR Placements | High-Converting Hook | Core Automations |
| --- | --- | --- | --- |
| `restaurant_cafe` *(wedge)* | Table, Counter, Takeaway Bag, Bill | *"Claim 10% OFF next visit / FREE starter"* | Welcome, Birthday, Fri Weekend Special, New Menu, 30d Comeback, Google Review |
| `salon_spa` | Reception, Mirror, Checkout | *"₹150 OFF next service / FREE wash"* | Welcome, Birthday Pamper, 30d Rebook, Seasonal Package, Google Review |
| `gym_fitness` | Front Desk, Locker, Trial Flyer | *"FREE 3-day buddy pass / 10% renewal"* | Trial Follow-up, Renewal Reminder, New Class, 21d Inactive |
| `bakery_sweetshop` | Counter, Cake Box, Festival Poster | *"10% OFF your next celebration cake"* | Birthday Cake (-7d), Festival Pre-Order, New Flavor |
| `retail_apparel` | Billing Desk, Bag Tag, Trial Room | *"₹200 OFF next bill above ₹999"* | New Arrival Drop, Festive VIP, 45d Win-back |

### 1.3 User Surfaces
1. **Customer Mobile Web / WhatsApp** (no login): 2-step progressive QR form (<15s) or WhatsApp-first `wa.me` join + self-service preference/opt-out link + `"Powered by QrPulse"` PLG footer.
2. **Cashier Mode** (mobile PIN login): Single-screen coupon code lookup → bill ₹ → **Redeem** (+ optional neutral Google Review prompt).
3. **Business Owner / Staff Dashboard**: Overview + 6-step Onboarding Readiness Checklist, Customers, QR Codes, Campaigns, Automations, Templates, Coupons, Analytics, Branches, Invoices & Plan Limits, Managed Service Requests, Settings.
4. **Super Admin / Ops Console**: Tenant directory, **Custom Contract & Pricing Builder**, **Invoice & Payment Tracker**, Meta quality health & onboarding pipeline, managed-service fulfillment queue, audit logs, 15-min audited impersonation.
5. **Public Marketing Site**: Vertical landing pages, interactive ROI calculator, **Book a Demo / Request Custom Quote** form (no public fixed pricing table).

### 1.4 Functional Scope (MoSCoW)

| Module | P0 — MVP (Weeks 1–6) | P1 — Launch & Billing (Weeks 7–10) | P2 — Post-Launch |
| --- | --- | --- | --- |
| **Auth, Tenancy & RLS** | Supabase Auth + `business_memberships` RBAC (`super_admin`, `ops_manager`, `owner`, `staff`, `cashier`), RLS on every tenant table, Cashier PIN JWT | Branch-scoped staff, audit-logged ops impersonation | SSO / 2FA, agency reseller layer |
| **Branding & Onboarding** | Business logo/color (Supabase Storage), industry preset seeding, 6-step Onboarding Checklist | Print-ready PDF QR standee templates | Custom domains / white-label |
| **Dual QR Codes** | Dynamic QR (`table`/`counter`/`packaging`/`poster`/`bill`), SVG/PNG export, **Mode A (Web Form)** & **Mode B (`wa.me` Join)** | Bulk table QR generator (`table-01..30`), scan→join→visit funnel | Dynamic short URLs |
| **Progressive CRM & DPDP Consent** | Step 1 (Name + Phone + 1 clear consent w/ expandable granular controls) → Step 2 (instant coupon + DOB/Anniversary), E.164 + `wa_id`, dedup, 1x welcome coupon guard, immutable `consents` ledger | Turnstile/rate limits, EN/HI forms, DPDP export & erasure | Regional languages, AI segmentation |
| **WhatsApp (`Mock` + `MetaCloud`)** | Provider interface, key-versioned AES-256-GCM vault, `timingSafeEqual` webhooks, `wa.me` inbound handler, `STOP` opt-out, error matrix (`131049`, `131056`, `131047`, `131026`, `190`), template sync | Embedded Signup, template submission, `YELLOW` throttle / `RED` auto-pause | Shared team inbox |
| **Automation Engine (BullMQ)** | Inline worker (`RUN_WORKER_INLINE=true`), dual queues (`transactional` vs. `bulk`), Welcome, Birthday (`-7d`, `0d`, `+3d`, Feb 29→28), Weekly cron, **quiet hours (10:00–20:30)**, **4-day promo cooldown**, idempotency keys | Anniversary, Inactive (30/45d), 90-day sunsetting, owner test-send | Visual flow builder |
| **Coupons, ROI & Growth Loops** | Manual launch campaigns, Meta-category cost estimate, **atomic SQL** redeem + bill ₹, **Verified Campaign Revenue** | Neutral post-redemption **Google Review link**, **Monday 10 AM Owner WhatsApp Digest**, `"Powered by QrPulse"` lead loop | Referrals, loyalty points, POS webhooks |
| **Custom Contracts & Invoicing** | DB-backed `business_contracts` & `business_entitlements` (custom limits/features per tenant) | Line-item `invoices` (setup fee, monthly retainer, add-ons, WhatsApp pass-through, GST), `payments` (Razorpay links/orders **+** manual UPI/NEFT UTR tracking), PDF invoice generation, `service_requests` queue | Automated recurring GST e-invoicing |

---

## 2. System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Surfaces (Next.js + Tailwind + shadcn/ui)"]
        C1["Customer Mobile\n(QR Form / wa.me / Prefs)"]
        C2["Cashier PIN Screen\n(1-Screen Redeem)"]
        C3["Owner Dashboard\n(CRM, Campaigns, Invoices)"]
        C4["Super Admin & Ops\n(Contracts, Billing, Managed Queue)"]
    end

    subgraph Edge["Hosting & Edge"]
        V["Vercel / Reverse Proxy\n(TLS, CSP, Rate Limit)"]
    end

    subgraph App["Node.js Pilot Deployment (RUN_WORKER_INLINE=true)"]
        API["Express REST API (@qrpulse/api)\n(Auth Verify, Tenant Guard, Raw-Body Webhooks)"]
        W["BullMQ Worker Processors (@qrpulse/worker)\n(Extractable to standalone service at scale)"]
    end

    subgraph Infra["Managed Infrastructure"]
        SB_DB[("Supabase PostgreSQL\n(UUID PKs, FKs, RLS, Partial Unique Indexes)")]
        SB_AUTH["Supabase Auth\n(JWT Sessions)"]
        SB_ST["Supabase Storage\n(Logos, QR PDFs, Invoice PDFs)"]
        RED[("Redis\n(BullMQ Queues, Cooldowns, Rate Limits)")]
    end

    subgraph External["External APIs"]
        META["Meta WhatsApp Cloud API\n(Graph API v21+ & Webhooks)"]
        RZP["Razorpay\n(Payment Links / Orders / Optional Autopay)"]
    end

    C1 --> V
    C2 --> V
    C3 --> V
    C4 --> V
    V --> API
    API --> SB_AUTH
    API --> SB_DB
    API --> SB_ST
    API --> RED
    API --> RZP
    RZP -->|"Webhook (timingSafe HMAC)"| API
    META -->|"Webhook (timingSafe HMAC)"| API
    RED <--> W
    W --> SB_DB
    W --> META
    API -.->|"Inline in pilot / IPC-free"| W
```

### 2.1 Dual-Mode QR Join Flow

```mermaid
sequenceDiagram
    participant Cust as Customer
    participant API as Express API
    participant PG as Supabase PostgreSQL
    participant Q as BullMQ (transactional)
    participant Meta as Meta Cloud API / Mock

    alt Mode A: Progressive Web Form
        Cust->>API: GET /public/join/:slug/:qr (+increment scan)
        Cust->>API: POST Step 1 (name, phone, consent)
        API->>PG: ACID Tx: upsert customer + insert consent + 1x welcome coupon
        API->>Q: Enqueue welcome job (deterministic jobId)
        API-->>Cust: 201 Instant coupon + Step 2 ("Add DOB for birthday treat!")
        Cust->>API: PATCH /public/join/profile/:token (optional DOB/anniversary)
    else Mode B: WhatsApp-First (wa.me Deep Link)
        Cust->>Meta: Scans wa.me/<num>?text=JOIN-COFFEE-T01 (opens FREE 24h window!)
        Meta->>API: POST /webhooks/whatsapp (HMAC verified)
        API->>PG: Resolve businessId via phone_number_id → upsert customer (phone_verified=true) + welcome coupon
        API->>Meta: Reply inside 24h window (₹0 template cost) w/ reward + opt-in/DOB prompt
    end
```

### 2.2 Inline-to-Standalone Worker Strategy
- Pilot runs **one Node process** (`RUN_WORKER_INLINE=true`): Express API starts the HTTP server **and** boots `createWorkerRuntime()` from `@qrpulse/worker`.
- **Zero shared mutable state** between API handlers and processors — API only enqueues jobs into Redis/BullMQ (`transactional` & `bulk` queues).
- **Graceful Shutdown**: On `SIGTERM`/`SIGINT`, stop accepting HTTP requests → `worker.close()` (waits for active jobs up to 20s) → close Redis & PG pool.
- **Scale Trigger**: Flip `RUN_WORKER_INLINE=false` on `apps/api` and deploy `apps/worker` independently with zero business-logic rewrites.
- **Job Monitoring**: Expose Super Admin queue-health endpoint (`/admin/queues/health`: waiting, active, delayed, failed counts, retry button for DLQ jobs).

---

## 3. Monorepo Structure (`@qrpulse/*`)

```text
White-Lable-Marketing-Agency/
├── apps/
│   ├── web/                          # @qrpulse/web (Next.js App Router, Tailwind CSS, shadcn/ui)
│   │   └── src/app/
│   │       ├── (marketing)/          # /, /for/cafes-restaurants, /for/salons, /for/gyms, /roi-calculator, /book-demo
│   │       ├── (public)/join/[businessSlug]/[qrSlug]/page.tsx
│   │       ├── (public)/preferences/[token]/page.tsx
│   │       ├── (cashier)/redeem/page.tsx
│   │       ├── (auth)/login/ & register/
│   │       ├── (dashboard)/          # Overview (+Checklist), Customers, QRs, Campaigns, Automations, Templates, Coupons, Analytics, Branches, Invoices, Services, Settings
│   │       └── (admin)/              # Tenants, Contracts & Custom Pricing, Invoices & Payments, Onboarding Pipeline, Meta Health, Queues, Service Tickets, Audit Logs
│   ├── api/                          # @qrpulse/api (Express, TypeScript, Drizzle + pg, supabase-js)
│   │   └── src/
│   │       ├── config/               # env (zod), supabase, db, redis, cryptoKeyring (AES-256-GCM)
│   │       ├── middleware/           # auth, rbac, cashierPin, tenantGuard, entitlementGuard, rateLimit, webhookRawBody
│   │       ├── modules/              # auth, businesses, branches, customers, consents, qr, whatsapp, automations, campaigns, coupons, reviews, analytics, digest, contracts, invoices, payments, services, admin
│   │       ├── webhooks/             # whatsapp.webhook.ts, razorpay.webhook.ts
│   │       └── server.ts             # Boots Express + optional inline worker (RUN_WORKER_INLINE=true)
│   └── worker/                       # @qrpulse/worker (BullMQ queues, scheduler, processors, WhatsApp providers)
│       └── src/
│           ├── queues/               # transactional, bulk, scheduler
│           ├── processors/           # messageDispatch, campaignFanout, automationPlanner, ownerDigest, templateSync
│           ├── providers/            # MockWhatsAppProvider, MetaCloudProvider
│           └── runtime.ts            # Reusable createWorkerRuntime() + standalone index.ts
├── packages/
│   └── shared/                       # @qrpulse/shared (Zod schemas, E.164/waId, enums, industry presets, Meta error map, quiet-hours utils)
├── supabase/
│   ├── migrations/                   # Versioned SQL migrations (tables, indexes, RLS policies, triggers)
│   └── seed.sql                      # Local dev sample data
├── docker-compose.yml                # Local Redis (pairs with Supabase local CLI or hosted Supabase dev project)
├── pnpm-workspace.yaml
└── .env.example
```

---

## 4. Supabase PostgreSQL Schema & RLS Design

All tables use **`uuid` primary keys** (`gen_random_uuid()`), explicit **foreign keys**, **`timestamptz`**, **`created_at` / `updated_at`**, and **Row Level Security (`ENABLE ROW LEVEL SECURITY`)**. Monetary values are stored as **`bigint` paise** (e.g., ₹7,000.00 = `700000`) to avoid floating-point errors.

### 4.1 Complete Table Catalog (22 Normalized Tables)

| Domain | Table | Key Purpose |
| --- | --- | --- |
| **Identity & Tenancy** | `profiles` | App profile linked 1:1 to `auth.users(id)` (name, phone, `is_platform_admin`, `platform_role`) |
| | `businesses` | Tenant record, `slug`, `industry`, `timezone`, branding (`logo_storage_path`, colors), `onboarding_state` (JSONB), `messaging_policy` (JSONB), `owner_digest` (JSONB), future-ready `agency_id` *(nullable, unused until post-Phase 5)* |
| | `branches` | Multi-location outlets per business + `google_review_url` |
| | `business_memberships` | `(business_id, user_id, role, branch_scope_ids[], pin_hash, status)` — source of truth for RLS |
| **CRM & DPDP** | `qr_codes` | Dynamic QR (`mode`: `web_form` \| `whatsapp_first`, `placement`, `code_slug`, scan/join counts) |
| | `customers` | `phone_e164`, `wa_id`, `phone_verified`, `dob_month`, `dob_day`, `anniversary_month`, `anniversary_day`, cached consent prefs, `welcome_coupon_issued_at`, `last_promo_sent_at`, `last_engaged_at`, `status` |
| | `customer_tags` | Normalized `(business_id, customer_id, tag)` for fast segment filtering |
| | `consents` | **Append-only** DPDP audit ledger (`purpose`, `action`, `wording_version`, `wording_snapshot`, `source_type`, `source_qr_id`, `ip_hash`, `recorded_at`) — `UPDATE`/`DELETE` blocked by trigger |
| **WhatsApp & Engine** | `whatsapp_accounts` | Per-business WABA (`mode`: `mock` \| `sandbox` \| `embedded_signup`, `waba_id`, `phone_number_id`, `access_token_enc`, `quality_rating`, `messaging_tier`, `status`) |
| | `message_templates` | Meta templates (`meta_name`, `language`, **Meta-returned `category`**, `status`, `components_json`) |
| | `automations` | Reusable rules (`trigger_type`, `trigger_config`, `conditions`, `template_id`, `variable_bindings`, `coupon_config`, `is_enabled`) |
| | `campaigns` | Broadcasts (`name`, `audience_filter`, `template_id`, `scheduled_at`, `estimated_cost_paise`, `actual_cost_paise`, `status`, `pause_reason`) |
| | `message_logs` | Delivery/read/failure audit (`wamid`, `idempotency_key`, `category`, `is_free_service_window`, `meta_error_code`, `estimated_cost_paise`, status timestamps) |
| **Attribution** | `coupons` | Single-use offer codes (`code`, `campaign_id`, `automation_id`, `status`, `expires_at`, `redeemed_at`, `redeemed_by`, `bill_amount_paise`) |
| | `visits` | Recorded customer visits linked to `qr_code_id` or `coupon_id` |
| **Custom Pricing & Billing** | `business_contracts` | **Per-business negotiated deal** (setup fee, recurring fee, `billing_cycle`: `monthly`\|`quarterly`\|`annual`, discount type/value, `whatsapp_pass_through`, start/renewal dates, internal sales notes, `status`) |
| | `business_entitlements` | **Per-business custom limits & feature flags** (`max_customers`, `max_qr_codes`, `max_branches`, `max_staff`, `included_monthly_campaigns`, `features` JSONB — edited by Super Admin per deal) |
| | `invoices` | Custom invoices (`invoice_no`, `business_id`, `contract_id`, `subtotal_paise`, `discount_paise`, `tax_paise`, `total_paise`, `amount_paid_paise`, `due_date`, `status`: `draft`\|`sent`\|`partially_paid`\|`paid`\|`overdue`\|`void`, `pdf_storage_path`) |
| | `invoice_line_items` | Setup fee, monthly managed retainer, extra branch, QR print pack, campaign add-on, WhatsApp pass-through charges, custom adjustments |
| | `payments` | Payment ledger (`invoice_id`, `method`: `razorpay`\|`upi`\|`neft`\|`cash`\|`card`, `provider_payment_id`, `utr_reference`, `amount_paise`, `status`, `recorded_by`) |
| **Ops & Governance** | `service_requests` | Managed-service tickets (`type`: `onboarding`\|`qr_design`\|`qr_print`\|`campaign_dfy`\|`support`, `status`, `assigned_to`, `billable_paise`, `due_at`) |
| | `audit_logs` | Impersonation, pricing/contract edits, consent erasures, CSV exports, token rotation |

### 4.2 Critical SQL Snippet (Indexes, Triggers & RLS)

```sql
-- Partial unique indexes (safe with NULL values)
CREATE UNIQUE INDEX idx_wa_phone_number_id
  ON whatsapp_accounts (phone_number_id)
  WHERE phone_number_id IS NOT NULL;

CREATE UNIQUE INDEX idx_message_logs_wamid
  ON message_logs (wamid)
  WHERE wamid IS NOT NULL;

CREATE UNIQUE INDEX idx_customers_biz_phone
  ON customers (business_id, phone_e164);

CREATE INDEX idx_customers_biz_bday
  ON customers (business_id, dob_month, dob_day)
  WHERE status = 'active';

CREATE INDEX idx_customers_biz_last_visit
  ON customers (business_id, last_visit_at);

-- Immutable DPDP consents ledger (block updates & deletes)
CREATE OR REPLACE FUNCTION prevent_consent_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'consents table is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_consents_append_only
  BEFORE UPDATE OR DELETE ON consents
  FOR EACH ROW EXECUTE FUNCTION prevent_consent_mutation();

-- Tenant-aware RLS helper
CREATE OR REPLACE FUNCTION public.is_business_member(
  target_business_id uuid,
  allowed_roles text[] DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.business_memberships m
    WHERE m.business_id = target_business_id
      AND m.user_id = auth.uid()
      AND m.status = 'active'
      AND (allowed_roles IS NULL OR m.role = ANY(allowed_roles))
  )
  OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.is_platform_admin = true
  );
$$;

-- Example RLS policy (applied to every tenant table)
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;

CREATE POLICY customers_tenant_select ON customers
  FOR SELECT USING (public.is_business_member(business_id));

CREATE POLICY customers_tenant_modify ON customers
  FOR ALL USING (public.is_business_member(business_id, ARRAY['owner', 'staff']))
  WITH CHECK (public.is_business_member(business_id, ARRAY['owner', 'staff']));
```

### 4.3 Atomic Coupon Redemption (ACID Transaction)
```sql
-- Inside a PostgreSQL transaction: zero double-redemption race risk
UPDATE coupons
SET status = 'redeemed',
    redeemed_at = now(),
    redeemed_by = $3,
    branch_id = $4,
    bill_amount_paise = $5
WHERE business_id = $1
  AND code = $2
  AND status = 'issued'
  AND expires_at > now()
RETURNING *;
-- If 0 rows returned → check if already redeemed (409) vs expired (410) vs invalid (404)
-- On success → INSERT INTO visits (...) + UPDATE customers SET total_visits = total_visits + 1, last_visit_at = now(), last_engaged_at = now()
```

### 4.4 Supabase Storage Buckets
| Bucket | Access | Purpose | Path Convention |
| --- | --- | --- | --- |
| `business-assets` | Public read / tenant write | Business logos & cover images shown on QR landing pages | `{businessId}/logo.{ext}` |
| `qr-exports` | Private (signed URL) | Generated bulk PDF standees & printable QR packs | `{businessId}/qr/{qrId}.pdf` |
| `invoice-pdfs` | Private (signed URL) | Custom GST/non-GST invoice PDFs | `{businessId}/invoices/{invoiceNo}.pdf` |
| `service-attachments` | Private (signed URL) | Briefs, creative proofs, brand assets for managed campaigns | `{businessId}/services/{ticketId}/{file}` |

---

## 5. REST API Specification (`/api/v1`)

All `/tenant/*` endpoints verify the Supabase JWT (or Cashier PIN JWT for redeem only) and derive `business_id` from `business_memberships` — **never** trusting frontend-supplied tenant IDs.

- **Public & Customer**: `GET /public/join/:businessSlug/:qrSlug` · `POST /public/join/:businessSlug/:qrSlug` (Step 1) · `PATCH /public/join/profile/:profileToken` (Step 2) · `GET/PATCH /public/preferences/:token` · `POST /public/demo-leads` (from marketing site & `"Powered by QrPulse"` footer)
- **Auth**: `POST /auth/onboard` (provisions business + owner membership + default disabled automations + onboarding checklist) · `POST /auth/cashier-pin`
- **Tenant CRM & QR**: `GET/PATCH /tenant/business` · `GET/PATCH /tenant/onboarding` · `CRUD /tenant/branches` · `CRUD /tenant/staff` · `CRUD /tenant/customers` · `POST /tenant/customers/:id/forget` · `GET /tenant/customers/export` · `CRUD /tenant/qr-codes` · `POST /tenant/qr-codes/bulk` · `GET /tenant/qr-codes/:id/download?format=svg|png|pdf`
- **WhatsApp, Engine & Growth**: `POST /tenant/whatsapp/embedded-signup` · `GET /tenant/whatsapp/status` · `POST /tenant/templates/sync` · `POST /tenant/templates` · `CRUD /tenant/automations` + `POST /:id/test` · `CRUD /tenant/campaigns` + `POST /:id/send` · `GET /tenant/message-logs` · `POST /tenant/coupons/redeem` · `GET /tenant/analytics/overview` · `GET /tenant/analytics/campaigns/:id` · `GET /tenant/analytics/qr-performance`
- **Billing, Invoices & Managed Services (Tenant View)**: `GET /tenant/contract` (read-only view of negotiated deal & live entitlements/usage) · `GET /tenant/invoices` · `GET /tenant/invoices/:id/pdf` · `POST /tenant/invoices/:id/pay-link` (Razorpay checkout) · `CRUD /tenant/service-requests`
- **Webhooks (`timingSafeEqual` HMAC on raw body)**: `GET/POST /webhooks/whatsapp` (statuses, `quality_update`, `STOP`, `wa.me` Mode B joins) · `POST /webhooks/razorpay` (payment capture updates `payments` + `invoices.status`)
- **Super Admin / Ops (Custom Pricing Control Room)**: `GET /admin/overview` (MRR from active contracts, collected vs. overdue invoices, Meta margin) · `GET/PATCH /admin/businesses/:id` · `PUT /admin/businesses/:id/contract` (set custom setup fee, monthly fee, discount, cycle, WhatsApp pass-through) · `PUT /admin/businesses/:id/entitlements` (override limits/flags per deal) · `POST /admin/businesses/:id/invoices` (create custom invoice with line items & generate PDF / Razorpay link) · `POST /admin/invoices/:id/payments` (record manual UPI/NEFT UTR payment) · `GET/PATCH /admin/service-requests` · `GET /admin/queues/health` · `POST /admin/queues/retry/:jobId` · `POST /admin/impersonate/:businessId` (15-min audited)

---

## 6. Direct Meta Cloud API Hardening Matrix

| Meta Code / Event | Handling Rule |
| --- | --- |
| `429`, `130429`, `5xx` | Exponential backoff retry (max 5 attempts) |
| `131056` (pair rate limit) | Delay job 10 minutes (max 2 retries) |
| `131049` (ecosystem engagement cap) | **Do NOT retry** — log `skipped_meta_cap`, protect quality rating |
| `131047` (24h window closed) | Require approved `template` (never free-form text) |
| `131026` (undeliverable / not on WA) | Mark `failed`, increment failure counter, suppress after threshold |
| `190` (expired/revoked token) | Pause tenant `bulk` queue, set `status = restricted`, alert owner + ops |
| `quality_update`: `YELLOW` / `RED` | `YELLOW`: throttle bulk 50% + alert. `RED`: **auto-pause all `bulk` promos immediately** |
| Inbound `STOP`/`UNSUBSCRIBE`/`OPTOUT` | Append `consents` withdrawal, flip `opted_out_all = true`, cancel pending jobs, reply confirm inside 24h window |

- **Additional Safeguards**: Resolve `business_id` strictly from `metadata.phone_number_id` (never global phone lookup); business-local quiet hours (`10:00–20:30`); 4-day global promo cooldown; Feb 29→Feb 28 non-leap birthday mapping; 90-day unengaged sunsetting.

---

## 7. Phased Development Roadmap (12 Weeks)

| Phase | Weeks | Deliverables | Exit Criteria |
| --- | --- | --- | --- |
| **Phase 1: Supabase Core & Dual QR Slice** | 1–2 | `pnpm` monorepo (`@qrpulse/*`), Supabase SQL migrations + RLS + Storage buckets, Supabase Auth + `business_memberships` + Cashier PIN, `business_entitlements`, industry presets, Onboarding Checklist, Dynamic QR (**Mode A + B**), **2-step progressive QR form**, `consents` append-only trigger, CRM | Scan → Step 1 (<15s) → Step 2 DOB saved with immutable consent proof; RLS cross-tenant tests green |
| **Phase 2: WhatsApp Providers & Webhooks** | 3–4 | `MockWhatsAppProvider` + `MetaCloudProvider`, key-versioned AES-256-GCM token vault, `timingSafeEqual` webhooks, `wa.me` Mode B handler, error matrix, `STOP` opt-out, inline BullMQ `transactional` Welcome queue | Welcome fires on Mock/Sandbox; `wa.me` triggers ₹0 24h reply; `STOP` opts out instantly |
| **Phase 3: Automation Engine & Campaigns** | 5–6 | `bulk` queue + scheduler tick, Birthday (`-7d`, `0d`, `+3d`, Feb 29), Weekly cron, Launch campaigns, quiet hours, 4-day cooldown, idempotency keys, owner test-send, queue health monitor | Zero duplicate sends under restart; quiet hours & cooldown pass tests |
| **Phase 4: Attribution & Retention Loops** | 7–8 | Atomic SQL **Cashier Redeem**, `visits` log, **Verified Campaign Revenue**, Anniversary & Inactive (30/45d) + 90-day sunsetting, neutral **Google Review link**, **Monday 10 AM Owner WhatsApp Digest**, `"Powered by QrPulse"` PLG footer, DPDP export/forget | Concurrent redeem race test passes; ROI dashboard & digest verified |
| **Phase 5: Negotiated Billing & Super Admin** | 9–10 | `business_contracts` + `business_entitlements` admin builder, custom `invoices` + line items + PDF export, `payments` (Razorpay links/orders **+** manual UPI/NEFT UTR), `service_requests` ops queue, Embedded Signup, `YELLOW`/`RED` auto-pause, audited impersonation | Create custom ₹7k+₹5k deal → invoice PDF → record UPI/Razorpay payment → entitlements unlock |
| **Phase 6: Pilot & Go-To-Market** | 11–12 | Vertical landing pages (no fixed pricing — Demo/Quote + ROI calculator), Sentry + logs, load test (10k fan-out), legal/DPDP review, Meta Tech Provider verification, **5–10 paying founding clients** | Active clients running QR stands, Monday digests flowing, first case studies published |

*Post-Phase 5 Extension (Deferred)*: Full agency/reseller white-label dashboards, custom domains, loyalty points, referral rewards, POS webhooks.

---

## 8. Negotiation-Based Pricing & Sales Playbook (Internal Guidelines Only)

> [!TIP]
> **Never publish these ranges as fixed pricing tiers on the website.** Use them as internal quoting anchors during discovery calls and walk-in demos.

| Client Segment | Indicative Setup Fee | Indicative Monthly Retainer | Typical Scope |
| --- | --- | --- | --- |
| **Small Business** *(solo café / salon)* | ₹5,000–₹7,000 | ₹2,500–₹3,500/mo | 1 branch, QR setup + print pack, automated welcome/birthday, 2 campaigns/mo |
| **Target Anchor — Established Restaurant / Café** | **₹7,000** *(₹7k–₹10k)* | **₹5,000/mo** | Full QR stands, Meta WABA setup, all automations, 4 managed campaigns/mo, Monday ROI digest |
| **Premium / Multi-Branch** | ₹10,000–₹20,000 | ₹7,000–₹12,000/mo | Multiple branches, custom creatives, weekly reporting, priority WhatsApp support |

- **Billing Flexibility**: Offer monthly, quarterly (e.g., 5–10% discount), or annual prepay; add separate line items for extra branches, printed acrylic stands, extra campaigns, and **Meta WhatsApp message pass-through + GST**.
- **Walk-In Sales Flow**:
  1. Target high-footfall cafés/restaurants/salons (≥50 walk-ins/day, ₹250+ avg bill, business docs ready).
  2. Show a live **QrPulse** demo QR on your phone (mock or sandbox WABA) — owner scans and sees the offer in 5 seconds.
  3. Quote custom scope based on branch count, expected footfall, and managed campaign load → record in `business_contracts` → send branded invoice (Razorpay link or UPI/NEFT) → run Onboarding Checklist → place QR stands → train cashier in 30 seconds → deliver Monday ROI digest every week.
- **North-Star Metrics**: Time-to-first-50-opt-ins (≤7 days), QR scan→opt-in (≥40%), Opt-out (<1.5%/campaign), Day-90 client retention (≥85%), Verified Campaign Revenue per client, Gross margin after Meta fees + ops hours.

---

## 9. Verification Plan

### Automated Tests (Vitest + Supertest + Local PostgreSQL/Supabase Test Schema)
- **Unit tests** (`pnpm test`): E.164/`wa_id` normalization, key-versioned AES-256-GCM keyring, Feb 29→28 mapping, quiet-hour deferral, 4-day cooldown, idempotency key builder, Meta error classifier (`131049` = non-retry), invoice/tax/discount paise calculator.
- **Database & RLS tests**:
  - Cross-tenant isolation: Business A user token blocked by **both** API guard **and** PostgreSQL RLS on every tenant table.
  - Append-only `consents`: verify `UPDATE`/`DELETE` raises trigger exception.
  - Partial unique indexes: verify multiple `NULL` `wamid` and `phone_number_id` rows succeed.
  - **Atomic coupon race**: 5 concurrent `POST /tenant/coupons/redeem` calls → **1** returns `200`, **4** return `409`.
- **Webhook & Queue tests**: Invalid HMAC rejected (`401`); duplicate `wamid` idempotent; `STOP` withdraws consent & cancels pending jobs; `quality_update: RED` pauses `bulk` queue; running birthday/weekly planners twice enqueues exactly once; inline worker graceful shutdown drains active jobs.
- **Typecheck & Build**: `pnpm typecheck && pnpm build`.

### Manual Verification
1. Start local Redis (`docker compose up -d`) + apply `supabase/migrations/*.sql` + `pnpm dev` (`RUN_WORKER_INLINE=true`, `MockWhatsAppProvider`).
2. Create a business via onboarding → confirm RLS membership, industry preset, disabled starter automations, and Onboarding Checklist created.
3. In Super Admin, create a custom contract (**₹7,000 setup + ₹5,000/mo**), generate a line-item invoice PDF, record a test UPI UTR payment, and verify custom `business_entitlements` apply.
4. Scan **Mode A QR** on mobile viewport → Step 1 completes <15s (unchecked consent) → Step 2 DOB saved → welcome appears in `message_logs`.
5. Simulate **Mode B `wa.me` webhook** → confirm `phone_verified = true` and ₹0 24h-window reply logged.
6. Simulate `STOP` webhook → confirm customer flips to `unsubscribed` and campaign skips them.
7. Log into **Cashier PIN Mode** → redeem coupon with ₹450 bill → confirm **Verified Campaign Revenue** (+₹450) updates & neutral Google Review link shows.
8. Trigger Monday Owner Digest job → confirm weekly summary payload reflects exact DB metrics.
