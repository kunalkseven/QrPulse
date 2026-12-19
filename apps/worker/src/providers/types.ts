import type { MessageCategory } from "@qrpulse/shared";

export interface SendTemplateInput {
  phoneNumberId: string;
  accessToken: string;
  toWaId: string;
  templateName: string;
  languageCode: string;
  bodyParameters: string[];
}

export interface SendTextInput {
  phoneNumberId: string;
  accessToken: string;
  toWaId: string;
  text: string;
}

export interface SendResult {
  ok: boolean;
  wamid?: string;
  errorCode?: string | number | null;
  httpStatus?: number;
  errorMessage?: string;
}

export interface SyncedTemplate {
  metaTemplateId: string;
  metaName: string;
  language: string;
  category: MessageCategory;
  status: "pending" | "approved" | "rejected" | "paused";
  bodyText: string;
  componentsJson: unknown[];
}

export interface WhatsAppProvider {
  readonly mode: "mock" | "meta";
  sendTemplate(input: SendTemplateInput): Promise<SendResult>;
  sendServiceText(input: SendTextInput): Promise<SendResult>;
  syncTemplates(wabaId: string, accessToken: string): Promise<SyncedTemplate[]>;
  exchangeEmbeddedSignupCode(code: string): Promise<{
    accessToken: string;
    expiresIn?: number;
  }>;
}
