"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Activity,
  Building2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  IndianRupee,
  Link2,
  MessageSquare,
  Play,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, Input, Label } from "@/components/ui/controls";
import { apiFetch, openAuthenticatedPdf } from "@/lib/api";
import { formatInrPaise, getSupabaseAccessToken } from "@/lib/supabase";

interface AdminOverview {
  totalBusinesses: number;
  normalizedMrrPaise: number;
  collectedPaise: number;
  outstandingPaise: number;
  openDemoLeads: number;
}

interface AdminBusinessRow {
  id: string;
  name: string;
  slug: string;
  industry: string;
  quality_rating: string | null;
  setup_fee_paise: string | number | null;
  recurring_fee_paise: string | number | null;
  billing_cycle: string | null;
  contract_status: string | null;
}

interface AdminInvoiceRow {
  id: string;
  invoice_no: string;
  business_name: string;
  total_paise: string | number;
  amount_paid_paise: string | number;
  status: string;
  due_date: string;
  razorpay_short_url?: string | null;
}

interface DemoLeadRow {
  id: string;
  business_name: string;
  contact_name: string;
  phone_e164: string;
  industry: string;
  city: string | null;
  status: string;
}

interface ServiceRequestRow {
  id: string;
  business_name: string;
  title: string;
  type: string;
  status: string;
  billable_paise: string | number;
}

interface QueueHealthResponse {
  enabled: boolean;
  queues: Record<string, { waiting: number; active: number; delayed: number; failed: number }>;
}

const PREVIEW_OVERVIEW: AdminOverview = {
  totalBusinesses: 12,
  normalizedMrrPaise: 6_200_000,
  collectedPaise: 8_400_000,
  outstandingPaise: 2_416_000,
  openDemoLeads: 4,
};

const PREVIEW_BUSINESSES: AdminBusinessRow[] = [
  {
    id: "b1",
    name: "The Coffee Corner",
    slug: "coffee-corner",
    industry: "restaurant_cafe",
    quality_rating: "GREEN",
    setup_fee_paise: 700_000,
    recurring_fee_paise: 500_000,
    billing_cycle: "monthly",
    contract_status: "active",
  },
  {
    id: "b2",
    name: "Glow Studio Salon",
    slug: "glow-studio",
    industry: "salon_spa",
    quality_rating: "GREEN",
    setup_fee_paise: 600_000,
    recurring_fee_paise: 300_000,
    billing_cycle: "quarterly",
    contract_status: "active",
  },
];

