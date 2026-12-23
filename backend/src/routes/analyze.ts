import crypto from "node:crypto";
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { extractProductIdFromUrl, toCostDefaults } from "../db.js";
import { AppError } from "../lib/errors.js";
import {
  buildPriceSuggestion,
  buildSellerSummary,
  computeProfit,
  generateAiComment,
  scoreProduct,
} from "../lib/profit.js";
import { validateBody } from "../middleware/validate.js";
import type { AnalyzePayload, CostDefaults } from "../types.js";

const otherSellerSchema = z.object({
  name: z.string().min(1).max(200),
  price: z.number().finite().positive().max(10_000_000),
  rating: z.number().finite().min(0).max(10).nullable().optional(),
  freeShipping: z.boolean().optional(),
  fastDelivery: z.boolean().optional(),
});

const overridesSchema = z
  .object({
    commissionRatePercent: z.number().finite().min(0).max(100).optional(),
    shippingCost: z.number().finite().min(0).max(100_000).optional(),
    packagingCost: z.number().finite().min(0).max(100_000).optional(),
    vatRatePercent: z.number().finite().min(0).max(100).optional(),
    otherCostFixed: z.number().finite().min(0).max(100_000).optional(),
    otherCostPercent: z.number().finite().min(0).max(100).optional(),
  })
  .optional();

const analyzeSchema = z.object({
  productId: z.string().max(64).nullable().optional(),
  productUrl: z.string().url("Geçerli bir ürün URL'si gerekli.").max(2000),
  productName: z.string().min(1).max(500),
  salePrice: z.number().finite().positive("Satış fiyatı 0'dan büyük olmalı.").max(10_000_000),
  brand: z.string().max(200).nullable().optional(),
  category: z.string().max(200).nullable().optional(),
  rating: z.number().finite().min(0).max(5).nullable().optional(),
  reviewCount: z.number().int().min(0).nullable().optional(),
  sellerCount: z.number().int().min(0).nullable().optional(),
  otherSellers: z.array(otherSellerSchema).max(50).optional(),
  buybox: z
    .object({
      sellerName: z.string().max(200).nullable().optional(),
      sellerRating: z.number().finite().min(0).max(10).nullable().optional(),
    })
    .nullable()
    .optional(),
  productCost: z.number().finite().min(0, "Ürün maliyeti negatif olamaz.").max(10_000_000),
  overrides: overridesSchema,
});

