(function (global) {
  // Düzenlenebilir tahmini şablonlar — gerçek sözleşme/kategori oranları satıcıya göre değişebilir.
  const DESI_SHIPPING_PRESETS = [
    { label: "0–1 Desi", desi: 1, cost: 65 },
    { label: "2 Desi", desi: 2, cost: 75 },
    { label: "3 Desi", desi: 3, cost: 85 },
    { label: "5 Desi", desi: 5, cost: 105 },
    { label: "10 Desi", desi: 10, cost: 155 },
    { label: "15 Desi", desi: 15, cost: 210 },
  ];

  const CATEGORY_COMMISSION_PRESETS = [
    { label: "Moda / Giyim", rate: 21.5 },
    { label: "Elektronik", rate: 10 },
    { label: "Kozmetik", rate: 18 },
    { label: "Ev & Yaşam", rate: 18 },
    { label: "Anne & Bebek", rate: 15 },
    { label: "Spor & Outdoor", rate: 17 },
    { label: "Süpermarket", rate: 12 },
    { label: "Aksesuar / Takı", rate: 22 },
  ];

  const DEFAULT_PRO_SETTINGS = {
    returnRatePercent: 0,
    adSpendPercent: 0,
    withholdingPercent: 1, // Türkiye e-ticaret stopaj oranı (isteğe bağlı düzenlenebilir)
    campaignDiscountPercent: 0,
    vatMode: "net", // "net": Satış KDV - İndirilecek KDV | "simple": Satış içi KDV
    showListingBadges: true,
  };

  function toNum(value, fallback = 0) {
    const n = parseFloat(value);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  }

  function calculateProfit(params) {
    const salePrice = toNum(params.salePrice);
    const productCost = toNum(params.productCost);
    const commissionRatePercent = Math.min(100, toNum(params.commissionRatePercent));
    const shippingCost = toNum(params.shippingCost);
    const packagingCost = toNum(params.packagingCost);
    const otherCostFixed = toNum(params.otherCostFixed);
    const otherCostPercent = Math.min(100, toNum(params.otherCostPercent));
    const vatRatePercent = Math.min(100, toNum(params.vatRatePercent));

    const returnRatePercent = Math.min(100, toNum(params.returnRatePercent));
    const adSpendPercent = Math.min(100, toNum(params.adSpendPercent));
    const withholdingPercent = Math.min(100, toNum(params.withholdingPercent));
    const campaignDiscountPercent = Math.min(99, toNum(params.campaignDiscountPercent));
    const vatMode = params.vatMode === "simple" ? "simple" : "net";

    const effectiveSalePrice = salePrice * (1 - campaignDiscountPercent / 100);
    const discountAmount = salePrice - effectiveSalePrice;

    const commissionAmount = effectiveSalePrice * (commissionRatePercent / 100);
    const otherPercentAmount = effectiveSalePrice * (otherCostPercent / 100);
    const adSpendAmount = effectiveSalePrice * (adSpendPercent / 100);

    const vatFactor = vatRatePercent / 100;
    const netExVatSale = vatFactor > 0 ? effectiveSalePrice / (1 + vatFactor) : effectiveSalePrice;
    const outputVat = effectiveSalePrice - netExVatSale;

    const withholdingAmount = netExVatSale * (withholdingPercent / 100);
    const returnBufferAmount = (returnRatePercent / 100) * (2 * shippingCost + packagingCost);

    let vatAmount = 0;
    if (vatMode === "simple") {
      vatAmount = outputVat;
    } else {
      const deductibleBase =
        productCost + shippingCost + packagingCost + commissionAmount + otherCostFixed + otherPercentAmount + adSpendAmount;
      const inputVat = vatFactor > 0 ? deductibleBase - deductibleBase / (1 + vatFactor) : 0;
      vatAmount = Math.max(0, outputVat - inputVat);
    }

    const totalCost =
      productCost +
      commissionAmount +
      shippingCost +
      packagingCost +
      otherCostFixed +
      otherPercentAmount +
      adSpendAmount +
      withholdingAmount +
      returnBufferAmount +
      vatAmount;

    const netProfit = effectiveSalePrice - totalCost;
    const marginPercent = effectiveSalePrice > 0 ? (netProfit / effectiveSalePrice) * 100 : 0;
    const capitalInvested = productCost + shippingCost + packagingCost + otherCostFixed;
    const roiPercent = capitalInvested > 0 ? (netProfit / capitalInvested) * 100 : 0;

    return {
      effectiveSalePrice,
      netProfit,
      marginPercent,
      roiPercent,
      capitalInvested,
      totalCost,
      breakdown: {
        discountAmount,
        commissionAmount,
        shippingCost,
        packagingCost,
        otherCostFixed,
        otherPercentAmount,
        adSpendAmount,
        withholdingAmount,
        returnBufferAmount,
        vatAmount,
        outputVat,
      },
    };
  }

  // Hedef net marj (%) için gerekli liste satış fiyatını binary search ile bulur.
  // Net KDV modundaki max(0, ...) kırılımını ve kampanya indirimini tam olarak çözer.
  function solvePriceForTargetMargin(baseParams, targetMarginPercent = 0) {
    const target = targetMarginPercent;
    let low = 0;
    let high = Math.max(1000, (toNum(baseParams.productCost) + toNum(baseParams.shippingCost) + 100) * 15);

    const testAt = (price) => calculateProfit({ ...baseParams, salePrice: price }).marginPercent;

    // Gerekirse üst sınırı genişlet.
    let guard = 0;
    while (testAt(high) < target && guard < 12) {
      high *= 2;
      guard++;
    }
    if (testAt(high) < target) return null;

    for (let i = 0; i < 60; i++) {
      const mid = (low + high) / 2;
      if (testAt(mid) >= target) {
        high = mid;
      } else {
        low = mid;
      }
    }
    return Math.ceil(high * 100) / 100;
  }

  function suggestCategoryPreset(categoryName) {
    if (!categoryName) return null;
    const lower = categoryName.toLocaleLowerCase("tr-TR");
    const rules = [
      { keywords: ["giyim", "elbise", "tişört", "pantolon", "ayakkabı", "mont", "gömlek", "kazak", "çanta", "moda"], preset: "Moda / Giyim" },
      { keywords: ["telefon", "bilgisayar", "laptop", "kulaklık", "elektronik", "tablet", "tv", "kamera", "şarj"], preset: "Elektronik" },
      { keywords: ["parfüm", "makyaj", "cilt", "krem", "şampuan", "kozmetik", "bakım", "serum"], preset: "Kozmetik" },
      { keywords: ["ev", "mutfak", "mobilya", "dekor", "havlu", "nevresim", "aydınlatma", "bardak", "tencere"], preset: "Ev & Yaşam" },
      { keywords: ["bebek", "çocuk", "oyuncak", "emzik", "mama", "anne"], preset: "Anne & Bebek" },
      { keywords: ["spor", "fitness", "kamp", "outdoor", "bisiklet", "pilates"], preset: "Spor & Outdoor" },
      { keywords: ["gıda", "kahve", "çay", "deterjan", "süpermarket", "atıştırmalık", "temizlik"], preset: "Süpermarket" },
      { keywords: ["takı", "kolye", "yüzük", "küpe", "saat", "aksesuar", "gözlük"], preset: "Aksesuar / Takı" },
    ];
    for (const rule of rules) {
      if (rule.keywords.some((k) => lower.includes(k))) {
        return CATEGORY_COMMISSION_PRESETS.find((p) => p.label === rule.preset) || null;
      }
    }
    return null;
  }

  // Listing sayfası için yorum sayısı, puan ve fiyat dengesine göre hızlı talep skoru (0-100).
  function estimateDemandScore(item) {
    const reviews = Number(item.reviewCount) || 0;
    const rating = Number(item.rating) || 0;
    let score = 20;

    if (reviews >= 1000) score += 45;
    else if (reviews >= 300) score += 36;
    else if (reviews >= 100) score += 28;
    else if (reviews >= 30) score += 20;
    else if (reviews >= 10) score += 12;
    else if (reviews > 0) score += 6;

    if (rating >= 4.7) score += 22;
    else if (rating >= 4.4) score += 17;
    else if (rating >= 4.0) score += 11;
    else if (rating >= 3.5) score += 5;

    if (item.badges?.some((b) => /çok satan|en çok/i.test(b))) score += 10;
    if (item.badges?.some((b) => /kargo bedava/i.test(b))) score += 3;

    return Math.min(100, Math.round(score));
  }

  global.TrendyKarCalculator = {
    DESI_SHIPPING_PRESETS,
    CATEGORY_COMMISSION_PRESETS,
    DEFAULT_PRO_SETTINGS,
    calculateProfit,
    solvePriceForTargetMargin,
    suggestCategoryPreset,
    estimateDemandScore,
  };
})(typeof window !== "undefined" ? window : globalThis);
