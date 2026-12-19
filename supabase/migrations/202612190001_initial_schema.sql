-- =============================================================================
-- QrPulse — Initial Supabase PostgreSQL Schema
-- Multi-tenant QR-first customer database, WhatsApp automation, DPDP consent
-- ledger, attribution, and negotiation-based custom contracts & invoicing.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- Utility Triggers
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. Identity & Tenancy
-- -----------------------------------------------------------------------------
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  phone_e164 text,
  is_platform_admin boolean NOT NULL DEFAULT false,
  platform_role text CHECK (platform_role IN ('super_admin', 'ops_manager')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id uuid, -- Nullable, reserved for post-Phase 5 white-label/agency layer
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  industry text NOT NULL DEFAULT 'restaurant_cafe'
    CHECK (industry IN ('restaurant_cafe', 'salon_spa', 'gym_fitness', 'bakery_sweetshop', 'retail_apparel', 'other')),
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  currency text NOT NULL DEFAULT 'INR',
  logo_storage_path text,
  primary_color text NOT NULL DEFAULT '#0F766E',
  welcome_headline text,
  privacy_policy_url text,
  onboarding_state jsonb NOT NULL DEFAULT '{
    "profileDone": true,
    "docsSubmitted": false,
    "cleanPhoneReady": false,
    "wabaConnected": false,
    "templatesApproved": false,
    "qrPrinted": false,
    "first50Customers": false
  }'::jsonb,
  messaging_policy jsonb NOT NULL DEFAULT '{
    "quietHoursStart": "20:30",
    "quietHoursEnd": "10:00",
    "promoCooldownDays": 4,
    "maxMonthlyPromosPerCustomer": 6,
    "sunsetAfterInactiveDays": 90,
    "autoPausedReason": null
  }'::jsonb,
  owner_digest jsonb NOT NULL DEFAULT '{
    "enabled": true,
    "whatsappPhoneE164": null,
    "dayOfWeek": 1,
    "timeLocal": "10:00"
  }'::jsonb,
  status text NOT NULL DEFAULT 'trial'
    CHECK (status IN ('trial', 'active', 'past_due', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL,
  address text,
  city text,
  google_review_url text,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, slug)
);

CREATE TABLE public.business_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'manager', 'staff', 'cashier')),
  branch_scope_ids uuid[], -- NULL = all branches
  pin_hash text,           -- Optional bcrypt/scrypt hash for 1-screen Cashier PIN Mode
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, user_id)
);

-- -----------------------------------------------------------------------------
-- 2. QR Acquisition, Customer CRM & Append-Only DPDP Consent Ledger
-- -----------------------------------------------------------------------------
CREATE TABLE public.qr_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  label text NOT NULL,
  code_slug text NOT NULL,
  placement text NOT NULL DEFAULT 'table'
    CHECK (placement IN ('table', 'counter', 'packaging', 'poster', 'bill')),
  mode text NOT NULL DEFAULT 'web_form'
    CHECK (mode IN ('web_form', 'whatsapp_first')),
  offer_headline text,
  scan_count integer NOT NULL DEFAULT 0,
  join_count integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, branch_id, code_slug)
);

CREATE TABLE public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  source_qr_id uuid REFERENCES public.qr_codes(id) ON DELETE SET NULL,
  name text NOT NULL,
  phone_e164 text NOT NULL,
  wa_id text NOT NULL,
  phone_verified boolean NOT NULL DEFAULT false,
  dob date,
  dob_month smallint CHECK (dob_month BETWEEN 1 AND 12),
  dob_day smallint CHECK (dob_day BETWEEN 1 AND 31),
  anniversary date,
  anniversary_month smallint CHECK (anniversary_month BETWEEN 1 AND 12),
  anniversary_day smallint CHECK (anniversary_day BETWEEN 1 AND 31),
  favorite_category text,
  pref_offers boolean NOT NULL DEFAULT false,
  pref_birthday boolean NOT NULL DEFAULT false,
  pref_anniversary boolean NOT NULL DEFAULT false,
  pref_new_launches boolean NOT NULL DEFAULT false,
  pref_weekly_updates boolean NOT NULL DEFAULT false,
  opted_out_all boolean NOT NULL DEFAULT false,
  preferences_token_hash text,
  welcome_coupon_issued_at timestamptz,
  last_promo_sent_at timestamptz,
  last_engaged_at timestamptz,
  last_visit_at timestamptz,
  total_visits integer NOT NULL DEFAULT 0,
  promos_sent_this_month integer NOT NULL DEFAULT 0,
  consecutive_failures integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'unsubscribed', 'anonymized')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, phone_e164)
);

