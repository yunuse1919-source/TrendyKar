(function (global) {
  const { parseTlNumber, extractProductId, normalizeProductUrl } = global.TrendyKarUtils;

  const IGNORED_PATH_PREFIXES = [
    "/sepet",
    "/giris",
    "/uyelik",
    "/hesabim",
    "/odeme",
    "/yardim",
    "/satici-ol",
  ];

  function getPageType(href = location.href) {
    let url;
    try {
      url = new URL(href);
    } catch {
      return "NONE";
    }
    if (!/(^|\.)trendyol\.com$/i.test(url.hostname)) return "NONE";
    const path = url.pathname.toLowerCase();
    if (IGNORED_PATH_PREFIXES.some((prefix) => path.startsWith(prefix))) return "NONE";
    if (/-p-\d+/.test(path)) return "PRODUCT";

    const isSearch = /(?:^|\/)sr(?:\/|$)/.test(path) || url.searchParams.has("q");
    const isCategoryOrBrand = /-x-(?:[a-z]\d+-)*[cb]\d+/.test(path) || /-y-/.test(path) || /\/butik\/liste/.test(path) || path.includes("cok-satanlar");
    const hasCards = document.querySelectorAll('a[data-testid="product-card"], .product-card, .p-card-wrfpr, [data-id][class*="p-card"], a[href*="-p-"] .prc-box-dscntd').length >= 3;
    if (isSearch || isCategoryOrBrand || hasCards) return "LISTING";

    return "NONE";
  }

  function extractJsonLdData() {
    const ldScripts = document.querySelectorAll('script[type="application/ld+json"]');
    let productData = null;
    let category = null;
    let categoryPath = [];

    const inspectNode = (node) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        node.forEach(inspectNode);
        return;
      }
      if (Array.isArray(node["@graph"])) {
        node["@graph"].forEach(inspectNode);
      }
      const type = node["@type"];
      if (!productData && (type === "ProductGroup" || type === "Product")) {
        productData = node;
      }
      if (type === "WebPage" && node.breadcrumb?.itemListElement) {
        const items = node.breadcrumb.itemListElement;
        categoryPath = items.map((i) => i?.item?.name || i?.name).filter(Boolean);
        category = categoryPath.length >= 2 ? categoryPath[categoryPath.length - 2] : categoryPath[0] ?? null;
      }
      if (!category && type === "BreadcrumbList" && Array.isArray(node.itemListElement)) {
        categoryPath = node.itemListElement.map((i) => i?.item?.name || i?.name).filter(Boolean);
        category = categoryPath.length >= 2 ? categoryPath[categoryPath.length - 2] : categoryPath[0] ?? null;
      }
    };

    for (const script of ldScripts) {
      try {
        inspectNode(JSON.parse(script.textContent));
      } catch {
        // Ignore malformed JSON-LD blocks
      }
    }
    return { productData, category, categoryPath };
  }

  function extractDomPriceFallback() {
    const intPart = document.querySelector('[data-testid="sale-price"] [data-testid="integer-part"], .p-sale-price .integer-part')?.textContent?.trim();
    const decPart = document.querySelector('[data-testid="sale-price"] [data-testid="decimal-part"], .p-sale-price .decimal-part')?.textContent?.trim();
    if (intPart) {
      const combined = decPart ? `${intPart},${decPart.replace(/[^\d]/g, "")}` : intPart;
      const parsed = parseTlNumber(combined);
      if (parsed && parsed > 0) return parsed;
    }

    const selectors = [
      '[data-testid="sale-price"]',
      ".p-sale-price",
      ".product-price-container .prc-dsc",
      ".product-price-container [class*='prc-dsc']",
      "[class*='price-wrapper'] [class*='discounted']",
      "[data-testid='price-current-price']",
      ".prc-dsc",
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        const parsed = parseTlNumber(el.textContent);
        if (parsed && parsed > 0) return parsed;
      }
    }
    return null;
  }

  function extractProductImage(productData) {
    const img = productData?.image;
    if (typeof img === "string") return img;
    if (Array.isArray(img) && typeof img[0] === "string") return img[0];
    if (img?.contentUrl) return img.contentUrl;
    if (Array.isArray(img?.contentUrl) && img.contentUrl[0]) return img.contentUrl[0];
    const ogImg = document.querySelector('meta[property="og:image"]')?.content;
    if (ogImg) return ogImg;
    const domImg = document.querySelector(".product-slide img, .base-product-image img");
    return domImg?.src || null;
  }

  function extractFavoriteText() {
    const favEl = document.querySelector('[class*="favorite-count"], [data-testid*="favorite"], .social-proof-item');
    const txt = favEl?.textContent?.trim();
    if (txt && txt.length < 60) return txt;
    return null;
  }

  function scrapeOtherSellers() {
    let items = Array.from(document.querySelectorAll('[class*="other-seller-item-other-seller-container"]'));

    // Hashed class değişirse başlık metni üzerinden fallback yap.
    if (!items.length) {
      const containers = document.querySelectorAll('[class*="other-seller"], [class*="pr-mc-w"], .seller-list-item');
      items = Array.from(containers).filter((el) => /TL/i.test(el.innerText || "") && (el.innerText || "").length < 350);
    }

    const seen = new Set();
    const sellers = [];

    for (const item of items) {
      const text = item.innerText || "";
      const nameEl = item.querySelector('[class*="merchant-name"], [class*="seller-name"], a[href*="/magaza/"]');
      const scoreEl = item.querySelector('[class*="seller-score"], [class*="rating-score"]');
      const priceMatches = [...text.matchAll(/([\d.,]+)\s*TL/gi)]
        .map((m) => parseTlNumber(m[1]))
        .filter((n) => n !== null && n > 0);
      const price = priceMatches.length ? Math.min(...priceMatches) : null;
      if (price === null) continue;

      const name = nameEl?.textContent?.trim() || "Diğer Satıcı";
      const key = `${name}|${price}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const ratingRaw = scoreEl ? parseFloat(scoreEl.textContent.trim().replace(",", ".")) : NaN;
      const freeShipping = /kargo bedava/i.test(text);
      const fastDelivery = /hızlı teslimat|yarın kargoda|bugün kargoda/i.test(text);

      sellers.push({
        name,
        price,
        rating: Number.isFinite(ratingRaw) ? ratingRaw : null,
        freeShipping,
        fastDelivery,
      });
    }

    return sellers.sort((a, b) => a.price - b.price);
  }

  function scrapeBuyboxInfo() {
    const sellerEl = document.querySelector(
      '.seller-info a[data-testid="store-link"], .seller-info .merchant-name, .merchant-title-header a, [class*="merchant-text"], .seller-name-text, a[href*="/magaza/"]',
    );
    const scoreEl = document.querySelector('.seller-info [data-testid="score"], .seller-info [class*="sl-pn"], [class*="merchant-score"]');
    const ratingRaw = scoreEl ? parseFloat(scoreEl.textContent.trim().replace(",", ".")) : NaN;
    return {
      sellerName: sellerEl?.textContent?.trim() || null,
      sellerRating: Number.isFinite(ratingRaw) ? ratingRaw : null,
    };
  }

  function scrapeProduct() {
    const { productData, category, categoryPath } = extractJsonLdData();
    const productUrl = normalizeProductUrl(location.href);
    const productId = extractProductId(productUrl);

    const offerPriceRaw = Array.isArray(productData?.offers)
      ? productData.offers[0]?.price
      : productData?.offers?.price;
    const ldPrice = parseFloat(offerPriceRaw ?? "NaN");
    const salePrice = Number.isFinite(ldPrice) && ldPrice > 0 ? ldPrice : extractDomPriceFallback();

    if (!productData && !salePrice) return null;

    const otherSellers = scrapeOtherSellers();
    const buybox = scrapeBuyboxInfo();
    const hasMainSeller = Boolean(document.querySelector(".merchant-title-header, .seller-info, [class*='merchant-box']"));
    const sellerCount = hasMainSeller ? 1 + otherSellers.length : otherSellers.length || null;

    const rawRating = parseFloat(productData?.aggregateRating?.ratingValue ?? "NaN");
    const rawReviewCount = parseInt(
      productData?.aggregateRating?.reviewCount ?? productData?.aggregateRating?.ratingCount ?? "NaN",
      10,
    );

    const availability = String(productData?.offers?.availability || "");
    const inStock = availability ? !/OutOfStock/i.test(availability) : true;

    return {
      productId,
      productUrl,
      productName: productData?.name || document.querySelector("h1")?.textContent?.trim() || document.title,
      salePrice: Number.isFinite(salePrice) ? salePrice : null,
      brand: productData?.brand?.name || document.querySelector("h1 a")?.textContent?.trim() || null,
      category,
      categoryPath,
      rating: Number.isFinite(rawRating) ? rawRating : null,
      reviewCount: Number.isFinite(rawReviewCount) ? rawReviewCount : null,
      sellerCount,
      otherSellers,
      buybox,
      imageUrl: extractProductImage(productData),
      socialProof: extractFavoriteText(),
      inStock,
    };
  }

  function findListingCards() {
    const primary = document.querySelectorAll(
      'a[data-testid="product-card"], div[data-testid="product-card"], .product-card, .p-card-wrfpr, [data-id][class*="p-card"]',
    );
    if (primary.length > 0) return Array.from(primary);

    // Fallback: locate unique cards around product links containing a TL price.
    const links = document.querySelectorAll('a[href*="-p-"]');
    const cardSet = new Set();
    for (const link of links) {
      const card = link.closest('[data-id], article, li') || link.parentElement;
      if (card && /TL|₺/i.test(card.innerText || "") && !cardSet.has(card)) {
        cardSet.add(card);
      }
    }
    return Array.from(cardSet);
  }

  function scrapeListingCards() {
    const cards = findListingCards();
    const seen = new Set();
    const results = [];

    for (const card of cards) {
      const linkEl = card.matches('a[href*="-p-"]') ? card : card.querySelector('a[href*="-p-"]');
      if (!linkEl) continue;

      const rawHref = linkEl.getAttribute("href") || "";
      let fullUrl;
      try {
        fullUrl = normalizeProductUrl(new URL(rawHref, location.origin).href);
      } catch {
        continue;
      }
      const productId = extractProductId(fullUrl);
      if (!productId || seen.has(productId)) continue;

      const priceEl =
        card.querySelector(
          '[data-testid="sale-price"], .sale-price, .prc-box-dscntd, [class*="price-item"], [class*="discounted"], [data-testid="price-current-price"]',
        ) || null;
      let price = null;
      if (priceEl) {
        const rawPriceText = priceEl.textContent?.trim() || "";
        // Intl storefronts may use "." as decimal separator (e.g. "29.99 EUR") while TR uses "1.249,90 TL".
        if (!rawPriceText.includes(",") && /^\d+\.\d{1,2}\b/.test(rawPriceText.replace(/[^\d.,]/g, ""))) {
          const parsedDot = parseFloat(rawPriceText.replace(/[^\d.]/g, ""));
          price = Number.isFinite(parsedDot) && parsedDot > 0 ? parsedDot : null;
        } else {
          price = parseTlNumber(rawPriceText);
        }
      }
      if (price === null) {
        const matches = [...(card.innerText || "").matchAll(/([\d.,]+)\s*(?:TL|₺)/gi)]
          .map((m) => parseTlNumber(m[1]))
          .filter((n) => n !== null && n > 0);
        if (matches.length) price = Math.min(...matches);
      }
      if (!price || price <= 0) continue;

      seen.add(productId);

      const brand =
        card.querySelector('.product-brand, .prdct-desc-cntnr-ttl, [class*="brand"]')?.textContent?.trim() || null;
      const titlePart =
        card
          .querySelector('.product-name, .prdct-desc-cntnr-name, .product-desc-sub-text, [class*="product-name"]')
          ?.textContent?.trim() ||
        linkEl.getAttribute("title") ||
        linkEl.textContent?.trim() ||
        "Ürün";
      const productName = brand && !titlePart.startsWith(brand) ? `${brand} ${titlePart}` : titlePart;

      const ratingEl = card.querySelector('[data-testid="average-rating"], .average-rating, .rating-score, [class*="rating-score"]');
      const ratingVal = ratingEl ? parseFloat(ratingEl.textContent.trim().replace(",", ".")) : NaN;

      const reviewEl = card.querySelector('.total-count, .ratingCount, [class*="ratingCount"], [class*="rating-count"]');
      let reviewCount = null;
      if (reviewEl) {
        const digits = reviewEl.textContent.replace(/[^\d]/g, "");
        if (digits) reviewCount = parseInt(digits, 10);
      }

      const imgEl = card.querySelector("img");
      const imageUrl = imgEl?.getAttribute("src") || imgEl?.getAttribute("data-src") || null;

      const cardText = card.innerText || "";
      const badges = [];
      if (/kargo bedava|free shipping/i.test(cardText)) badges.push("Kargo Bedava");
      if (/hızlı teslimat|fast delivery/i.test(cardText)) badges.push("Hızlı Teslimat");
      if (/en çok satan|çok satan|best seller/i.test(cardText)) badges.push("Çok Satan");
      if (/kupon|coupon/i.test(cardText)) badges.push("Kupon");

      const item = {
        productId,
        productUrl: fullUrl,
        productName: productName.slice(0, 140),
        brand,
        salePrice: price,
        rating: Number.isFinite(ratingVal) ? ratingVal : null,
        reviewCount,
        imageUrl,
        badges,
        cardEl: card,
      };
      item.demandScore = global.TrendyKarCalculator.estimateDemandScore(item);
      results.push(item);
    }

    return results;
  }

  global.TrendyKarScraper = {
    getPageType,
    scrapeProduct,
    scrapeOtherSellers,
    scrapeListingCards,
  };
})(typeof window !== "undefined" ? window : globalThis);
