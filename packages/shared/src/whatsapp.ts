import type { MessageCategory } from "./types.js";

export type MetaErrorAction =
  | "retry_backoff"
  | "delay_10m"
  | "skip_meta_cap"
  | "fail_permanent"
  | "pause_tenant_auth";

export interface ClassifiedMetaError {
  action: MetaErrorAction;
  status: "failed" | "skipped_meta_cap";
  reason: string;
}

/**
 * Classifies Meta WhatsApp Cloud API errors so workers never retry permanent
 * or ecosystem-cap rejections (protecting quality rating & avoiding retry storms).
 */
export function classifyMetaError(errorCode: number | string | null, httpStatus?: number): ClassifiedMetaError {
  const code = errorCode !== null ? Number(errorCode) : NaN;

  if (code === 131049) {
    return {
      action: "skip_meta_cap",
      status: "skipped_meta_cap",
      reason: "Meta ecosystem engagement cap reached for this user; do not retry",
    };
  }
  if (code === 131056) {
    return {
      action: "delay_10m",
      status: "failed",
      reason: "Pair rate limit reached; delay 10 minutes",
    };
  }
  if (code === 190) {
    return {
      action: "pause_tenant_auth",
      status: "failed",
      reason: "Meta access token expired or revoked; tenant bulk queue paused",
    };
  }
  if (code === 131047) {
    return {
      action: "fail_permanent",
      status: "failed",
      reason: "24-hour customer service window closed; approved template required",
    };
  }
  if (code === 131026) {
    return {
      action: "fail_permanent",
      status: "failed",
      reason: "Recipient undeliverable or not registered on WhatsApp",
    };
  }
  if (code === 130429 || httpStatus === 429 || (httpStatus !== undefined && httpStatus >= 500)) {
    return {
      action: "retry_backoff",
      status: "failed",
      reason: "Transient Meta rate limit or server error; retrying with backoff",
    };
  }

  return {
    action: "fail_permanent",
    status: "failed",
    reason: `Unrecoverable Meta error${Number.isFinite(code) ? ` (${code})` : ""}`,
  };
}

export const OPT_OUT_KEYWORDS = new Set([
  "STOP",
  "STOP ALL",
  "STOPALL",
  "UNSUBSCRIBE",
  "OPTOUT",
  "OPT OUT",
  "CANCEL",
]);

export function isOptOutMessage(text: string | null | undefined): boolean {
  if (!text) return false;
  const normalized = text.trim().replace(/[.!,]+$/g, "").replace(/\s+/g, " ").toUpperCase();
  return OPT_OUT_KEYWORDS.has(normalized);
}

/**
 * Mode B: WhatsApp-First Join deep-link builder & parser.
 * Format: JOIN:<businessSlug>:<qrSlug>
 */
export function buildWhatsAppJoinLink(displayPhoneOrWaId: string, businessSlug: string, qrSlug: string): string {
  const digits = displayPhoneOrWaId.replace(/\D/g, "");
  const text = encodeURIComponent(`JOIN:${businessSlug}:${qrSlug}`);
  return `https://wa.me/${digits}?text=${text}`;
}

export function parseWhatsAppJoinCode(
  text: string | null | undefined
): { businessSlug: string; qrSlug: string } | null {
  if (!text) return null;
  const match = text.trim().match(/^JOIN[:\s-]+([a-z0-9-]+)[:\s-]+([a-z0-9-]+)$/i);
  if (!match) return null;
  return {
    businessSlug: match[1].toLowerCase(),
    qrSlug: match[2].toLowerCase(),
  };
}

/**
 * Reference India Meta per-message rate snapshot (paise, excluding GST).
 * Used strictly for internal cost estimation — never assumed fixed.
 */
export const ESTIMATED_INDIA_RATE_PAISE: Record<MessageCategory, number> = {
  marketing: 86,      // ~₹0.86 per delivered marketing message
  utility: 12,        // ~₹0.115 per utility message
  authentication: 12, // ~₹0.115 per auth message
  service: 0,         // Free inside customer-initiated 24h window
};

export function estimateMessageCostPaise(category: MessageCategory, isFreeServiceWindow: boolean): number {
  if (isFreeServiceWindow) return 0;
  return ESTIMATED_INDIA_RATE_PAISE[category] ?? 0;
}
