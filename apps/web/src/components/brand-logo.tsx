import Link from "next/link";
import { QrCode } from "lucide-react";

export function BrandLogo({ size = "md" }: { size?: "sm" | "md" }) {
  const dim = size === "sm" ? "h-7 w-7" : "h-9 w-9";
  const text = size === "sm" ? "text-base" : "text-lg";
  return (
    <span className="inline-flex items-center gap-2 font-bold tracking-tight text-foreground">
      <span className={`${dim} inline-flex items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm`}>
        <QrCode className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} />
      </span>
      <span className={text}>
        Qr<span className="text-primary">Pulse</span>
      </span>
    </span>
  );
}

export function PoweredByFooter() {
  return (
    <div className="mt-6 space-y-1.5 text-center text-xs text-muted-foreground">
      <div>
        <Link href="/?ref=qr_footer" className="inline-flex items-center gap-1 hover:text-primary transition-colors">
          Powered by <strong className="font-semibold text-foreground">QrPulse</strong> — Grow repeat visits
        </Link>
      </div>
      <div className="flex justify-center gap-3 text-[11px]">
        <Link href="/privacy" className="hover:text-primary hover:underline">Privacy Notice</Link>
        <span>·</span>
        <Link href="/terms" className="hover:text-primary hover:underline">Terms</Link>
      </div>
    </div>
  );
}
