import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { rowToWatchlistItem } from "../db.js";
import { AppError } from "../lib/errors.js";
import { validateBody } from "../middleware/validate.js";

const upsertSchema = z.object({
  productId: z.string().min(1).max(64),
  productUrl: z.string().url().max(2000),
  productName: z.string().min(1).max(500),
  brand: z.string().max(200).nullable().optional(),
  category: z.string().max(200).nullable().optional(),
  imageUrl: z.string().max(2000).nullable().optional(),
  salePrice: z.number().finite().nonnegative().nullable().optional(),
  productCost: z.number().finite().nonnegative().nullable().optional(),
  netProfit: z.number().finite().nullable().optional(),
  marginPercent: z.number().finite().nullable().optional(),
  roiPercent: z.number().finite().nullable().optional(),
  sellerCount: z.number().int().min(0).nullable().optional(),
  rating: z.number().finite().min(0).max(5).nullable().optional(),
  reviewCount: z.number().int().min(0).nullable().optional(),
  note: z.string().max(1000).optional(),
});

const patchSchema = z.object({
  note: z.string().max(1000).optional(),
  productCost: z.number().finite().nonnegative().nullable().optional(),
});

export function createWatchlistRouter(db: DatabaseSync): Router {
  const router = Router();

  const selectAll = db.prepare(`
    SELECT * FROM watchlist WHERE user_id = ? ORDER BY updated_at DESC LIMIT 200
  `);
  const selectOne = db.prepare("SELECT * FROM watchlist WHERE user_id = ? AND product_id = ?");
  const upsert = db.prepare(`
    INSERT INTO watchlist (
      user_id, product_id, product_url, product_name, brand, category, image_url,
      sale_price, product_cost, net_profit, margin_percent, roi_percent,
      seller_count, rating, review_count, note, saved_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, product_id) DO UPDATE SET
      product_url = excluded.product_url,
      product_name = excluded.product_name,
      brand = excluded.brand,
      category = excluded.category,
      image_url = excluded.image_url,
      sale_price = excluded.sale_price,
      product_cost = excluded.product_cost,
      net_profit = excluded.net_profit,
      margin_percent = excluded.margin_percent,
      roi_percent = excluded.roi_percent,
      seller_count = excluded.seller_count,
      rating = excluded.rating,
      review_count = excluded.review_count,
      note = COALESCE(NULLIF(excluded.note, ''), watchlist.note),
      updated_at = excluded.updated_at
  `);
  const updateOne = db.prepare(`
    UPDATE watchlist SET note = ?, product_cost = ?, updated_at = ? WHERE user_id = ? AND product_id = ?
  `);
  const deleteOne = db.prepare("DELETE FROM watchlist WHERE user_id = ? AND product_id = ?");

  router.get("/", (req, res) => {
    const userRow = req.userRow;
    if (!userRow) throw new AppError(401, "Oturum açmanız gerekiyor.", "UNAUTHORIZED");

    const rows = selectAll.all(userRow.id) as Array<Record<string, unknown>>;
    res.json({ items: rows.map(rowToWatchlistItem) });
  });

  router.post("/", validateBody(upsertSchema), (req, res) => {
    const userRow = req.userRow;
    if (!userRow) throw new AppError(401, "Oturum açmanız gerekiyor.", "UNAUTHORIZED");

    const body = req.body as z.infer<typeof upsertSchema>;
    const nowIso = new Date().toISOString();

    upsert.run(
      userRow.id,
      body.productId,
      body.productUrl,
      body.productName,
      body.brand ?? null,
      body.category ?? null,
      body.imageUrl ?? null,
      body.salePrice ?? null,
      body.productCost ?? null,
      body.netProfit ?? null,
      body.marginPercent ?? null,
      body.roiPercent ?? null,
      body.sellerCount ?? null,
      body.rating ?? null,
      body.reviewCount ?? null,
      body.note ?? "",
      nowIso,
      nowIso,
    );

    const saved = selectOne.get(userRow.id, body.productId) as Record<string, unknown>;
    res.status(201).json({ item: rowToWatchlistItem(saved) });
  });

  router.patch("/:productId", validateBody(patchSchema), (req, res) => {
    const userRow = req.userRow;
    if (!userRow) throw new AppError(401, "Oturum açmanız gerekiyor.", "UNAUTHORIZED");

    const productId = String(req.params.productId || "");
    const existing = selectOne.get(userRow.id, productId) as Record<string, unknown> | undefined;
    if (!existing) {
      throw new AppError(404, "Aday ürün bulunamadı.", "NOT_FOUND");
    }

    const patch = req.body as z.infer<typeof patchSchema>;
    const nextNote = patch.note !== undefined ? patch.note : String(existing.note ?? "");
    const nextCost = patch.productCost !== undefined ? patch.productCost : (existing.product_cost === null ? null : Number(existing.product_cost));

    updateOne.run(nextNote, nextCost, new Date().toISOString(), userRow.id, productId);
    const updated = selectOne.get(userRow.id, productId) as Record<string, unknown>;
    res.json({ item: rowToWatchlistItem(updated) });
  });

  router.delete("/:productId", (req, res) => {
    const userRow = req.userRow;
    if (!userRow) throw new AppError(401, "Oturum açmanız gerekiyor.", "UNAUTHORIZED");

    const productId = String(req.params.productId || "");
    const result = deleteOne.run(userRow.id, productId);
    if (result.changes === 0) {
      throw new AppError(404, "Aday ürün bulunamadı.", "NOT_FOUND");
    }
    res.json({ ok: true, deletedProductId: productId });
  });

  return router;
}
