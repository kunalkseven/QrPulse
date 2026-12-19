"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Printer, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch, fetchAuthenticatedBlobUrl, openAuthenticatedPdf } from "@/lib/api";
import { getSupabaseAccessToken } from "@/lib/supabase";

interface QrCodeItem {
  id: string;
  label: string;
  code_slug: string;
  placement: string;
  mode: string;
  offer_headline: string | null;
  webUrl: string;
  whatsappUrl: string | null;
}

interface BusinessInfo {
  name: string;
  slug: string;
  primary_color: string;
  welcome_headline: string | null;
}

export default function CounterStandeePrintPage() {
  const [business, setBusiness] = useState<BusinessInfo>({
    name: "The Coffee Corner",
    slug: "coffee-corner",
    primary_color: "#0F766E",
    welcome_headline: "Get 10% OFF your next visit!",
  });
  const [qr, setQr] = useState<QrCodeItem | null>(null);
  const [svgUrl, setSvgUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let activeUrl: string | null = null;
    (async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) return;
        const [biz, qrs] = await Promise.all([
          apiFetch<BusinessInfo | null>("/tenant/business", { accessToken: token }),
          apiFetch<QrCodeItem[]>("/tenant/qr-codes", { accessToken: token }),
        ]);
        if (biz) setBusiness(biz);
        const primary = qrs.find((q) => q.placement === "counter") ?? qrs[0] ?? null;
        setQr(primary);
        if (primary) {
          const blobUrl = await fetchAuthenticatedBlobUrl(`/tenant/qr-codes/${primary.id}/download?format=svg`);
          activeUrl = blobUrl;
          setSvgUrl(blobUrl);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load counter QR");
      }
    })();

    return () => {
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, []);

  const headline = qr?.offer_headline || business.welcome_headline || "Get exclusive WhatsApp offers!";

  return (
    <div className="min-h-screen bg-secondary/40 px-4 py-8 print:bg-white print:p-0">
      {/* Toolbar (hidden when printing) */}
      <div className="mx-auto mb-6 flex max-w-md flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/dashboard">
          <Button variant="outline" size="sm" className="gap-1.5">
            <ArrowLeft className="h-3.5 w-3.5" /> Dashboard
          </Button>
        </Link>
        <div className="flex gap-2">
          {qr && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="gap-1"
                onClick={() => openAuthenticatedPdf(`/tenant/qr-codes/${qr.id}/download?format=png`, `${business.slug}-counter-qr.png`)}
              >
                <Download className="h-3.5 w-3.5" /> PNG
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-1"
                onClick={() => openAuthenticatedPdf(`/tenant/qr-codes/${qr.id}/download?format=svg`, `${business.slug}-counter-qr.svg`)}
              >
                <Download className="h-3.5 w-3.5" /> SVG
              </Button>
            </>
          )}
          <Button size="sm" className="gap-1.5" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Print Standee
          </Button>
        </div>
      </div>

      {error && (
        <div className="mx-auto mb-4 max-w-md rounded-lg border border-amber-200 bg-amber-50 p-3 text-center text-xs text-amber-900 print:hidden">
          {error} — sign in via /login to render your live QR.
        </div>
      )}

      {/* A5 / A6 Printable Billing Counter Standee */}
      <div className="mx-auto flex w-full max-w-[400px] flex-col items-center rounded-3xl border-2 bg-white px-8 py-10 text-center shadow-lg print:max-w-[148mm] print:rounded-none print:border-0 print:py-16 print:shadow-none">
        <div
          className="mb-3 rounded-full px-4 py-1 text-xs font-semibold uppercase tracking-widest text-white"
          style={{ backgroundColor: business.primary_color || "#0F766E" }}
        >
          Scan at Billing Counter
        </div>

        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">{business.name}</h1>

        <p
          className="mt-3 max-w-xs text-xl font-bold leading-snug"
          style={{ color: business.primary_color || "#0F766E" }}
        >
          {headline}
        </p>

        <div className="my-7 flex h-60 w-60 items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-white p-3">
          {svgUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={svgUrl} alt={`${business.name} Counter QR Code`} className="h-full w-full object-contain" />
          ) : (
            <div className="flex flex-col items-center gap-2 text-slate-400">
              <QrCode className="h-20 w-20" />
              <span className="text-xs">Sign in to load live QR</span>
            </div>
          )}
        </div>

        <div className="space-y-1.5 text-sm text-slate-700">
          <p className="font-semibold">1. Scan with your phone camera</p>
          <p className="font-semibold">2. Enter Name & WhatsApp Number</p>
          <p className="font-semibold">3. Get offers & birthday rewards on WhatsApp</p>
        </div>

        <p className="mt-6 text-[11px] text-slate-400">
          Takes under 15 seconds · Reply STOP anytime to opt out
        </p>

        <div className="mt-6 border-t border-slate-100 pt-3 text-[10px] font-medium uppercase tracking-widest text-slate-400">
          Powered by QrPulse
        </div>
      </div>
    </div>
  );
}