CREATE INDEX idx_customers_biz_wa_id ON public.customers (business_id, wa_id);
CREATE INDEX idx_customers_biz_bday ON public.customers (business_id, dob_month, dob_day) WHERE status = 'active';
CREATE INDEX idx_customers_biz_anniv ON public.customers (business_id, anniversary_month, anniversary_day) WHERE status = 'active';
CREATE INDEX idx_customers_biz_last_visit ON public.customers (business_id, last_visit_at);
CREATE UNIQUE INDEX idx_customers_prefs_token ON public.customers (preferences_token_hash) WHERE preferences_token_hash IS NOT NULL;

CREATE TABLE public.customer_tags (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  tag text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, customer_id, tag)
);

CREATE TABLE public.consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  channel text NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp', 'sms', 'email')),
  purpose text NOT NULL CHECK (purpose IN ('offers', 'birthday', 'anniversary', 'new_launches', 'weekly_updates', 'all')),
  action text NOT NULL CHECK (action IN ('granted', 'withdrawn')),
  wording_version text NOT NULL,
  wording_snapshot text NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('qr_form', 'whatsapp_join', 'preferences_page', 'whatsapp_keyword', 'manual_attested', 'admin_erasure')),
  source_qr_id uuid REFERENCES public.qr_codes(id) ON DELETE SET NULL,
  ip_hash text,
  user_agent text,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_consents_lookup ON public.consents (business_id, customer_id, purpose, recorded_at DESC);

-- Enforce append-only DPDP consent ledger at the database level
CREATE OR REPLACE FUNCTION public.prevent_consent_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'consents table is append-only and cannot be modified or deleted';
END;
$$;

CREATE TRIGGER trg_consents_append_only
  BEFORE UPDATE OR DELETE ON public.consents
  FOR EACH ROW EXECUTE FUNCTION public.prevent_consent_mutation();

-- -----------------------------------------------------------------------------
-- 3. WhatsApp Accounts, Templates, Automations, Campaigns & Logs
-- -----------------------------------------------------------------------------
CREATE TABLE public.whatsapp_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL UNIQUE REFERENCES public.businesses(id) ON DELETE CASCADE,
  mode text NOT NULL DEFAULT 'mock' CHECK (mode IN ('mock', 'sandbox', 'embedded_signup')),
  waba_id text,
  phone_number_id text,
  display_phone_number text,
  access_token_enc text, -- Key-versioned AES-256-GCM (<keyId>:<iv>:<tag>:<ciphertext>)
  token_expires_at timestamptz,
  quality_rating text NOT NULL DEFAULT 'UNKNOWN' CHECK (quality_rating IN ('GREEN', 'YELLOW', 'RED', 'UNKNOWN')),
  messaging_tier text NOT NULL DEFAULT 'TIER_250',
  status text NOT NULL DEFAULT 'disconnected' CHECK (status IN ('disconnected', 'pending', 'connected', 'restricted')),
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Partial unique index: safely permits multiple NULL phone_number_id rows during setup
CREATE UNIQUE INDEX idx_wa_phone_number_id
  ON public.whatsapp_accounts (phone_number_id)
  WHERE phone_number_id IS NOT NULL;

CREATE TABLE public.message_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  meta_template_id text,
  meta_name text NOT NULL,
  display_name text NOT NULL,
  language text NOT NULL DEFAULT 'en',
  category text NOT NULL DEFAULT 'marketing' CHECK (category IN ('marketing', 'utility', 'authentication', 'service')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('draft', 'pending', 'approved', 'rejected', 'paused')),
  body_text text NOT NULL,
  components_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, meta_name, language)
);

