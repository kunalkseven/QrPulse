export type PlatformRole = "super_admin" | "ops_manager" | null;
export type MembershipRole = "owner" | "manager" | "staff" | "cashier";

export type IndustryPresetKey =
  | "restaurant_cafe"
  | "salon_spa"
  | "gym_fitness"
  | "bakery_sweetshop"
  | "retail_apparel"
  | "other";

export type QrMode = "web_form" | "whatsapp_first";
export type QrPlacement = "table" | "counter" | "packaging" | "poster" | "bill";

export type ConsentPurpose =
  | "offers"
  | "birthday"
  | "anniversary"
  | "new_launches"
  | "weekly_updates"
  | "all";

export type WhatsAppProviderMode = "mock" | "sandbox" | "embedded_signup";
export type WhatsAppQualityRating = "GREEN" | "YELLOW" | "RED" | "UNKNOWN";
export type WhatsAppAccountStatus = "disconnected" | "pending" | "connected" | "restricted";

export type MessageCategory = "marketing" | "utility" | "authentication" | "service";
export type MessageStatus =
  | "queued"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "skipped"
  | "skipped_meta_cap"
  | "skipped_cooldown"
  | "skipped_sunset";

export type AutomationTriggerType =
  | "customer_registered"
  | "birthday"
  | "anniversary"
  | "weekly_cron"
  | "inactive_days"
  | "tag_added";

export type BillingCycle = "monthly" | "quarterly" | "annual";
export type ContractStatus = "draft" | "active" | "paused" | "ended";
export type InvoiceStatus = "draft" | "sent" | "partially_paid" | "paid" | "overdue" | "void";
export type PaymentMethod = "razorpay" | "upi" | "neft" | "cash" | "card";
export type ServiceRequestType = "onboarding" | "qr_design" | "qr_print" | "campaign_dfy" | "support";
export type ServiceRequestStatus = "open" | "in_progress" | "awaiting_client" | "completed" | "cancelled";

export interface OnboardingState {
  profileDone: boolean;
  docsSubmitted: boolean;
  cleanPhoneReady: boolean;
  wabaConnected: boolean;
  templatesApproved: boolean;
  qrPrinted: boolean;
  first50Customers: boolean;
}

export interface MessagingPolicy {
  quietHoursStart: string; // HH:mm in business timezone
  quietHoursEnd: string;   // HH:mm in business timezone
  promoCooldownDays: number;
  maxMonthlyPromosPerCustomer: number;
  sunsetAfterInactiveDays: number;
  autoPausedReason: string | null;
}

export interface OwnerDigestConfig {
  enabled: boolean;
  whatsappPhoneE164: string | null;
  dayOfWeek: number; // 0 = Sunday, 1 = Monday
  timeLocal: string; // HH:mm
}

export const CURRENT_CONSENT_WORDING_VERSION = "v1.0-2026-12";

export function buildConsentWording(businessName: string): string {
  return `I agree to receive promotional WhatsApp messages from ${businessName}, including offers, birthday rewards, new launches, and updates. I can unsubscribe anytime by replying STOP.`;
}

export const DEFAULT_ONBOARDING_STATE: OnboardingState = {
  profileDone: true,
  docsSubmitted: false,
  cleanPhoneReady: false,
  wabaConnected: false,
  templatesApproved: false,
  qrPrinted: false,
  first50Customers: false,
};

export const DEFAULT_MESSAGING_POLICY: MessagingPolicy = {
  quietHoursStart: "20:30",
  quietHoursEnd: "10:00",
  promoCooldownDays: 4,
  maxMonthlyPromosPerCustomer: 6,
  sunsetAfterInactiveDays: 90,
  autoPausedReason: null,
};
