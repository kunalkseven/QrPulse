import { z } from "zod";
import { isValidPhone } from "./phone.js";

export const industryPresetSchema = z.enum([
  "restaurant_cafe",
  "salon_spa",
  "gym_fitness",
  "bakery_sweetshop",
  "retail_apparel",
  "other",
]);

export const qrModeSchema = z.enum(["web_form", "whatsapp_first"]);
export const qrPlacementSchema = z.enum(["table", "counter", "packaging", "poster", "bill"]);

export const consentPreferencesSchema = z.object({
  offers: z.boolean().default(false),
  birthday: z.boolean().default(false),
  anniversary: z.boolean().default(false),
  newLaunches: z.boolean().default(false),
  weeklyUpdates: z.boolean().default(false),
});

/**
 * Progressive QR Registration — Step 1 (<15 seconds, high conversion).
 * Consent checkbox MUST be explicitly checked (never pre-checked in UI).
 */
export const joinStep1Schema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  phone: z.string().trim().refine(isValidPhone, "Enter a valid WhatsApp number"),
  consentAccepted: z.literal(true, {
    errorMap: () => ({ message: "Please agree to receive WhatsApp offers to claim your reward" }),
  }),
  preferences: consentPreferencesSchema.optional(),
});

/**
 * Progressive QR Registration — Step 2 (optional post-reward enrichment).
 */
export const joinStep2ProfileSchema = z.object({
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional().nullable(),
  anniversary: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional().nullable(),
  favoriteCategory: z.string().trim().max(60).optional().nullable(),
});

export const updatePreferencesSchema = z.object({
  offers: z.boolean().optional(),
  birthday: z.boolean().optional(),
  anniversary: z.boolean().optional(),
  newLaunches: z.boolean().optional(),
  weeklyUpdates: z.boolean().optional(),
  optedOutAll: z.boolean().optional(),
});

export const onboardBusinessSchema = z.object({
  businessName: z.string().trim().min(2).max(100),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, "Slug must contain lowercase letters, numbers, and hyphens"),
  industry: industryPresetSchema.default("restaurant_cafe"),
  timezone: z.string().default("Asia/Kolkata"),
  ownerName: z.string().trim().min(2).max(80),
  ownerPhone: z.string().trim().refine(isValidPhone, "Enter a valid phone number").optional(),
});

export const createQrCodeSchema = z.object({
  branchId: z.string().uuid(),
  label: z.string().trim().min(2).max(80),
  codeSlug: z
    .string()
    .trim()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9-]+$/),
  placement: qrPlacementSchema.default("table"),
  mode: qrModeSchema.default("web_form"),
  offerHeadline: z.string().trim().min(2).max(140).optional(),
});

export const redeemCouponSchema = z.object({
  code: z.string().trim().min(3).max(32).transform((v) => v.toUpperCase()),
  branchId: z.string().uuid().optional(),
  billAmountPaise: z.number().int().min(0).max(100_000_000).optional(),
});

export const upsertContractSchema = z.object({
  setupFeePaise: z.number().int().min(0),
  recurringFeePaise: z.number().int().min(0),
  billingCycle: z.enum(["monthly", "quarterly", "annual"]).default("monthly"),
  discountPaise: z.number().int().min(0).default(0),
  whatsappPassThrough: z.boolean().default(true),
  status: z.enum(["draft", "active", "paused", "ended"]).default("active"),
  startsAt: z.string().datetime().optional(),
  renewsAt: z.string().datetime().optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

export const upsertEntitlementsSchema = z.object({
  maxCustomers: z.number().int().min(1),
  maxQrCodes: z.number().int().min(1),
  maxBranches: z.number().int().min(1),
  maxStaff: z.number().int().min(1),
  includedMonthlyCampaigns: z.number().int().min(0),
  features: z.record(z.boolean()).default({}),
});

export const createInvoiceSchema = z.object({
  contractId: z.string().uuid().optional().nullable(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  discountPaise: z.number().int().min(0).default(0),
  gstRatePercent: z.number().min(0).max(28).default(0),
  notes: z.string().max(1000).optional().nullable(),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(2).max(200),
        itemType: z.enum(["setup", "retainer", "addon", "campaign", "qr_print", "whatsapp_usage", "adjustment"]),
        quantity: z.number().positive(),
        unitAmountPaise: z.number().int().min(0),
      })
    )
    .min(1),
});

export const recordPaymentSchema = z.object({
  method: z.enum(["razorpay", "upi", "neft", "cash", "card"]),
  amountPaise: z.number().int().positive(),
  providerPaymentId: z.string().max(120).optional().nullable(),
  utrReference: z.string().max(120).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});

export const demoLeadSchema = z.object({
  businessName: z.string().trim().min(2).max(100),
  contactName: z.string().trim().min(2).max(80),
  phone: z.string().trim().refine(isValidPhone, "Enter a valid WhatsApp number"),
  industry: industryPresetSchema.default("restaurant_cafe"),
  city: z.string().trim().max(60).optional(),
  source: z.string().trim().max(80).default("website"),
});

export const audienceFilterSchema = z.object({
  minVisits: z.number().int().min(0).optional(),
  inactiveDays: z.number().int().min(1).max(365).optional(),
  qrCodeId: z.string().uuid().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  consentPurpose: z
    .enum(["offers", "birthday", "anniversary", "new_launches", "weekly_updates"])
    .default("offers"),
});

export const createCampaignSchema = z.object({
  name: z.string().trim().min(2).max(120),
  branchId: z.string().uuid().optional().nullable(),
  templateId: z.string().uuid().optional().nullable(),
  audienceFilter: audienceFilterSchema.default({ consentPurpose: "offers" }),
  variableValues: z.record(z.string()).default({}),
  couponConfig: z
    .object({
      offerSummary: z.string().trim().min(2).max(160).optional(),
      prefix: z.string().trim().min(2).max(10).optional(),
      validDays: z.number().int().min(1).max(90).default(7),
    })
    .default({ validDays: 7 }),
  scheduledAt: z.string().datetime().optional().nullable(),
});

export const updateAutomationSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  isEnabled: z.boolean().optional(),
  templateId: z.string().uuid().optional().nullable(),
  triggerConfig: z.record(z.unknown()).optional(),
  couponConfig: z.record(z.unknown()).optional(),
});

export const createServiceRequestSchema = z.object({
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().max(1000).optional().nullable(),
  type: z.enum(["onboarding", "qr_design", "qr_print", "campaign_dfy", "support"]).default("support"),
});

export const updateServiceRequestSchema = z.object({
  status: z.enum(["open", "in_progress", "awaiting_client", "completed", "cancelled"]).optional(),
  assignedTo: z.string().uuid().optional().nullable(),
  billablePaise: z.number().int().min(0).optional(),
});
