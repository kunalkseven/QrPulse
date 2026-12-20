"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Circle,
  Copy,
  Download,
  FileText,
  Gift,
  LogOut,
  Megaphone,
  MessageSquare,
  Printer,
  QrCode,
  RefreshCw,
  Send,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, Input, Label } from "@/components/ui/controls";
import { apiFetch, fetchAuthenticatedBlobUrl, openAuthenticatedPdf } from "@/lib/api";
import { formatInrPaise, getSupabaseAccessToken, getSupabaseBrowserClient } from "@/lib/supabase";

interface BusinessData {
  id: string;
  name: string;
  slug: string;
  onboarding_state: Record<string, boolean>;
}

interface AnalyticsOverview {
  total_customers: number;
  new_this_month: number;
  birthdays_this_month: number;
  couponsRedeemed: number;
  verifiedRevenuePaise: number;
  totalMessages: number;
  freeWindowMessages: number;
  estimatedMetaCostPaise: number;
}

interface ContractResponse {
  contract: {
    setup_fee_paise: string | number;
    recurring_fee_paise: string | number;
    billing_cycle: string;
    whatsapp_pass_through: boolean;
  } | null;
  entitlements: {
    max_customers: number;
    max_qr_codes: number;
    included_monthly_campaigns: number;
  } | null;
}

interface InvoiceRow {
  id: string;
  invoice_no: string;
  total_paise: string | number;
  amount_paid_paise: string | number;
  status: string;
  due_date: string;
  razorpay_short_url?: string | null;
}

interface ServiceRequestRow {
  id: string;
  title: string;
  type: string;
  status: string;
}

interface QrCodeItem {
  id: string;
  label: string;
  code_slug: string;
  placement: string;
  mode: string;
  offer_headline: string | null;
  scan_count: number;
  join_count: number;
  webUrl: string;
  whatsappUrl: string | null;
}

interface AutomationRow {
  id: string;
  name: string;
  trigger_type: string;
  is_enabled: boolean;
  template_name?: string | null;
}

interface CampaignRow {
  id: string;
  name: string;
  status: string;
  estimated_recipients: number;
  estimated_cost_paise: string | number;
}

const ONBOARDING_META: Array<{ key: string; label: string }> = [
  { key: "profileDone", label: "Business profile & logo" },
  { key: "docsSubmitted", label: "GST / Udyam docs submitted" },
  { key: "cleanPhoneReady", label: "Clean WhatsApp API phone ready" },
  { key: "wabaConnected", label: "Meta WABA connected (or Mock demo)" },
  { key: "templatesApproved", label: "Starter templates approved" },
  { key: "qrPrinted", label: "Table QR stands printed & placed" },
];

const PREVIEW_BUSINESS: BusinessData = {
  id: "preview",
  name: "The Coffee Corner",
  slug: "coffee-corner",
  onboarding_state: {
    profileDone: true,
    docsSubmitted: true,
    cleanPhoneReady: true,
    wabaConnected: true,
    templatesApproved: false,
    qrPrinted: false,
  },
};

const PREVIEW_ANALYTICS: AnalyticsOverview = {
  total_customers: 1248,
  new_this_month: 142,
  birthdays_this_month: 38,
  couponsRedeemed: 84,
  verifiedRevenuePaise: 4_260_000,
  totalMessages: 940,
  freeWindowMessages: 312,
  estimatedMetaCostPaise: 54_008,
};

const PREVIEW_AUTOMATIONS: AutomationRow[] = [
  { id: "a1", name: "Welcome Reward", trigger_type: "customer_registered", is_enabled: true },
  { id: "a2", name: "Birthday Treat (-7d / 0d / +3d)", trigger_type: "birthday", is_enabled: true },
  { id: "a3", name: "Friday Weekend Special", trigger_type: "weekly_cron", is_enabled: false },
  { id: "a4", name: "30-Day Comeback Offer", trigger_type: "inactive_days", is_enabled: false },
];

const PREVIEW_INVOICES: InvoiceRow[] = [
  {
    id: "inv-preview",
    invoice_no: "QRP-2026-0001",
    total_paise: 1_416_000,
    amount_paid_paise: 0,
    status: "sent",
    due_date: "2026-12-31",
  },
];

