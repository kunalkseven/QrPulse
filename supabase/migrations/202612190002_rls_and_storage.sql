-- =============================================================================
-- QrPulse — Tenant-Aware Row Level Security (RLS) & Storage Buckets
-- =============================================================================

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.is_platform_admin = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_business_member(
  target_business_id uuid,
  allowed_roles text[] DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.is_platform_admin()
  OR EXISTS (
    SELECT 1 FROM public.business_memberships m
    WHERE m.business_id = target_business_id
      AND m.user_id = auth.uid()
      AND m.status = 'active'
      AND (allowed_roles IS NULL OR m.role = ANY(allowed_roles))
  );
$$;

-- Enable RLS across all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_line_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demo_leads ENABLE ROW LEVEL SECURITY;

-- Profiles (prevent self-escalation of is_platform_admin / platform_role)
CREATE POLICY profiles_self_read ON public.profiles
  FOR SELECT TO authenticated USING (id = (select auth.uid()) OR public.is_platform_admin());
CREATE POLICY profiles_self_update ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (select auth.uid()))
  WITH CHECK (
    id = (select auth.uid())
    AND is_platform_admin = (SELECT p.is_platform_admin FROM public.profiles p WHERE p.id = (select auth.uid()))
    AND platform_role IS NOT DISTINCT FROM (SELECT p.platform_role FROM public.profiles p WHERE p.id = (select auth.uid()))
  );

-- Businesses & Branches
CREATE POLICY businesses_member_select ON public.businesses
  FOR SELECT USING (public.is_business_member(id));
CREATE POLICY businesses_owner_update ON public.businesses
  FOR UPDATE USING (public.is_business_member(id, ARRAY['owner', 'manager']))
  WITH CHECK (public.is_business_member(id, ARRAY['owner', 'manager']));

CREATE POLICY branches_member_select ON public.branches
  FOR SELECT USING (public.is_business_member(business_id));
CREATE POLICY branches_owner_manage ON public.branches
  FOR ALL USING (public.is_business_member(business_id, ARRAY['owner', 'manager']))
  WITH CHECK (public.is_business_member(business_id, ARRAY['owner', 'manager']));

-- Memberships
CREATE POLICY memberships_member_select ON public.business_memberships
  FOR SELECT USING (user_id = auth.uid() OR public.is_business_member(business_id, ARRAY['owner', 'manager']));
CREATE POLICY memberships_owner_manage ON public.business_memberships
  FOR ALL USING (public.is_business_member(business_id, ARRAY['owner']))
  WITH CHECK (public.is_business_member(business_id, ARRAY['owner']));

-- QR, Customers, Tags & Consents
CREATE POLICY qr_member_select ON public.qr_codes
  FOR SELECT USING (public.is_business_member(business_id));
CREATE POLICY qr_staff_manage ON public.qr_codes
  FOR ALL USING (public.is_business_member(business_id, ARRAY['owner', 'manager', 'staff']))
  WITH CHECK (public.is_business_member(business_id, ARRAY['owner', 'manager', 'staff']));

CREATE POLICY customers_member_select ON public.customers
  FOR SELECT USING (public.is_business_member(business_id));
CREATE POLICY customers_staff_manage ON public.customers
  FOR ALL USING (public.is_business_member(business_id, ARRAY['owner', 'manager', 'staff']))
  WITH CHECK (public.is_business_member(business_id, ARRAY['owner', 'manager', 'staff']));

CREATE POLICY customer_tags_member_select ON public.customer_tags
  FOR SELECT USING (public.is_business_member(business_id));
CREATE POLICY customer_tags_staff_manage ON public.customer_tags
  FOR ALL USING (public.is_business_member(business_id, ARRAY['owner', 'manager', 'staff']))
  WITH CHECK (public.is_business_member(business_id, ARRAY['owner', 'manager', 'staff']));

CREATE POLICY consents_member_select ON public.consents
  FOR SELECT USING (public.is_business_member(business_id, ARRAY['owner', 'manager']));

-- WhatsApp Accounts (never expose encrypted tokens via anon/auth client select; API handles safely)
CREATE POLICY wa_admin_only ON public.whatsapp_accounts
  FOR ALL USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- Templates, Automations, Campaigns, Message Logs
CREATE POLICY templates_member_select ON public.message_templates
  FOR SELECT USING (public.is_business_member(business_id));
CREATE POLICY templates_owner_manage ON public.message_templates
  FOR ALL USING (public.is_business_member(business_id, ARRAY['owner', 'manager']))
  WITH CHECK (public.is_business_member(business_id, ARRAY['owner', 'manager']));

