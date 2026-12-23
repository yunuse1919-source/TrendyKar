import { describe, expect, it } from "vitest";
import {
  buildPriceSuggestion,
  buildSellerSummary,
  computeProfit,
  scoreProduct,
  solvePriceForTargetMargin,
} from "../src/lib/profit.js";
import type { AnalyzePayload, CostDefaults } from "../src/types.js";

const defaultCosts: CostDefaults = {
  commissionRatePercent: 20,
  shippingCost: 75,
  packagingCost: 10,
  vatRatePercent: 20,
  otherCostFixed: 0,
  otherCostPercent: 0,
};

const basePayload: AnalyzePayload = {
  productUrl: "https://www.trendyol.com/marka/ornek-urun-p-12345678",
  productName: "Örnek Ürün",
  salePrice: 500,
  productCost: 180,
  sellerCount: 3,
  rating: 4.6,
  reviewCount: 250,
  otherSellers: [
    { name: "Satıcı A", price: 510, rating: 9.4 },
    { name: "Satıcı B", price: 495, rating: 9.1 },
  ],
};

describe("profit engine", () => {
  it("computes realistic VAT-net profit, margin, ROI, and break-even price", () => {
    const result = computeProfit(500, 180, defaultCosts);
    expect(result.breakdown.commissionAmount).toBe(100);
    expect(result.netProfit).toBeGreaterThan(0);
    expect(result.marginPercent).toBeGreaterThan(15);
    expect(result.roiPercent).toBeGreaterThan(30);
    expect(result.breakEvenPrice).not.toBeNull();

    // Verify break-even price yields ~0% margin
    const atBreakEven = computeProfit(result.breakEvenPrice!, 180, defaultCosts);
    expect(atBreakEven.marginPercent).toBeGreaterThanOrEqual(-0.05);
    expect(atBreakEven.marginPercent).toBeLessThan(0.2);
  });

  it("solves target margin accurately", () => {
    const targetPrice = solvePriceForTargetMargin(200, defaultCosts, 20);
    expect(targetPrice).not.toBeNull();
    const check = computeProfit(targetPrice!, 200, defaultCosts);
    expect(check.marginPercent).toBeGreaterThanOrEqual(19.95);
    expect(check.marginPercent).toBeLessThan(20.1);
  });

  it("handles zero VAT cleanly without NaN", () => {
    const result = computeProfit(300, 100, { ...defaultCosts, vatRatePercent: 0 });
    expect(result.breakdown.vatAmount).toBe(0);
    expect(Number.isFinite(result.netProfit)).toBe(true);
  });

  it("summarizes competing sellers and detects cheapest status", () => {
    const summary = buildSellerSummary(500, 3, basePayload.otherSellers);
    expect(summary).not.toBeNull();
    expect(summary!.lowestPrice).toBe(495);
    expect(summary!.isCheapest).toBe(false);
    expect(summary!.priceDiff).toBe(5);
    expect(summary!.topSellers).toHaveLength(2);
  });

  it("scores profitable low-competition products high and loss-making ones low", () => {
    const goodProfit = computeProfit(500, 180, defaultCosts);
    const goodScore = scoreProduct(basePayload, goodProfit, buildSellerSummary(500, 3, basePayload.otherSellers));
    expect(goodScore.score).toBeGreaterThanOrEqual(70);

    const badPayload = { ...basePayload, salePrice: 250, productCost: 220, sellerCount: 15, rating: 3.2 };
    const badProfit = computeProfit(250, 220, defaultCosts);
    const badScore = scoreProduct(badPayload, badProfit, buildSellerSummary(250, 15, []));
    expect(badScore.score).toBeLessThan(45);
    expect(badProfit.netProfit).toBeLessThan(0);

    const suggestion = buildPriceSuggestion(badPayload, defaultCosts, badProfit, null);
    expect(suggestion.suggestedPrice).toBeGreaterThan(250);
  });
});
