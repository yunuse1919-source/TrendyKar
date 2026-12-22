(function () {
  function scrapeProduct() {
    const ldScripts = document.querySelectorAll('script[type="application/ld+json"]');
    let productData = null;
    let category = null;

    for (const script of ldScripts) {
      let parsed;
      try {
        parsed = JSON.parse(script.textContent);
      } catch {
        continue;
      }
      if (!productData && (parsed["@type"] === "ProductGroup" || parsed["@type"] === "Product")) {
        productData = parsed;
      }
      if (parsed["@type"] === "WebPage" && parsed.breadcrumb?.itemListElement) {
        const items = parsed.breadcrumb.itemListElement;
        category = items[items.length - 2]?.item?.name ?? null;
      }
    }

    if (!productData) return null;

    const price = parseFloat(productData.offers?.price ?? "NaN");
    const otherSellers = scrapeOtherSellers();
    const sellerCount = document.querySelector(".merchant-title-header, .seller-info")
      ? 1 + otherSellers.length
      : null;

    return {
      productUrl: location.href.split("?")[0],
      productName: productData.name ?? document.title,
      salePrice: Number.isFinite(price) ? price : null,
      brand: productData.brand?.name ?? null,
      category,
      rating: productData.aggregateRating?.ratingValue ?? null,
      reviewCount: productData.aggregateRating?.reviewCount ?? productData.aggregateRating?.ratingCount ?? null,
      sellerCount,
      otherSellers,
    };
  }

  function parseTlNumber(text) {
    const cleaned = text.replace(/\./g, "").replace(",", ".");
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? num : null;
  }

  // "ÜRÜNÜN DİĞER SATICILARI" bölümündeki her satıcı kartından isim/fiyat/puan okur.
  // Trendyol'un "TÜMÜNÜ GÖR" ile gizlediği fazladan satıcılar bu listeye dahil değildir (MVP kapsamı).
  function scrapeOtherSellers() {
    const items = document.querySelectorAll('[class*="other-seller-item-other-seller-container"]');
    return Array.from(items)
      .map((item) => {
        const nameEl = item.querySelector('[class*="merchant-name"]');
        const scoreEl = item.querySelector('[class*="seller-score"]');
        const priceMatches = [...item.innerText.matchAll(/([\d.,]+)\s*TL/g)]
          .map((m) => parseTlNumber(m[1]))
          .filter((n) => n !== null);
        const price = priceMatches.length ? Math.min(...priceMatches) : null;
        const ratingRaw = scoreEl ? parseFloat(scoreEl.textContent.trim().replace(",", ".")) : NaN;
        return {
          name: nameEl?.textContent?.trim() || "Diğer Satıcı",
          price,
          rating: Number.isFinite(ratingRaw) ? ratingRaw : null,
        };
      })
      .filter((s) => s.price !== null);
  }

  function sendMessage(message) {
    return new Promise((resolve) => chrome.runtime.sendMessage(message, resolve));
  }

  function createPanel() {
    const host = document.createElement("div");
    host.id = "karpusulasi-host";
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });

    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = chrome.runtime.getURL("content.css");
    shadow.appendChild(link);

    const panel = document.createElement("div");
    panel.className = "kp-panel";
    shadow.appendChild(panel);

    return panel;
  }

  function renderLoggedOut(panel) {
    panel.innerHTML = `
      <div class="kp-header">🧭 TrendyKâr</div>
      <div class="kp-body">
        <p>Bu ürünün satmaya değer olup olmadığını görmek için giriş yapın.</p>
        <button class="kp-btn kp-btn-primary" id="kp-open-popup">Giriş Yap / Kayıt Ol</button>
      </div>
    `;
    panel.querySelector("#kp-open-popup").addEventListener("click", () => {
      alert("Sağ üstteki TrendyKâr eklenti ikonuna tıklayarak giriş yapabilirsiniz.");
    });
  }

  function renderAccessDenied(panel, reason) {
    panel.innerHTML = `
      <div class="kp-header">🧭 TrendyKâr</div>
      <div class="kp-body">
        <p class="kp-warn">${escapeHtml(reason ?? "Erişiminiz kısıtlı.")}</p>
        <p>Devam etmek için aboneliğinizi yenileyin.</p>
        <button class="kp-btn kp-btn-primary" id="kp-renew-btn">Aboneliği Yenile</button>
        <p class="kp-hint">Ödeme sırasında bu hesapla (${escapeHtml(currentUserEmail || "")}) aynı e-postayı kullanmayı unutmayın.</p>
      </div>
    `;
    panel.querySelector("#kp-renew-btn").addEventListener("click", () => {
      window.open(SHOPIER_PRODUCT_URL, "_blank", "noopener,noreferrer");
    });
  }

  function renderCostForm(panel, product, defaults) {
    panel.innerHTML = `
      <div class="kp-header">🧭 TrendyKâr</div>
      <div class="kp-body">
        <div class="kp-product-name">${escapeHtml(product.productName)}</div>
        <div class="kp-price">Satış fiyatı: <strong>${formatTl(product.salePrice)}</strong></div>
        <label class="kp-label">Ürün maliyetiniz (TL)</label>
        <input type="number" step="0.01" min="0" id="kp-cost-input" class="kp-input" placeholder="Örn: 350" value="${defaults?.lastCost ?? ""}" />
        <button class="kp-btn kp-btn-primary" id="kp-analyze-btn">Analiz Et</button>
      </div>
    `;
    panel.querySelector("#kp-analyze-btn").addEventListener("click", async () => {
      const input = panel.querySelector("#kp-cost-input");
      const cost = parseFloat(input.value);
      if (!Number.isFinite(cost) || cost < 0) {
        input.classList.add("kp-input-error");
        return;
      }
      await chrome.storage.local.set({ lastCost: cost });
      renderLoading(panel);
      const result = await sendMessage({
        type: "ANALYZE",
        payload: { ...product, productCost: cost },
      });
      if (!result.ok) {
        if (result.status === 402) renderAccessDenied(panel, result.error);
        else renderError(panel, result.error);
        return;
      }
      renderResult(panel, product, result.data);
    });
  }

  function renderLoading(panel) {
    panel.innerHTML = `
      <div class="kp-header">🧭 TrendyKâr</div>
      <div class="kp-body kp-loading">
        <div class="kp-spinner"></div>
        <p>Analiz ediliyor...</p>
      </div>
    `;
  }

  function renderError(panel, message) {
    panel.innerHTML = `
      <div class="kp-header">🧭 TrendyKâr</div>
      <div class="kp-body">
        <p class="kp-warn">${escapeHtml(message ?? "Bir hata oluştu.")}</p>
      </div>
    `;
  }

  function renderResult(panel, product, data) {
    const { profit, score, aiComment, sellerSummary, priceSuggestion, costInputs } = data;
    panel.innerHTML = `
      <div class="kp-header">🧭 TrendyKâr</div>
      <div class="kp-body">
        <div class="kp-score kp-score-${scoreTier(score.score)}">
          <span class="kp-score-number">${score.score}</span><span class="kp-score-max">/100</span>
        </div>
        <div class="kp-verdict kp-score-${scoreTier(score.score)}">${score.verdict} ${score.emoji}</div>
        <div class="kp-stats">
          <div class="kp-stat"><span>Tahmini net kâr</span><strong>${formatTl(profit.netProfit)}</strong></div>
          <div class="kp-stat"><span>Kâr marjı</span><strong>%${(profit.marginPercent ?? 0).toFixed(1)}</strong></div>
        </div>
        <ul class="kp-reasons">
          ${score.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}
        </ul>
        ${renderSellerSummary(sellerSummary)}
        ${renderPriceSuggestion(priceSuggestion)}
        ${renderCostBreakdown(profit, costInputs)}
        ${aiComment ? `<div class="kp-ai-comment">${escapeHtml(aiComment)}</div>` : ""}
        <button class="kp-btn kp-btn-secondary" id="kp-recalculate-btn">Yeniden Hesapla</button>
      </div>
    `;
    panel.querySelector("#kp-recalculate-btn").addEventListener("click", async () => {
      const { lastCost } = await chrome.storage.local.get("lastCost");
      renderCostForm(panel, product, { lastCost });
    });
    const toggleBtn = panel.querySelector("#kp-toggle-sellers");
    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        const list = panel.querySelector("#kp-sellers-list");
        const expanded = list.classList.toggle("kp-open");
        toggleBtn.textContent = expanded ? "Satıcıları Gizle ▴" : "Satıcıları Gör ▾";
      });
    }
    const breakdownToggle = panel.querySelector("#kp-toggle-breakdown");
    if (breakdownToggle) {
      breakdownToggle.addEventListener("click", () => {
        const list = panel.querySelector("#kp-breakdown-list");
        const expanded = list.classList.toggle("kp-open");
        breakdownToggle.textContent = expanded ? "Maliyetleri Gizle ▴" : "Maliyetleri Düzenle ▾";
      });
    }
    const applyBtn = panel.querySelector("#kp-apply-breakdown");
    if (applyBtn) {
      applyBtn.addEventListener("click", async () => {
        const errorEl = panel.querySelector("#kp-breakdown-error");
        errorEl.textContent = "";

        const productCost = parseFloat(panel.querySelector("#kp-edit-product-cost").value);
        const overrides = {
          commissionRatePercent: parseFloat(panel.querySelector("#kp-edit-commission").value),
          shippingCost: parseFloat(panel.querySelector("#kp-edit-shipping").value),
          packagingCost: parseFloat(panel.querySelector("#kp-edit-packaging").value),
          otherCostFixed: parseFloat(panel.querySelector("#kp-edit-other-fixed").value),
          otherCostPercent: parseFloat(panel.querySelector("#kp-edit-other-percent").value),
          vatRatePercent: parseFloat(panel.querySelector("#kp-edit-vat").value),
        };
        const percentFields = [overrides.commissionRatePercent, overrides.otherCostPercent, overrides.vatRatePercent];
        if (
          !Number.isFinite(productCost) ||
          productCost < 0 ||
          Object.values(overrides).some((v) => !Number.isFinite(v) || v < 0) ||
          percentFields.some((v) => v > 100)
        ) {
          errorEl.textContent = "Geçerli sayılar girin (yüzde alanları 0-100 arası olmalı).";
          return;
        }

        applyBtn.disabled = true;
        applyBtn.textContent = "Hesaplanıyor...";

        await chrome.storage.local.set({ lastCost: productCost });
        await sendMessage({ type: "SAVE_COST_DEFAULTS", costDefaults: overrides });
        const result = await sendMessage({
          type: "ANALYZE",
          payload: { ...product, productCost, overrides },
        });

        if (!result.ok) {
          applyBtn.disabled = false;
          applyBtn.textContent = "Uygula ve Yeniden Hesapla";
          errorEl.textContent = result.error || "Hesaplanamadı, tekrar deneyin.";
          return;
        }
        renderResult(panel, product, result.data);
      });
    }
  }

  // Maliyet kalemlerini (komisyon/kargo/paketleme/KDV/diğer) panelin içinde doğrudan
  // düzenlenebilir yapar — "afaki" hissettirmesin, girilen değer gerçekten hesaba katılsın diye.
  function renderCostBreakdown(profit, costInputs) {
    if (!costInputs) return "";
    const { breakdown } = profit;

    return `
      <div class="kp-breakdown">
        <button class="kp-link-btn kp-breakdown-toggle-row" id="kp-toggle-breakdown">Maliyetleri Düzenle ▾</button>
        <div class="kp-breakdown-list" id="kp-breakdown-list">
          <div class="kp-breakdown-row"><span>Satış fiyatı</span><span>${formatTl(costInputs.salePrice)}</span></div>

          <div class="kp-breakdown-edit-row">
            <span>Ürün maliyeti (TL)</span>
            <input type="number" step="0.01" min="0" class="kp-edit-input" id="kp-edit-product-cost" value="${costInputs.productCost}" />
          </div>

          <div class="kp-breakdown-edit-row">
            <span>Komisyon oranı (%)</span>
            <input type="number" step="0.1" min="0" max="100" class="kp-edit-input" id="kp-edit-commission" value="${costInputs.commissionRatePercent}" />
          </div>
          <div class="kp-breakdown-row kp-breakdown-computed"><span>↳ Komisyon tutarı</span><span>-${formatTl(breakdown.commissionAmount)}</span></div>

          <div class="kp-breakdown-edit-row">
            <span>Kargo gideri (TL)</span>
            <input type="number" step="0.01" min="0" class="kp-edit-input" id="kp-edit-shipping" value="${costInputs.shippingCost}" />
          </div>

          <div class="kp-breakdown-edit-row">
            <span>Paketleme gideri (TL)</span>
            <input type="number" step="0.01" min="0" class="kp-edit-input" id="kp-edit-packaging" value="${costInputs.packagingCost}" />
          </div>

          <div class="kp-breakdown-edit-row">
            <span>Diğer sabit gider (TL)</span>
            <input type="number" step="0.01" min="0" class="kp-edit-input" id="kp-edit-other-fixed" value="${costInputs.otherCostFixed}" />
          </div>

          <div class="kp-breakdown-edit-row">
            <span>Diğer gider oranı (%)</span>
            <input type="number" step="0.1" min="0" max="100" class="kp-edit-input" id="kp-edit-other-percent" value="${costInputs.otherCostPercent}" />
          </div>

          <div class="kp-breakdown-edit-row">
            <span>KDV oranı (%)</span>
            <input type="number" step="0.1" min="0" max="100" class="kp-edit-input" id="kp-edit-vat" value="${costInputs.vatRatePercent}" />
          </div>
          <div class="kp-breakdown-row kp-breakdown-computed"><span>↳ KDV tutarı</span><span>-${formatTl(breakdown.vatAmount)}</span></div>
          <div class="kp-breakdown-row kp-breakdown-total"><span>Net Kâr</span><span>${formatTl(profit.netProfit)}</span></div>

          <button class="kp-btn kp-btn-primary" id="kp-apply-breakdown">Uygula ve Yeniden Hesapla</button>
          <p class="kp-breakdown-error" id="kp-breakdown-error"></p>
          <div class="kp-breakdown-hint">Buradaki değerler bundan sonraki tüm analizleriniz için varsayılan olarak kaydedilir.</div>
        </div>
      </div>
    `;
  }

  // Tüm satıcıları tek tek listelemek yerine derli toplu bir özet + istenirse açılan kısa liste (en ucuz 3 satıcı).
  function renderSellerSummary(summary) {
    if (!summary) return "";

    const summaryLine =
      summary.priceDiff === null
        ? `${summary.sellerCount} satıcı satıyor.`
        : summary.isCheapest
          ? `${summary.sellerCount} satıcı satıyor · Bu ilan en düşük fiyatlılar arasında.`
          : `${summary.sellerCount} satıcı satıyor · En düşük fiyat ${formatTl(summary.lowestPrice)} (bu ilandan ${formatTl(Math.abs(summary.priceDiff))} ucuz).`;

    const rows = summary.topSellers
      .map(
        (s) => `
        <div class="kp-seller-row">
          <span class="kp-seller-name">${escapeHtml(s.name)}</span>
          <span class="kp-seller-rating">${s.rating !== null ? `${s.rating}/10` : "—"}</span>
          <span class="kp-seller-price">${formatTl(s.price)}</span>
        </div>`,
      )
      .join("");

    return `
      <div class="kp-sellers">
        <div class="kp-sellers-summary-row">
          <span>${escapeHtml(summaryLine)}</span>
          ${summary.topSellers.length ? '<button class="kp-link-btn" id="kp-toggle-sellers">Satıcıları Gör ▾</button>' : ""}
        </div>
        ${summary.topSellers.length ? `<div class="kp-sellers-list" id="kp-sellers-list">${rows}</div>` : ""}
      </div>
    `;
  }

  function renderPriceSuggestion(suggestion) {
    if (!suggestion) return "";
    return `
      <div class="kp-price-suggestion">
        <div class="kp-price-suggestion-title">💡 Önerilen fiyat: ${formatTl(suggestion.suggestedPrice)}</div>
        <div class="kp-price-suggestion-note">${escapeHtml(suggestion.note)}</div>
      </div>
    `;
  }

  function scoreTier(score) {
    if (score >= 70) return "good";
    if (score >= 45) return "mid";
    return "bad";
  }

  function formatTl(value) {
    if (value === null || value === undefined || Number.isNaN(value)) return "—";
    return `${value.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str ?? "";
    return div.innerHTML;
  }

  function teardownPanel() {
    const existing = document.getElementById("karpusulasi-host");
    if (existing) existing.remove();
  }

  // Trendyol bir SPA — ürün-ürün geçişleri (ilgili ürüne tıklama, geri/ileri) sayfayı
  // yeniden yüklemez, content script yalnızca ilk sayfa yüklemesinde bir kez çalışır.
  // Bu yüzden her init() çağrısına bir "nesil" numarası veriyoruz: kullanıcı hızlıca başka
  // bir ürüne geçerse önceki (artık geçersiz) çağrının gecikmiş async adımları paneli
  // ele geçirmesin diye, her adımdan önce hâlâ güncel nesil olup olmadığımızı kontrol ediyoruz.
  let runId = 0;
  let currentUserEmail = null;

  async function init() {
    const myRun = ++runId;
    teardownPanel();

    const product = scrapeProduct();
    if (!product || !product.salePrice) return;

    const panel = createPanel();
    renderLoading(panel);

    const meResult = await sendMessage({ type: "GET_ME" });
    if (myRun !== runId) return;
    if (!meResult.ok) {
      renderLoggedOut(panel);
      return;
    }
    currentUserEmail = meResult.data.user?.email ?? null;
    if (!meResult.data.access.allowed) {
      renderAccessDenied(panel, meResult.data.access.reason);
      return;
    }

    // Trendyol "ÜRÜNÜN DİĞER SATICILARI" bölümünü sayfa yüklendikten bir süre sonra
    // asenkron ekliyor; document_idle bazen bundan önce çalışıyor. Kısa bir süre
    // yoklayıp satıcı sayısı stabilleşince (veya süre dolunca) devam ediyoruz.
    product.otherSellers = await waitForOtherSellers();
    if (myRun !== runId) return;
    product.sellerCount = document.querySelector(".merchant-title-header, .seller-info")
      ? 1 + product.otherSellers.length
      : product.sellerCount;

    const { lastCost } = await chrome.storage.local.get("lastCost");
    if (myRun !== runId) return;
    renderCostForm(panel, product, { lastCost });
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function waitForOtherSellers(maxAttempts = 6, intervalMs = 400) {
    let previous = scrapeOtherSellers();
    for (let i = 0; i < maxAttempts; i++) {
      await sleep(intervalMs);
      const current = scrapeOtherSellers();
      if (current.length > 0 && current.length === previous.length) return current;
      previous = current;
    }
    return previous;
  }

  // SPA navigasyon takibi: URL değişip değişmediğini DOM mutasyonlarında ucuzca kontrol
  // ediyoruz (sadece string karşılaştırması), gerçekten değiştiyse paneli sıfırlayıp
  // yeni ürün için init()'i tekrar çalıştırıyoruz. Geri/ileri tuşlarını da kapsar,
  // çünkü onlar da DOM'u yeniden render ettiriyor.
  let lastUrl = location.href;
  const urlObserver = new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      init();
    }
  });
  urlObserver.observe(document.body, { childList: true, subtree: true });

  // Popup'tan giriş/çıkış yapıldığında bu sekmedeki panel otomatik güncellensin —
  // sayfa yenilenmeden. background.js token'ı burada set/remove ediyor.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && "token" in changes) {
      init();
    }
  });

  init();
})();
