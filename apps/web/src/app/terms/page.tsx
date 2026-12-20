import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function TermsOfServicePage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4">
          <Link href="/"><BrandLogo size="sm" /></Link>
          <Link href="/privacy" className="text-sm font-medium text-primary hover:underline">
            Privacy Notice
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10">
        <Card>
          <CardHeader>
            <CardTitle className="text-2xl">Terms of Service (Draft)</CardTitle>
            <p className="text-xs text-muted-foreground">
              Last updated: December 2026 · Governing Law: [City, State, India]
            </p>
          </CardHeader>
          <CardContent className="space-y-6 text-sm leading-relaxed text-muted-foreground">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <strong>Draft Notice:</strong> This is a template for informational purposes. Consult with a qualified
              attorney for legal advice specific to your situation, and replace bracketed placeholders before paid launch.
            </div>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-foreground">1. Service Scope</h2>
              <p>
                <strong>QrPulse</strong> (operated by <strong>[Legal Entity Name]</strong>) provides Merchants with
                QR-based customer database capture, DPDP-aware consent logging, coupon redemption tracking, and
                WhatsApp Cloud API retention automation under custom negotiated service contracts.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-foreground">2. Merchant Responsibilities &amp; Meta Policy</h2>
              <ul className="list-disc space-y-1 pl-5">
                <li>Merchants must obtain explicit customer consent before sending promotional WhatsApp messages and must never upload unconsented third-party phone lists.</li>
                <li>Merchants must comply with Meta&apos;s WhatsApp Business Messaging Policy and Commerce Policy. QrPulse may automatically pause bulk campaigns if a WABA quality rating drops to <code>RED</code> or if tokens expire.</li>
                <li>Rewards and coupons shown on QR standees are fulfilled solely by the issuing Merchant.</li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-foreground">3. Custom Fees, WhatsApp Pass-Through &amp; Taxes</h2>
              <p>
                Setup fees, monthly/quarterly/annual managed retainers, usage limits, and Meta WhatsApp conversation
                pass-through charges are governed by each Merchant&apos;s signed custom contract and generated invoices,
                plus applicable GST.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-foreground">4. Limitation of Liability</h2>
              <p>
                To the maximum extent permitted by law, QrPulse is not liable for Meta template rejections, WABA rate
                limits, carrier delivery delays, or indirect/consequential damages. Total aggregate liability is capped
                at the fees paid by the Merchant in the preceding <strong>[3 months]</strong>.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-foreground">5. Contact</h2>
              <p>
                Legal &amp; billing inquiries: <strong>[legal@yourdomain.in]</strong> ·{" "}
                <strong>[Registered Business Address, India]</strong>
              </p>
            </section>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
