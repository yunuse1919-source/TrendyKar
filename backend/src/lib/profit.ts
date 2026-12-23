import type {
  AnalyzePayload,
  CostDefaults,
  OtherSellerInput,
  PriceSuggestion,
  ProfitResult,
  ScoreResult,
  SellerSummary,
} from "../types.js";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeProfit(salePrice: number, productCost: number, costs: CostDefaults): ProfitResult {
  const commissionAmount = salePrice * (costs.commissionRatePercent / 100);
  const otherPercentAmount = salePrice * (costs.otherCostPercent / 100);
  const vatFactor = costs.vatRatePercent / 100;

  const outputVat = vatFactor > 0 ? salePrice - salePrice / (1 + vatFactor) : 0;
  const deductibleBase =
    productCost +
    costs.shippingCost +
    costs.packagingCost +
    commissionAmount +
    costs.otherCostFixed +
    otherPercentAmount;
  const inputVat = vatFactor > 0 ? deductibleBase - deductibleBase / (1 + vatFactor) : 0;
  const vatAmount = Math.max(0, outputVat - inputVat);

  const totalCost =
    productCost +
    commissionAmount +
    costs.shippingCost +
    costs.packagingCost +
    costs.otherCostFixed +
    otherPercentAmount +
    vatAmount;

  const netProfit = salePrice - totalCost;
  const marginPercent = salePrice > 0 ? (netProfit / salePrice) * 100 : 0;
  const capitalInvested = productCost + costs.shippingCost + costs.packagingCost + costs.otherCostFixed;
  const roiPercent = capitalInvested > 0 ? (netProfit / capitalInvested) * 100 : 0;

  const breakEvenPrice = solvePriceForTargetMargin(productCost, costs, 0);

  return {
    effectiveSalePrice: round2(salePrice),
    totalCost: round2(totalCost),
    netProfit: round2(netProfit),
    marginPercent: round2(marginPercent),
    roiPercent: round2(roiPercent),
    breakEvenPrice,
    breakdown: {
      commissionAmount: round2(commissionAmount),
      shippingCost: round2(costs.shippingCost),
      packagingCost: round2(costs.packagingCost),
      otherCostFixed: round2(costs.otherCostFixed),
      otherPercentAmount: round2(otherPercentAmount),
      vatAmount: round2(vatAmount),
      outputVat: round2(outputVat),
      inputVat: round2(inputVat),
    },
  };
}

export function solvePriceForTargetMargin(
  productCost: number,
  costs: CostDefaults,
  targetMarginPercent: number,
): number | null {
  let low = 0;
  let high = Math.max(1000, (productCost + costs.shippingCost + costs.packagingCost + 100) * 15);

  const marginAt = (price: number): number => {
    const commissionAmount = price * (costs.commissionRatePercent / 100);
    const otherPercentAmount = price * (costs.otherCostPercent / 100);
    const vatFactor = costs.vatRatePercent / 100;
    const outputVat = vatFactor > 0 ? price - price / (1 + vatFactor) : 0;
    const deductibleBase =
      productCost +
      costs.shippingCost +
      costs.packagingCost +
      commissionAmount +
      costs.otherCostFixed +
      otherPercentAmount;
    const inputVat = vatFactor > 0 ? deductibleBase - deductibleBase / (1 + vatFactor) : 0;
    const vatAmount = Math.max(0, outputVat - inputVat);
    const netProfit =
      price - (productCost + commissionAmount + costs.shippingCost + costs.packagingCost + costs.otherCostFixed + otherPercentAmount + vatAmount);
    return price > 0 ? (netProfit / price) * 100 : -Infinity;
  };

  let guard = 0;
  while (marginAt(high) < targetMarginPercent && guard < 12) {
    high *= 2;
    guard++;
  }
  if (marginAt(high) < targetMarginPercent) return null;

  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (marginAt(mid) >= targetMarginPercent) high = mid;
    else low = mid;
  }
  return Math.ceil(high * 100) / 100;
}

