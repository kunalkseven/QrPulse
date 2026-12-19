import crypto from "node:crypto";
import type { SendResult, SendTemplateInput, SendTextInput, SyncedTemplate, WhatsAppProvider } from "./types.js";

/**
 * Local development & walk-in demo provider.
 * Never blocks onboarding or testing when Meta Business Verification is pending.
 */
export class MockWhatsAppProvider implements WhatsAppProvider {
  readonly mode = "mock" as const;

  async sendTemplate(input: SendTemplateInput): Promise<SendResult> {
    const wamid = `wamid.mock_${crypto.randomBytes(8).toString("hex")}`;
    console.info(
      `[MockWhatsApp] template=${input.templateName} to=${input.toWaId} params=${JSON.stringify(input.bodyParameters)} wamid=${wamid}`
    );
    return { ok: true, wamid, httpStatus: 200 };
  }

  async sendServiceText(input: SendTextInput): Promise<SendResult> {
    const wamid = `wamid.mock_svc_${crypto.randomBytes(8).toString("hex")}`;
    console.info(`[MockWhatsApp] service_text to=${input.toWaId} wamid=${wamid} text="${input.text.slice(0, 80)}"`);
    return { ok: true, wamid, httpStatus: 200 };
  }

  async syncTemplates(_wabaId: string, _accessToken: string): Promise<SyncedTemplate[]> {
    return [
      {
        metaTemplateId: "mock_tpl_welcome",
        metaName: "welcome_reward_v1",
        language: "en",
        category: "marketing",
        status: "approved",
        bodyText: "Hi {{1}}! Welcome to {{2}}. Here is your reward: {{3}}. Show code {{4}} at the counter to redeem.",
        componentsJson: [],
      },
      {
        metaTemplateId: "mock_tpl_birthday",
        metaName: "birthday_offer_v1",
        language: "en",
        category: "marketing",
        status: "approved",
        bodyText: "Happy Birthday {{1}}! Celebrate at {{2}} with {{3}}. Use code {{4}} valid until {{5}}.",
        componentsJson: [],
      },
    ];
  }

  async exchangeEmbeddedSignupCode(code: string): Promise<{ accessToken: string; expiresIn?: number }> {
    return {
      accessToken: `mock_token_${code.slice(0, 12)}`,
      expiresIn: 60 * 60 * 24 * 60,
    };
  }
}
