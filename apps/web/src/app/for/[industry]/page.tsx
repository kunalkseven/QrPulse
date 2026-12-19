import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, CheckCircle2, QrCode, Sparkles, MessageSquare, TrendingUp } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/controls";

interface VerticalContent {
  slug: string;
  label: string;
  headline: string;
  subheadline: string;
  hook: string;
  placements: string[];
  automations: string[];
  typicalLift: string;
}

const VERTICALS: Record<string, VerticalContent> = {
  "cafes-restaurants": {
    slug: "cafes-restaurants",
    label: "Cafés & Restaurants",
    headline: "Turn every table scan into a repeat diner",
    subheadline: "Capture verified WhatsApp opt-ins from tables, takeaway bags, and bills in under 15 seconds — then bring guests back automatically.",
    hook: "Claim 10% OFF your next visit / FREE dessert",
    placements: ["Table acrylic standee", "Counter ordering desk", "Takeaway & delivery bag sticker", "Bill folder insert"],
    automations: [
      "Instant Welcome Coupon (Mode A web form or ₹0 Mode B wa.me join)",
      "Birthday Treat (-7d, 0d, +3d with Feb 29→28 safety)",
      "Friday Weekend Special WhatsApp broadcast",
      "30-Day Inactive Guest Comeback Offer",
      "Neutral post-redemption Google Review prompt",
    ],
    typicalLift: "Verified bill ₹ attribution on every redeemed coupon",
  },
  salons: {
    slug: "salons",
    label: "Salons & Spas",
    headline: "Fill weekday chairs with automated rebook reminders",
    subheadline: "Stop losing walk-in clients after their first haircut or facial. QrPulse builds your DPDP-compliant WhatsApp list right at reception.",
    hook: "₹150 OFF your next service / FREE hair wash",
    placements: ["Reception desk QR", "Mirror corner sticker", "Checkout counter"],
    automations: [
      "Welcome reward delivered straight to WhatsApp",
      "Birthday Pamper Package (-7d / 0d)",
      "30-Day Rebook Reminder for inactive clients",
      "Seasonal festive & bridal package drops",
      "Monday 10 AM Owner WhatsApp ROI Digest",
    ],
    typicalLift: "Replace missed follow-ups with automatic 30-day rebooks",
  },
  gyms: {
    slug: "gyms",
    label: "Gyms & Fitness Studios",
    headline: "Keep trial leads and members coming back every week",
    subheadline: "Capture every walk-in enquiry and trial visitor with a single QR scan — zero manual registers, full WhatsApp retention automation.",
    hook: "FREE 3-day buddy pass / 10% renewal reward",
    placements: ["Front desk check-in", "Locker room mirror", "Trial pass flyer"],
    automations: [
      "Instant Trial Pass & Welcome message",
      "21-Day Inactive Member motivation nudge",
      "New group class & transformation batch drops",
      "Renewal reminder with single-use discount code",
      "Zero duplicate sends with BullMQ idempotency",
    ],
    typicalLift: "Convert walk-in enquiries before they go cold",
  },
  bakeries: {
    slug: "bakeries",
    label: "Bakeries & Sweet Shops",
    headline: "Own the celebration calendar in your neighborhood",
    subheadline: "Turn cake boxes and counter visits into year-round birthday, anniversary, and festival pre-orders over WhatsApp.",
    hook: "10% OFF your next celebration cake",
    placements: ["Counter display stand", "Cake box sticker", "Festival pre-order poster"],
    automations: [
      "Birthday Cake reminder sent 7 days in advance",
      "Anniversary celebration offer automation",
      "Festival hamper pre-order broadcasts",
      "New pastry & seasonal flavor launch alerts",
      "Atomic cashier coupon redemption screen",
    ],
    typicalLift: "Never miss a customer's birthday cake order again",
  },
  retail: {
    slug: "retail",
    label: "Retail & Apparel",
    headline: "Turn one-time shoppers into loyal VIP buyers",
    subheadline: "Build an owned WhatsApp customer list directly from your billing counter and bag tags — no expensive ad retargeting required.",
    hook: "₹200 OFF your next bill above ₹999",
    placements: ["Billing desk acrylic stand", "Shopping bag tag", "Trial room mirror"],
    automations: [
      "Welcome shopping voucher issued in seconds",
      "New arrival & festive VIP collection drops",
      "45-Day Win-back offer for lapsed shoppers",
      "Granular DPDP consent & instant STOP opt-out",
      "Verified Campaign Sales dashboard",
    ],
    typicalLift: "Measure exact ₹ revenue generated per WhatsApp drop",
  },
};

export function generateStaticParams() {
  return Object.keys(VERTICALS).map((industry) => ({ industry }));
}

export default async function VerticalLandingPage({
  params,
}: {
  params: Promise<{ industry: string }>;
}) {
  const { industry } = await params;
  const content = VERTICALS[industry];
  if (!content) notFound();

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link href="/"><BrandLogo size="sm" /></Link>
          <div className="flex items-center gap-2">
            <Link href="/join/coffee-corner/table-01">
              <Button variant="outline" size="sm">Live QR Demo</Button>
            </Link>
            <Link href="/#book-demo">
              <Button size="sm">Book a Free Demo</Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-10 px-4 py-14">
        <section className="space-y-4 text-center">
          <Badge variant="outline" className="gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-primary" /> Built for {content.label}
          </Badge>
          <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
            {content.headline}
          </h1>
          <p className="mx-auto max-w-2xl text-base text-muted-foreground sm:text-lg">
            {content.subheadline}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link href="/#book-demo">
              <Button size="lg" className="gap-2">
                Get Custom Quote & Live Demo <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <Link href="/join/coffee-corner/table-01">
              <Button size="lg" variant="outline" className="gap-2">
                <QrCode className="h-4 w-4" /> Try Customer QR Form
              </Button>
            </Link>
          </div>
          <p className="text-xs text-muted-foreground">
            Custom pricing tailored to your branches, footfall & managed campaign needs. No rigid public tiers.
          </p>
        </section>

        <section className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <QrCode className="h-5 w-5 text-primary" /> High-Converting QR Placements
              </CardTitle>
              <CardDescription>Suggested hook: &ldquo;{content.hook}&rdquo;</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 text-sm">
              {content.placements.map((item) => (
                <div key={item} className="flex items-center gap-2 rounded-lg border px-3 py-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{item}</span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <MessageSquare className="h-5 w-5 text-primary" /> Ready-Made WhatsApp Automations
              </CardTitle>
              <CardDescription>DPDP consent-safe & Meta quality-rating protected</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 text-sm">
              {content.automations.map((item) => (
                <div key={item} className="flex items-start gap-2 rounded-lg border px-3 py-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span>{item}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>

        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="flex flex-col items-center justify-between gap-4 py-6 text-center sm:flex-row sm:text-left">
            <div className="space-y-1">
              <p className="flex items-center justify-center gap-1.5 text-sm font-semibold text-primary sm:justify-start">
                <TrendingUp className="h-4 w-4" /> Verified Campaign Revenue
              </p>
              <p className="text-sm text-muted-foreground">{content.typicalLift}.</p>
            </div>
            <Link href="/#book-demo">
              <Button>Book Walk-In / Video Demo</Button>
            </Link>
          </CardContent>
        </Card>

        <footer className="flex flex-wrap justify-center gap-4 border-t pt-6 text-xs text-muted-foreground">
          {Object.values(VERTICALS).map((v) => (
            <Link key={v.slug} href={`/for/${v.slug}`} className="hover:text-primary hover:underline">
              {v.label}
            </Link>
          ))}
        </footer>
      </main>
    </div>
  );
}