export function buildSellerSummary(
  salePrice: number,
  sellerCount: number | null | undefined,
  otherSellers: OtherSellerInput[] | undefined,
): SellerSummary | null {
  const list = Array.isArray(otherSellers) ? [...otherSellers].sort((a, b) => a.price - b.price) : [];
  const totalCount = sellerCount ?? (list.length > 0 ? list.length + 1 : null);
  if (!totalCount && !list.length) return null;

  const allPrices = [salePrice, ...list.map((s) => s.price)].filter((n) => Number.isFinite(n) && n > 0);
  const lowestPrice = allPrices.length ? Math.min(...allPrices) : null;
  const maxPrice = allPrices.length ? Math.max(...allPrices) : null;
  const avgPrice = allPrices.length ? round2(allPrices.reduce((a, b) => a + b, 0) / allPrices.length) : null;
  const priceDiff = lowestPrice !== null ? round2(salePrice - lowestPrice) : null;
  const isCheapest = lowestPrice !== null ? salePrice <= lowestPrice + 0.01 : true;

  return {
    sellerCount: totalCount ?? list.length,
    lowestPrice,
    avgPrice,
    maxPrice,
    priceDiff,
    isCheapest,
    topSellers: list.slice(0, 3),
  };
}

export function buildPriceSuggestion(
  payload: AnalyzePayload,
  costs: CostDefaults,
  profit: ProfitResult,
  sellerSummary: SellerSummary | null,
): PriceSuggestion {
  const target18 = solvePriceForTargetMargin(payload.productCost, costs, 18);
  const lowest = sellerSummary?.lowestPrice ?? payload.salePrice;
  const undercut = Math.max(1, round2(lowest - 1));

  if (profit.netProfit < 0 && target18 !== null) {
    return {
      suggestedPrice: target18,
      note: `Mevcut fiyatta zarar ediliyor. %18 net marj için en az ${target18.toFixed(2)} TL hedeflenmeli.`,
    };
  }

  if (sellerSummary && !sellerSummary.isCheapest && target18 !== null && undercut >= target18) {
    return {
      suggestedPrice: undercut,
      note: `En ucuz rakibin 1 TL altı (${undercut.toFixed(2)} TL) hâlâ %18+ net marj bırakıyor.`,
    };
  }

  if (profit.marginPercent < 15 && target18 !== null) {
    return {
      suggestedPrice: target18,
      note: `Marj dar (${profit.marginPercent.toFixed(1)}%). Sağlıklı büyüme ve reklam payı için ${target18.toFixed(2)} TL önerilir.`,
    };
  }

  const optimal = sellerSummary?.avgPrice && sellerSummary.avgPrice > payload.salePrice ? round2(sellerSummary.avgPrice - 1) : round2(payload.salePrice);
  return {
    suggestedPrice: optimal,
    note: "Mevcut fiyat marj ve rekabet dengesi açısından güçlü görünüyor.",
  };
}