CREATE TABLE public.automations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  name text NOT NULL,
  trigger_type text NOT NULL
    CHECK (trigger_type IN ('customer_registered', 'birthday', 'anniversary', 'weekly_cron', 'inactive_days', 'tag_added')),
  trigger_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  conditions jsonb NOT NULL DEFAULT '{}'::jsonb,
  template_id uuid REFERENCES public.message_templates(id) ON DELETE SET NULL,
  variable_bindings jsonb NOT NULL DEFAULT '{}'::jsonb,
  coupon_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  frequency_cap_hours integer NOT NULL DEFAULT 24,
  is_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_automations_active ON public.automations (business_id, trigger_type) WHERE is_enabled = true;

CREATE TABLE public.campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  name text NOT NULL,
  audience_filter jsonb NOT NULL DEFAULT '{}'::jsonb,
  template_id uuid REFERENCES public.message_templates(id) ON DELETE SET NULL,
  variable_values jsonb NOT NULL DEFAULT '{}'::jsonb,
  coupon_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  scheduled_at timestamptz,
  estimated_recipients integer NOT NULL DEFAULT 0,
  estimated_cost_paise bigint NOT NULL DEFAULT 0,
  actual_cost_paise bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'sending', 'paused', 'completed', 'cancelled')),
  pause_reason text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_campaigns_due ON public.campaigns (business_id, status, scheduled_at);

CREATE TABLE public.message_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  campaign_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL,
  automation_id uuid REFERENCES public.automations(id) ON DELETE SET NULL,
  template_id uuid REFERENCES public.message_templates(id) ON DELETE SET NULL,
  idempotency_key text NOT NULL UNIQUE,
  direction text NOT NULL DEFAULT 'outbound' CHECK (direction IN ('outbound', 'inbound')),
  category text NOT NULL DEFAULT 'marketing' CHECK (category IN ('marketing', 'utility', 'authentication', 'service')),
  is_free_service_window boolean NOT NULL DEFAULT false,
  wamid text,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sent', 'delivered', 'read', 'failed', 'skipped', 'skipped_meta_cap', 'skipped_cooldown', 'skipped_sunset')),
  meta_error_code text,
  meta_error_reason text,
  estimated_cost_paise bigint NOT NULL DEFAULT 0,
  queued_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Partial unique index: safely permits multiple NULL wamid rows for queued/skipped logs
CREATE UNIQUE INDEX idx_message_logs_wamid ON public.message_logs (wamid) WHERE wamid IS NOT NULL;
CREATE INDEX idx_message_logs_biz_created ON public.message_logs (business_id, created_at DESC);
CREATE INDEX idx_message_logs_biz_category ON public.message_logs (business_id, category, created_at DESC);

-- -----------------------------------------------------------------------------
-- 4. Coupons & Visits (Verified Campaign Revenue Attribution)
-- -----------------------------------------------------------------------------
CREATE TABLE public.coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  campaign_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL,
  automation_id uuid REFERENCES public.automations(id) ON DELETE SET NULL,
  code text NOT NULL,
  offer_summary text NOT NULL,
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'redeemed', 'expired', 'cancelled')),
  expires_at timestamptz NOT NULL,
  redeemed_at timestamptz,
  redeemed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  bill_amount_paise bigint CHECK (bill_amount_paise IS NULL OR bill_amount_paise >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, code)
);

CREATE INDEX idx_coupons_campaign_status ON public.coupons (business_id, campaign_id, status);

CREATE TABLE public.visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  qr_code_id uuid REFERENCES public.qr_codes(id) ON DELETE SET NULL,
  coupon_id uuid REFERENCES public.coupons(id) ON DELETE SET NULL,
  bill_amount_paise bigint CHECK (bill_amount_paise IS NULL OR bill_amount_paise >= 0),
  visited_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_visits_biz_customer ON public.visits (business_id, customer_id, visited_at DESC);

-- -----------------------------------------------------------------------------
-- 5. Negotiation-Based Custom Contracts, Entitlements, Invoices & Payments
-- -----------------------------------------------------------------------------
CREATE TABLE public.business_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  setup_fee_paise bigint NOT NULL DEFAULT 0 CHECK (setup_fee_paise >= 0),
  recurring_fee_paise bigint NOT NULL DEFAULT 0 CHECK (recurring_fee_paise >= 0),
  billing_cycle text NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'quarterly', 'annual')),
  discount_paise bigint NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  whatsapp_pass_through boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'ended')),
  starts_at timestamptz NOT NULL DEFAULT now(),
  renews_at timestamptz,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_one_active_contract_per_business
  ON public.business_contracts (business_id)
  WHERE status = 'active';

