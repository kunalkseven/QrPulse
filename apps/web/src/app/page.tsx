"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, BarChart3, CheckCircle2, Gift, MessageCircle, QrCode, ShieldCheck, Sparkles } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, Input, Label } from "@/components/ui/controls";
import { apiFetch } from "@/lib/api";

const VERTICALS = [
  { key: "restaurant_cafe", label: "Cafés & Restaurants", hook: "Birthday desserts, Friday specials & 30-day comeback offers." },
  { key: "salon_spa", label: "Salons & Spas", hook: "30-day grooming rebooks, birthday pampering & festive packages." },
  { key: "gym_fitness", label: "Gyms & Studios", hook: "Renewal reminders, buddy passes & new class launches." },
  { key: "bakery_sweetshop", label: "Bakeries & Sweet Shops", hook: "7-day birthday cake alerts & festive pre-order blasts." },
];

export default function HomePage() {
  const [dailyWalkins, setDailyWalkins] = useState(80);
  const [avgBill, setAvgBill] = useState(450);
  const [selectedVertical, setSelectedVertical] = useState(VERTICALS[0].key);

  const [lead, setLead] = useState({ businessName: "", contactName: "", phone: "", city: "" });
  const [leadState, setLeadState] = useState<"idle" | "submitting" | "done" | "error">("idle");
  const [leadMsg, setLeadMsg] = useState("");

  // Conservative illustrative repeat-visit revenue estimator
  const monthlyOptIns = Math.round(dailyWalkins * 30 * 0.22);
  const monthlyRepeatVisits = Math.round(monthlyOptIns * 0.14);
  const estimatedRevenue = monthlyRepeatVisits * avgBill;

  const submitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeadState("submitting");
    setLeadMsg("");
    try {
      const res = await apiFetch<{ message: string }>("/public/demo-leads", {
        method: "POST",
        body: JSON.stringify({
          ...lead,
          industry: selectedVertical,
          source: "marketing_home",
        }),
      });
      setLeadState("done");
      setLeadMsg(res.message);
      setLead({ businessName: "", contactName: "", phone: "", city: "" });
    } catch (err) {
      setLeadState("error");
      setLeadMsg(err instanceof Error ? err.message : "Could not submit request");
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <BrandLogo />
          <nav className="hidden items-center gap-6 text-sm font-medium text-muted-foreground md:flex">
            <a href="#how-it-works" className="hover:text-foreground">How It Works</a>
            <a href="#roi" className="hover:text-foreground">ROI Calculator</a>
            <Link href="/dashboard" className="hover:text-foreground">Owner Demo</Link>
            <Link href="/redeem" className="hover:text-foreground">Cashier Mode</Link>
            <Link href="/admin" className="hover:text-foreground">Admin</Link>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login">
              <Button variant="outline" size="sm">Sign In</Button>
            </Link>
            <a href="#book-demo">
              <Button size="sm">Book Free Demo</Button>
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20 pt-12 md:pt-16">
        {/* Hero */}
        <section className="grid items-center gap-10 lg:grid-cols-2">
          <div>
            <Badge variant="success" className="mb-4 gap-1.5">
              <Sparkles className="h-3.5 w-3.5" /> Official Meta WhatsApp Cloud API Ready
            </Badge>
            <h1 className="text-4xl font-extrabold tracking-tight text-foreground md:text-5xl">
              Turn one-time walk-ins into <span className="text-primary">repeat regulars</span> on autopilot.
            </h1>
            <p className="mt-4 text-lg text-muted-foreground">
              QrPulse places smart QR stands on your tables & counter. Customers claim rewards in 15 seconds with
              DPDP-compliant consent—then automated WhatsApp birthday offers, weekend specials, and Monday sales
              reports bring them back.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a href="#book-demo">
                <Button size="lg" className="gap-2">
                  Get a Custom Quote <ArrowRight className="h-4 w-4" />
                </Button>
              </a>
              <Link href="/join/coffee-corner/table-01">
                <Button size="lg" variant="outline" className="gap-2">
                  <QrCode className="h-4 w-4" /> Preview Live QR Form
                </Button>
              </Link>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-primary" /> Custom setup & managed service</span>
              <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-primary" /> Immutable consent ledger</span>
              <span className="inline-flex items-center gap-1.5"><BarChart3 className="h-4 w-4 text-primary" /> Verified coupon revenue</span>
            </div>
          </div>

          <Card className="border-primary/20 shadow-lg">
            <CardHeader>
              <Badge className="w-fit">Monday 10 AM Owner Digest</Badge>
              <CardTitle className="mt-2">See real rupee ROI without opening a dashboard</CardTitle>
              <CardDescription>Sample weekly WhatsApp summary sent to business owners</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-xl bg-secondary/70 p-4 text-sm leading-relaxed text-foreground">
                <p className="font-semibold text-primary">📊 QrPulse Weekly Report — The Coffee Corner</p>
                <p className="mt-2">• <strong>47</strong> new opted-in customers</p>
                <p>• <strong>6</strong> birthday treats delivered</p>
                <p>• <strong>14</strong> coupons redeemed at counter</p>
                <p className="mt-2 text-base font-bold text-emerald-700">₹6,420 verified campaign sales</p>
              </div>
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-xl border p-3">
                  <p className="text-xl font-bold text-foreground">&lt;15s</p>
                  <p className="text-xs text-muted-foreground">Scan to opt-in</p>
                </div>
                <div className="rounded-xl border p-3">
                  <p className="text-xl font-bold text-primary">₹0</p>
                  <p className="text-xs text-muted-foreground">wa.me welcome</p>
                </div>
                <div className="rounded-xl border p-3">
                  <p className="text-xl font-bold text-foreground">1-Tap</p>
                  <p className="text-xs text-muted-foreground">Cashier redeem</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="mt-20">
          <h2 className="text-center text-2xl font-bold md:text-3xl">Built for busy local business owners</h2>
          <p className="mx-auto mt-2 max-w-2xl text-center text-muted-foreground">
            Tailored setup, custom pricing, and done-for-you campaigns—no rigid software tiers.
          </p>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {[
              { icon: QrCode, title: "1. Dual-Mode QR Stands", text: "Table Web Form (<15s) or WhatsApp-first wa.me QR that verifies phone ownership and opens a free 24h window." },
              { icon: MessageCircle, title: "2. Automated WhatsApp", text: "Welcome rewards, birthday treats, weekend offers, and 30-day comeback nudges with quiet hours & 4-day cooldowns." },
              { icon: Gift, title: "3. Tracked Redemptions", text: "1-screen Cashier PIN Mode verifies single-use coupons atomically and records exact bill revenue." },
            ].map((item) => (
              <Card key={item.title}>
                <CardHeader>
                  <item.icon className="h-6 w-6 text-primary" />
                  <CardTitle className="mt-2 text-base">{item.title}</CardTitle>
                  <CardDescription>{item.text}</CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </section>

        {/* ROI Calculator & Verticals */}
        <section id="roi" className="mt-20 grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Interactive Repeat-Visit ROI Calculator</CardTitle>
              <CardDescription>Estimate potential monthly revenue recovered from walk-in guests.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div>
                <div className="mb-1 flex justify-between text-sm">
                  <Label>Daily Walk-In Customers</Label>
                  <span className="font-semibold">{dailyWalkins}/day</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={400}
                  step={10}
                  value={dailyWalkins}
                  onChange={(e) => setDailyWalkins(Number(e.target.value))}
                  className="w-full accent-teal-700"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-sm">
                  <Label>Average Bill Value (₹)</Label>
                  <span className="font-semibold">₹{avgBill}</span>
                </div>
                <input
                  type="range"
                  min={150}
                  max={3000}
                  step={50}
                  value={avgBill}
                  onChange={(e) => setAvgBill(Number(e.target.value))}
                  className="w-full accent-teal-700"
                />
              </div>
              <div className="grid grid-cols-3 gap-3 rounded-xl bg-secondary p-4 text-center">
                <div>
                  <p className="text-lg font-bold">{monthlyOptIns}</p>
                  <p className="text-xs text-muted-foreground">Opt-ins / mo</p>
                </div>
                <div>
                  <p className="text-lg font-bold">{monthlyRepeatVisits}</p>
                  <p className="text-xs text-muted-foreground">Repeat visits</p>
                </div>
                <div>
                  <p className="text-lg font-bold text-primary">₹{estimatedRevenue.toLocaleString("en-IN")}</p>
                  <p className="text-xs text-muted-foreground">Est. sales/mo</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {VERTICALS.map((v) => (
                  <button
                    key={v.key}
                    type="button"
                    onClick={() => setSelectedVertical(v.key)}
                    className={`rounded-lg border p-3 text-left text-xs transition ${
                      selectedVertical === v.key
                        ? "border-primary bg-secondary text-foreground"
                        : "hover:bg-muted text-muted-foreground"
                    }`}
                  >
                    <p className="font-semibold text-foreground">{v.label}</p>
                    <p className="mt-0.5">{v.hook}</p>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Custom Quote Form — Zero fixed public pricing tiers */}
          <Card id="book-demo" className="border-primary/25">
            <CardHeader>
              <Badge variant="warning" className="w-fit">Custom Pricing Per Business</Badge>
              <CardTitle className="mt-2">Book a Free Live Demo</CardTitle>
              <CardDescription>
                Pricing is tailored to your outlets, walk-ins, and campaign scope. Leave your WhatsApp number for a
                personalized quote & live table-QR demo.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitLead} className="space-y-4">
                <div>
                  <Label htmlFor="bizName">Business Name</Label>
                  <Input
                    id="bizName"
                    required
                    placeholder="e.g., The Coffee Corner"
                    value={lead.businessName}
                    onChange={(e) => setLead({ ...lead, businessName: e.target.value })}
                    className="mt-1"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="contactName">Your Name</Label>
                    <Input
                      id="contactName"
                      required
                      placeholder="Rahul Kumar"
                      value={lead.contactName}
                      onChange={(e) => setLead({ ...lead, contactName: e.target.value })}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label htmlFor="city">City</Label>
                    <Input
                      id="city"
                      placeholder="Bengaluru"
                      value={lead.city}
                      onChange={(e) => setLead({ ...lead, city: e.target.value })}
                      className="mt-1"
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor="phone">WhatsApp Number</Label>
                  <Input
                    id="phone"
                    required
                    placeholder="+91 98765 43210"
                    value={lead.phone}
                    onChange={(e) => setLead({ ...lead, phone: e.target.value })}
                    className="mt-1"
                  />
                </div>
                <Button type="submit" size="lg" className="w-full" disabled={leadState === "submitting"}>
                  {leadState === "submitting" ? "Sending..." : "Request Live Demo & Custom Quote"}
                </Button>
                {leadMsg && (
                  <p className={`text-sm font-medium ${leadState === "done" ? "text-emerald-700" : "text-red-600"}`}>
                    {leadMsg}
                  </p>
                )}
              </form>
            </CardContent>
          </Card>
        </section>

        <footer className="flex flex-wrap items-center justify-center gap-4 border-t pt-8 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">Solutions by Industry:</span>
          <Link href="/for/cafes-restaurants" className="hover:text-primary hover:underline">Cafés & Restaurants</Link>
          <Link href="/for/salons" className="hover:text-primary hover:underline">Salons & Spas</Link>
          <Link href="/for/gyms" className="hover:text-primary hover:underline">Gyms & Fitness</Link>
          <Link href="/for/bakeries" className="hover:text-primary hover:underline">Bakeries & Sweet Shops</Link>
          <Link href="/for/retail" className="hover:text-primary hover:underline">Retail & Apparel</Link>
          <span>·</span>
          <Link href="/privacy" className="hover:text-primary hover:underline">Privacy Notice</Link>
          <Link href="/terms" className="hover:text-primary hover:underline">Terms</Link>
        </footer>
      </main>
    </div>
  );
}