export function scoreProduct(
  payload: AnalyzePayload,
  profit: ProfitResult,
  sellerSummary: SellerSummary | null,
): ScoreResult {
  let score = 50;
  const reasons: string[] = [];

  // Kâr marjı (en büyük ağırlık)
  if (profit.marginPercent >= 28) {
    score += 28;
    reasons.push(`Güçlü net kâr marjı (%${profit.marginPercent.toFixed(1)}).`);
  } else if (profit.marginPercent >= 20) {
    score += 20;
    reasons.push(`İyi kâr marjı (%${profit.marginPercent.toFixed(1)}).`);
  } else if (profit.marginPercent >= 12) {
    score += 8;
    reasons.push(`Orta düzey marj (%${profit.marginPercent.toFixed(1)}); reklam giderine dikkat.`);
  } else if (profit.marginPercent >= 5) {
    score -= 10;
    reasons.push(`Düşük marj (%${profit.marginPercent.toFixed(1)}); iade riski kârı silebilir.`);
  } else {
    score -= 30;
    reasons.push(`Çok düşük veya negatif marj (%${profit.marginPercent.toFixed(1)}).`);
  }

  // ROI katkısı
  if (profit.roiPercent >= 60) {
    score += 10;
    reasons.push(`Yüksek yatırım getirisi (ROI %${profit.roiPercent.toFixed(0)}).`);
  } else if (profit.roiPercent < 15 && profit.netProfit >= 0) {
    score -= 6;
    reasons.push(`Sermaye dönüşü yavaş (ROI %${profit.roiPercent.toFixed(0)}).`);
  }

  // Rekabet (satıcı sayısı)
  const sellers = sellerSummary?.sellerCount ?? payload.sellerCount ?? 1;
  if (sellers <= 1) {
    score += 10;
    reasons.push("Tek satıcı: fiyat baskısı düşük.");
  } else if (sellers <= 4) {
    score += 4;
    reasons.push(`Yönetilebilir rekabet (${sellers} satıcı).`);
  } else if (sellers <= 10) {
    score -= 6;
    reasons.push(`Orta-yüksek rekabet (${sellers} satıcı).`);
  } else {
    score -= 14;
    reasons.push(`Yoğun Buybox savaşı riski (${sellers} satıcı).`);
  }

  // Talep / sosyal kanıt
  const reviews = payload.reviewCount ?? 0;
  const rating = payload.rating ?? 0;
  if (reviews >= 200 && rating >= 4.3) {
    score += 10;
    reasons.push(`Kanıtlanmış talep (${reviews} yorum, ${rating} puan).`);
  } else if (reviews >= 30 && rating >= 4.0) {
    score += 5;
    reasons.push(`Sağlıklı satış sinyali (${reviews} yorum, ${rating} puan).`);
  } else if (rating > 0 && rating < 3.7) {
    score -= 10;
    reasons.push(`Düşük ürün puanı (${rating}); iade riski yüksek olabilir.`);
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  let verdict: string;
  let emoji: string;
  if (clamped >= 70) {
    verdict = "Satmaya Değer";
    emoji = "🟢";
  } else if (clamped >= 45) {
    verdict = "Dikkatli İncele";
    emoji = "🟡";
  } else {
    verdict = "Riskli / Önerilmez";
    emoji = "🔴";
  }

  return { score: clamped, verdict, emoji, reasons };
}

export function generateFallbackComment(
  payload: AnalyzePayload,
  profit: ProfitResult,
  score: ScoreResult,
  sellerSummary: SellerSummary | null,
): string {
  const sellerNote = sellerSummary && sellerSummary.sellerCount > 5
    ? `${sellerSummary.sellerCount} satıcı olduğu için Buybox stratejisi kritik.`
    : "Satıcı rekabeti kontrollü seviyede.";
  const priceNote = profit.breakEvenPrice !== null
    ? `Başabaş eşiği ${profit.breakEvenPrice.toFixed(2)} TL; bu seviyenin altına inmemeye dikkat edin.`
    : "";

  if (score.score >= 70) {
    return `${payload.productName} mevcut maliyetlerle ünite başına ${profit.netProfit.toFixed(2)} TL (%${profit.marginPercent.toFixed(1)} marj) bırakıyor. ${sellerNote} ${priceNote}`.trim();
  }
  if (score.score >= 45) {
    return `Kâr marjı (%${profit.marginPercent.toFixed(1)}) reklam ve iade giderleri için sınırlı kalabilir; tedarik maliyetini düşürmeyi veya fiyat testini değerlendirin. ${sellerNote} ${priceNote}`.trim();
  }
  return `Bu fiyatta satış riskli görünüyor (net kâr: ${profit.netProfit.toFixed(2)} TL). Tedarik fiyatını yeniden müzakere etmeden girmeyin. ${priceNote}`.trim();
}

export async function generateAiComment(
  payload: AnalyzePayload,
  profit: ProfitResult,
  score: ScoreResult,
  sellerSummary: SellerSummary | null,
  options: { apiKey?: string; model?: string; timeoutMs?: number },
): Promise<string> {
  const fallback = generateFallbackComment(payload, profit, score, sellerSummary);
  if (!options.apiKey) return fallback;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 5000);
  try {
    const prompt = [
      "Trendyol satıcısı için en fazla 2 cümlelik, net, sayısal ve Türkçe bir ürün değerlendirmesi yaz.",
      `Ürün: ${payload.productName}`,
      `Satış: ${payload.salePrice} TL, Maliyet: ${payload.productCost} TL, Net Kâr: ${profit.netProfit} TL (%${profit.marginPercent}), ROI: %${profit.roiPercent}, Başabaş: ${profit.breakEvenPrice ?? "?"} TL`,
      `Satıcı sayısı: ${sellerSummary?.sellerCount ?? payload.sellerCount ?? "bilinmiyor"}, Puan: ${payload.rating ?? "-"}, Yorum: ${payload.reviewCount ?? "-"}`,
      `Skor: ${score.score}/100 (${score.verdict})`,
    ].join("\n");

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${options.apiKey}`,
      },
      body: JSON.stringify({
        model: options.model ?? "gpt-4o-mini",
        messages: [{ role: "user", content: prompt }],
        max_tokens: 140,
        temperature: 0.4,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return fallback;
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = data.choices?.[0]?.message?.content?.trim();
    return text || fallback;
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}
