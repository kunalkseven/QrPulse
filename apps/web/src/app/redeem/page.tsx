"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, ExternalLink, TicketCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/controls";
import { apiFetch } from "@/lib/api";

export default function CashierRedeemPage() {
  const [businessSlug, setBusinessSlug] = useState("coffee-corner");
  const [pin, setPin] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [businessName, setBusinessName] = useState("");

  const [code, setCode] = useState("");
  const [billRupees, setBillRupees] = useState("");
  const [result, setResult] = useState<{ ok: boolean; msg: string; reviewUrl?: string | null } | null>(null);

  const loginPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setResult(null);
    try {
      const res = await apiFetch<{ token: string; businessName: string }>("/auth/cashier-pin", {
        method: "POST",
        body: JSON.stringify({ businessSlug, pin }),
      });
      setToken(res.token);
      setBusinessName(res.businessName);
    } catch (err) {
      setResult({ ok: false, msg: err instanceof Error ? err.message : "Invalid PIN" });
    }
  };

  const redeem = async (e: React.FormEvent) => {
    e.preventDefault();
    setResult(null);
    try {
      const billAmountPaise = billRupees ? Math.round(Number(billRupees) * 100) : undefined;
      const res = await apiFetch<{
        coupon: { code: string; offer_summary: string };
        googleReviewUrl: string | null;
      }>("/tenant/coupons/redeem", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ code, billAmountPaise }),
      });
      setResult({
        ok: true,
        msg: `Redeemed ${res.coupon.code} — ${res.coupon.offer_summary}`,
        reviewUrl: res.googleReviewUrl,
      });
      setCode("");
      setBillRupees("");
    } catch (err) {
      setResult({ ok: false, msg: err instanceof Error ? err.message : "Coupon redemption failed" });
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <Link href="/"><BrandLogo size="sm" /></Link>
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Cashier PIN Mode</span>
      </div>

      <Card className="shadow-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TicketCheck className="h-5 w-5 text-primary" />
            {token ? businessName : "Quick Coupon Redeem"}
          </CardTitle>
          <CardDescription>
            {token
              ? "Enter customer coupon code and bill amount for verified sales tracking."
              : "Sign in with your 4–6 digit shift PIN (no full dashboard access)."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!token ? (
            <form onSubmit={loginPin} className="space-y-4">
              <div>
                <Label htmlFor="slug">Business Slug</Label>
                <Input id="slug" value={businessSlug} onChange={(e) => setBusinessSlug(e.target.value)} className="mt-1" />
              </div>
              <div>
                <Label htmlFor="pin">Cashier PIN</Label>
                <Input
                  id="pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="••••"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  className="mt-1 text-center text-xl tracking-widest"
                />
              </div>
              <Button type="submit" size="lg" className="w-full">Unlock Cashier Screen</Button>
            </form>
          ) : (
            <form onSubmit={redeem} className="space-y-4">
              <div>
                <Label htmlFor="couponCode">Coupon Code</Label>
                <Input
                  id="couponCode"
                  required
                  placeholder="WLCM-9F4K2"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  className="mt-1 font-mono text-lg uppercase tracking-wider"
                />
              </div>
              <div>
                <Label htmlFor="billAmount">Bill Amount (₹)</Label>
                <Input
                  id="billAmount"
                  type="number"
                  min={0}
                  placeholder="450"
                  value={billRupees}
                  onChange={(e) => setBillRupees(e.target.value)}
                  className="mt-1 text-lg"
                />
              </div>
              <Button type="submit" size="lg" className="w-full">Redeem Coupon</Button>
              <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => setToken(null)}>
                Lock Screen
              </Button>
            </form>
          )}

          {result && (
            <div
              className={`mt-4 rounded-xl p-3 text-sm ${
                result.ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-700"
              }`}
            >
              <p className="flex items-center gap-1.5 font-semibold">
                {result.ok && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                {result.msg}
              </p>
              {result.reviewUrl && (
                <a
                  href={result.reviewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary underline"
                >
                  Share optional Google Review link <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
