import type { MessageCategory } from "@qrpulse/shared";
import type { SendResult, SendTemplateInput, SendTextInput, SyncedTemplate, WhatsAppProvider } from "./types.js";

export interface MetaCloudConfig {
  graphApiVersion: string;
  appId?: string;
  appSecret?: string;
}

interface GraphErrorBody {
  error?: { code?: number; message?: string };
}

/**
 * Direct Meta WhatsApp Cloud API provider (Graph API v21+).
 */
export class MetaCloudProvider implements WhatsAppProvider {
  readonly mode = "meta" as const;
  private readonly baseUrl: string;

  constructor(private readonly config: MetaCloudConfig) {
    this.baseUrl = `https://graph.facebook.com/${config.graphApiVersion || "v21.0"}`;
  }

  async sendTemplate(input: SendTemplateInput): Promise<SendResult> {
    const payload = {
      messaging_product: "whatsapp",
      to: input.toWaId,
      type: "template",
      template: {
        name: input.templateName,
        language: { code: input.languageCode },
        components:
          input.bodyParameters.length > 0
            ? [
                {
                  type: "body",
                  parameters: input.bodyParameters.map((text) => ({ type: "text", text })),
                },
              ]
            : [],
      },
    };

    return this.postMessage(input.phoneNumberId, input.accessToken, payload);
  }

  async sendServiceText(input: SendTextInput): Promise<SendResult> {
    const payload = {
      messaging_product: "whatsapp",
      to: input.toWaId,
      type: "text",
      text: { body: input.text, preview_url: false },
    };
    return this.postMessage(input.phoneNumberId, input.accessToken, payload);
  }

  private async postMessage(phoneNumberId: string, accessToken: string, payload: unknown): Promise<SendResult> {
    const response = await fetch(`${this.baseUrl}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = (await response.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
    } & GraphErrorBody;

    if (!response.ok) {
      return {
        ok: false,
        httpStatus: response.status,
        errorCode: data.error?.code ?? null,
        errorMessage: data.error?.message ?? `Meta HTTP ${response.status}`,
      };
    }

    return {
      ok: true,
      httpStatus: response.status,
      wamid: data.messages?.[0]?.id,
    };
  }

  async syncTemplates(wabaId: string, accessToken: string): Promise<SyncedTemplate[]> {
    const url = `${this.baseUrl}/${wabaId}/message_templates?fields=id,name,language,category,status,components&limit=100`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!response.ok) {
      const err = (await response.json().catch(() => ({}))) as GraphErrorBody;
      throw new Error(err.error?.message ?? `Failed to sync templates (HTTP ${response.status})`);
    }

    const body = (await response.json()) as {
      data?: Array<{
        id: string;
        name: string;
        language: string;
        category: string;
        status: string;
        components?: Array<{ type: string; text?: string }>;
      }>;
    };

    const normalizeStatus = (s: string): SyncedTemplate["status"] => {
      const up = s.toUpperCase();
      if (up === "APPROVED") return "approved";
      if (up === "REJECTED") return "rejected";
      if (up === "PAUSED" || up === "DISABLED") return "paused";
      return "pending";
    };

    const normalizeCategory = (c: string): MessageCategory => {
      const low = c.toLowerCase();
      if (low === "utility" || low === "authentication" || low === "service") return low;
      return "marketing";
    };

    return (body.data ?? []).map((tpl) => {
      const bodyComp = tpl.components?.find((c) => c.type.toUpperCase() === "BODY");
      return {
        metaTemplateId: tpl.id,
        metaName: tpl.name,
        language: tpl.language,
        category: normalizeCategory(tpl.category),
        status: normalizeStatus(tpl.status),
        bodyText: bodyComp?.text ?? "",
        componentsJson: tpl.components ?? [],
      };
    });
  }

  async exchangeEmbeddedSignupCode(code: string): Promise<{ accessToken: string; expiresIn?: number }> {
    if (!this.config.appId || !this.config.appSecret) {
      throw new Error("META_APP_ID and META_APP_SECRET are required for Embedded Signup");
    }
    const url = new URL(`${this.baseUrl}/oauth/access_token`);
    url.searchParams.set("client_id", this.config.appId);
    url.searchParams.set("client_secret", this.config.appSecret);
    url.searchParams.set("code", code);

    const response = await fetch(url);
    const data = (await response.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
    } & GraphErrorBody;

    if (!response.ok || !data.access_token) {
      throw new Error(data.error?.message ?? "Failed to exchange Meta Embedded Signup code");
    }

    return { accessToken: data.access_token, expiresIn: data.expires_in };
  }
}