export default function AdminControlRoomPage() {
  const [liveMode, setLiveMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [overview, setOverview] = useState<AdminOverview>(PREVIEW_OVERVIEW);
  const [businesses, setBusinesses] = useState<AdminBusinessRow[]>(PREVIEW_BUSINESSES);
  const [invoices, setInvoices] = useState<AdminInvoiceRow[]>([]);
  const [leads, setLeads] = useState<DemoLeadRow[]>([]);
  const [tickets, setTickets] = useState<ServiceRequestRow[]>([]);
  const [queueHealth, setQueueHealth] = useState<QueueHealthResponse>({ enabled: false, queues: {} });
  const [platformWa, setPlatformWa] = useState<{
    configured: boolean;
    providerMode: string;
    displayPhoneNumber: string | null;
    phoneNumberId: string | null;
  } | null>(null);

  // Admin-Managed WhatsApp Sender state
  const [waBizId, setWaBizId] = useState("");
  const [waMode, setWaMode] = useState<"platform_shared" | "dedicated">("platform_shared");
  const [waPhone, setWaPhone] = useState("");
  const [waWabaId, setWaWabaId] = useState("");
  const [waPhoneId, setWaPhoneId] = useState("");
  const [waToken, setWaToken] = useState("");

  // Custom Contract Builder state
  const [contractBizId, setContractBizId] = useState("");
  const [setupFeeInr, setSetupFeeInr] = useState("7000");
  const [recurringFeeInr, setRecurringFeeInr] = useState("5000");
  const [billingCycle, setBillingCycle] = useState<"monthly" | "quarterly" | "annual">("monthly");
  const [passThrough, setPassThrough] = useState(true);

  // Custom Invoice Builder state
  const [invBizId, setInvBizId] = useState("");
  const [invDesc, setInvDesc] = useState("Monthly Managed Retainer");
  const [invAmountInr, setInvAmountInr] = useState("5000");
  const [invGst, setInvGst] = useState("18");
  const [invDueDate, setInvDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) {
        setLiveMode(false);
        setLoading(false);
        return;
      }
      const [ov, biz, invs, ld, qh, sr, pwa] = await Promise.all([
        apiFetch<AdminOverview>("/admin/overview", { accessToken: token }),
        apiFetch<AdminBusinessRow[]>("/admin/businesses", { accessToken: token }),
        apiFetch<AdminInvoiceRow[]>("/admin/invoices", { accessToken: token }),
        apiFetch<DemoLeadRow[]>("/admin/demo-leads", { accessToken: token }),
        apiFetch<QueueHealthResponse>("/admin/queues/health", { accessToken: token }).catch(() => ({
          enabled: false,
          queues: {},
        })),
        apiFetch<ServiceRequestRow[]>("/admin/service-requests", { accessToken: token }).catch(() => []),
        apiFetch<{
          configured: boolean;
          providerMode: string;
          displayPhoneNumber: string | null;
          phoneNumberId: string | null;
        }>("/admin/whatsapp/platform-status", { accessToken: token }).catch(() => null),
      ]);
      setOverview(ov);
      setBusinesses(biz);
      setInvoices(invs);
      setLeads(ld);
      setQueueHealth(qh);
      setTickets(sr);
      setPlatformWa(pwa);
      if (biz[0] && !contractBizId) setContractBizId(biz[0].id);
      if (biz[0] && !invBizId) setInvBizId(biz[0].id);
      if (biz[0] && !waBizId) setWaBizId(biz[0].id);
      setLiveMode(true);
      setNotice(null);
    } catch (err) {
      setLiveMode(false);
      setNotice(err instanceof Error ? `Preview mode (${err.message})` : "Preview mode active");
    } finally {
      setLoading(false);
    }
  }, [contractBizId, invBizId, waBizId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function triggerScheduler(kind: "automation_tick" | "owner_digest") {
    try {
      const res = await apiFetch<{ jobId: string }>("/admin/scheduler/tick", {
        method: "POST",
        body: JSON.stringify({ kind }),
      });
      setNotice(`Queued ${kind} job (${res.jobId}).`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to trigger scheduler");
    }
  }

  async function handleSaveContract(e: FormEvent) {
    e.preventDefault();
    if (!contractBizId) return;
    try {
      await apiFetch(`/admin/businesses/${contractBizId}/contract`, {
        method: "PUT",
        body: JSON.stringify({
          setupFeePaise: Math.round(Number(setupFeeInr || 0) * 100),
          recurringFeePaise: Math.round(Number(recurringFeeInr || 0) * 100),
          billingCycle,
          discountPaise: 0,
          whatsappPassThrough: passThrough,
          status: "active",
        }),
      });
      setNotice("Custom contract saved & activated.");
      loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to save contract");
    }
  }

  async function handleCreateInvoice(e: FormEvent) {
    e.preventDefault();
    if (!invBizId || !invDesc.trim()) return;
    try {
      const inv = await apiFetch<{ invoice_no: string }>(`/admin/businesses/${invBizId}/invoices`, {
        method: "POST",
        body: JSON.stringify({
          dueDate: invDueDate,
          discountPaise: 0,
          gstRatePercent: Number(invGst || 0),
          items: [
            {
              description: invDesc.trim(),
              itemType: "retainer",
              quantity: 1,
              unitAmountPaise: Math.round(Number(invAmountInr || 0) * 100),
            },
          ],
        }),
      });
      setNotice(`Invoice ${inv.invoice_no} created.`);
      loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to create invoice");
    }
  }

  async function handlePayLink(inv: AdminInvoiceRow) {
    try {
      const link = await apiFetch<{ shortUrl: string; mode: string }>(`/admin/invoices/${inv.id}/pay-link`, {
        method: "POST",
      });
      setNotice(`Payment link (${link.mode}) generated for ${inv.invoice_no}.`);
      setInvoices((prev) => prev.map((row) => (row.id === inv.id ? { ...row, razorpay_short_url: link.shortUrl } : row)));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not generate payment link");
    }
  }

  async function recordManualUpi(inv: AdminInvoiceRow) {
    const balance = Math.max(0, Number(inv.total_paise) - Number(inv.amount_paid_paise));
    if (balance <= 0) return;
    const utr = window.prompt(`Enter UPI / NEFT UTR reference for ${inv.invoice_no} (${formatInrPaise(balance)}):`);
    if (!utr?.trim()) return;
    try {
      await apiFetch(`/admin/invoices/${inv.id}/payments`, {
        method: "POST",
        body: JSON.stringify({
          method: "upi",
          amountPaise: balance,
          utrReference: utr.trim(),
        }),
      });
      setNotice(`Payment recorded for ${inv.invoice_no} (UTR: ${utr.trim()}).`);
      loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to record payment");
    }
  }

  async function updateTicketStatus(id: string, status: string) {
    try {
      await apiFetch(`/admin/service-requests/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setTickets((prev) => prev.map((t) => (t.id === id ? { ...t, status } : t)));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not update ticket");
    }
  }

  async function handleSaveWhatsAppSender(e: FormEvent) {
    e.preventDefault();
    if (!waBizId) return;
    try {
      const payload =
        waMode === "platform_shared"
          ? { mode: "platform_shared" }
          : {
              mode: "dedicated",
              displayPhoneNumber: waPhone.trim(),
              wabaId: waWabaId.trim(),
              phoneNumberId: waPhoneId.trim(),
              accessToken: waToken.trim(),
            };
      await apiFetch(`/admin/businesses/${waBizId}/whatsapp`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      setWaToken("");
      setNotice(`WhatsApp sender updated (${waMode.replace(/_/g, " ")}).`);
      loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to update WhatsApp sender");
    }
  }

  const queueFailedTotal = Object.values(queueHealth.queues).reduce((sum, q) => sum + q.failed, 0);

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-3">
            <Link href="/"><BrandLogo size="sm" /></Link>
            <Badge variant="warning">Super Admin & Ops</Badge>
            <Badge variant={liveMode ? "success" : "outline"}>{liveMode ? "Live" : "Preview"}</Badge>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={loadData} disabled={loading} className="gap-1.5">
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
            <Link href="/dashboard"><Button variant="outline" size="sm">Owner View</Button></Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Custom Contracts, Billing & Ops</h1>
          <p className="text-sm text-muted-foreground">
            Negotiation-based deals stored in Supabase (`business_contracts`, `business_entitlements`, `invoices`,
            `payments`). Zero hardcoded pricing tiers.
          </p>
        </div>

        {notice && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
            {notice}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Building2, label: "Active Tenants", value: String(overview.totalBusinesses) },
            { icon: IndianRupee, label: "Normalized MRR", value: formatInrPaise(overview.normalizedMrrPaise) },
            { icon: FileSpreadsheet, label: "Pending Invoices", value: formatInrPaise(overview.outstandingPaise) },
            {
              icon: Activity,
              label: "BullMQ Queues",
              value: liveMode ? (queueHealth.enabled ? (queueFailedTotal > 0 ? `${queueFailedTotal} failed` : "Healthy") : "Offline") : "Healthy",
            },
          ].map((k) => (
            <Card key={k.label}>
              <CardHeader className="flex-row items-center justify-between pb-2">
                <CardDescription>{k.label}</CardDescription>
                <k.icon className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{k.value}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Internal Quoting Guidelines (never shown on public marketing site) */}
        <Card className="border-amber-200 bg-amber-50/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="h-4 w-4 text-amber-700" /> Internal Quoting Guidelines (Admin Only)
            </CardTitle>
            <CardDescription>Reference negotiation ranges — every deal is configured individually in DB.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm md:grid-cols-3">
            <div className="rounded-xl border bg-card p-3">
              <p className="font-semibold">Small Business</p>
              <p className="mt-1 text-muted-foreground">Setup: ₹5,000–₹7,000</p>
              <p className="text-muted-foreground">Monthly: ₹2,500–₹3,500</p>
            </div>
            <div className="rounded-xl border border-primary bg-card p-3">
              <p className="font-semibold text-primary">Target Anchor — Restaurant</p>
              <p className="mt-1 text-foreground">Setup: ₹7,000–₹10,000</p>
              <p className="text-foreground">Monthly: ~₹5,000</p>
            </div>
            <div className="rounded-xl border bg-card p-3">
              <p className="font-semibold">Premium / Multi-Branch</p>
              <p className="mt-1 text-muted-foreground">Setup: ₹10,000–₹20,000</p>
              <p className="text-muted-foreground">Monthly: ₹7,000–₹12,000</p>
            </div>
          </CardContent>
        </Card>

        {/* Active Custom Deals Table */}
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Client Contracts & Tenants</CardTitle>
              <CardDescription>Supports Razorpay payment links and manual UPI / NEFT UTR recording</CardDescription>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={!liveMode} onClick={() => triggerScheduler("automation_tick")} className="gap-1">
                <Play className="h-3 w-3" /> Run Automations
              </Button>
              <Button size="sm" variant="outline" disabled={!liveMode} onClick={() => triggerScheduler("owner_digest")} className="gap-1">
                <Play className="h-3 w-3" /> Check Digests
              </Button>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2.5 pr-4">Business</th>
                  <th className="py-2.5 pr-4">Setup Fee</th>
                  <th className="py-2.5 pr-4">Recurring</th>
                  <th className="py-2.5 pr-4">Cycle</th>
                  <th className="py-2.5 pr-4">WA Rating</th>
                  <th className="py-2.5">Contract</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {businesses.map((b) => (
                  <tr key={b.id}>
                    <td className="py-3 pr-4 font-semibold">{b.name}</td>
                    <td className="py-3 pr-4">{b.setup_fee_paise ? formatInrPaise(Number(b.setup_fee_paise)) : "—"}</td>
                    <td className="py-3 pr-4">{b.recurring_fee_paise ? formatInrPaise(Number(b.recurring_fee_paise)) : "—"}</td>
                    <td className="py-3 pr-4 capitalize">{b.billing_cycle ?? "—"}</td>
                    <td className="py-3 pr-4">
                      <Badge variant={b.quality_rating === "GREEN" ? "success" : "warning"}>
                        {b.quality_rating ?? "UNKNOWN"}
                      </Badge>
                    </td>
                    <td className="py-3">
                      <Badge variant={b.contract_status === "active" ? "success" : "outline"}>
                        {b.contract_status ?? "none"}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        {/* Custom Contract Builder & Invoice Builder */}
        {liveMode && (
          <>
            {/* Admin-Managed WhatsApp Sender Setup */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-primary" /> WhatsApp Sender Setup (Admin Only)
                  </span>
                  <Badge variant={platformWa?.configured ? "success" : "warning"}>
                    {platformWa?.configured
                      ? `Platform WABA Ready (${platformWa.displayPhoneNumber ?? platformWa.phoneNumberId})`
                      : `Provider: ${platformWa?.providerMode ?? "mock"}`}
                  </Badge>
                </CardTitle>
                <CardDescription>
                  Use your Platform-Shared Meta WABA for effortless Day-1 onboarding, or assign a dedicated WABA per business.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSaveWhatsAppSender} className="space-y-3 text-sm">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="waBiz">Business</Label>
                      <select
                        id="waBiz"
                        className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
                        value={waBizId}
                        onChange={(e) => setWaBizId(e.target.value)}
                      >
                        {businesses.map((b) => (
                          <option key={b.id} value={b.id}>{b.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <Label htmlFor="waMode">Sender Mode</Label>
                      <select
                        id="waMode"
                        className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
                        value={waMode}
                        onChange={(e) => setWaMode(e.target.value as "platform_shared" | "dedicated")}
                      >
                        <option value="platform_shared">QrPulse Platform Shared WABA (Default)</option>
                        <option value="dedicated">Dedicated Business WABA</option>
                      </select>
                    </div>
                  </div>
                  {waMode === "dedicated" && (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <Label htmlFor="admWaPhone">Display Number</Label>
                        <Input id="admWaPhone" required value={waPhone} onChange={(e) => setWaPhone(e.target.value)} placeholder="+919876543210" className="mt-1" />
                      </div>
                      <div>
                        <Label htmlFor="admWabaId">Meta WABA ID</Label>
                        <Input id="admWabaId" required value={waWabaId} onChange={(e) => setWaWabaId(e.target.value)} placeholder="1029384756123" className="mt-1" />
                      </div>
                      <div>
                        <Label htmlFor="admPhoneId">Phone Number ID</Label>
                        <Input id="admPhoneId" required value={waPhoneId} onChange={(e) => setWaPhoneId(e.target.value)} placeholder="1092837465019" className="mt-1" />
                      </div>
                      <div>
                        <Label htmlFor="admWaToken">Cloud API Token</Label>
                        <Input id="admWaToken" type="password" required value={waToken} onChange={(e) => setWaToken(e.target.value)} placeholder="EAAG..." className="mt-1" />
                      </div>
                    </div>
                  )}
                  <Button type="submit" size="sm">Save WhatsApp Sender</Button>
                </form>
              </CardContent>
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Custom Contract Builder</CardTitle>
                  <CardDescription>Configure negotiated fees per business (zero fixed tiers)</CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleSaveContract} className="space-y-3 text-sm">
                    <div>
                      <Label htmlFor="contractBiz">Business</Label>
                      <select
                        id="contractBiz"
                        className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
                        value={contractBizId}
                        onChange={(e) => setContractBizId(e.target.value)}
                      >
                        {businesses.map((b) => (
                          <option key={b.id} value={b.id}>{b.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label htmlFor="setupFee">Setup Fee (₹)</Label>
                        <Input id="setupFee" type="number" min="0" value={setupFeeInr} onChange={(e) => setSetupFeeInr(e.target.value)} className="mt-1" />
                      </div>
                      <div>
                        <Label htmlFor="recurringFee">Recurring Fee (₹)</Label>
                        <Input id="recurringFee" type="number" min="0" value={recurringFeeInr} onChange={(e) => setRecurringFeeInr(e.target.value)} className="mt-1" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label htmlFor="cycle">Billing Cycle</Label>
                        <select
                          id="cycle"
                          className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
                          value={billingCycle}
                          onChange={(e) => setBillingCycle(e.target.value as "monthly" | "quarterly" | "annual")}
                        >
                          <option value="monthly">Monthly</option>
                          <option value="quarterly">Quarterly</option>
                          <option value="annual">Annual</option>
                        </select>
                      </div>
                      <label className="mt-6 flex items-center gap-2 text-xs">
                        <input type="checkbox" checked={passThrough} onChange={(e) => setPassThrough(e.target.checked)} />
                        Meta WA pass-through billing
                      </label>
                    </div>
                    <Button type="submit" size="sm" className="w-full">Save & Activate Contract</Button>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Generate Custom Invoice</CardTitle>
                  <CardDescription>Issues GST / non-GST invoice ready for PDF & Razorpay link</CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleCreateInvoice} className="space-y-3 text-sm">
                    <div>
                      <Label htmlFor="invBiz">Business</Label>
                      <select
                        id="invBiz"
                        className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
                        value={invBizId}
                        onChange={(e) => setInvBizId(e.target.value)}
                      >
                        {businesses.map((b) => (
                          <option key={b.id} value={b.id}>{b.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <Label htmlFor="invDesc">Line Item Description</Label>
                      <Input id="invDesc" value={invDesc} onChange={(e) => setInvDesc(e.target.value)} className="mt-1" />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <Label htmlFor="invAmt">Amount (₹)</Label>
                        <Input id="invAmt" type="number" min="0" value={invAmountInr} onChange={(e) => setInvAmountInr(e.target.value)} className="mt-1" />
                      </div>
                      <div>
                        <Label htmlFor="invGst">GST (%)</Label>
                        <Input id="invGst" type="number" min="0" max="28" value={invGst} onChange={(e) => setInvGst(e.target.value)} className="mt-1" />
                      </div>
                      <div>
                        <Label htmlFor="invDue">Due Date</Label>
                        <Input id="invDue" type="date" value={invDueDate} onChange={(e) => setInvDueDate(e.target.value)} className="mt-1" />
                      </div>
                    </div>
                    <Button type="submit" size="sm" className="w-full">Create Invoice</Button>
                  </form>
                </CardContent>
              </Card>
            </div>

            {/* Invoices & Demo Leads */}
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Custom Invoices</CardTitle>
                  <CardDescription>Download PDF, create Razorpay link, or mark paid via UPI/NEFT UTR</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {invoices.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No invoices yet.</p>
                  ) : (
                    invoices.slice(0, 10).map((inv) => (
                      <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs">
                        <div>
                          <p className="font-semibold">{inv.invoice_no} · {inv.business_name}</p>
                          <p className="text-muted-foreground">
                            {formatInrPaise(Number(inv.total_paise))} · Paid {formatInrPaise(Number(inv.amount_paid_paise))} · {inv.status}
                          </p>
                        </div>
                        <div className="flex gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openAuthenticatedPdf(`/admin/invoices/${inv.id}/pdf`, `${inv.invoice_no}.pdf`)}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </Button>
                          {inv.status !== "paid" && inv.status !== "void" && (
                            <>
                              {inv.razorpay_short_url ? (
                                <a href={inv.razorpay_short_url} target="_blank" rel="noreferrer">
                                  <Button size="sm" variant="outline"><ExternalLink className="h-3.5 w-3.5" /></Button>
                                </a>
                              ) : (
                                <Button size="sm" variant="outline" onClick={() => handlePayLink(inv)}>
                                  <Link2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                              <Button size="sm" onClick={() => recordManualUpi(inv)}>Mark Paid</Button>
                            </>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Wrench className="h-4 w-4 text-primary" /> Managed Service Queue
                  </CardTitle>
                  <CardDescription>QR print packs, DFY campaigns & onboarding requests</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {tickets.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No service requests yet.</p>
                  ) : (
                    tickets.slice(0, 10).map((t) => (
                      <div key={t.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs">
                        <div>
                          <p className="font-semibold">{t.title}</p>
                          <p className="text-muted-foreground">{t.business_name} · {t.type.replace(/_/g, " ")}</p>
                        </div>
                        <select
                          className="rounded border bg-background px-2 py-1 text-xs"
                          value={t.status}
                          onChange={(e) => updateTicketStatus(t.id, e.target.value)}
                        >
                          <option value="open">Open</option>
                          <option value="in_progress">In Progress</option>
                          <option value="awaiting_client">Awaiting Client</option>
                          <option value="completed">Completed</option>
                        </select>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Inbound Demo Leads ({overview.openDemoLeads} open)</CardTitle>
                <CardDescription>Captured from Book a Demo form & &ldquo;Powered by QrPulse&rdquo; footer</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {leads.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No demo leads yet.</p>
                ) : (
                  leads.slice(0, 10).map((lead) => (
                    <div key={lead.id} className="flex items-center justify-between rounded-lg border px-3 py-2.5 text-xs">
                      <div>
                        <p className="font-semibold">{lead.business_name} ({lead.contact_name})</p>
                        <p className="text-muted-foreground">{lead.phone_e164} · {lead.city ?? lead.industry}</p>
                      </div>
                      <Badge variant="outline">{lead.status}</Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
