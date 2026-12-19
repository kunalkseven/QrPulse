-- =============================================================================
-- QrPulse — Sample Local Development Seed (Optional)
-- Demonstrates negotiated custom pricing (₹7,000 setup + ₹5,000/mo managed)
-- =============================================================================

DO $$
DECLARE
  v_biz_id uuid := '11111111-1111-4111-8111-111111111111';
  v_branch_id uuid := '22222222-2222-4222-8222-222222222222';
  v_qr_table_id uuid := '33333333-3333-4333-8333-333333333333';
  v_qr_wa_id uuid := '44444444-4444-4444-8444-444444444444';
  v_contract_id uuid := '55555555-5555-4555-8555-555555555555';
  v_invoice_id uuid := '66666666-6666-4666-8666-666666666666';
  v_tpl_welcome uuid := '77777777-7777-4777-8777-777777777777';
BEGIN
  INSERT INTO public.businesses (id, name, slug, industry, primary_color, welcome_headline, status)
  VALUES (
    v_biz_id,
    'The Coffee Corner',
    'coffee-corner',
    'restaurant_cafe',
    '#6B4226',
    'Get 10% OFF your next visit!',
    'active'
  ) ON CONFLICT (slug) DO NOTHING;

  INSERT INTO public.branches (id, business_id, name, slug, city, google_review_url, is_primary)
  VALUES (
    v_branch_id,
    v_biz_id,
    'Indiranagar Flagship',
    'indiranagar',
    'Bengaluru',
    'https://g.page/r/example-review-link/review',
    true
  ) ON CONFLICT (business_id, slug) DO NOTHING;

  INSERT INTO public.qr_codes (id, business_id, branch_id, label, code_slug, placement, mode, offer_headline)
  VALUES
    (v_qr_table_id, v_biz_id, v_branch_id, 'Table 01 (Web Form)', 'table-01', 'table', 'web_form', 'Get 10% OFF your next visit'),
    (v_qr_wa_id, v_biz_id, v_branch_id, 'Counter (WhatsApp Join)', 'counter-wa', 'counter', 'whatsapp_first', 'Instant ₹50 OFF via WhatsApp')
  ON CONFLICT (business_id, branch_id, code_slug) DO NOTHING;

  INSERT INTO public.whatsapp_accounts (business_id, mode, display_phone_number, quality_rating, status)
  VALUES (v_biz_id, 'mock', '+919876543210', 'GREEN', 'connected')
  ON CONFLICT (business_id) DO NOTHING;

  INSERT INTO public.message_templates (id, business_id, meta_name, display_name, category, status, body_text)
  VALUES (
    v_tpl_welcome,
    v_biz_id,
    'welcome_reward_v1',
    'Welcome Reward',
    'marketing',
    'approved',
    'Hi {{1}}! Welcome to {{2}}. Here is your reward: {{3}}. Show code {{4}} at the counter to redeem. Reply STOP to opt out.'
  ) ON CONFLICT (business_id, meta_name, language) DO NOTHING;

  INSERT INTO public.business_contracts (
    id, business_id, setup_fee_paise, recurring_fee_paise, billing_cycle, whatsapp_pass_through, status, notes
  ) VALUES (
    v_contract_id, v_biz_id, 700000, 500000, 'monthly', true, 'active',
    'Target anchor deal: ₹7,000 setup + ₹5,000/mo managed retention'
  ) ON CONFLICT DO NOTHING;

  INSERT INTO public.business_entitlements (
    business_id, max_customers, max_qr_codes, max_branches, max_staff, included_monthly_campaigns, features
  ) VALUES (
    v_biz_id, 5000, 15, 2, 6, 4,
    '{"whatsappAutomation":true,"managedCampaigns":true,"googleReviewPrompt":true,"ownerDigest":true,"csvExport":true}'::jsonb
  ) ON CONFLICT (business_id) DO NOTHING;

  INSERT INTO public.invoices (
    id, invoice_no, business_id, contract_id, subtotal_paise, discount_paise, tax_paise, total_paise,
    amount_paid_paise, gst_rate_percent, due_date, status, notes
  ) VALUES (
    v_invoice_id, 'QRP-2026-0001', v_biz_id, v_contract_id, 1200000, 0, 216000, 1416000,
    0, 18.00, CURRENT_DATE + 7, 'sent', 'Setup + Month 1 Managed Services'
  ) ON CONFLICT (invoice_no) DO NOTHING;

  INSERT INTO public.invoice_line_items (invoice_id, description, item_type, quantity, unit_amount_paise, line_total_paise)
  VALUES
    (v_invoice_id, 'One-time Onboarding & QR Stand Setup', 'setup', 1, 700000, 700000),
    (v_invoice_id, 'Monthly Maintenance & Managed Campaigns', 'retainer', 1, 500000, 500000);
END $$;
