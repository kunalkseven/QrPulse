import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "QrPulse — QR Customer Retention & WhatsApp Automation",
  description:
    "Turn walk-in customers into repeat buyers automatically with dynamic QR codes, DPDP-safe CRM, and managed WhatsApp marketing.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