CREATE TABLE public.business_entitlements (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  max_customers integer NOT NULL DEFAULT 500 CHECK (max_customers > 0),
  max_qr_codes integer NOT NULL DEFAULT 5 CHECK (max_qr_codes > 0),
  max_branches integer NOT NULL DEFAULT 1 CHECK (max_branches > 0),
  max_staff integer NOT NULL DEFAULT 3 CHECK (max_staff > 0),
  included_monthly_campaigns integer NOT NULL DEFAULT 2 CHECK (included_monthly_campaigns >= 0),
  features jsonb NOT NULL DEFAULT '{
    "whatsappAutomation": true,
    "managedCampaigns": false,
    "googleReviewPrompt": true,
    "ownerDigest": true,
    "csvExport": true
  }'::jsonb,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_no text NOT NULL UNIQUE,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  contract_id uuid REFERENCES public.business_contracts(id) ON DELETE SET NULL,
  subtotal_paise bigint NOT NULL CHECK (subtotal_paise >= 0),
  discount_paise bigint NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  tax_paise bigint NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  amount_paid_paise bigint NOT NULL DEFAULT 0 CHECK (amount_paid_paise >= 0),
  gst_rate_percent numeric(5,2) NOT NULL DEFAULT 0,
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'partially_paid', 'paid', 'overdue', 'void')),
  razorpay_payment_link_id text,
  razorpay_short_url text,
  pdf_storage_path text,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_invoices_biz_status ON public.invoices (business_id, status, due_date);
CREATE UNIQUE INDEX idx_invoices_rzp_link ON public.invoices (razorpay_payment_link_id) WHERE razorpay_payment_link_id IS NOT NULL;

CREATE TABLE public.invoice_line_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  description text NOT NULL,
  item_type text NOT NULL CHECK (item_type IN ('setup', 'retainer', 'addon', 'campaign', 'qr_print', 'whatsapp_usage', 'adjustment')),
  quantity numeric(10,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_amount_paise bigint NOT NULL CHECK (unit_amount_paise >= 0),
  line_total_paise bigint NOT NULL CHECK (line_total_paise >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  method text NOT NULL CHECK (method IN ('razorpay', 'upi', 'neft', 'cash', 'card')),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  provider_payment_id text,
  utr_reference text,
  status text NOT NULL DEFAULT 'captured' CHECK (status IN ('pending', 'captured', 'failed', 'refunded')),
  notes text,
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  paid_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_payments_provider_id ON public.payments (provider_payment_id) WHERE provider_payment_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 6. Managed Service Requests, Audit Logs & Public Demo Leads
-- -----------------------------------------------------------------------------
CREATE TABLE public.service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  type text NOT NULL CHECK (type IN ('onboarding', 'qr_design', 'qr_print', 'campaign_dfy', 'support')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'awaiting_client', 'completed', 'cancelled')),
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  billable_paise bigint NOT NULL DEFAULT 0 CHECK (billable_paise >= 0),
  due_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_service_requests_status ON public.service_requests (status, created_at DESC);

CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid REFERENCES public.businesses(id) ON DELETE SET NULL,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_biz ON public.audit_logs (business_id, created_at DESC);

CREATE TABLE public.demo_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name text NOT NULL,
  contact_name text NOT NULL,
  phone_e164 text NOT NULL,
  industry text NOT NULL DEFAULT 'restaurant_cafe',
  city text,
  source text NOT NULL DEFAULT 'website',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'demo_booked', 'converted', 'lost')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Attach updated_at triggers
DO $$
DECLARE tbl text;
BEGIN
  FOR tbl IN SELECT unnest(ARRAY[
    'profiles','businesses','branches','business_memberships','qr_codes','customers',
    'whatsapp_accounts','message_templates','automations','campaigns','message_logs',
    'coupons','business_contracts','invoices','service_requests'
  ]) LOOP
    EXECUTE format('CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();', tbl, tbl);
  END LOOP;
END $$;
