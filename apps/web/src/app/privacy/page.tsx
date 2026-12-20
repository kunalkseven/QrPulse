import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4">
          <Link href="/"><BrandLogo size="sm" /></Link>
          <Link href="/terms" className="text-sm font-medium text-primary hover:underline">
            Terms of Service
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10">
        <Card>
          <CardHeader>
            <CardTitle className="text-2xl">Privacy Notice (India DPDP Act Draft)</CardTitle>
            <p className="text-xs text-muted-foreground">
              Last updated: December 2026 · Jurisdiction: India (Digital Personal Data Protection Act, 2023)
            </p>
          </CardHeader>
          <CardContent className="space-y-6 text-sm leading-relaxed text-muted-foreground">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <strong>Draft Notice:</strong> This is a template for informational purposes. Consult with a qualified
              attorney for legal advice specific to your situation, and replace bracketed placeholders before paid launch.
            </div>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-foreground">1. Who We Are &amp; Data Roles</h2>
              <p>
                <strong>QrPulse</strong> (operated by <strong>[Legal Entity Name]</strong>,{" "}
                <strong>[Registered Business Address, India]</strong>) provides QR-based customer registration,
                consent logging, coupon redemption, and automated WhatsApp messaging tools for participating local
                businesses (&ldquo;Merchants&rdquo;).
              </p>
              <p>
                When you scan a Merchant&apos;s billing-counter QR code, that <strong>Merchant</strong> is the{" "}
                <strong>Data Fiduciary</strong> for your customer profile, and <strong>QrPulse</strong> acts as the{" "}
                <strong>Data Processor</strong> on the Merchant&apos;s instructions.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-foreground">2. Personal Data Collected</h2>
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>Required on Step 1</strong>: Your name, WhatsApp mobile number (normalized to E.164 / WhatsApp ID), and your explicit consent timestamp &amp; wording version.</li>
                <li><strong>Optional (Step 2)</strong>: Date of birth (month/day), anniversary (month/day), and favorite product/service category.</li>
                <li><strong>Usage &amp; Redemption</strong>: Coupon codes issued and redeemed, visit counts, and delivery status of WhatsApp messages.</li>
                <li><strong>Security Metadata</strong>: Hashed IP address and browser user-agent recorded alongside consent proof.</li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-foreground">3. Purpose &amp; Consent Basis</h2>
              <p>
                We process your WhatsApp number strictly based on your <strong>explicit, unchecked-by-default consent</strong>{" "}
                to deliver welcome rewards, birthday/anniversary offers, weekly specials, or comeback reminders from the
                specific Merchant whose QR code you scanned. We do not sell your phone number to third parties.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-foreground">4. Sub-Processors &amp; Infrastructure</h2>
              <p>
                To operate QrPulse reliably, data is processed by infrastructure providers including Supabase
                (PostgreSQL, Auth, Storage), Redis/BullMQ queue workers, Meta Platforms (WhatsApp Business Cloud API),
                Vercel (web hosting), Railway (API hosting), and Razorpay (merchant B2B billing only).
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-foreground">5. Your Rights (Opt-Out, Preferences &amp; Erasure)</h2>
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>Instant WhatsApp Opt-Out</strong>: Reply <code>STOP</code>, <code>UNSUBSCRIBE</code>, or <code>OPTOUT</code> on WhatsApp anytime to halt all promotional messages immediately.</li>
                <li><strong>Granular Preferences</strong>: Use your personal <code>/preferences/&lt;token&gt;</code> link to toggle individual message categories (offers, birthday, anniversary, new launches, weekly updates).</li>
                <li><strong>Correction &amp; Erasure</strong>: Contact the Merchant or our Grievance Officer to request data export or anonymization (right to erasure). Note: immutable consent withdrawal logs are retained solely as proof of compliance.</li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold text-foreground">6. Grievance Officer (DPDP Act)</h2>
              <p>
                Name: <strong>[Grievance Officer Name]</strong> · Email:{" "}
                <strong>[grievance@yourdomain.in]</strong> · Phone: <strong>[+91-XXXXXXXXXX]</strong>
              </p>
            </section>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