export function createAnalyzeRouter(db: DatabaseSync, config: AppConfig): Router {
  const router = Router();

  const insertAnalysis = db.prepare(`
    INSERT INTO analyses (
      id, user_id, product_id, product_url, product_name, brand, category,
      sale_price, product_cost, net_profit, margin_percent, roi_percent,
      score, verdict, seller_count, rating, review_count, result_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertSnapshot = db.prepare(`
    INSERT INTO price_snapshots (product_id, sale_price, seller_count, review_count, rating, recorded_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  router.post("/", validateBody(analyzeSchema), async (req, res) => {
    const userRow = req.userRow;
    if (!userRow) throw new AppError(401, "Oturum açmanız gerekiyor.", "UNAUTHORIZED");

    const payload = req.body as AnalyzePayload;
    const defaults = toCostDefaults(userRow);
    const mergedCosts: CostDefaults = {
      commissionRatePercent: payload.overrides?.commissionRatePercent ?? defaults.commissionRatePercent,
      shippingCost: payload.overrides?.shippingCost ?? defaults.shippingCost,
      packagingCost: payload.overrides?.packagingCost ?? defaults.packagingCost,
      vatRatePercent: payload.overrides?.vatRatePercent ?? defaults.vatRatePercent,
      otherCostFixed: payload.overrides?.otherCostFixed ?? defaults.otherCostFixed,
      otherCostPercent: payload.overrides?.otherCostPercent ?? defaults.otherCostPercent,
    };

    const profit = computeProfit(payload.salePrice, payload.productCost, mergedCosts);
    const sellerSummary = buildSellerSummary(payload.salePrice, payload.sellerCount, payload.otherSellers);
    const priceSuggestion = buildPriceSuggestion(payload, mergedCosts, profit, sellerSummary);
    const score = scoreProduct(payload, profit, sellerSummary);
    const aiComment = await generateAiComment(payload, profit, score, sellerSummary, {
      apiKey: config.OPENAI_API_KEY || undefined,
      model: config.OPENAI_MODEL,
      timeoutMs: config.OPENAI_TIMEOUT_MS,
    });

    const costInputs = {
      salePrice: payload.salePrice,
      productCost: payload.productCost,
      ...mergedCosts,
    };

    const responseBody = {
      profit,
      score,
      aiComment,
      sellerSummary,
      priceSuggestion,
      costInputs,
    };

    const analysisId = crypto.randomUUID();
    const productId = payload.productId || extractProductIdFromUrl(payload.productUrl);
    const nowIso = new Date().toISOString();

    insertAnalysis.run(
      analysisId,
      userRow.id,
      productId,
      payload.productUrl,
      payload.productName,
      payload.brand ?? null,
      payload.category ?? null,
      payload.salePrice,
      payload.productCost,
      profit.netProfit,
      profit.marginPercent,
      profit.roiPercent,
      score.score,
      score.verdict,
      sellerSummary?.sellerCount ?? payload.sellerCount ?? null,
      payload.rating ?? null,
      payload.reviewCount ?? null,
      JSON.stringify(responseBody),
      nowIso,
    );

    if (productId) {
      insertSnapshot.run(
        productId,
        payload.salePrice,
        sellerSummary?.sellerCount ?? payload.sellerCount ?? null,
        payload.reviewCount ?? null,
        payload.rating ?? null,
        nowIso,
      );
    }

    res.json({ analysisId, ...responseBody });
  });

  return router;
}

export function createHistoryRouters(db: DatabaseSync): { analysesRouter: Router; productsRouter: Router } {
  const analysesRouter = Router();
  const productsRouter = Router();

  const selectAnalyses = db.prepare(`
    SELECT id, product_id, product_url, product_name, brand, category,
           sale_price, product_cost, net_profit, margin_percent, roi_percent,
           score, verdict, seller_count, rating, review_count, created_at
    FROM analyses
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `);

  const countAnalyses = db.prepare("SELECT COUNT(*) AS total FROM analyses WHERE user_id = ?");

  analysesRouter.get("/", (req, res) => {
    const userRow = req.userRow;
    if (!userRow) throw new AppError(401, "Oturum açmanız gerekiyor.", "UNAUTHORIZED");

    const limitRaw = Number(req.query.limit ?? 20);
    const offsetRaw = Number(req.query.offset ?? 0);
    const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.trunc(limitRaw))) : 20;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.trunc(offsetRaw)) : 0;

    const rows = selectAnalyses.all(userRow.id, limit, offset) as Array<Record<string, unknown>>;
    const totalRow = countAnalyses.get(userRow.id) as { total: number };

    res.json({
      items: rows.map((r) => ({
        id: String(r.id),
        productId: r.product_id === null ? null : String(r.product_id),
        productUrl: String(r.product_url),
        productName: String(r.product_name),
        brand: r.brand === null ? null : String(r.brand),
        category: r.category === null ? null : String(r.category),
        salePrice: Number(r.sale_price),
        productCost: Number(r.product_cost),
        netProfit: Number(r.net_profit),
        marginPercent: Number(r.margin_percent),
        roiPercent: Number(r.roi_percent),
        score: Number(r.score),
        verdict: String(r.verdict),
        sellerCount: r.seller_count === null ? null : Number(r.seller_count),
        rating: r.rating === null ? null : Number(r.rating),
        reviewCount: r.review_count === null ? null : Number(r.review_count),
        createdAt: String(r.created_at),
      })),
      total: Number(totalRow.total),
      limit,
      offset,
    });
  });

  const selectHistory = db.prepare(`
    SELECT sale_price, seller_count, review_count, rating, recorded_at
    FROM price_snapshots
    WHERE product_id = ?
    ORDER BY recorded_at ASC
    LIMIT ?
  `);

  productsRouter.get("/:productId/history", (req, res) => {
    const productId = String(req.params.productId || "").trim();
    if (!/^\d{1,32}$/.test(productId)) {
      throw new AppError(400, "Geçerli bir ürün ID belirtin.", "INVALID_PRODUCT_ID");
    }

    const limitRaw = Number(req.query.limit ?? 90);
    const limit = Number.isFinite(limitRaw) ? Math.min(365, Math.max(1, Math.trunc(limitRaw))) : 90;
    const rows = selectHistory.all(productId, limit) as Array<Record<string, unknown>>;

    res.json({
      productId,
      points: rows.map((r) => ({
        salePrice: Number(r.sale_price),
        sellerCount: r.seller_count === null ? null : Number(r.seller_count),
        reviewCount: r.review_count === null ? null : Number(r.review_count),
        rating: r.rating === null ? null : Number(r.rating),
        recordedAt: String(r.recorded_at),
      })),
    });
  });

  return { analysesRouter, productsRouter };
}
