import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { evaluateAccess, toCostDefaults, toUserPublic } from "../db.js";
import { AppError } from "../lib/errors.js";
import { validateBody } from "../middleware/validate.js";
import type { UserRow } from "../types.js";

const costDefaultsPatchSchema = z
  .object({
    commissionRatePercent: z.number().finite().min(0).max(100).optional(),
    shippingCost: z.number().finite().min(0).max(100000).optional(),
    packagingCost: z.number().finite().min(0).max(100000).optional(),
    vatRatePercent: z.number().finite().min(0).max(100).optional(),
    otherCostFixed: z.number().finite().min(0).max(100000).optional(),
    otherCostPercent: z.number().finite().min(0).max(100).optional(),
  })
  .strict();

export function createMeRouter(db: DatabaseSync): Router {
  const router = Router();
  const findById = db.prepare("SELECT * FROM users WHERE id = ?");
  const updateCosts = db.prepare(`
    UPDATE users
    SET commission_rate_percent = ?,
        shipping_cost = ?,
        packaging_cost = ?,
        vat_rate_percent = ?,
        other_cost_fixed = ?,
        other_cost_percent = ?,
        updated_at = ?
    WHERE id = ?
  `);

  router.get("/", (req, res) => {
    const userRow = req.userRow;
    if (!userRow) throw new AppError(401, "Oturum açmanız gerekiyor.", "UNAUTHORIZED");

    res.json({
      user: toUserPublic(userRow),
      access: evaluateAccess(userRow),
      costDefaults: toCostDefaults(userRow),
    });
  });

  router.patch("/", validateBody(costDefaultsPatchSchema), (req, res) => {
    const userRow = req.userRow;
    if (!userRow) throw new AppError(401, "Oturum açmanız gerekiyor.", "UNAUTHORIZED");

    const patch = req.body as z.infer<typeof costDefaultsPatchSchema>;
    const current = toCostDefaults(userRow);
    const merged = {
      commissionRatePercent: patch.commissionRatePercent ?? current.commissionRatePercent,
      shippingCost: patch.shippingCost ?? current.shippingCost,
      packagingCost: patch.packagingCost ?? current.packagingCost,
      vatRatePercent: patch.vatRatePercent ?? current.vatRatePercent,
      otherCostFixed: patch.otherCostFixed ?? current.otherCostFixed,
      otherCostPercent: patch.otherCostPercent ?? current.otherCostPercent,
    };

    updateCosts.run(
      merged.commissionRatePercent,
      merged.shippingCost,
      merged.packagingCost,
      merged.vatRatePercent,
      merged.otherCostFixed,
      merged.otherCostPercent,
      new Date().toISOString(),
      userRow.id,
    );

    const updated = findById.get(userRow.id) as unknown as UserRow;
    res.json({
      user: toUserPublic(updated),
      access: evaluateAccess(updated),
      costDefaults: toCostDefaults(updated),
    });
  });

  return router;
}
