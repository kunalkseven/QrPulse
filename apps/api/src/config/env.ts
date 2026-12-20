import { parseEncryptionKeyRing } from "@qrpulse/shared";
import { z } from "zod";

const DEFAULT_DEV_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  WEB_APP_URL: z.string().url().default("http://localhost:3000"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  RUN_WORKER_INLINE: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
  SUPABASE_URL: z.string().default("http://localhost:54321"),
  SUPABASE_ANON_KEY: z.string().default("dev-anon-key"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().default("dev-service-role-key"),
  DATABASE_URL: z.string().default("postgresql://postgres:postgres@localhost:54322/postgres"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  APP_JWT_SECRET: z.string().min(16).default("dev-qrpulse-local-jwt-secret-change-me"),
  ACTIVE_ENCRYPTION_KEY_ID: z.string().default("k1"),
  TOKEN_ENCRYPTION_KEYS: z.string().default(`k1:${DEFAULT_DEV_KEY}`),
  WHATSAPP_PROVIDER_MODE: z.enum(["mock", "meta"]).default("mock"),
  META_GRAPH_API_VERSION: z.string().default("v21.0"),
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_WEBHOOK_VERIFY_TOKEN: z.string().default("dev-verify-token"),
  PLATFORM_META_WABA_ID: z.string().optional(),
  PLATFORM_META_PHONE_NUMBER_ID: z.string().optional(),
  PLATFORM_META_DISPLAY_PHONE: z.string().optional(),
  PLATFORM_META_ACCESS_TOKEN: z.string().optional(),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
});

export type AppConfig = z.infer<typeof envSchema> & {
  keyRing: Record<string, Buffer>;
};

export function loadConfig(raw: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.parse(raw);
  return {
    ...parsed,
    keyRing: parseEncryptionKeyRing(parsed.TOKEN_ENCRYPTION_KEYS),
  };
}