export default function DashboardPage() {
  const [liveMode, setLiveMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [business, setBusiness] = useState<BusinessData>(PREVIEW_BUSINESS);
  const [analytics, setAnalytics] = useState<AnalyticsOverview>(PREVIEW_ANALYTICS);
  const [contract, setContract] = useState<ContractResponse>({
    contract: {
      setup_fee_paise: 700_000,
      recurring_fee_paise: 500_000,
      billing_cycle: "monthly",
      whatsapp_pass_through: true,
    },
    entitlements: {
      max_customers: 5000,
      max_qr_codes: 15,
      included_monthly_campaigns: 4,
    },
  });
  const [invoices, setInvoices] = useState<InvoiceRow[]>(PREVIEW_INVOICES);
  const [automations, setAutomations] = useState<AutomationRow[]>(PREVIEW_AUTOMATIONS);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [qrCount, setQrCount] = useState<number>(6);
  const [counterQr, setCounterQr] = useState<QrCodeItem | null>(null);
  const [counterQrSvgUrl, setCounterQrSvgUrl] = useState<string | null>(null);
  const [waQuality, setWaQuality] = useState<string>("GREEN");
  const [waStatus, setWaStatus] = useState<{
    status?: string;
    display_phone_number?: string | null;
    waba_id?: string | null;
    phone_number_id?: string | null;
  }>({ status: "connected", display_phone_number: "+919876543210" });
  const [waPhone, setWaPhone] = useState("");
  const [waWabaId, setWaWabaId] = useState("");
  const [waPhoneId, setWaPhoneId] = useState("");
  const [waToken, setWaToken] = useState("");
  const [campaignName, setCampaignName] = useState("");
  const [campaignOffer, setCampaignOffer] = useState("");
  const [digestPreview, setDigestPreview] = useState<string | null>(null);
  const [tickets, setTickets] = useState<ServiceRequestRow[]>([]);
  const [ticketTitle, setTicketTitle] = useState("");
  const [ticketType, setTicketType] = useState<"qr_print" | "qr_design" | "campaign_dfy" | "support">("qr_print");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) {
        setLiveMode(false);
        setLoading(false);
        return;
      }
      const [biz, ov, ct, invs, autos, camps, qrs, wa, sr] = await Promise.all([
        apiFetch<BusinessData | null>("/tenant/business", { accessToken: token }),
        apiFetch<AnalyticsOverview>("/tenant/analytics/overview", { accessToken: token }),
        apiFetch<ContractResponse>("/tenant/contract", { accessToken: token }).catch(() => ({
          contract: null,
          entitlements: null,
        })),
        apiFetch<InvoiceRow[]>("/tenant/invoices", { accessToken: token }).catch(() => []),
        apiFetch<AutomationRow[]>("/tenant/automations", { accessToken: token }).catch(() => []),
        apiFetch<CampaignRow[]>("/tenant/campaigns", { accessToken: token }).catch(() => []),
        apiFetch<QrCodeItem[]>("/tenant/qr-codes", { accessToken: token }).catch(() => []),
        apiFetch<{
          quality_rating?: string;
          status?: string;
          display_phone_number?: string | null;
          waba_id?: string | null;
          phone_number_id?: string | null;
        }>("/tenant/whatsapp/status", { accessToken: token }).catch(() => ({
          quality_rating: "UNKNOWN",
          status: "disconnected",
        })),
        apiFetch<ServiceRequestRow[]>("/tenant/service-requests", { accessToken: token }).catch(() => []),
      ]);
      if (biz) {
        setBusiness(biz);
        setAnalytics(ov);
        setContract(ct);
        setInvoices(invs);
        setAutomations(autos);
        setCampaigns(camps);
        setQrCount(qrs.length);
        const primaryQr = qrs.find((q) => q.placement === "counter") ?? qrs[0] ?? null;
        setCounterQr(primaryQr);
        if (primaryQr) {
          fetchAuthenticatedBlobUrl(`/tenant/qr-codes/${primaryQr.id}/download?format=svg`)
            .then((url) => setCounterQrSvgUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return url; }))
            .catch(() => setCounterQrSvgUrl(null));
        }
        setWaQuality(wa.quality_rating ?? "UNKNOWN");
        setWaStatus(wa);
        setTickets(sr);
        setLiveMode(true);
        setNotice(null);
      }
    } catch (err) {
      setLiveMode(false);
      setNotice(err instanceof Error ? `Preview mode (${err.message})` : "Preview mode active");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function toggleOnboarding(key: string, current: boolean) {
    if (!liveMode) {
      setBusiness((prev) => ({
        ...prev,
        onboarding_state: { ...prev.onboarding_state, [key]: !current },
      }));
      return;
    }
    try {
      const updated = await apiFetch<{ onboarding_state: Record<string, boolean> }>("/tenant/onboarding", {
        method: "PATCH",
        body: JSON.stringify({ [key]: !current }),
      });
      setBusiness((prev) => ({ ...prev, onboarding_state: updated.onboarding_state }));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not update checklist");
    }
  }

  async function toggleAutomation(auto: AutomationRow) {
    if (!liveMode) {
      setAutomations((prev) => prev.map((a) => (a.id === auto.id ? { ...a, is_enabled: !a.is_enabled } : a)));
      return;
    }
    try {
      const updated = await apiFetch<AutomationRow>(`/tenant/automations/${auto.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isEnabled: !auto.is_enabled }),
      });
      setAutomations((prev) => prev.map((a) => (a.id === auto.id ? { ...a, ...updated } : a)));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not toggle automation");
    }
  }

  async function handleCreateCampaign(e: FormEvent) {
    e.preventDefault();
    if (!campaignName.trim()) return;
    if (!liveMode) {
      setNotice("Sign in with Supabase Auth to create & launch live BullMQ campaigns.");
      return;
    }
    try {
      const created = await apiFetch<CampaignRow>("/tenant/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name: campaignName.trim(),
          audienceFilter: { consentPurpose: "offers" },
          couponConfig: campaignOffer.trim() ? { offerSummary: campaignOffer.trim(), validDays: 7 } : { validDays: 7 },
        }),
      });
      setCampaigns((prev) => [created, ...prev]);
      setCampaignName("");
      setCampaignOffer("");
      setNotice(`Campaign "${created.name}" created as draft.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Campaign creation failed");
    }
  }

  async function handleLaunchCampaign(id: string) {
    try {
      await apiFetch(`/tenant/campaigns/${id}/send`, { method: "POST" });
      setCampaigns((prev) => prev.map((c) => (c.id === id ? { ...c, status: "sending" } : c)));
      setNotice("Campaign queued for BullMQ fan-out.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to launch campaign");
    }
  }

  async function handleDigestPreview() {
    if (!liveMode) {
      setDigestPreview(
        `Preview Digest: +${analytics.new_this_month} new opted-in customers · ${analytics.couponsRedeemed} redeemed · ${formatInrPaise(analytics.verifiedRevenuePaise)} verified sales.`
      );
      return;
    }
    try {
      const res = await apiFetch<{
        preview: {
          weekKey: string;
          newCustomers: number;
          couponsRedeemed: number;
          verifiedRevenuePaise: number;
          estimatedMetaCostPaise: number;
        } | null;
      }>("/tenant/digest/trigger", { method: "POST", body: JSON.stringify({ send: false }) });
      if (res.preview) {
        setDigestPreview(
          `Monday Digest (${res.preview.weekKey}): +${res.preview.newCustomers} new · ${res.preview.couponsRedeemed} redeemed · ${formatInrPaise(res.preview.verifiedRevenuePaise)} sales · ${formatInrPaise(res.preview.estimatedMetaCostPaise)} est. Meta spend.`
        );
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Digest preview failed");
    }
  }

  async function handleSignOut() {
    const supabase = getSupabaseBrowserClient();
    if (supabase) await supabase.auth.signOut();
    setLiveMode(false);
    setBusiness(PREVIEW_BUSINESS);
    setAnalytics(PREVIEW_ANALYTICS);
  }

  async function handleConnectWhatsApp(e: FormEvent) {
    e.preventDefault();
    if (!liveMode) {
      setNotice("Sign in with Supabase Auth to connect your WhatsApp Business number.");
      return;
    }
    try {
      const res = await apiFetch<{ displayPhoneNumber: string; mode: string }>("/tenant/whatsapp/connect", {
        method: "POST",
        body: JSON.stringify({
          displayPhoneNumber: waPhone.trim(),
          wabaId: waWabaId.trim(),
          phoneNumberId: waPhoneId.trim(),
          accessToken: waToken.trim(),
        }),
      });
      setWaStatus({
        status: "connected",
        display_phone_number: res.displayPhoneNumber,
        waba_id: waWabaId.trim(),
        phone_number_id: waPhoneId.trim(),
      });
      setWaToken("");
      setNotice(`Connected WhatsApp Business number ${res.displayPhoneNumber} (${res.mode} mode).`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to connect WhatsApp number");
    }
  }

  async function handleSyncTemplates() {
    if (!liveMode) {
      setNotice("Sign in with Supabase Auth to sync WhatsApp templates.");
      return;
    }
    try {
      const res = await apiFetch<{ synced: number; mode: string }>("/tenant/templates/sync", { method: "POST" });
      setNotice(`Synced ${res.synced} template(s) via ${res.mode} provider.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Template sync failed");
    }
  }

  async function handlePayInvoice(inv: InvoiceRow) {
    try {
      const link = await apiFetch<{ shortUrl: string; mode: string }>(`/tenant/invoices/${inv.id}/pay-link`, {
        method: "POST",
      });
      setInvoices((prev) => prev.map((row) => (row.id === inv.id ? { ...row, razorpay_short_url: link.shortUrl } : row)));
      window.open(link.shortUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not open payment link");
    }
  }

  async function handleSubmitTicket(e: FormEvent) {
    e.preventDefault();
    if (!ticketTitle.trim()) return;
    if (!liveMode) {
      setNotice("Sign in with Supabase Auth to submit a managed service request.");
      return;
    }
    try {
      const created = await apiFetch<ServiceRequestRow>("/tenant/service-requests", {
        method: "POST",
        body: JSON.stringify({ title: ticketTitle.trim(), type: ticketType }),
      });
      setTickets((prev) => [created, ...prev]);
      setTicketTitle("");
      setNotice("Service request submitted to QrPulse ops team.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not submit service request");
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-3">
            <Link href="/"><BrandLogo size="sm" /></Link>
            <Badge variant="outline">{business.name}</Badge>
            <Badge variant={liveMode ? "success" : "warning"}>{liveMode ? "Live" : "Preview"}</Badge>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={loadData} disabled={loading} className="gap-1.5">
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
            <Link href={`/join/${business.slug}/table-01`}>
              <Button variant="outline" size="sm" className="gap-1.5"><QrCode className="h-3.5 w-3.5" /> Test QR</Button>
            </Link>
            <Link href="/redeem">
              <Button size="sm">Cashier Mode</Button>
            </Link>
            {liveMode ? (
              <Button variant="outline" size="sm" onClick={handleSignOut}><LogOut className="h-3.5 w-3.5" /></Button>
            ) : (
              <Link href="/login"><Button variant="outline" size="sm">Sign In</Button></Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Owner Retention Overview</h1>
          <p className="text-sm text-muted-foreground">
            {liveMode
              ? "Connected to /api/v1/tenant/* with Supabase Auth JWT and RLS isolation."
              : "Showing preview data. Sign in via /login once Supabase & API are running for live tenant data."}
          </p>
        </div>

        {notice && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
            {notice}
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Users, label: "Opted-In Customers", value: analytics.total_customers.toLocaleString("en-IN"), sub: `+${analytics.new_this_month} this month` },
            { icon: Gift, label: "Birthdays This Month", value: String(analytics.birthdays_this_month), sub: "Auto-scheduled (-7d / 0d / +3d)" },
            { icon: QrCode, label: "Coupons Redeemed", value: String(analytics.couponsRedeemed), sub: "Atomic single-use verified" },
            { icon: Wallet, label: "Verified Campaign Sales", value: formatInrPaise(analytics.verifiedRevenuePaise), sub: "Actual cashier bills" },
          ].map((k) => (
            <Card key={k.label}>
              <CardHeader className="flex-row items-center justify-between pb-2">
                <CardDescription>{k.label}</CardDescription>
                <k.icon className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{k.value}</p>
                <p className="text-xs text-muted-foreground">{k.sub}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Single Billing Counter QR Standee */}
        <Card className="border-primary/25 bg-primary/[0.02]">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-primary" /> Your Billing Counter QR
            </CardTitle>
            <CardDescription>
              Place this one QR standee at your billing counter — customers scan, enter details, and receive automated offers &amp; reminders via your WhatsApp Business number.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-6 sm:flex-row sm:items-start">
            <div className="flex h-36 w-36 shrink-0 items-center justify-center rounded-xl border bg-white p-2 shadow-sm">
              {counterQrSvgUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={counterQrSvgUrl} alt="Billing Counter QR Code" className="h-full w-full object-contain" />
              ) : (
                <QrCode className="h-16 w-16 text-muted-foreground" />
              )}
            </div>
            <div className="flex-1 space-y-3 text-sm">
              <div>
                <p className="font-semibold">{counterQr?.label ?? "Billing Counter Standee"}</p>
                <p className="break-all text-xs text-muted-foreground">
                  {counterQr?.webUrl ?? `http://localhost:3000/join/${business.slug}/table-01`}
                </p>
                {counterQr && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Scans: <strong>{counterQr.scan_count}</strong> · Customers joined: <strong>{counterQr.join_count}</strong>
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => {
                    const url = counterQr?.webUrl ?? `${window.location.origin}/join/${business.slug}/table-01`;
                    navigator.clipboard?.writeText(url);
                    setNotice("Counter QR link copied to clipboard.");
                  }}
                >
                  <Copy className="h-3.5 w-3.5" /> Copy Link
                </Button>
                {counterQr && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() => openAuthenticatedPdf(`/tenant/qr-codes/${counterQr.id}/download?format=svg`, `${business.slug}-counter-qr.svg`)}
                    >
                      <Download className="h-3.5 w-3.5" /> SVG
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() => openAuthenticatedPdf(`/tenant/qr-codes/${counterQr.id}/download?format=png`, `${business.slug}-counter-qr.png`)}
                    >
                      <Download className="h-3.5 w-3.5" /> PNG
                    </Button>
                  </>
                )}
                <Link href="/dashboard/standee">
                  <Button size="sm" className="gap-1.5">
                    <Printer className="h-3.5 w-3.5" /> Print Counter Standee
                  </Button>
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* 6-Step Meta Onboarding Readiness Tracker */}
          <Card>
            <CardHeader>
              <CardTitle>Onboarding Readiness Tracker</CardTitle>
              <CardDescription>Click any step to update checklist state</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {ONBOARDING_META.map((s) => {
                const done = Boolean(business.onboarding_state?.[s.key]);
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => toggleOnboarding(s.key, done)}
                    className="flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-left text-sm transition hover:bg-secondary/40"
                  >
                    <span className="flex items-center gap-2.5">
                      {done ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <Circle className="h-4 w-4 text-muted-foreground" />
                      )}
                      <span className={done ? "text-foreground" : "text-muted-foreground"}>{s.label}</span>
                    </span>
                    <Badge variant={done ? "success" : "warning"}>{done ? "Done" : "Pending"}</Badge>
                  </button>
                );
              })}
            </CardContent>
          </Card>

          {/* Negotiated Contract & Custom Limits Summary (read-only for owner) */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" /> Your Custom QrPulse Plan
              </CardTitle>
              <CardDescription>Read-only contract configured via Super Admin</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-secondary/70 p-4">
                <div>
                  <p className="text-xs text-muted-foreground">Setup Fee (One-time)</p>
                  <p className="text-lg font-bold">
                    {contract.contract ? formatInrPaise(Number(contract.contract.setup_fee_paise)) : "Custom"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Recurring ({contract.contract?.billing_cycle ?? "monthly"})</p>
                  <p className="text-lg font-bold">
                    {contract.contract ? formatInrPaise(Number(contract.contract.recurring_fee_paise)) : "Custom"}
                  </p>
                </div>
              </div>
              <div className="space-y-2 pt-1">
                <div className="flex justify-between border-b pb-2">
                  <span className="text-muted-foreground">Customer Limit</span>
                  <span className="font-semibold">
                    {analytics.total_customers.toLocaleString("en-IN")} / {contract.entitlements?.max_customers.toLocaleString("en-IN") ?? "—"}
                  </span>
                </div>
                <div className="flex justify-between border-b pb-2">
                  <span className="text-muted-foreground">Dynamic QR Codes</span>
                  <span className="font-semibold">{qrCount} / {contract.entitlements?.max_qr_codes ?? "—"}</span>
                </div>
                <div className="flex justify-between border-b pb-2">
                  <span className="text-muted-foreground">WhatsApp Quality</span>
                  <Badge variant={waQuality === "GREEN" ? "success" : "warning"}>{waQuality}</Badge>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">WhatsApp Usage</span>
                  <span className="font-semibold">
                    {contract.contract?.whatsapp_pass_through ? "Pass-through at Meta rate" : "Included in retainer"}
                  </span>
                </div>
              </div>
              <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row">
                <Button variant="outline" size="sm" onClick={handleDigestPreview} className="flex-1">
                  Preview Monday Digest
                </Button>
                <Button variant="outline" size="sm" onClick={handleSyncTemplates} className="flex-1">
                  Sync WA Templates
                </Button>
              </div>
              {digestPreview && (
                <p className="mt-2 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-900">{digestPreview}</p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Per-Owner WhatsApp Business Number */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span className="flex items-center gap-2">
                <MessageSquare className="h-5 w-5 text-primary" /> Your WhatsApp Business Sender
              </span>
              <Badge variant={waStatus.status === "connected" ? "success" : "warning"}>
                {waStatus.status ?? "disconnected"}
              </Badge>
            </CardTitle>
            <CardDescription>
              Messages are sent directly from your own WhatsApp Business API number ({waStatus.display_phone_number || "Not connected yet"}).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleConnectWhatsApp} className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <Label htmlFor="waPhone">Business WhatsApp Number</Label>
                <Input
                  id="waPhone"
                  required
                  value={waPhone}
                  onChange={(e) => setWaPhone(e.target.value)}
                  placeholder="+919876543210"
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="waWabaId">Meta WABA ID</Label>
                <Input
                  id="waWabaId"
                  required
                  value={waWabaId}
                  onChange={(e) => setWaWabaId(e.target.value)}
                  placeholder="1029384756123"
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="waPhoneId">Phone Number ID</Label>
                <Input
                  id="waPhoneId"
                  required
                  value={waPhoneId}
                  onChange={(e) => setWaPhoneId(e.target.value)}
                  placeholder="1092837465019"
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="waToken">Cloud API Access Token</Label>
                <Input
                  id="waToken"
                  type="password"
                  required
                  value={waToken}
                  onChange={(e) => setWaToken(e.target.value)}
                  placeholder="EAAG..."
                  className="mt-1"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <Button type="submit" size="sm">
                  Save &amp; Connect Owner WhatsApp Number
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Automations & Campaigns */}
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Scheduled Automations</CardTitle>
              <CardDescription>BullMQ cron planner with Feb 29→28 safety, quiet hours & 4-day cooldown</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {automations.length === 0 ? (
                <p className="text-sm text-muted-foreground">No automations configured yet.</p>
              ) : (
                automations.map((auto) => (
                  <div key={auto.id} className="flex items-center justify-between rounded-lg border px-3 py-2.5 text-sm">
                    <div>
                      <p className="font-medium">{auto.name}</p>
                      <p className="text-xs text-muted-foreground">{auto.trigger_type.replace(/_/g, " ")}</p>
                    </div>
                    <Button
                      variant={auto.is_enabled ? "default" : "outline"}
                      size="sm"
                      onClick={() => toggleAutomation(auto)}
                    >
                      {auto.is_enabled ? "Enabled" : "Paused"}
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-primary" /> Launch Campaign
              </CardTitle>
              <CardDescription>Creates a draft & fans out via BullMQ bulk queue</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleCreateCampaign} className="space-y-3">
                <div>
                  <Label htmlFor="campaignName">Campaign Name</Label>
                  <Input
                    id="campaignName"
                    value={campaignName}
                    onChange={(e) => setCampaignName(e.target.value)}
                    placeholder="Weekend Filter Coffee Offer"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="campaignOffer">Optional Coupon Offer</Label>
                  <Input
                    id="campaignOffer"
                    value={campaignOffer}
                    onChange={(e) => setCampaignOffer(e.target.value)}
                    placeholder="15% OFF bill above ₹300"
                    className="mt-1"
                  />
                </div>
                <Button type="submit" size="sm" className="w-full">Create Campaign Draft</Button>
              </form>

              {campaigns.length > 0 && (
                <div className="space-y-2 border-t pt-3">
                  {campaigns.slice(0, 4).map((c) => (
                    <div key={c.id} className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs">
                      <div>
                        <p className="font-semibold">{c.name}</p>
                        <p className="text-muted-foreground">Status: {c.status}</p>
                      </div>
                      {["draft", "scheduled", "paused"].includes(c.status) && (
                        <Button size="sm" variant="outline" className="gap-1" onClick={() => handleLaunchCampaign(c.id)}>
                          <Send className="h-3 w-3" /> Send
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Invoices */}
        <Card>
          <CardHeader>
            <CardTitle>Invoices & Receipts</CardTitle>
            <CardDescription>Download branded GST / non-GST invoice PDFs generated server-side</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {invoices.length === 0 ? (
              <p className="text-sm text-muted-foreground">No invoices issued yet.</p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-4">Invoice</th>
                    <th className="py-2 pr-4">Due Date</th>
                    <th className="py-2 pr-4">Total</th>
                    <th className="py-2 pr-4">Paid</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 text-right">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-2.5 pr-4 font-semibold">{inv.invoice_no}</td>
                      <td className="py-2.5 pr-4">{inv.due_date.slice(0, 10)}</td>
                      <td className="py-2.5 pr-4">{formatInrPaise(Number(inv.total_paise))}</td>
                      <td className="py-2.5 pr-4">{formatInrPaise(Number(inv.amount_paid_paise))}</td>
                      <td className="py-2.5 pr-4">
                        <Badge variant={inv.status === "paid" ? "success" : "warning"}>{inv.status}</Badge>
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!liveMode}
                            className="gap-1"
                            onClick={() => openAuthenticatedPdf(`/tenant/invoices/${inv.id}/pdf`, `${inv.invoice_no}.pdf`)}
                          >
                            <Download className="h-3.5 w-3.5" /> PDF
                          </Button>
                          {inv.status !== "paid" && inv.status !== "void" && (
                            <Button size="sm" disabled={!liveMode} onClick={() => handlePayInvoice(inv)}>
                              Pay
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        {/* Managed Service Requests */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-primary" /> Managed Service Requests
            </CardTitle>
            <CardDescription>Request QR acrylic standees, design updates, or done-for-you campaigns</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={handleSubmitTicket} className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={ticketTitle}
                onChange={(e) => setTicketTitle(e.target.value)}
                placeholder="Need 15 printed table QR standees"
                className="flex-1"
              />
              <select
                className="h-10 rounded-md border bg-background px-3 text-sm"
                value={ticketType}
                onChange={(e) => setTicketType(e.target.value as "qr_print" | "qr_design" | "campaign_dfy" | "support")}
              >
                <option value="qr_print">QR Print Pack</option>
                <option value="qr_design">QR Design</option>
                <option value="campaign_dfy">DFY Campaign</option>
                <option value="support">Support</option>
              </select>
              <Button type="submit" size="sm">Request</Button>
            </form>
            {tickets.length > 0 && (
              <div className="space-y-2 border-t pt-3">
                {tickets.map((t) => (
                  <div key={t.id} className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs">
                    <span className="font-medium">{t.title}</span>
                    <Badge variant="outline">{t.status.replace(/_/g, " ")}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
