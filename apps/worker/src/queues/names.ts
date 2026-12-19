import type { MessageCategory } from "@qrpulse/shared";

export const QUEUE_NAMES = {
  TRANSACTIONAL: "qrpulse-transactional",
  BULK: "qrpulse-bulk",
  SCHEDULER: "qrpulse-scheduler",
} as const;

export interface DispatchMessageJob {
  kind: "template" | "service_text";
  businessId: string;
  customerId: string | null;
  campaignId?: string | null;
  automationId?: string | null;
  templateId?: string | null;
  idempotencyKey: string;
  toWaId: string;
  templateName?: string;
  languageCode?: string;
  bodyParameters?: string[];
  serviceText?: string;
  category: MessageCategory;
  isFreeServiceWindow: boolean;
  isPromotional: boolean;
  requiredConsent?: "offers" | "birthday" | "anniversary" | "new_launches" | "weekly_updates";
}

export type SchedulerJob =
  | {
      kind: "automation_tick";
      atIso?: string;
      businessId?: string;
    }
  | {
      kind: "owner_digest";
      atIso?: string;
      businessId?: string;
      force?: boolean;
    }
  | {
      kind: "campaign_fanout";
      campaignId: string;
      businessId: string;
    };
