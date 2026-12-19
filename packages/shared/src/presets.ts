import type { AutomationTriggerType, IndustryPresetKey, MessageCategory, QrPlacement } from "./types.js";

export interface StarterTemplatePreset {
  metaName: string;
  displayName: string;
  category: MessageCategory;
  bodyText: string;
}

export interface StarterAutomationPreset {
  name: string;
  triggerType: AutomationTriggerType;
  templateMetaName: string;
  triggerConfig: Record<string, unknown>;
  requiredConsent: string;
  couponLabel?: string;
  couponPrefix?: string;
  couponValidDays?: number;
}

export interface IndustryPreset {
  key: IndustryPresetKey;
  label: string;
  defaultOfferHook: string;
  defaultPlacements: QrPlacement[];
  favoriteCategories: string[];
  templates: StarterTemplatePreset[];
  automations: StarterAutomationPreset[];
}

export const INDUSTRY_PRESETS: Record<IndustryPresetKey, IndustryPreset> = {
  restaurant_cafe: {
    key: "restaurant_cafe",
    label: "Restaurants & Cafés",
    defaultOfferHook: "Get 10% OFF your next visit",
    defaultPlacements: ["table", "counter", "packaging", "bill"],
    favoriteCategories: ["Coffee", "Mocktails", "Desserts", "Mains", "Snacks"],
    templates: [
      {
        metaName: "welcome_reward_v1",
        displayName: "Welcome Reward",
        category: "marketing",
        bodyText: "Hi {{1}}! Welcome to {{2}}. Here is your reward: {{3}}. Show code {{4}} at the counter to redeem. Reply STOP to opt out.",
      },
      {
        metaName: "birthday_offer_v1",
        displayName: "Birthday Treat",
        category: "marketing",
        bodyText: "Happy Birthday {{1}}! Celebrate at {{2}} with {{3}}. Use code {{4}} valid until {{5}}. Reply STOP to opt out.",
      },
      {
        metaName: "weekly_special_v1",
        displayName: "Weekend Special",
        category: "marketing",
        bodyText: "Hey {{1}}! This weekend at {{2}}: {{3}}. Show code {{4}} when you visit. Reply STOP to opt out.",
      },
      {
        metaName: "new_launch_v1",
        displayName: "New Menu Launch",
        category: "marketing",
        bodyText: "New at {{1}}, {{2}}! Try {{3}} with code {{4}}. Reply STOP to opt out.",
      },
      {
        metaName: "comeback_offer_v1",
        displayName: "We Miss You Offer",
        category: "marketing",
        bodyText: "Hi {{1}}, we miss you at {{2}}! Enjoy {{3}} on your next visit with code {{4}}. Reply STOP to opt out.",
      },
    ],
    automations: [
      {
        name: "Welcome Reward",
        triggerType: "customer_registered",
        templateMetaName: "welcome_reward_v1",
        triggerConfig: {},
        requiredConsent: "offers",
        couponLabel: "10% OFF your next visit",
        couponPrefix: "WLCM",
        couponValidDays: 14,
      },
      {
        name: "Birthday Dessert Offer",
        triggerType: "birthday",
        templateMetaName: "birthday_offer_v1",
        triggerConfig: { offsetsDays: [-7, 0, 3] },
        requiredConsent: "birthday",
        couponLabel: "FREE dessert with your meal",
        couponPrefix: "BDAY",
        couponValidDays: 7,
      },
      {
        name: "Friday Weekend Special",
        triggerType: "weekly_cron",
        templateMetaName: "weekly_special_v1",
        triggerConfig: { cronExpr: "0 11 * * 5" },
        requiredConsent: "weekly_updates",
        couponLabel: "15% OFF weekend specials",
        couponPrefix: "WKND",
        couponValidDays: 3,
      },
      {
        name: "30-Day Inactive Win-Back",
        triggerType: "inactive_days",
        templateMetaName: "comeback_offer_v1",
        triggerConfig: { inactiveDays: 30 },
        requiredConsent: "offers",
        couponLabel: "15% OFF welcome back offer",
        couponPrefix: "BACK",
        couponValidDays: 10,
      },
    ],
  },
  salon_spa: {
    key: "salon_spa",
    label: "Salons & Spas",
    defaultOfferHook: "Claim ₹150 OFF your next service",
    defaultPlacements: ["counter", "poster", "bill"],
    favoriteCategories: ["Haircut", "Hair Color", "Facial", "Spa", "Nails"],
    templates: [
      {
        metaName: "welcome_reward_v1",
        displayName: "Welcome Reward",
        category: "marketing",
        bodyText: "Hi {{1}}! Welcome to {{2}}. Enjoy {{3}} with code {{4}}. Reply STOP to opt out.",
      },
      {
        metaName: "birthday_offer_v1",
        displayName: "Birthday Pamper Offer",
        category: "marketing",
        bodyText: "Happy Birthday {{1}}! Pamper yourself at {{2}} with {{3}} (code {{4}}, valid till {{5}}). Reply STOP to opt out.",
      },
      {
        metaName: "comeback_offer_v1",
        displayName: "30-Day Rebook Reminder",
        category: "marketing",
        bodyText: "Hi {{1}}, time for a refresh at {{2}}! Use code {{4}} for {{3}}. Reply STOP to opt out.",
      },
    ],
    automations: [
      {
        name: "Welcome Reward",
        triggerType: "customer_registered",
        templateMetaName: "welcome_reward_v1",
        triggerConfig: {},
        requiredConsent: "offers",
        couponLabel: "₹150 OFF your next service",
        couponPrefix: "WLCM",
        couponValidDays: 30,
      },
      {
        name: "Birthday Pamper Offer",
        triggerType: "birthday",
        templateMetaName: "birthday_offer_v1",
        triggerConfig: { offsetsDays: [-7, 0] },
        requiredConsent: "birthday",
        couponLabel: "20% OFF birthday glow package",
        couponPrefix: "BDAY",
        couponValidDays: 10,
      },
      {
        name: "30-Day Rebook Reminder",
        triggerType: "inactive_days",
        templateMetaName: "comeback_offer_v1",
        triggerConfig: { inactiveDays: 30 },
        requiredConsent: "offers",
        couponLabel: "₹200 OFF your next appointment",
        couponPrefix: "REBK",
        couponValidDays: 14,
      },
    ],
  },
  gym_fitness: {
    key: "gym_fitness",
    label: "Gyms & Fitness Studios",
    defaultOfferHook: "Get a FREE 3-day buddy pass",
    defaultPlacements: ["counter", "poster"],
    favoriteCategories: ["Strength", "Cardio", "Yoga", "CrossFit", "Personal Training"],
    templates: [
      {
        metaName: "welcome_reward_v1",
        displayName: "Welcome Pass",
        category: "marketing",
        bodyText: "Welcome to {{2}}, {{1}}! Here is your reward: {{3}} (code {{4}}). Reply STOP to opt out.",
      },
    ],
    automations: [
      {
        name: "Welcome Pass",
        triggerType: "customer_registered",
        templateMetaName: "welcome_reward_v1",
        triggerConfig: {},
        requiredConsent: "offers",
        couponLabel: "FREE 3-day buddy pass",
        couponPrefix: "PASS",
        couponValidDays: 30,
      },
    ],
  },
  bakery_sweetshop: {
    key: "bakery_sweetshop",
    label: "Bakeries & Sweet Shops",
    defaultOfferHook: "10% OFF your next celebration cake",
    defaultPlacements: ["counter", "packaging", "poster"],
    favoriteCategories: ["Cakes", "Pastries", "Sweets", "Cookies", "Festive Boxes"],
    templates: [
      {
        metaName: "welcome_reward_v1",
        displayName: "Welcome Sweet Offer",
        category: "marketing",
        bodyText: "Hi {{1}}! Welcome to {{2}}. Enjoy {{3}} with code {{4}}. Reply STOP to opt out.",
      },
    ],
    automations: [
      {
        name: "Welcome Offer",
        triggerType: "customer_registered",
        templateMetaName: "welcome_reward_v1",
        triggerConfig: {},
        requiredConsent: "offers",
        couponLabel: "10% OFF your next cake",
        couponPrefix: "CAKE",
        couponValidDays: 30,
      },
    ],
  },
  retail_apparel: {
    key: "retail_apparel",
    label: "Retail & Apparel",
    defaultOfferHook: "₹200 OFF your next purchase above ₹999",
    defaultPlacements: ["counter", "packaging", "bill"],
    favoriteCategories: ["Menswear", "Womenswear", "Kids", "Accessories", "Footwear"],
    templates: [
      {
        metaName: "welcome_reward_v1",
        displayName: "Welcome Shopper Offer",
        category: "marketing",
        bodyText: "Hi {{1}}! Welcome to {{2}}. Claim {{3}} with code {{4}}. Reply STOP to opt out.",
      },
    ],
    automations: [
      {
        name: "Welcome Offer",
        triggerType: "customer_registered",
        templateMetaName: "welcome_reward_v1",
        triggerConfig: {},
        requiredConsent: "offers",
        couponLabel: "₹200 OFF above ₹999",
        couponPrefix: "SHOP",
        couponValidDays: 30,
      },
    ],
  },
  other: {
    key: "other",
    label: "Local Business",
    defaultOfferHook: "Claim your exclusive welcome reward",
    defaultPlacements: ["counter", "poster", "bill"],
    favoriteCategories: ["Offers", "New Launches", "VIP"],
    templates: [
      {
        metaName: "welcome_reward_v1",
        displayName: "Welcome Offer",
        category: "marketing",
        bodyText: "Hi {{1}}! Welcome to {{2}}. Enjoy {{3}} with code {{4}}. Reply STOP to opt out.",
      },
    ],
    automations: [
      {
        name: "Welcome Offer",
        triggerType: "customer_registered",
        templateMetaName: "welcome_reward_v1",
        triggerConfig: {},
        requiredConsent: "offers",
        couponLabel: "10% OFF your next visit",
        couponPrefix: "WLCM",
        couponValidDays: 14,
      },
    ],
  },
};
