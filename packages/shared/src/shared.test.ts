import { describe, expect, it } from "vitest";
import crypto from "node:crypto";
import {
  buildWhatsAppJoinLink,
  calculateInvoiceTotals,
  classifyMetaError,
  createCampaignSchema,
  createServiceRequestSchema,
  decryptSecret,
  encryptSecret,
  estimateMessageCostPaise,
  formatInrFromPaise,
  generateCouponCode,
  getLocalDateParts,
  getQuietHoursDelayMs,
  isInQuietHours,
  isOptOutMessage,
  isUnengagedForSunset,
  isWithinPromoCooldown,
  joinStep1Schema,
  matchesRecurringDateOffset,
  normalizePhone,
  parseEncryptionKeyRing,
  parseWhatsAppJoinCode,
  resolveBirthdayForYear,
  verifyHmacSha256,
} from "./index.js";

describe("@qrpulse/shared", () => {
  it("normalizes Indian & international phone numbers into E.164 and wa_id", () => {
    expect(normalizePhone("9876543210")).toEqual({ phoneE164: "+919876543210", waId: "919876543210" });
    expect(normalizePhone("+91 98765-43210")).toEqual({ phoneE164: "+919876543210", waId: "919876543210" });
    expect(normalizePhone("09876543210")).toEqual({ phoneE164: "+919876543210", waId: "919876543210" });
    expect(normalizePhone("+14155552671")).toEqual({ phoneE164: "+14155552671", waId: "14155552671" });
    expect(() => normalizePhone("123")).toThrow();
  });

  it("encrypts and decrypts secrets across key versions", () => {
    const k1 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const k2 = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
    const ring = parseEncryptionKeyRing(`k1:${k1},k2:${k2}`);
    const encV1 = encryptSecret("EAAG-secret-token", "k1", ring);
    expect(encV1.startsWith("k1:")).toBe(true);
    expect(decryptSecret(encV1, ring)).toBe("EAAG-secret-token");
    const encV2 = encryptSecret("new-token", "k2", ring);
    expect(decryptSecret(encV2, ring)).toBe("new-token");
  });

  it("verifies HMAC-SHA256 webhook signatures safely", () => {
    const body = Buffer.from(JSON.stringify({ hello: "world" }));
    const secret = "meta_app_secret";
    const sig = `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;
    expect(verifyHmacSha256(body, secret, sig, "sha256=")).toBe(true);
    expect(verifyHmacSha256(body, secret, "sha256=bad", "sha256=")).toBe(false);
    expect(verifyHmacSha256(body, secret, undefined, "sha256=")).toBe(false);
  });

  it("classifies Meta Cloud API errors properly (never retries 131049)", () => {
    expect(classifyMetaError(131049).action).toBe("skip_meta_cap");
    expect(classifyMetaError(131056).action).toBe("delay_10m");
    expect(classifyMetaError(190).action).toBe("pause_tenant_auth");
    expect(classifyMetaError(131026).action).toBe("fail_permanent");
    expect(classifyMetaError(130429, 429).action).toBe("retry_backoff");
    expect(estimateMessageCostPaise("marketing", true)).toBe(0);
    expect(estimateMessageCostPaise("marketing", false)).toBe(86);
  });

  it("detects STOP keywords and parses Mode B wa.me join codes", () => {
    expect(isOptOutMessage("STOP")).toBe(true);
    expect(isOptOutMessage("stop all!")).toBe(true);
    expect(isOptOutMessage("Unsubscribe.")).toBe(true);
    expect(isOptOutMessage("Great coffee!")).toBe(false);

    const link = buildWhatsAppJoinLink("+919876543210", "coffee-corner", "table-01");
    expect(link).toContain("https://wa.me/919876543210?text=");
    expect(parseWhatsAppJoinCode("JOIN:coffee-corner:table-01")).toEqual({
      businessSlug: "coffee-corner",
      qrSlug: "table-01",
    });
    expect(parseWhatsAppJoinCode("hello there")).toBeNull();
  });

  it("handles leap-year birthdays, quiet hours, cooldowns & sunsetting", () => {
    expect(resolveBirthdayForYear(2, 29, 2026)).toEqual({ month: 2, day: 28 });
    expect(resolveBirthdayForYear(2, 29, 2024)).toEqual({ month: 2, day: 29 });

    expect(isInQuietHours("21:00", "20:30", "10:00")).toBe(true);
    expect(isInQuietHours("09:15", "20:30", "10:00")).toBe(true);
    expect(isInQuietHours("14:00", "20:30", "10:00")).toBe(false);
    expect(getQuietHoursDelayMs("09:00", "20:30", "10:00")).toBe(60 * 60 * 1000);

    const now = new Date("2026-12-19T12:00:00Z");
    expect(isWithinPromoCooldown(new Date("2026-12-17T12:00:00Z"), 4, now)).toBe(true);
    expect(isWithinPromoCooldown(new Date("2026-12-10T12:00:00Z"), 4, now)).toBe(false);
    expect(isUnengagedForSunset(new Date("2026-08-01T00:00:00Z"), new Date("2026-01-01T00:00:00Z"), 90, now)).toBe(true);
  });

  it("calculates paise-safe negotiated invoices and enforces explicit consent", () => {
    const totals = calculateInvoiceTotals({
      items: [
        { quantity: 1, unitAmountPaise: 700000 }, // ₹7,000 setup
        { quantity: 1, unitAmountPaise: 500000 }, // ₹5,000 monthly managed
      ],
      discountPaise: 100000, // ₹1,000 negotiated discount
      gstRatePercent: 18,
    });
    expect(totals).toEqual({
      subtotalPaise: 1200000,
      discountPaise: 100000,
      taxablePaise: 1100000,
      taxPaise: 198000,
      totalPaise: 1298000,
    });
    expect(formatInrFromPaise(1298000)).toContain("12,980");

    expect(joinStep1Schema.safeParse({ name: "Rahul", phone: "9876543210", consentAccepted: false }).success).toBe(false);
    expect(joinStep1Schema.safeParse({ name: "Rahul", phone: "9876543210", consentAccepted: true }).success).toBe(true);
    expect(generateCouponCode("bday")).toMatch(/^BDAY-[A-Z2-9]{5}$/);
  });

  it("matches timezone-aware birthday offsets including Feb 29->28 and year rollover", () => {
    // 2026-12-21T04:30:00Z = 2026-12-21 10:00 IST (Monday)
    const istParts = getLocalDateParts(new Date("2026-12-21T04:30:00Z"), "Asia/Kolkata");
    expect(istParts.isoDate).toBe("2026-12-21");
    expect(istParts.dayOfWeek).toBe(1);
    expect(istParts.hour).toBe(10);
    expect(istParts.isoWeekKey).toMatch(/^\d{4}-W\d{2}$/);

    // Non-leap year 2026: Feb 29 maps to Feb 28
    expect(
      matchesRecurringDateOffset({ month: 2, day: 29, localYear: 2026, localMonth: 2, localDay: 28, offsetDays: 0 })
    ).toBe(true);
    expect(
      matchesRecurringDateOffset({ month: 2, day: 29, localYear: 2026, localMonth: 2, localDay: 21, offsetDays: -7 })
    ).toBe(true);
    expect(
      matchesRecurringDateOffset({ month: 2, day: 29, localYear: 2026, localMonth: 3, localDay: 3, offsetDays: 3 })
    ).toBe(true);

    // Year rollover: Jan 2 birthday with -7d fires on Dec 26 of previous year
    expect(
      matchesRecurringDateOffset({ month: 1, day: 2, localYear: 2026, localMonth: 12, localDay: 26, offsetDays: -7 })
    ).toBe(true);

    expect(
      createCampaignSchema.safeParse({ name: "Weekend Promo", audienceFilter: { consentPurpose: "offers" } }).success
    ).toBe(true);
    expect(
      createServiceRequestSchema.safeParse({ title: "Need 15 acrylic standees", type: "qr_print" }).success
    ).toBe(true);
  });
});
