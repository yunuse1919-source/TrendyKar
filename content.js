(function () {
  const U = window.TrendyKarUtils;
  const C = window.TrendyKarCalculator;
  const S = window.TrendyKarScraper;

  const HOST_ID = "trendykar-host";
  const BADGE_CLASS = "tk-listing-badge-el";
  const MAX_WATCHLIST = 200;
  const MAX_HISTORY_PRODUCTS = 100;
  const MAX_HISTORY_POINTS = 30;
  const MAX_PRODUCT_COSTS = 100;

  let runId = 0;
  let currentUserEmail = null;
  let currentCostDefaults = {
    commissionRatePercent: 20,
    shippingCost: 75,
    packagingCost: 10,
    vatRatePercent: 20,
    otherCostFixed: 0,
    otherCostPercent: 0,
  };
  let currentProSettings = { ...C.DEFAULT_PRO_SETTINGS };
  let currentWatchlist = [];
  let lastUrl = location.href;
  let listingObserver = null;

  async function loadLocalState() {
    const data = await chrome.storage.local.get([
      "proSettings",
      "watchlist",
      "panelState",
      "lastCost",
      "productCosts",
      "priceHistory",
    ]);
    currentProSettings = { ...C.DEFAULT_PRO_SETTINGS, ...(data.proSettings || {}) };
    currentWatchlist = Array.isArray(data.watchlist) ? data.watchlist : [];
    return {
      panelState: data.panelState || { collapsed: false, top: null, left: null },
      lastCost: data.lastCost,
      productCosts: data.productCosts || {},
      priceHistory: data.priceHistory || {},
    };
  }

  function createShadowRoot() {
    teardownUI();
    const host = document.createElement("div");
    host.id = HOST_ID;
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = chrome.runtime.getURL("content.css");
    shadow.appendChild(link);
    return shadow;
  }

  function teardownUI() {
    if (cleanupDragListeners) {
      cleanupDragListeners();
      cleanupDragListeners = null;
    }
    if (listingObserver) {
      listingObserver.disconnect();
      listingObserver = null;
    }
    const existing = document.getElementById(HOST_ID);
    if (existing) existing.remove();
    document.querySelectorAll(`.${BADGE_CLASS}`).forEach((el) => el.remove());
  }

  function showToast(shadow, text) {
    const old = shadow.querySelector(".tk-toast");
    if (old) old.remove();
    const toast = document.createElement("div");
    toast.className = "tk-toast";
    toast.textContent = text;
    shadow.appendChild(toast);
    setTimeout(() => toast.remove(), 2200);
  }

  async function recordPriceSnapshot(product) {
    if (!product?.productId || !product?.salePrice) return [];
    const { priceHistory = {} } = await chrome.storage.local.get("priceHistory");
    const list = Array.isArray(priceHistory[product.productId]) ? [...priceHistory[product.productId]] : [];
    const last = list[list.length - 1];
    const now = Date.now();

    const changed =
      !last ||
      last.p !== product.salePrice ||
      last.s !== (product.sellerCount ?? null) ||
      last.r !== (product.reviewCount ?? null);
    const stale = !last || now - last.t > 6 * 60 * 60 * 1000;

    if (changed || stale) {
      list.push({
        t: now,
        p: product.salePrice,
        s: product.sellerCount ?? null,
        r: product.reviewCount ?? null,
      });
      priceHistory[product.productId] = list.slice(-MAX_HISTORY_POINTS);

      // En eski kayıtları buda.
      const keys = Object.keys(priceHistory);
      if (keys.length > MAX_HISTORY_PRODUCTS) {
        keys
          .sort((a, b) => {
            const ta = priceHistory[a]?.[priceHistory[a].length - 1]?.t || 0;
            const tb = priceHistory[b]?.[priceHistory[b].length - 1]?.t || 0;
            return ta - tb;
          })
          .slice(0, keys.length - MAX_HISTORY_PRODUCTS)
          .forEach((k) => delete priceHistory[k]);
      }
      await chrome.storage.local.set({ priceHistory });
    }
    return priceHistory[product.productId] || list;
  }

  async function saveProductCost(productId, cost) {
    const { productCosts = {} } = await chrome.storage.local.get("productCosts");
    if (productId) {
      delete productCosts[productId];
      productCosts[productId] = cost;
      const keys = Object.keys(productCosts);
      if (keys.length > MAX_PRODUCT_COSTS) {
        keys.slice(0, keys.length - MAX_PRODUCT_COSTS).forEach((k) => delete productCosts[k]);
      }
    }
    await chrome.storage.local.set({ lastCost: cost, productCosts });
  }

  function isInWatchlist(productId) {
    return currentWatchlist.some((item) => item.productId === productId);
  }

  async function toggleWatchlistItem(itemSnapshot) {
    const { watchlist = [] } = await chrome.storage.local.get("watchlist");
    const list = Array.isArray(watchlist) ? [...watchlist] : [];
    const idx = list.findIndex((i) => i.productId === itemSnapshot.productId);
    let added = false;
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      list.unshift({ ...itemSnapshot, savedAt: Date.now() });
      added = true;
    }
    currentWatchlist = list.slice(0, MAX_WATCHLIST);
    await chrome.storage.local.set({ watchlist: currentWatchlist });
    return added;
  }

  function buildSparklineSvg(points) {
    if (!points || points.length < 2) return "";
    const values = points.map((pt) => pt.p);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const width = 270;
    const height = 28;
    const pad = 3;
    const coords = points.map((pt, i) => {
      const x = pad + (i / (points.length - 1)) * (width - pad * 2);
      const y = height - pad - ((pt.p - min) / span) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const stroke = values[values.length - 1] <= values[0] ? "#047857" : "#c2410c";
    return `
      <svg class="tk-sparkline" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
        <polyline fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${coords.join(" ")}" />
      </svg>
    `;
  }

  function renderHistoryBox(history) {
    if (!history || history.length < 2) return "";
    const first = history[0];
    const last = history[history.length - 1];
    const priceDiff = last.p - first.p;
    const reviewDiff = first.r !== null && last.r !== null ? last.r - first.r : null;
    const sellerDiff = first.s !== null && last.s !== null ? last.s - first.s : null;

    const deltaChips = [];
    if (priceDiff !== 0) {
      deltaChips.push(
        `<span class="tk-chip ${priceDiff < 0 ? "tk-chip-green" : "tk-chip-red"}">Fiyat ${U.escapeHtml(U.formatSignedTl(priceDiff))}</span>`,
      );
    }
    if (reviewDiff !== null && reviewDiff > 0) {
      deltaChips.push(`<span class="tk-chip tk-chip-orange">+${reviewDiff} yorum</span>`);
    }
    if (sellerDiff !== null && sellerDiff !== 0) {
      deltaChips.push(`<span class="tk-chip tk-chip-gray">${sellerDiff > 0 ? "+" : ""}${sellerDiff} satıcı</span>`);
    }

    return `
      <div class="tk-history">
        <div class="tk-history-head">
          <span>📈 Fiyat Takibi (${history.length} kayıt)</span>
          <span>${U.escapeHtml(U.formatRelativeDate(first.t))}</span>
        </div>
        ${buildSparklineSvg(history)}
        <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;">
          ${deltaChips.length ? deltaChips.join("") : '<span class="tk-chip tk-chip-gray">Değişim yok</span>'}
        </div>
      </div>
    `;
  }

  function buildScoreGauge(score) {
    const tier = U.scoreTier(score);
    const radius = 25;
    const circ = 2 * Math.PI * radius;
    const pct = U.clamp(score, 0, 100) / 100;
    const dashOffset = circ * (1 - pct);
    const color = tier === "good" ? "#059669" : tier === "mid" ? "#d97706" : "#dc2626";
    return `
      <div class="tk-gauge">
        <svg width="62" height="62" viewBox="0 0 62 62">
          <circle cx="31" cy="31" r="${radius}" fill="none" stroke="#e5e7eb" stroke-width="6"></circle>
          <circle cx="31" cy="31" r="${radius}" fill="none" stroke="${color}" stroke-width="6"
            stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}"></circle>
        </svg>
        <div class="tk-gauge-num tk-score-${tier}">${score}</div>
      </div>
    `;
  }

  function applyPanelPosition(el, panelState) {
    if (panelState?.top !== null && panelState?.left !== null && Number.isFinite(panelState.top) && Number.isFinite(panelState.left)) {
      const top = U.clamp(panelState.top, 8, Math.max(8, window.innerHeight - 80));
      const left = U.clamp(panelState.left, 8, Math.max(8, window.innerWidth - 100));
      el.style.top = `${top}px`;
      el.style.left = `${left}px`;
      el.style.right = "auto";
    }
  }

  let cleanupDragListeners = null;

  function makeDraggable(panel, handle, panelState) {
    if (cleanupDragListeners) {
      cleanupDragListeners();
      cleanupDragListeners = null;
    }

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    handle.addEventListener("mousedown", (e) => {
      if (e.target.closest("button")) return;
      dragging = true;
      const rect = panel.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      origLeft = rect.left;
      origTop = rect.top;
      e.preventDefault();
    });

    const onMove = (e) => {
      if (!dragging) return;
      const nextLeft = U.clamp(origLeft + (e.clientX - startX), 8, Math.max(8, window.innerWidth - panel.offsetWidth - 8));
      const nextTop = U.clamp(origTop + (e.clientY - startY), 8, Math.max(8, window.innerHeight - 80));
      panel.style.left = `${nextLeft}px`;
      panel.style.top = `${nextTop}px`;
      panel.style.right = "auto";
    };

    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      const rect = panel.getBoundingClientRect();
      panelState.top = rect.top;
      panelState.left = rect.left;
      chrome.storage.local.set({ panelState });
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    cleanupDragListeners = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }

  function renderHeaderHtml(title, product, saved) {
    return `
      <div class="tk-header" id="tk-drag-handle">
        <div class="tk-brand">
          <span>🧭 ${U.escapeHtml(title)}</span>
          <span class="tk-header-badge">PRO</span>
        </div>
        <div class="tk-header-actions">
          ${
            product
              ? `<button class="tk-icon-btn ${saved ? "tk-saved" : ""}" id="tk-watch-btn" title="${saved ? "Aday listesinden çıkar" : "Aday listesine ekle"}">${saved ? "★" : "☆"}</button>`
              : ""
          }
          <button class="tk-icon-btn" id="tk-collapse-btn" title="Küçült">—</button>
        </div>
      </div>
    `;
  }

  function renderProductCardHtml(product) {
    const ratingChip = product.rating ? `<span class="tk-chip tk-chip-orange">★ ${product.rating}</span>` : "";
    const reviewChip = product.reviewCount !== null ? `<span class="tk-chip tk-chip-gray">${product.reviewCount} yorum</span>` : "";
    const stockChip = product.inStock === false ? `<span class="tk-chip tk-chip-red">Tükendi</span>` : "";
    return `
      <div class="tk-product-card">
        ${product.imageUrl ? `<img class="tk-thumb" src="${U.escapeHtml(product.imageUrl)}" alt="" />` : ""}
        <div class="tk-product-meta">
          <div class="tk-product-name">${U.escapeHtml(product.productName)}</div>
          <div class="tk-product-sub">
            <span class="tk-price-big">${U.formatTl(product.salePrice)}</span>
            ${ratingChip}
            ${reviewChip}
            ${stockChip}
          </div>
        </div>
      </div>
    `;
  }

  function renderProductApp(shadow, product, initialState) {
    const state = {
      activeTab: "analysis", // "analysis" | "sim" | "sellers"
      panelState: initialState.panelState,
      productCost: initialState.initialCost ?? "",
      salePriceSim: product.salePrice,
      costInputs: { ...currentCostDefaults },
      pro: { ...currentProSettings },
      backendData: null,
      history: initialState.history || [],
      loggedOut: initialState.loggedOut || false,
      accessDeniedReason: initialState.accessDeniedReason || null,
      loading: false,
      errorMsg: "",
      statusMsg: "",
    };

    const detectedPreset = C.suggestCategoryPreset(product.category || product.productName);

    function render() {
      shadow.querySelectorAll(".tk-panel, .tk-fab").forEach((el) => el.remove());

      if (state.panelState.collapsed) {
        const fab = document.createElement("button");
        fab.className = "tk-fab";
        const quickProfit =
          Number.isFinite(parseFloat(state.productCost)) && parseFloat(state.productCost) >= 0
            ? C.calculateProfit({
                salePrice: state.salePriceSim,
                productCost: state.productCost,
                ...state.costInputs,
                ...state.pro,
              })
            : null;
        fab.innerHTML = quickProfit
          ? `🧭 ${U.formatTl(quickProfit.netProfit, 0)}`
          : "🧭 TrendyKâr";
        applyPanelPosition(fab, state.panelState);
        fab.addEventListener("click", () => {
          state.panelState.collapsed = false;
          chrome.storage.local.set({ panelState: state.panelState });
          render();
        });
        shadow.appendChild(fab);
        return;
      }

      const panel = document.createElement("div");
      panel.className = "tk-panel";
      applyPanelPosition(panel, state.panelState);

      const saved = isInWatchlist(product.productId);
      const sellerTabCount = product.otherSellers.length + (product.buybox?.sellerName ? 1 : 0);

      panel.innerHTML = `
        ${renderHeaderHtml("TrendyKâr", product, saved)}
        ${
          state.loggedOut || state.accessDeniedReason
            ? ""
            : `
          <div class="tk-tabs">
            <button class="tk-tab ${state.activeTab === "analysis" ? "active" : ""}" data-tab="analysis">Analiz</button>
            <button class="tk-tab ${state.activeTab === "sim" ? "active" : ""}" data-tab="sim">Simülatör</button>
            <button class="tk-tab ${state.activeTab === "sellers" ? "active" : ""}" data-tab="sellers">Satıcılar${sellerTabCount ? ` (${sellerTabCount})` : ""}</button>
          </div>
        `
        }
        <div class="tk-body" id="tk-body"></div>
      `;

      shadow.appendChild(panel);
      makeDraggable(panel, panel.querySelector("#tk-drag-handle"), state.panelState);

      panel.querySelector("#tk-collapse-btn").addEventListener("click", () => {
        state.panelState.collapsed = true;
        chrome.storage.local.set({ panelState: state.panelState });
        render();
      });

      const watchBtn = panel.querySelector("#tk-watch-btn");
      if (watchBtn) {
        watchBtn.addEventListener("click", async () => {
          const calc = getCurrentCalc();
          const added = await toggleWatchlistItem({
            productId: product.productId,
            productUrl: product.productUrl,
            productName: product.productName,
            brand: product.brand,
            category: product.category,
            imageUrl: product.imageUrl,
            salePrice: product.salePrice,
            productCost: Number.isFinite(parseFloat(state.productCost)) ? parseFloat(state.productCost) : null,
            netProfit: calc ? Number(calc.netProfit.toFixed(2)) : null,
            marginPercent: calc ? Number(calc.marginPercent.toFixed(1)) : null,
            roiPercent: calc ? Number(calc.roiPercent.toFixed(1)) : null,
            sellerCount: product.sellerCount,
            rating: product.rating,
            reviewCount: product.reviewCount,
            note: "",
          });
          showToast(shadow, added ? "★ Aday listesine eklendi" : "Aday listesinden çıkarıldı");
          render();
        });
      }

      panel.querySelectorAll(".tk-tab").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.activeTab = btn.dataset.tab;
          state.errorMsg = "";
          state.statusMsg = "";
          render();
        });
      });

      const body = panel.querySelector("#tk-body");
      if (state.loggedOut) {
        renderLoggedOutBody(body);
      } else if (state.accessDeniedReason) {
        renderAccessDeniedBody(body);
      } else if (state.activeTab === "analysis") {
        renderAnalysisBody(body);
      } else if (state.activeTab === "sim") {
        renderSimulatorBody(body);
      } else {
        renderSellersBody(body);
      }
    }

    function getCurrentCalc() {
      const cost = parseFloat(state.productCost);
      if (!Number.isFinite(cost) || cost < 0) return null;
      return C.calculateProfit({
        salePrice: state.salePriceSim,
        productCost: cost,
        ...state.costInputs,
        ...state.pro,
      });
    }

    function renderLoggedOutBody(body) {
      body.innerHTML = `
        ${renderProductCardHtml(product)}
        <p style="margin:6px 0 10px;">AI skor analizi ve bulut maliyet senkronizasyonu için giriş yapın. Simülatör için hemen giriş ekranını açabilirsiniz.</p>
        <div class="tk-note-box">Sağ üstteki tarayıcı çubuğundan <strong>TrendyKâr</strong> ikonuna tıklayıp giriş yapın. Giriş yaptığınız anda bu panel otomatik yenilenir.</div>
        ${renderHistoryBox(state.history)}
        <button class="tk-btn tk-btn-outline" id="tk-guest-sim-btn">Sadece Yerel Simülatörü Kullan</button>
      `;
      body.querySelector("#tk-guest-sim-btn").addEventListener("click", () => {
        state.loggedOut = false;
        state.activeTab = "sim";
        render();
      });
    }

    function renderAccessDeniedBody(body) {
      body.innerHTML = `
        ${renderProductCardHtml(product)}
        <p class="tk-warn">${U.escapeHtml(state.accessDeniedReason)}</p>
        <p style="margin:6px 0 10px;">Sınırsız AI skor ve analiz için aboneliğinizi yenileyin.</p>
        <button class="tk-btn tk-btn-primary" id="tk-renew-btn">Aboneliği Yenile</button>
        <p class="tk-hint">Ödeme sırasında hesap e-postanız (${U.escapeHtml(currentUserEmail || "")}) ile aynı e-postayı kullanın.</p>
      `;
      body.querySelector("#tk-renew-btn").addEventListener("click", () => {
        window.open(SHOPIER_PRODUCT_URL, "_blank", "noopener,noreferrer");
      });
    }

    function renderAnalysisBody(body) {
      if (state.loading) {
        body.innerHTML = `
          <div class="tk-loading">
            <div class="tk-spinner"></div>
            <span>Ürün analiz ediliyor...</span>
          </div>
        `;
        return;
      }

      if (!state.backendData) {
        const calc = getCurrentCalc();
        const presetHint = detectedPreset
          ? `<button class="tk-pill-btn" id="tk-apply-detected" type="button">Tahmini komisyon %${detectedPreset.rate} (${U.escapeHtml(detectedPreset.label)})</button>`
          : "";
        body.innerHTML = `
          ${renderProductCardHtml(product)}
          ${renderHistoryBox(state.history)}
          <label class="tk-label" for="tk-cost-input">
            <span>Ürün maliyetiniz (TL)</span>
            ${product.category ? `<span class="tk-chip tk-chip-gray">${U.escapeHtml(product.category)}</span>` : ""}
          </label>
          <input type="number" step="0.01" min="0" id="tk-cost-input" class="tk-input" placeholder="Örn: 350" value="${U.escapeHtml(state.productCost)}" />
          ${presetHint ? `<div class="tk-quick-pills">${presetHint}</div>` : ""}
          ${
            calc
              ? `
            <div class="tk-stats-grid" style="margin-top:4px;">
              <div class="tk-stat tk-stat-${U.marginTier(calc.marginPercent)}">
                <span>Anlık Tahmini Kâr</span>
                <strong>${U.formatTl(calc.netProfit)}</strong>
              </div>
              <div class="tk-stat">
                <span>Marj / ROI</span>
                <strong>${U.formatPercent(calc.marginPercent)} · ${U.formatPercent(calc.roiPercent, 0)}</strong>
              </div>
            </div>
          `
              : ""
          }
          <button class="tk-btn tk-btn-primary" id="tk-analyze-btn">AI Skor ve Detaylı Analiz</button>
          <button class="tk-btn tk-btn-secondary" style="margin-top:6px;" id="tk-go-sim-btn">Canlı Simülatörde Oyna →</button>
          ${state.errorMsg ? `<div class="tk-error-bar">${U.escapeHtml(state.errorMsg)}</div>` : ""}
        `;

        const input = body.querySelector("#tk-cost-input");
        const runAnalyze = async () => {
          const cost = parseFloat(input.value);
          if (!Number.isFinite(cost) || cost < 0) {
            input.classList.add("tk-input-error");
            state.errorMsg = "Geçerli bir ürün maliyeti girin.";
            return;
          }
          state.productCost = cost;
          state.errorMsg = "";
          await saveProductCost(product.productId, cost);
          state.loading = true;
          render();

          const res = await U.sendMessage({
            type: "ANALYZE",
            payload: { ...product, productCost: cost, overrides: state.costInputs },
          });
          state.loading = false;
          if (!res.ok) {
            if (res.status === 402) state.accessDeniedReason = res.error;
            else state.errorMsg = res.error || "Analiz yapılamadı.";
            render();
            return;
          }
          state.backendData = res.data;
          if (res.data?.costInputs) {
            state.costInputs = {
              commissionRatePercent: res.data.costInputs.commissionRatePercent,
              shippingCost: res.data.costInputs.shippingCost,
              packagingCost: res.data.costInputs.packagingCost,
              otherCostFixed: res.data.costInputs.otherCostFixed,
              otherCostPercent: res.data.costInputs.otherCostPercent,
              vatRatePercent: res.data.costInputs.vatRatePercent,
            };
          }
          render();
        };

        input.addEventListener("input", () => {
          input.classList.remove("tk-input-error");
          state.productCost = input.value;
        });
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") runAnalyze();
        });
        body.querySelector("#tk-analyze-btn").addEventListener("click", runAnalyze);
        body.querySelector("#tk-go-sim-btn").addEventListener("click", () => {
          state.activeTab = "sim";
          render();
        });
        const detectedBtn = body.querySelector("#tk-apply-detected");
        if (detectedBtn && detectedPreset) {
          detectedBtn.addEventListener("click", () => {
            state.costInputs.commissionRatePercent = detectedPreset.rate;
            showToast(shadow, `Komisyon %${detectedPreset.rate} ayarlandı`);
            render();
          });
        }
        return;
      }

      const { profit, score, aiComment, sellerSummary, priceSuggestion } = state.backendData;
      const calc = getCurrentCalc();
      const breakEven = calc
        ? C.solvePriceForTargetMargin({ productCost: state.productCost, ...state.costInputs, ...state.pro }, 0)
        : null;

      body.innerHTML = `
        <div class="tk-score-wrap">
          ${buildScoreGauge(score.score)}
          <div class="tk-score-info">
            <div class="tk-verdict tk-score-${U.scoreTier(score.score)}">${U.escapeHtml(score.verdict)} ${score.emoji || ""}</div>
            <div class="tk-product-sub">
              ${product.sellerCount ? `<span class="tk-chip tk-chip-gray">${product.sellerCount} satıcı</span>` : ""}
              ${product.rating ? `<span class="tk-chip tk-chip-orange">★ ${product.rating}</span>` : ""}
            </div>
          </div>
        </div>

        <div class="tk-stats-grid">
          <div class="tk-stat tk-stat-${U.marginTier(profit.marginPercent)}">
            <span>Tahmini Net Kâr</span>
            <strong>${U.formatTl(profit.netProfit)}</strong>
          </div>
          <div class="tk-stat">
            <span>Kâr Marjı</span>
            <strong>${U.formatPercent(profit.marginPercent)}</strong>
          </div>
          <div class="tk-stat">
            <span>ROI (Yatırım Getirisi)</span>
            <strong>${calc ? U.formatPercent(calc.roiPercent, 0) : "—"}</strong>
          </div>
          <div class="tk-stat">
            <span>Başabaş Fiyatı</span>
            <strong>${U.formatTl(breakEven)}</strong>
          </div>
        </div>

        ${score.reasons?.length ? `<ul class="tk-reasons">${score.reasons.map((r) => `<li>${U.escapeHtml(r)}</li>`).join("")}</ul>` : ""}

        ${
          sellerSummary
            ? `
          <div class="tk-note-box" style="background:#f8fafc;border-color:#e5e7eb;color:#1f2937;">
            ${
              sellerSummary.priceDiff === null
                ? `${sellerSummary.sellerCount} satıcı satıyor.`
                : sellerSummary.isCheapest
                  ? `✅ <strong>${sellerSummary.sellerCount} satıcı</strong> arasında en düşük fiyatlı grupta.`
                  : `⚠️ En düşük fiyat <strong>${U.formatTl(sellerSummary.lowestPrice)}</strong> (${U.formatTl(Math.abs(sellerSummary.priceDiff))} daha ucuz).`
            }
          </div>
        `
            : ""
        }

        ${
          priceSuggestion
            ? `
          <div class="tk-price-suggestion">
            <div class="tk-price-suggestion-title">💡 Önerilen fiyat: ${U.formatTl(priceSuggestion.suggestedPrice)}</div>
            <div class="tk-price-suggestion-note">${U.escapeHtml(priceSuggestion.note)}</div>
          </div>
        `
            : ""
        }

        ${aiComment ? `<div class="tk-ai-comment">${U.escapeHtml(aiComment)}</div>` : ""}
        ${renderHistoryBox(state.history)}

        <div class="tk-btn-row">
          <button class="tk-btn tk-btn-outline" id="tk-open-sim">Simülatörde Düzenle</button>
          <button class="tk-btn tk-btn-secondary" id="tk-recalc-btn">Yeni Maliyet</button>
        </div>
      `;

      body.querySelector("#tk-open-sim").addEventListener("click", () => {
        state.activeTab = "sim";
        render();
      });
      body.querySelector("#tk-recalc-btn").addEventListener("click", () => {
        state.backendData = null;
        render();
      });
    }

    function renderSimulatorBody(body) {
      const baseMin = Math.max(10, Math.floor(product.salePrice * 0.5));
      const baseMax = Math.ceil(product.salePrice * 1.6);
      const lowestSeller = product.otherSellers.length ? Math.min(product.salePrice, ...product.otherSellers.map((s) => s.price)) : product.salePrice;

      body.innerHTML = `
        <div class="tk-stats-grid" id="tk-sim-kpis"></div>

        <div class="tk-slider-row">
          <label class="tk-label">
            <span>Satış Fiyatı (Liste)</span>
            <strong id="tk-sim-price-label">${U.formatTl(state.salePriceSim)}</strong>
          </label>
          <input type="range" class="tk-slider" id="tk-sim-price-slider" min="${baseMin}" max="${baseMax}" step="1" value="${U.clamp(state.salePriceSim, baseMin, baseMax)}" />
        </div>

        <div class="tk-quick-pills">
          <button class="tk-pill-btn" data-quick="breakeven">Başabaş</button>
          <button class="tk-pill-btn" data-quick="m15">%15 Marj</button>
          <button class="tk-pill-btn" data-quick="m25">%25 Marj</button>
          <button class="tk-pill-btn" data-quick="undercut">En Ucuz -1 TL</button>
          <button class="tk-pill-btn" data-quick="reset">Mevcut Fiyat</button>
        </div>

        <div class="tk-field-grid">
          <div class="tk-mini-field">
            <label>Ürün Maliyeti (TL)</label>
            <input type="number" step="0.01" min="0" id="tk-sim-cost" value="${U.escapeHtml(state.productCost)}" placeholder="Örn: 250" />
          </div>
          <div class="tk-mini-field">
            <label>Satış Fiyatı (TL)</label>
            <input type="number" step="0.01" min="0" id="tk-sim-price" value="${state.salePriceSim}" />
          </div>
          <div class="tk-mini-field">
            <label>Komisyon (%)</label>
            <input type="number" step="0.1" min="0" max="100" id="tk-sim-comm" value="${state.costInputs.commissionRatePercent}" />
          </div>
          <div class="tk-mini-field">
            <label>Kargo (TL)</label>
            <input type="number" step="0.5" min="0" id="tk-sim-ship" value="${state.costInputs.shippingCost}" />
          </div>
          <div class="tk-mini-field">
            <label>Paketleme (TL)</label>
            <input type="number" step="0.5" min="0" id="tk-sim-pack" value="${state.costInputs.packagingCost}" />
          </div>
          <div class="tk-mini-field">
            <label>KDV (%)</label>
            <input type="number" step="1" min="0" max="100" id="tk-sim-vat" value="${state.costInputs.vatRatePercent}" />
          </div>
        </div>

        <div class="tk-section-title">
          <span>Hızlı Şablonlar</span>
          <span style="font-size:9.5px;color:#9ca3af;font-weight:600;">Tahmini · düzenlenebilir</span>
        </div>
        <div class="tk-field-grid">
          <div class="tk-mini-field">
            <label>Desi Kargo</label>
            <select id="tk-preset-desi">
              <option value="">Seç...</option>
              ${C.DESI_SHIPPING_PRESETS.map((d) => `<option value="${d.cost}">${d.label} (${d.cost} TL)</option>`).join("")}
            </select>
          </div>
          <div class="tk-mini-field">
            <label>Kategori Komisyon</label>
            <select id="tk-preset-cat">
              <option value="">Seç...</option>
              ${C.CATEGORY_COMMISSION_PRESETS.map((c) => `<option value="${c.rate}">${c.label} (%${c.rate})</option>`).join("")}
            </select>
          </div>
        </div>

        <div class="tk-section-title">
          <span>İleri E-Ticaret Giderleri</span>
          <select id="tk-vat-mode" style="font-size:10px;padding:2px 4px;border:1px solid #d1d5db;border-radius:5px;">
            <option value="net" ${state.pro.vatMode === "net" ? "selected" : ""}>Net KDV (Alış-Satış)</option>
            <option value="simple" ${state.pro.vatMode === "simple" ? "selected" : ""}>Basit KDV (Satıştan)</option>
          </select>
        </div>
        <div class="tk-field-grid">
          <div class="tk-mini-field">
            <label>İade Oranı (%)</label>
            <input type="number" step="0.5" min="0" max="100" id="tk-sim-return" value="${state.pro.returnRatePercent}" />
          </div>
          <div class="tk-mini-field">
            <label>Reklam / ACOS (%)</label>
            <input type="number" step="0.5" min="0" max="100" id="tk-sim-ad" value="${state.pro.adSpendPercent}" />
          </div>
          <div class="tk-mini-field">
            <label>Stopaj (%)</label>
            <input type="number" step="0.1" min="0" max="10" id="tk-sim-withholding" value="${state.pro.withholdingPercent}" />
          </div>
          <div class="tk-mini-field">
            <label>Kampanya İnd. (%)</label>
            <input type="number" step="0.5" min="0" max="90" id="tk-sim-disc" value="${state.pro.campaignDiscountPercent}" />
          </div>
          <div class="tk-mini-field">
            <label>Diğer Sabit (TL)</label>
            <input type="number" step="0.5" min="0" id="tk-sim-other-fixed" value="${state.costInputs.otherCostFixed}" />
          </div>
          <div class="tk-mini-field">
            <label>Diğer Oran (%)</label>
            <input type="number" step="0.1" min="0" max="100" id="tk-sim-other-pct" value="${state.costInputs.otherCostPercent}" />
          </div>
        </div>

        <div class="tk-breakdown" id="tk-sim-breakdown"></div>

        <div class="tk-btn-row">
          <button class="tk-btn tk-btn-outline" id="tk-sim-apply-local">Sadece Bu Ürün</button>
          <button class="tk-btn tk-btn-primary" id="tk-sim-save-default">Varsayılan Kaydet</button>
        </div>
        <div class="tk-status-bar" id="tk-sim-status">${U.escapeHtml(state.statusMsg)}</div>
        <div class="tk-error-bar" id="tk-sim-error">${U.escapeHtml(state.errorMsg)}</div>
      `;

      const kpiEl = body.querySelector("#tk-sim-kpis");
      const bdEl = body.querySelector("#tk-sim-breakdown");
      const priceLabel = body.querySelector("#tk-sim-price-label");
      const sliderEl = body.querySelector("#tk-sim-price-slider");
      const priceInput = body.querySelector("#tk-sim-price");
      const statusEl = body.querySelector("#tk-sim-status");
      const errorEl = body.querySelector("#tk-sim-error");

      function updateLiveOutput() {
        const costVal = parseFloat(state.productCost);
        priceLabel.textContent = U.formatTl(state.salePriceSim);

        if (!Number.isFinite(costVal) || costVal < 0) {
          kpiEl.innerHTML = `
            <div class="tk-stat" style="grid-column:span 2;">
              <span>Anlık kârı görmek için</span>
              <strong>Ürün maliyetini girin</strong>
            </div>
          `;
          bdEl.innerHTML = "";
          return;
        }

        const params = { salePrice: state.salePriceSim, productCost: costVal, ...state.costInputs, ...state.pro };
        const calc = C.calculateProfit(params);
        const breakEven = C.solvePriceForTargetMargin({ productCost: costVal, ...state.costInputs, ...state.pro }, 0);
        const tier = U.marginTier(calc.marginPercent);

        kpiEl.innerHTML = `
          <div class="tk-stat tk-stat-${tier}">
            <span>Net Kâr</span>
            <strong>${U.formatTl(calc.netProfit)}</strong>
          </div>
          <div class="tk-stat tk-stat-${tier}">
            <span>Net Marj</span>
            <strong>${U.formatPercent(calc.marginPercent)}</strong>
          </div>
          <div class="tk-stat">
            <span>ROI</span>
            <strong>${U.formatPercent(calc.roiPercent, 0)}</strong>
          </div>
          <div class="tk-stat">
            <span>Başabaş Fiyatı</span>
            <strong>${U.formatTl(breakEven)}</strong>
          </div>
        `;

        const b = calc.breakdown;
        const rows = [
          ["Efektif satış fiyatı", U.formatTl(calc.effectiveSalePrice)],
          b.discountAmount > 0 ? ["↳ Kampanya indirimi", `-${U.formatTl(b.discountAmount)}`] : null,
          ["Ürün maliyeti", `-${U.formatTl(costVal)}`],
          ["Komisyon", `-${U.formatTl(b.commissionAmount)}`],
          ["Kargo + Paket", `-${U.formatTl(b.shippingCost + b.packagingCost)}`],
          b.adSpendAmount > 0 ? ["Reklam / ACOS", `-${U.formatTl(b.adSpendAmount)}`] : null,
          b.returnBufferAmount > 0 ? ["İade payı (2×kargo+pkt)", `-${U.formatTl(b.returnBufferAmount)}`] : null,
          b.withholdingAmount > 0 ? ["E-ticaret stopajı", `-${U.formatTl(b.withholdingAmount)}`] : null,
          b.otherCostFixed + b.otherPercentAmount > 0
            ? ["Diğer giderler", `-${U.formatTl(b.otherCostFixed + b.otherPercentAmount)}`]
            : null,
          [state.pro.vatMode === "net" ? "Ödenecek Net KDV" : "Satış içi KDV", `-${U.formatTl(b.vatAmount)}`],
        ].filter(Boolean);

        bdEl.innerHTML = `
          ${rows.map(([k, v]) => `<div class="tk-breakdown-row"><span>${U.escapeHtml(k)}</span><span>${U.escapeHtml(v)}</span></div>`).join("")}
          <div class="tk-breakdown-row tk-breakdown-total"><span>Net Kâr</span><span>${U.formatTl(calc.netProfit)}</span></div>
        `;
      }

      const bindNum = (selector, onChange) => {
        const el = body.querySelector(selector);
        if (!el) return;
        el.addEventListener("input", () => {
          const val = parseFloat(el.value);
          onChange(Number.isFinite(val) && val >= 0 ? val : 0, el.value);
          updateLiveOutput();
        });
      };

      sliderEl.addEventListener("input", () => {
        state.salePriceSim = parseFloat(sliderEl.value) || product.salePrice;
        priceInput.value = state.salePriceSim;
        updateLiveOutput();
      });

      bindNum("#tk-sim-price", (v) => {
        state.salePriceSim = v;
        sliderEl.value = U.clamp(v, baseMin, baseMax);
      });
      bindNum("#tk-sim-cost", (v, raw) => {
        state.productCost = raw === "" ? "" : v;
      });
      bindNum("#tk-sim-comm", (v) => (state.costInputs.commissionRatePercent = Math.min(100, v)));
      bindNum("#tk-sim-ship", (v) => (state.costInputs.shippingCost = v));
      bindNum("#tk-sim-pack", (v) => (state.costInputs.packagingCost = v));
      bindNum("#tk-sim-vat", (v) => (state.costInputs.vatRatePercent = Math.min(100, v)));
      bindNum("#tk-sim-other-fixed", (v) => (state.costInputs.otherCostFixed = v));
      bindNum("#tk-sim-other-pct", (v) => (state.costInputs.otherCostPercent = Math.min(100, v)));
      bindNum("#tk-sim-return", (v) => (state.pro.returnRatePercent = Math.min(100, v)));
      bindNum("#tk-sim-ad", (v) => (state.pro.adSpendPercent = Math.min(100, v)));
      bindNum("#tk-sim-withholding", (v) => (state.pro.withholdingPercent = Math.min(100, v)));
      bindNum("#tk-sim-disc", (v) => (state.pro.campaignDiscountPercent = Math.min(99, v)));

      body.querySelector("#tk-vat-mode").addEventListener("change", (e) => {
        state.pro.vatMode = e.target.value;
        updateLiveOutput();
      });
      body.querySelector("#tk-preset-desi").addEventListener("change", (e) => {
        if (!e.target.value) return;
        state.costInputs.shippingCost = parseFloat(e.target.value);
        body.querySelector("#tk-sim-ship").value = state.costInputs.shippingCost;
        updateLiveOutput();
      });
      body.querySelector("#tk-preset-cat").addEventListener("change", (e) => {
        if (!e.target.value) return;
        state.costInputs.commissionRatePercent = parseFloat(e.target.value);
        body.querySelector("#tk-sim-comm").value = state.costInputs.commissionRatePercent;
        updateLiveOutput();
      });

      body.querySelectorAll("[data-quick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const mode = btn.dataset.quick;
          const costVal = parseFloat(state.productCost);
          let next = null;
          if (mode === "reset") next = product.salePrice;
          else if (mode === "undercut") next = Math.max(1, lowestSeller - 1);
          else if (Number.isFinite(costVal) && costVal >= 0) {
            const target = mode === "breakeven" ? 0 : mode === "m15" ? 15 : 25;
            next = C.solvePriceForTargetMargin({ productCost: costVal, ...state.costInputs, ...state.pro }, target);
          } else {
            errorEl.textContent = "Önce ürün maliyetini girin.";
            return;
          }
          if (next === null) {
            errorEl.textContent = "Bu gider oranlarıyla hedef marja ulaşılamıyor.";
            return;
          }
          errorEl.textContent = "";
          state.salePriceSim = Math.round(next * 100) / 100;
          priceInput.value = state.salePriceSim;
          sliderEl.value = U.clamp(state.salePriceSim, baseMin, baseMax);
          updateLiveOutput();
        });
      });

      body.querySelector("#tk-sim-apply-local").addEventListener("click", async () => {
        errorEl.textContent = "";
        const costVal = parseFloat(state.productCost);
        if (!Number.isFinite(costVal) || costVal < 0) {
          errorEl.textContent = "Geçerli bir ürün maliyeti girin.";
          return;
        }
        await saveProductCost(product.productId, costVal);
        currentProSettings = { ...state.pro };
        await chrome.storage.local.set({ proSettings: currentProSettings });

        statusEl.textContent = "✓ Bu ürün için güncellendi (varsayılan değişmedi)";
        const res = await U.sendMessage({
          type: "ANALYZE",
          payload: { ...product, salePrice: state.salePriceSim, productCost: costVal, overrides: state.costInputs },
        });
        if (res.ok) state.backendData = res.data;
        showToast(shadow, "Sadece bu ürün için hesaplandı");
      });

      body.querySelector("#tk-sim-save-default").addEventListener("click", async () => {
        errorEl.textContent = "";
        const costVal = parseFloat(state.productCost);
        if (!Number.isFinite(costVal) || costVal < 0) {
          errorEl.textContent = "Geçerli bir ürün maliyeti girin.";
          return;
        }
        await saveProductCost(product.productId, costVal);
        currentProSettings = { ...state.pro };
        currentCostDefaults = { ...state.costInputs };
        await chrome.storage.local.set({ proSettings: currentProSettings });

        const saveRes = await U.sendMessage({ type: "SAVE_COST_DEFAULTS", costDefaults: state.costInputs });
        if (!saveRes.ok) {
          errorEl.textContent = saveRes.error || "Varsayılanlar kaydedilemedi.";
          return;
        }
        statusEl.textContent = "✓ Tüm yeni analizler için varsayılan kaydedildi";
        showToast(shadow, "Varsayılan maliyetler kaydedildi");
      });

      updateLiveOutput();
    }

    function renderSellersBody(body) {
      const allSellers = [];
      if (product.buybox?.sellerName) {
        allSellers.push({
          name: `${product.buybox.sellerName} (Buybox)`,
          price: product.salePrice,
          rating: product.buybox.sellerRating,
          freeShipping: false,
          fastDelivery: false,
          isBuybox: true,
        });
      }
      for (const s of product.otherSellers) {
        allSellers.push({ ...s, isBuybox: false });
      }
      allSellers.sort((a, b) => a.price - b.price);

      if (!allSellers.length) {
        body.innerHTML = `
          <div class="tk-note-box" style="background:#f8fafc;border-color:#e5e7eb;color:#374151;">
            Bu üründe başka satıcı bulunamadı (tek satıcı / kendi markası olabilir — rekabet düşük!).
          </div>
          <button class="tk-btn tk-btn-outline" id="tk-sim-solo-btn">Fiyat Simülatörünü Aç</button>
        `;
        body.querySelector("#tk-sim-solo-btn").addEventListener("click", () => {
          state.activeTab = "sim";
          render();
        });
        return;
      }

      const prices = allSellers.map((s) => s.price);
      const minP = Math.min(...prices);
      const maxP = Math.max(...prices);
      const avgP = prices.reduce((a, b) => a + b, 0) / prices.length;

      body.innerHTML = `
        <div class="tk-stats-grid">
          <div class="tk-stat"><span>En Düşük</span><strong>${U.formatTl(minP)}</strong></div>
          <div class="tk-stat"><span>Ortalama / Max</span><strong>${U.formatTl(avgP, 0)} · ${U.formatTl(maxP, 0)}</strong></div>
        </div>
        <div class="tk-seller-list">
          ${allSellers
            .map((s) => {
              const isCheapest = s.price === minP;
              const tags = [
                s.rating !== null ? `★ ${s.rating}` : null,
                s.freeShipping ? "Kargo Bedava" : null,
                s.fastDelivery ? "Hızlı" : null,
              ]
                .filter(Boolean)
                .join(" · ");
              return `
                <div class="tk-seller-item ${isCheapest ? "tk-seller-cheapest" : ""}">
                  <div class="tk-seller-top">
                    <span class="tk-seller-name">${U.escapeHtml(s.name)}</span>
                    <span class="tk-seller-price">${U.formatTl(s.price)}</span>
                  </div>
                  <div class="tk-seller-bottom">
                    <span>${U.escapeHtml(tags || "—")}</span>
                    <button class="tk-link-btn" data-undercut="${s.price}">-1 TL simüle et →</button>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
        <p class="tk-hint">Trendyol'un "Tümünü Gör" ile gizlediği satıcılar sayfada yüklü değilse burada görünmez.</p>
      `;

      body.querySelectorAll("[data-undercut]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const targetPrice = Math.max(1, parseFloat(btn.dataset.undercut) - 1);
          state.salePriceSim = Math.round(targetPrice * 100) / 100;
          state.activeTab = "sim";
          render();
          showToast(shadow, `Simülatör ${U.formatTl(state.salePriceSim)} fiyatına ayarlandı`);
        });
      });
    }

    render();
  }

  // ==================== LISTING / SEARCH PAGE SCANNER ====================

  function injectCardBadge(item, shadow, onToggleWatch) {
    if (!currentProSettings.showListingBadges) return;
    const card = item.cardEl;
    if (!card || card.querySelector(`.${BADGE_CLASS}`)) return;

    const computedPos = window.getComputedStyle(card).position;
    if (computedPos === "static") card.style.position = "relative";

    const badge = document.createElement("div");
    badge.className = BADGE_CLASS;
    const saved = isInWatchlist(item.productId);
    const tierColor = item.demandScore >= 70 ? "#047857" : item.demandScore >= 45 ? "#b45309" : "#4b5563";
    badge.style.cssText = [
      "position:absolute",
      "top:6px",
      "left:6px",
      "z-index:20",
      "display:flex",
      "align-items:center",
      "gap:4px",
      "background:rgba(17,24,39,0.88)",
      "color:#fff",
      "font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif",
      "font-size:10px",
      "font-weight:700",
      "padding:3px 6px",
      "border-radius:999px",
      "backdrop-filter:blur(4px)",
      "box-shadow:0 2px 8px rgba(0,0,0,0.22)",
      "pointer-events:auto",
    ].join(";");

    const dot = document.createElement("span");
    dot.textContent = `🧭 ${item.demandScore}`;
    dot.style.color = tierColor === "#047857" ? "#6ee7b7" : tierColor === "#b45309" ? "#fcd34d" : "#e5e7eb";
    badge.appendChild(dot);

    const starBtn = document.createElement("button");
    starBtn.type = "button";
    starBtn.textContent = saved ? "★" : "☆";
    starBtn.title = saved ? "Aday listesinden çıkar" : "Aday listesine ekle";
    starBtn.style.cssText = `border:none;background:none;color:${saved ? "#fbbf24" : "#fff"};cursor:pointer;padding:0 1px;font-size:12px;line-height:1;`;
    starBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const added = await onToggleWatch(item);
      starBtn.textContent = added ? "★" : "☆";
      starBtn.style.color = added ? "#fbbf24" : "#fff";
      showToast(shadow, added ? "★ Aday listesine eklendi" : "Aday listesinden çıkarıldı");
    });
    badge.appendChild(starBtn);
    card.appendChild(badge);
  }

  function exportListingCsv(items) {
    const headers = ["Ürün ID", "Ürün Adı", "Marka", "Fiyat (TL)", "Puan", "Yorum Sayısı", "Talep Skoru", "Etiketler", "URL"];
    const rows = items.map((i) => [
      i.productId,
      i.productName,
      i.brand || "",
      i.salePrice.toFixed(2).replace(".", ","),
      i.rating ?? "",
      i.reviewCount ?? "",
      i.demandScore,
      (i.badges || []).join(" | "),
      i.productUrl,
    ]);
    const file = `trendykar-tarama-${new Date().toISOString().slice(0, 10)}.csv`;
    U.downloadCsv(file, headers, rows);
  }

  function renderListingScanner(shadow, initialItems) {
    let items = initialItems;
    let modalOpen = false;
    let filterText = "";
    let minReviews = 0;
    let minRating = 0;
    let sortBy = "demand";

    const saveItem = (item) =>
      toggleWatchlistItem({
        productId: item.productId,
        productUrl: item.productUrl,
        productName: item.productName,
        brand: item.brand,
        category: null,
        imageUrl: item.imageUrl,
        salePrice: item.salePrice,
        productCost: null,
        netProfit: null,
        marginPercent: null,
        roiPercent: null,
        sellerCount: null,
        rating: item.rating,
        reviewCount: item.reviewCount,
        note: "",
      });

    function refreshCardBadges() {
      document.querySelectorAll(`.${BADGE_CLASS}`).forEach((el) => el.remove());
      if (currentProSettings.showListingBadges) {
        items.forEach((item) => injectCardBadge(item, shadow, saveItem));
      }
    }

    function renderDock() {
      const old = shadow.querySelector(".tk-dock");
      if (old) old.remove();
      const dock = document.createElement("div");
      dock.className = "tk-dock";
      dock.innerHTML = `
        <span>🧭 <strong>${items.length}</strong> ürün tarandı</span>
        <button class="tk-dock-btn" id="tk-open-table">Tablo & Filtre</button>
        <button class="tk-dock-btn tk-dock-ghost" id="tk-export-csv">CSV</button>
        <button class="tk-dock-btn tk-dock-ghost" id="tk-toggle-badges" title="Kart rozetlerini aç/kapat">${currentProSettings.showListingBadges ? "Rozet: Açık" : "Rozet: Kapalı"}</button>
      `;
      shadow.appendChild(dock);

      dock.querySelector("#tk-open-table").addEventListener("click", () => {
        modalOpen = true;
        renderModal();
      });
      dock.querySelector("#tk-export-csv").addEventListener("click", () => {
        exportListingCsv(getFilteredItems());
        showToast(shadow, "CSV indirildi (Excel uyumlu)");
      });
      dock.querySelector("#tk-toggle-badges").addEventListener("click", async () => {
        currentProSettings.showListingBadges = !currentProSettings.showListingBadges;
        await chrome.storage.local.set({ proSettings: currentProSettings });
        refreshCardBadges();
        renderDock();
      });
    }

    function getFilteredItems() {
      const q = filterText.trim().toLocaleLowerCase("tr-TR");
      const filtered = items.filter((i) => {
        if (q && !i.productName.toLocaleLowerCase("tr-TR").includes(q)) return false;
        if (minReviews > 0 && (i.reviewCount || 0) < minReviews) return false;
        if (minRating > 0 && (i.rating || 0) < minRating) return false;
        return true;
      });
      filtered.sort((a, b) => {
        if (sortBy === "price_asc") return a.salePrice - b.salePrice;
        if (sortBy === "price_desc") return b.salePrice - a.salePrice;
        if (sortBy === "reviews") return (b.reviewCount || 0) - (a.reviewCount || 0);
        if (sortBy === "rating") return (b.rating || 0) - (a.rating || 0);
        return b.demandScore - a.demandScore;
      });
      return filtered;
    }

    function renderModal() {
      const old = shadow.querySelector(".tk-modal-backdrop");
      if (old) old.remove();
      if (!modalOpen) return;

      const backdrop = document.createElement("div");
      backdrop.className = "tk-modal-backdrop";
      backdrop.innerHTML = `
        <div class="tk-modal">
          <div class="tk-modal-header">
            <span>🧭 TrendyKâr — Sayfa Tarayıcı (${items.length} Ürün)</span>
            <button class="tk-icon-btn" id="tk-modal-close">✕</button>
          </div>
          <div class="tk-modal-toolbar">
            <input type="text" id="tk-flt-q" placeholder="Ürün veya marka ara..." value="${U.escapeHtml(filterText)}" />
            <input type="number" id="tk-flt-rev" placeholder="Min yorum" min="0" style="width:100px;" value="${minReviews || ""}" />
            <input type="number" id="tk-flt-rat" placeholder="Min puan" min="0" max="5" step="0.1" style="width:95px;" value="${minRating || ""}" />
            <select id="tk-flt-sort">
              <option value="demand" ${sortBy === "demand" ? "selected" : ""}>Sırala: Talep Skoru</option>
              <option value="reviews" ${sortBy === "reviews" ? "selected" : ""}>Sırala: Yorum Sayısı</option>
              <option value="rating" ${sortBy === "rating" ? "selected" : ""}>Sırala: Puan</option>
              <option value="price_asc" ${sortBy === "price_asc" ? "selected" : ""}>Sırala: Fiyat (Artan)</option>
              <option value="price_desc" ${sortBy === "price_desc" ? "selected" : ""}>Sırala: Fiyat (Azalan)</option>
            </select>
            <button class="tk-dock-btn" id="tk-modal-csv" style="margin-left:auto;">Excel CSV İndir</button>
          </div>
          <div class="tk-modal-body" id="tk-modal-table-wrap"></div>
        </div>
      `;
      shadow.appendChild(backdrop);

      const updateTable = () => {
        const rows = getFilteredItems();
        const wrap = backdrop.querySelector("#tk-modal-table-wrap");
        if (!rows.length) {
          wrap.innerHTML = `<p style="padding:24px;text-align:center;color:#6b7280;">Filtreye uyan ürün bulunamadı.</p>`;
          return;
        }
        wrap.innerHTML = `
          <table class="tk-table">
            <thead>
              <tr>
                <th>Ürün</th>
                <th>Fiyat</th>
                <th>Puan</th>
                <th>Yorum</th>
                <th>Talep</th>
                <th>Etiketler</th>
                <th>Aday</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map((i) => {
                  const saved = isInWatchlist(i.productId);
                  const chipClass = i.demandScore >= 70 ? "tk-chip-green" : i.demandScore >= 45 ? "tk-chip-orange" : "tk-chip-gray";
                  return `
                    <tr>
                      <td>
                        <div class="tk-table-product">
                          ${i.imageUrl ? `<img src="${U.escapeHtml(i.imageUrl)}" alt="" />` : ""}
                          <a href="${U.escapeHtml(i.productUrl)}" target="_blank" rel="noopener noreferrer">${U.escapeHtml(i.productName)}</a>
                        </div>
                      </td>
                      <td style="white-space:nowrap;font-weight:700;">${U.formatTl(i.salePrice)}</td>
                      <td>${i.rating ? `★ ${i.rating}` : "—"}</td>
                      <td>${i.reviewCount ?? "—"}</td>
                      <td><span class="tk-chip ${chipClass}">${i.demandScore}/100</span></td>
                      <td>${(i.badges || []).slice(0, 2).map((b) => `<span class="tk-chip tk-chip-gray" style="margin-right:3px;">${U.escapeHtml(b)}</span>`).join("") || "—"}</td>
                      <td><button class="tk-pill-btn" data-watch-id="${U.escapeHtml(i.productId)}">${saved ? "★ Eklendi" : "☆ Ekle"}</button></td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        `;
        wrap.querySelectorAll("[data-watch-id]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const target = items.find((x) => x.productId === btn.dataset.watchId);
            if (!target) return;
            const added = await saveItem(target);
            btn.textContent = added ? "★ Eklendi" : "☆ Ekle";
            refreshCardBadges();
            showToast(shadow, added ? "★ Aday listesine eklendi" : "Aday listesinden çıkarıldı");
          });
        });
      };

      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) {
          modalOpen = false;
          renderModal();
        }
      });
      backdrop.querySelector("#tk-modal-close").addEventListener("click", () => {
        modalOpen = false;
        renderModal();
      });
      backdrop.querySelector("#tk-flt-q").addEventListener("input", (e) => {
        filterText = e.target.value;
        updateTable();
      });
      backdrop.querySelector("#tk-flt-rev").addEventListener("input", (e) => {
        minReviews = parseInt(e.target.value, 10) || 0;
        updateTable();
      });
      backdrop.querySelector("#tk-flt-rat").addEventListener("input", (e) => {
        minRating = parseFloat(e.target.value) || 0;
        updateTable();
      });
      backdrop.querySelector("#tk-flt-sort").addEventListener("change", (e) => {
        sortBy = e.target.value;
        updateTable();
      });
      backdrop.querySelector("#tk-modal-csv").addEventListener("click", () => {
        exportListingCsv(getFilteredItems());
        showToast(shadow, "CSV indirildi (Excel uyumlu)");
      });

      updateTable();
    }

    refreshCardBadges();
    renderDock();

    // Infinite scroll ile yeni kartlar eklendiğinde otomatik yeniden tara (hafif debounce ile).
    const rescan = U.debounce(() => {
      const fresh = S.scrapeListingCards();
      if (fresh.length !== items.length) {
        items = fresh;
        refreshCardBadges();
        renderDock();
        if (modalOpen) renderModal();
      }
    }, 500);

    window.addEventListener("scroll", rescan, { passive: true });
    listingObserver = {
      disconnect() {
        window.removeEventListener("scroll", rescan);
      },
    };
  }

  // ==================== BOOTSTRAP & SPA ROUTER ====================

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function waitForOtherSellers(maxAttempts = 6, intervalMs = 380) {
    let prev = S.scrapeOtherSellers();
    for (let i = 0; i < maxAttempts; i++) {
      await sleep(intervalMs);
      const curr = S.scrapeOtherSellers();
      if (curr.length > 0 && curr.length === prev.length) return curr;
      prev = curr;
    }
    return prev;
  }

  async function init() {
    const myRun = ++runId;
    teardownUI();

    const pageType = S.getPageType(location.href);
    if (pageType === "NONE") return;

    const localState = await loadLocalState();
    if (myRun !== runId) return;

    if (pageType === "LISTING") {
      // İlk kartların render olmasını kısaca bekle.
      let items = S.scrapeListingCards();
      for (let i = 0; i < 4 && items.length < 3; i++) {
        await sleep(450);
        if (myRun !== runId) return;
        items = S.scrapeListingCards();
      }
      if (!items.length) return;
      const shadow = createShadowRoot();
      renderListingScanner(shadow, items);
      return;
    }

    // PRODUCT PAGE
    let product = S.scrapeProduct();
    if (!product || !product.salePrice) {
      await sleep(600);
      if (myRun !== runId) return;
      product = S.scrapeProduct();
      if (!product || !product.salePrice) return;
    }

    const shadow = createShadowRoot();
    const history = await recordPriceSnapshot(product);
    if (myRun !== runId) return;

    const meResult = await U.sendMessage({ type: "GET_ME" });
    if (myRun !== runId) return;

    let loggedOut = false;
    let accessDeniedReason = null;
    if (!meResult.ok) {
      loggedOut = true;
    } else {
      currentUserEmail = meResult.data.user?.email ?? null;
      if (meResult.data.costDefaults) {
        currentCostDefaults = { ...currentCostDefaults, ...meResult.data.costDefaults };
      }
      if (!meResult.data.access?.allowed) {
        accessDeniedReason = meResult.data.access?.reason || "Erişiminiz kısıtlı.";
      }
    }

    product.otherSellers = await waitForOtherSellers();
    if (myRun !== runId) return;
    const hasMainSeller = Boolean(document.querySelector(".merchant-title-header, .seller-info, [class*='merchant-box']"));
    product.sellerCount = hasMainSeller ? 1 + product.otherSellers.length : product.otherSellers.length || product.sellerCount;

    const rememberedCost =
      product.productId && localState.productCosts[product.productId] !== undefined
        ? localState.productCosts[product.productId]
        : localState.lastCost;

    renderProductApp(shadow, product, {
      panelState: localState.panelState,
      initialCost: rememberedCost,
      history,
      loggedOut,
      accessDeniedReason,
    });
  }

  function handleUrlChange() {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      init();
    }
  }

  // Ağır document.body MutationObserver yerine hafif SPA navigasyon dinleme.
  if (typeof window.navigation?.addEventListener === "function") {
    window.navigation.addEventListener("navigatesuccess", handleUrlChange);
  }
  window.addEventListener("popstate", handleUrlChange);
  window.addEventListener("hashchange", handleUrlChange);
  setInterval(handleUrlChange, 700);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if ("token" in changes) {
      init();
    }
    if ("watchlist" in changes) {
      currentWatchlist = Array.isArray(changes.watchlist.newValue) ? changes.watchlist.newValue : [];
    }
    if ("proSettings" in changes) {
      currentProSettings = { ...C.DEFAULT_PRO_SETTINGS, ...(changes.proSettings.newValue || {}) };
    }
  });

  init();
})();
