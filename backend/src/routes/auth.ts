import crypto from "node:crypto";
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { DEFAULT_COST_DEFAULTS, toUserPublic } from "../db.js";
import { hashPassword, signJwt, verifyPassword } from "../lib/crypto.js";
import { AppError } from "../lib/errors.js";
import { validateBody } from "../middleware/validate.js";
import type { UserRow } from "../types.js";

const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email("Geçerli bir e-posta adresi girin.").max(254),
  password: z.string().min(6, "Şifre en az 6 karakter olmalıdır.").max(128),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Geçerli bir e-posta adresi girin.").max(254),
  password: z.string().min(1, "Şifre zorunludur.").max(128),
});

export function createAuthRouter(db: DatabaseSync, config: AppConfig): Router {
  const router = Router();
  const findByEmail = db.prepare("SELECT * FROM users WHERE email = ?");
  const insertUser = db.prepare(`
    INSERT INTO users (
      id, email, password_hash, subscription_status, trial_ends_at, subscription_renews_at,
      commission_rate_percent, shipping_cost, packaging_cost, vat_rate_percent,
      other_cost_fixed, other_cost_percent, created_at, updated_at
    ) VALUES (?, ?, ?, 'TRIAL', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  router.post("/signup", validateBody(signupSchema), async (req, res) => {
    const { email, password } = req.body as z.infer<typeof signupSchema>;
    const existing = findByEmail.get(email) as UserRow | undefined;
    if (existing) {
      throw new AppError(409, "Bu e-posta adresi zaten kayıtlı.", "EMAIL_EXISTS");
    }

    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    const now = new Date();
    const nowIso = now.toISOString();
    const trialEndsIso = new Date(now.getTime() + config.TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString();

    insertUser.run(
      id,
      email,
      passwordHash,
      trialEndsIso,
      DEFAULT_COST_DEFAULTS.commissionRatePercent,
      DEFAULT_COST_DEFAULTS.shippingCost,
      DEFAULT_COST_DEFAULTS.packagingCost,
      DEFAULT_COST_DEFAULTS.vatRatePercent,
      DEFAULT_COST_DEFAULTS.otherCostFixed,
      DEFAULT_COST_DEFAULTS.otherCostPercent,
      nowIso,
      nowIso,
    );

    const userRow = findByEmail.get(email) as unknown as UserRow;
    const token = signJwt({ sub: userRow.id, email: userRow.email }, config.JWT_SECRET, config.JWT_EXPIRES_IN_SECONDS);

    res.status(201).json({
      token,
      user: toUserPublic(userRow),
    });
  });

  router.post("/login", validateBody(loginSchema), async (req, res) => {
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const userRow = findByEmail.get(email) as UserRow | undefined;
    if (!userRow) {
      throw new AppError(401, "E-posta veya şifre hatalı.", "INVALID_CREDENTIALS");
    }

    const valid = await verifyPassword(password, userRow.password_hash);
    if (!valid) {
      throw new AppError(401, "E-posta veya şifre hatalı.", "INVALID_CREDENTIALS");
    }

    const token = signJwt({ sub: userRow.id, email: userRow.email }, config.JWT_SECRET, config.JWT_EXPIRES_IN_SECONDS);

    res.json({
      token,
      user: toUserPublic(userRow),
    });
  });

  return router;
}
