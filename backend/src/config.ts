import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_PATH: z.string().min(1).default("./data/trendykar.sqlite"),
  JWT_SECRET: z.string().min(16, "JWT_SECRET en az 16 karakter olmalı").default("dev-only-secret-change-me-in-production-32chars"),
  JWT_EXPIRES_IN_SECONDS: z.coerce.number().int().min(300).default(60 * 60 * 24 * 7), // 7 gün
  TRIAL_DAYS: z.coerce.number().int().min(1).max(90).default(3),
  SUBSCRIPTION_DAYS: z.coerce.number().int().min(1).max(366).default(30),
  ALLOWED_ORIGINS: z.string().default("http://localhost:3000,http://localhost:5173"),
  SHOPIER_WEBHOOK_SECRET: z.string().min(8).default("dev-shopier-secret-change-me"),
  OPENAI_API_KEY: z.string().optional().default(""),
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  OPENAI_TIMEOUT_MS: z.coerce.number().int().min(500).max(15000).default(5000),
});

export type AppConfig = z.infer<typeof envSchema> & {
  allowedOriginsList: string[];
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Geçersiz ortam yapılandırması: ${details}`);
  }

  const data = parsed.data;
  if (data.NODE_ENV === "production") {
    if (data.JWT_SECRET.startsWith("dev-only-")) {
      throw new Error("Production ortamında JWT_SECRET mutlaka değiştirilmelidir.");
    }
    if (data.JWT_SECRET.length < 32) {
      throw new Error("Production ortamında JWT_SECRET en az 32 karakter olmalıdır.");
    }
    if (data.SHOPIER_WEBHOOK_SECRET.startsWith("dev-shopier-")) {
      throw new Error("Production ortamında SHOPIER_WEBHOOK_SECRET mutlaka değiştirilmelidir.");
    }
  }

  const allowedOriginsList = data.ALLOWED_ORIGINS.split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  return { ...data, allowedOriginsList };
}
