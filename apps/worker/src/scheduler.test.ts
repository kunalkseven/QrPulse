import { encryptSecret, getLocalDateParts, parseEncryptionKeyRing } from "@qrpulse/shared";
import { describe, expect, it, vi } from "vitest";
import {
  parseOffsetDays,
  processAutomationTick,
  shouldRunWeeklyCron,
} from "./processors/automation-planner.js";
import { processCampaignFanout } from "./processors/campaign-fanout.js";
import { processMessageDispatch } from "./processors/message-dispatch.js";
import { formatOwnerDigestText, shouldSendOwnerDigestNow } from "./processors/owner-digest.js";

describe("@qrpulse/worker schedulers", () => {
  it("parses birthday offsets and evaluates weekly cron & Monday 10 AM digest windows", () => {
    expect(parseOffsetDays({})).toEqual([-7, 0, 3]);
    expect(parseOffsetDays({ offsetsDays: [-7, 0] })).toEqual([-7, 0]);
    expect(parseOffsetDays({ offsetDays: 3 })).toEqual([3]);

    // 2026-12-21T04:30:00Z = Monday 10:00 IST
    const mon10Ist = getLocalDateParts(new Date("2026-12-21T04:30:00Z"), "Asia/Kolkata");
    expect(
      shouldSendOwnerDigestNow({ enabled: true, whatsappPhoneE164: "+919876543210", dayOfWeek: 1, timeLocal: "10:00" }, mon10Ist)
    ).toBe(true);
    expect(
      shouldSendOwnerDigestNow({ enabled: false, whatsappPhoneE164: "+919876543210", dayOfWeek: 1, timeLocal: "10:00" }, mon10Ist)
    ).toBe(false);

    // 2026-12-25T06:30:00Z = Friday 12:00 IST
    const fri12Ist = getLocalDateParts(new Date("2026-12-25T06:30:00Z"), "Asia/Kolkata");
    expect(shouldRunWeeklyCron({ dayOfWeek: 5, timeLocal: "12:00" }, fri12Ist)).toBe(true);
    expect(shouldRunWeeklyCron({ dayOfWeek: 5, timeLocal: "15:00" }, fri12Ist)).toBe(false);

    const text = formatOwnerDigestText({
      businessName: "The Coffee Corner",
      weekKey: "2026-W52",
      newCustomers: 34,
      totalCustomers: 1248,
      couponsRedeemed: 18,
      verifiedRevenuePaise: 950_000,
      messagesSent: 120,
      freeWindowMessages: 45,
      estimatedMetaCostPaise: 6450,
      topQrLabel: "Table 01",
    });
    expect(text).toContain("The Coffee Corner");
    expect(text).toContain("+34");
    expect(text).toContain("9,500");
    expect(text).toContain("Table 01");
  });

  it("enqueues Feb 29 birthday on Feb 28 in non-leap year 2026 with deterministic idempotency key", async () => {
    const enqueuedKeys: string[] = [];
    const pool = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes("FROM public.automations")) {
          return {
            rows: [
              {
                id: "auto-1",
                business_id: "biz-1",
                business_name: "The Coffee Corner",
                branch_id: "br-1",
                timezone: "Asia/Kolkata",
                messaging_policy: { quietHoursStart: "20:30", quietHoursEnd: "10:00", promoCooldownDays: 4 },
                quality_rating: "GREEN",
                name: "Birthday",
                trigger_type: "birthday",
                trigger_config: { offsetsDays: [-7, 0, 3] },
                coupon_config: {},
                template_id: null,
                template_meta_name: "birthday_reward_v1",
                template_language: "en",
                template_category: "marketing",
                template_status: "approved",
              },
            ],
          };
        }
        if (sql.includes("FROM public.customers")) {
          return {
            rows: [{ id: "cust-leap", name: "Asha", wa_id: "919876543210", dob_month: 2, dob_day: 29, anniversary_month: null, anniversary_day: null }],
          };
        }
        return { rows: [] };
      }),
    };

    const summary = await processAutomationTick(
      {
        pool: pool as never,
        enqueueBulk: async (job) => {
          enqueuedKeys.push(job.idempotencyKey);
        },
      },
      { at: new Date("2026-02-28T06:00:00Z") } // 11:30 IST on Feb 28, 2026
    );

    expect(summary.jobsEnqueued).toBe(1);
    expect(enqueuedKeys).toEqual(["birthday:biz-1:cust-leap:2026:d0"]);
  });

  it("auto-pauses campaign fan-out when WhatsApp quality rating is RED", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const pool = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("FROM public.campaigns")) {
          return {
            rows: [
              {
                id: "camp-1",
                business_id: "biz-1",
                business_name: "Cafe",
                branch_id: null,
                timezone: "Asia/Kolkata",
                messaging_policy: {},
                quality_rating: "RED",
                status: "draft",
                audience_filter: {},
                variable_values: {},
                coupon_config: {},
                template_id: null,
                template_meta_name: null,
                template_language: null,
                template_category: "marketing",
              },
            ],
          };
        }
        return { rows: [] };
      }),
    };

    const result = await processCampaignFanout(
      { pool: pool as never, enqueueBulk: vi.fn() },
      { campaignId: "camp-1", businessId: "biz-1" }
    );
    expect(result.status).toBe("paused");
    expect(result.enqueued).toBe(0);
    expect(queries.some((q) => q.sql.includes("SET status = 'paused'"))).toBe(true);
  });

  it("uses platformFallback WABA when business has no dedicated Meta token, and prefers dedicated when set", async () => {
    const keyRing = parseEncryptionKeyRing("k1:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
    const sentInputs: Array<{ phoneNumberId: string; accessToken: string }> = [];
    const mockMetaProvider = {
      mode: "meta" as const,
      sendTemplate: vi.fn(async (input) => {
        sentInputs.push({ phoneNumberId: input.phoneNumberId, accessToken: input.accessToken });
        return { ok: true, wamid: "wamid.1" };
      }),
      sendServiceText: vi.fn(),
      syncTemplates: vi.fn(),
      exchangeEmbeddedSignupCode: vi.fn(),
    };

    const makePool = (phoneNumberId: string | null, accessTokenEnc: string | null) => ({
      query: vi.fn(async (sql: string) => {
        if (sql.includes("FROM public.businesses b")) {
          return {
            rows: [
              {
                timezone: "Asia/Kolkata",
                messaging_policy: {},
                wa_mode: "mock",
                phone_number_id: phoneNumberId,
                access_token_enc: accessTokenEnc,
                quality_rating: "GREEN",
                wa_status: "connected",
              },
            ],
          };
        }
        return { rows: [] };
      }),
    });

    const job = {
      data: {
        kind: "template" as const,
        businessId: "biz-1",
        customerId: null,
        idempotencyKey: "k-1",
        toWaId: "919876543210",
        category: "utility" as const,
        isFreeServiceWindow: false,
        isPromotional: false,
      },
    };

    // 1. Platform fallback when business has no dedicated WABA
    await processMessageDispatch(job as never, {
      pool: makePool(null, null) as never,
      provider: mockMetaProvider,
      keyRing,
      platformFallback: { phoneNumberId: "plat-phone-1", accessToken: "plat-tok-1" },
    });

    // 2. Dedicated WABA overrides platform fallback
    const dedicatedEnc = encryptSecret("ded-tok-2", "k1", keyRing);
    await processMessageDispatch(job as never, {
      pool: makePool("ded-phone-2", dedicatedEnc) as never,
      provider: mockMetaProvider,
      keyRing,
      platformFallback: { phoneNumberId: "plat-phone-1", accessToken: "plat-tok-1" },
    });

    expect(sentInputs).toEqual([
      { phoneNumberId: "plat-phone-1", accessToken: "plat-tok-1" },
      { phoneNumberId: "ded-phone-2", accessToken: "ded-tok-2" },
    ]);
  });
});