CREATE POLICY automations_member_select ON public.automations
  FOR SELECT USING (public.is_business_member(business_id));
CREATE POLICY automations_owner_manage ON public.automations
  FOR ALL USING (public.is_business_member(business_id, ARRAY['owner', 'manager']))
  WITH CHECK (public.is_business_member(business_id, ARRAY['owner', 'manager']));

CREATE POLICY campaigns_member_select ON public.campaigns
  FOR SELECT USING (public.is_business_member(business_id));
CREATE POLICY campaigns_owner_manage ON public.campaigns
  FOR ALL USING (public.is_business_member(business_id, ARRAY['owner', 'manager']))
  WITH CHECK (public.is_business_member(business_id, ARRAY['owner', 'manager']));

CREATE POLICY message_logs_member_select ON public.message_logs
  FOR SELECT USING (public.is_business_member(business_id, ARRAY['owner', 'manager', 'staff']));

-- Coupons & Visits
CREATE POLICY coupons_member_select ON public.coupons
  FOR SELECT USING (public.is_business_member(business_id));
CREATE POLICY visits_member_select ON public.visits
  FOR SELECT USING (public.is_business_member(business_id));

-- Contracts, Entitlements, Invoices & Payments (read-only for owner; write strictly platform admin/backend)
CREATE POLICY contracts_owner_select ON public.business_contracts
  FOR SELECT USING (public.is_business_member(business_id, ARRAY['owner']));
CREATE POLICY contracts_admin_all ON public.business_contracts
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

CREATE POLICY entitlements_member_select ON public.business_entitlements
  FOR SELECT USING (public.is_business_member(business_id));
CREATE POLICY entitlements_admin_all ON public.business_entitlements
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

CREATE POLICY invoices_owner_select ON public.invoices
  FOR SELECT USING (public.is_business_member(business_id, ARRAY['owner']));
CREATE POLICY invoices_admin_all ON public.invoices
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

CREATE POLICY invoice_items_owner_select ON public.invoice_line_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = invoice_id AND public.is_business_member(i.business_id, ARRAY['owner'])
    )
  );
CREATE POLICY invoice_items_admin_all ON public.invoice_line_items
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

CREATE POLICY payments_owner_select ON public.payments
  FOR SELECT USING (public.is_business_member(business_id, ARRAY['owner']));
CREATE POLICY payments_admin_all ON public.payments
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

-- Service Requests, Audit Logs & Demo Leads
CREATE POLICY services_member_select ON public.service_requests
  FOR SELECT USING (public.is_business_member(business_id));
CREATE POLICY services_owner_insert ON public.service_requests
  FOR INSERT WITH CHECK (public.is_business_member(business_id, ARRAY['owner', 'manager']));
CREATE POLICY services_admin_all ON public.service_requests
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

CREATE POLICY audit_logs_admin_select ON public.audit_logs
  FOR SELECT USING (public.is_platform_admin() OR public.is_business_member(business_id, ARRAY['owner']));

CREATE POLICY demo_leads_admin_all ON public.demo_leads
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

-- -----------------------------------------------------------------------------
-- Supabase Storage Buckets
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('business-assets', 'business-assets', true),
  ('qr-exports', 'qr-exports', false),
  ('invoice-pdfs', 'invoice-pdfs', false),
  ('service-attachments', 'service-attachments', false)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY storage_business_assets_public_read ON storage.objects
  FOR SELECT USING (bucket_id = 'business-assets');

CREATE POLICY storage_tenant_read ON storage.objects
  FOR SELECT USING (
    bucket_id IN ('qr-exports', 'invoice-pdfs', 'service-attachments')
    AND public.is_business_member((storage.foldername(name))[1]::uuid)
  );

CREATE POLICY storage_tenant_upload ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id IN ('business-assets', 'service-attachments')
    AND public.is_business_member((storage.foldername(name))[1]::uuid, ARRAY['owner', 'manager'])
  );

-- Storage upsert (file replacement) requires SELECT + UPDATE alongside INSERT
CREATE POLICY storage_tenant_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id IN ('business-assets', 'service-attachments')
    AND public.is_business_member((storage.foldername(name))[1]::uuid, ARRAY['owner', 'manager'])
  )
  WITH CHECK (
    bucket_id IN ('business-assets', 'service-attachments')
    AND public.is_business_member((storage.foldername(name))[1]::uuid, ARRAY['owner', 'manager'])
  );
