const U = window.TrendyKarUtils;
const C = window.TrendyKarCalculator;

const authView = document.getElementById("auth-view");
const accountView = document.getElementById("account-view");

let watchlistCache = [];

function showAuthView() {
  authView.classList.remove("hidden");
  accountView.classList.add("hidden");
}

function showAccountView() {
  authView.classList.add("hidden");
  accountView.classList.remove("hidden");
}

function populateDesiSelect() {
  const sel = document.getElementById("preset-desi");
  sel.innerHTML = [
    `<option value="">Desi seçerek kargoyu doldur...</option>`,
    ...C.DESI_SHIPPING_PRESETS.map((d) => `<option value="${d.cost}">${U.escapeHtml(d.label)} (${d.cost} TL)</option>`),
  ].join("");
  sel.addEventListener("change", () => {
    if (sel.value) document.getElementById("cost-shipping").value = sel.value;
  });
}

// Auth tabs
document.querySelectorAll("[data-auth-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-auth-tab]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.authTab;
    document.getElementById("login-form").classList.toggle("hidden", tab !== "login");
    document.getElementById("signup-form").classList.toggle("hidden", tab !== "signup");
  });
});

// Account nav tabs
document.querySelectorAll("[data-nav-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-nav-tab]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.navTab;
    document.getElementById("tab-account").classList.toggle("hidden", tab !== "account");
    document.getElementById("tab-costs").classList.toggle("hidden", tab !== "costs");
    document.getElementById("tab-watchlist").classList.toggle("hidden", tab !== "watchlist");
    if (tab === "watchlist") renderWatchlist();
  });
});

async function submitAuth(type, emailId, passId, errId, btnId) {
  const btn = document.getElementById(btnId);
  const errorEl = document.getElementById(errId);
  errorEl.textContent = "";
  btn.disabled = true;
  const origText = btn.textContent;
  btn.textContent = "Lütfen bekleyin...";

  const result = await U.sendMessage({
    type,
    email: document.getElementById(emailId).value.trim(),
    password: document.getElementById(passId).value,
  });

  btn.disabled = false;
  btn.textContent = origText;

  if (!result.ok) {
    errorEl.textContent = result.error;
    return;
  }
  await loadAccountView();
}

document.getElementById("login-form").addEventListener("submit", (e) => {
  e.preventDefault();
  submitAuth("LOGIN", "login-email", "login-password", "login-error", "login-submit");
});

document.getElementById("signup-form").addEventListener("submit", (e) => {
  e.preventDefault();
  submitAuth("SIGNUP", "signup-email", "signup-password", "signup-error", "signup-submit");
});

document.getElementById("logout-btn").addEventListener("click", async () => {
  await U.sendMessage({ type: "LOGOUT" });
  showAuthView();
});

document.getElementById("renew-btn").addEventListener("click", () => {
  chrome.tabs.create({ url: SHOPIER_PRODUCT_URL });
});

document.getElementById("open-trendyol-btn").addEventListener("click", () => {
  chrome.tabs.create({ url: "https://www.trendyol.com/cok-satanlar" });
});

function daysLeft(dateStr) {
  const diffMs = new Date(dateStr).getTime() - Date.now();
  return Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
}

function formatDate(dateStr) {
  return new Date(dateStr).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
}

async function refreshLocalStats() {
  const { watchlist = [], priceHistory = {}, proSettings = {} } = await chrome.storage.local.get([
    "watchlist",
    "priceHistory",
    "proSettings",
  ]);
  watchlistCache = Array.isArray(watchlist) ? watchlist : [];
  const mergedPro = { ...C.DEFAULT_PRO_SETTINGS, ...proSettings };

  document.getElementById("watch-count-badge").textContent = watchlistCache.length;
  document.getElementById("stat-watchlist").textContent = watchlistCache.length;
  document.getElementById("stat-history").textContent = Object.keys(priceHistory || {}).length;

  document.getElementById("pro-return").value = mergedPro.returnRatePercent;
  document.getElementById("pro-ad").value = mergedPro.adSpendPercent;
  document.getElementById("pro-withholding").value = mergedPro.withholdingPercent;
  document.getElementById("pro-disc").value = mergedPro.campaignDiscountPercent;
  document.getElementById("pro-vat-mode").value = mergedPro.vatMode;
  document.getElementById("pro-show-badges").checked = Boolean(mergedPro.showListingBadges);
}

async function loadAccountView() {
  const result = await U.sendMessage({ type: "GET_ME" });
  if (!result.ok) {
    showAuthView();
    return;
  }

  const { user, access, costDefaults } = result.data;
  const statusEl = document.getElementById("account-status");
  const safeEmail = U.escapeHtml(user?.email || "");

  if (user.subscriptionStatus === "TRIAL") {
    const days = daysLeft(user.trialEndsAt);
    statusEl.innerHTML = access.allowed
      ? `<strong>${safeEmail}</strong><br/>Ücretsiz deneme: <strong>${days} gün</strong> kaldı.`
      : `<strong>${safeEmail}</strong><br/><span class="warn">Deneme süreniz doldu.</span>`;
  } else if (user.subscriptionStatus === "ACTIVE") {
    if (user.subscriptionRenewsAt) {
      const days = daysLeft(user.subscriptionRenewsAt);
      statusEl.innerHTML = access.allowed
        ? `<strong>${safeEmail}</strong><br/>Abonelik aktif ✓<br/>Bitiş: <strong>${U.escapeHtml(formatDate(user.subscriptionRenewsAt))}</strong> (${days} gün kaldı)`
        : `<strong>${safeEmail}</strong><br/><span class="warn">Aboneliğinizin süresi doldu.</span>`;
    } else {
      statusEl.innerHTML = `<strong>${safeEmail}</strong><br/>Abonelik aktif ✓`;
    }
  } else {
    statusEl.innerHTML = `<strong>${safeEmail}</strong><br/><span class="warn">Aktif abonelik yok.</span>`;
  }

  if (costDefaults) {
    document.getElementById("cost-commission").value = costDefaults.commissionRatePercent;
    document.getElementById("cost-shipping").value = costDefaults.shippingCost;
    document.getElementById("cost-packaging").value = costDefaults.packagingCost;
    document.getElementById("cost-vat").value = costDefaults.vatRatePercent;
    document.getElementById("cost-other-fixed").value = costDefaults.otherCostFixed;
    document.getElementById("cost-other-percent").value = costDefaults.otherCostPercent;
  }

  await refreshLocalStats();
  showAccountView();
}

document.getElementById("cost-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errorEl = document.getElementById("cost-error");
  errorEl.textContent = "";

  const costDefaults = {
    commissionRatePercent: parseFloat(document.getElementById("cost-commission").value) || 0,
    shippingCost: parseFloat(document.getElementById("cost-shipping").value) || 0,
    packagingCost: parseFloat(document.getElementById("cost-packaging").value) || 0,
    vatRatePercent: parseFloat(document.getElementById("cost-vat").value) || 0,
    otherCostFixed: parseFloat(document.getElementById("cost-other-fixed").value) || 0,
    otherCostPercent: parseFloat(document.getElementById("cost-other-percent").value) || 0,
  };

  const proSettings = {
    returnRatePercent: parseFloat(document.getElementById("pro-return").value) || 0,
    adSpendPercent: parseFloat(document.getElementById("pro-ad").value) || 0,
    withholdingPercent: parseFloat(document.getElementById("pro-withholding").value) || 0,
    campaignDiscountPercent: parseFloat(document.getElementById("pro-disc").value) || 0,
    vatMode: document.getElementById("pro-vat-mode").value === "simple" ? "simple" : "net",
    showListingBadges: document.getElementById("pro-show-badges").checked,
  };

  const saveBtn = document.getElementById("cost-save-btn");
  saveBtn.disabled = true;

  await chrome.storage.local.set({ proSettings });
  const res = await U.sendMessage({ type: "SAVE_COST_DEFAULTS", costDefaults });
  saveBtn.disabled = false;

  if (!res.ok) {
    errorEl.textContent = res.error || "Maliyetler kaydedilemedi.";
    return;
  }

  const saved = document.getElementById("cost-saved");
  saved.classList.add("visible");
  setTimeout(() => saved.classList.remove("visible"), 1600);
});

// Watchlist
function renderWatchlist() {
  const query = document.getElementById("watch-search").value.trim().toLocaleLowerCase("tr-TR");
  const container = document.getElementById("watch-list");

  const filtered = watchlistCache.filter((item) => {
    if (!query) return true;
    return (
      String(item.productName || "").toLocaleLowerCase("tr-TR").includes(query) ||
      String(item.brand || "").toLocaleLowerCase("tr-TR").includes(query) ||
      String(item.note || "").toLocaleLowerCase("tr-TR").includes(query)
    );
  });

  if (!filtered.length) {
    container.innerHTML = `<div class="watch-empty">Henüz kayıtlı aday ürün yok.<br/>Trendyol ürün veya arama sayfalarındaki <strong>☆</strong> butonuna tıklayarak ekleyebilirsiniz.</div>`;
    return;
  }

  container.innerHTML = filtered
    .map((item) => {
      const profitClass = item.netProfit === null || item.netProfit === undefined ? "" : item.netProfit >= 0 ? "profit-pos" : "profit-neg";
      const profitText =
        item.netProfit !== null && item.netProfit !== undefined
          ? `<span class="${profitClass}">${U.escapeHtml(U.formatTl(item.netProfit))} (${U.escapeHtml(U.formatPercent(item.marginPercent))})</span>`
          : "";
      const roiText =
        item.roiPercent !== null && item.roiPercent !== undefined ? `<span>ROI ${U.escapeHtml(U.formatPercent(item.roiPercent, 0))}</span>` : "";

      return `
        <div class="watch-card" data-id="${U.escapeHtml(item.productId)}">
          <div class="watch-top">
            ${item.imageUrl ? `<img src="${U.escapeHtml(item.imageUrl)}" alt="" />` : ""}
            <div class="watch-meta">
              <div class="watch-title">${U.escapeHtml(item.productName)}</div>
              <div class="watch-sub">
                <strong>${U.escapeHtml(U.formatTl(item.salePrice))}</strong>
                ${profitText}
                ${roiText}
              </div>
              <div class="watch-sub" style="margin-top:2px;color:#6b7280;">
                ${item.rating ? `<span>★ ${U.escapeHtml(item.rating)}</span>` : ""}
                ${item.reviewCount !== null && item.reviewCount !== undefined ? `<span>${U.escapeHtml(item.reviewCount)} yorum</span>` : ""}
                ${item.sellerCount ? `<span>${U.escapeHtml(item.sellerCount)} satıcı</span>` : ""}
              </div>
            </div>
          </div>
          <input type="text" class="watch-note" data-note-id="${U.escapeHtml(item.productId)}" placeholder="Tedarikçi / alış notu ekle..." value="${U.escapeHtml(item.note || "")}" />
          <div class="watch-actions">
            <button type="button" class="link-btn" data-open-url="${U.escapeHtml(item.productUrl)}">Trendyol'da Aç ↗</button>
            <button type="button" class="link-btn danger" data-remove-id="${U.escapeHtml(item.productId)}">Sil</button>
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll("[data-open-url]").forEach((btn) => {
    btn.addEventListener("click", () => chrome.tabs.create({ url: btn.dataset.openUrl }));
  });

  container.querySelectorAll("[data-remove-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      watchlistCache = watchlistCache.filter((i) => i.productId !== btn.dataset.removeId);
      await chrome.storage.local.set({ watchlist: watchlistCache });
      await refreshLocalStats();
      renderWatchlist();
    });
  });

  container.querySelectorAll("[data-note-id]").forEach((input) => {
    const saveNote = U.debounce(async () => {
      const target = watchlistCache.find((i) => i.productId === input.dataset.noteId);
      if (!target) return;
      target.note = input.value;
      await chrome.storage.local.set({ watchlist: watchlistCache });
    }, 300);
    input.addEventListener("input", saveNote);
  });
}

document.getElementById("watch-search").addEventListener("input", renderWatchlist);

document.getElementById("watch-csv-btn").addEventListener("click", () => {
  if (!watchlistCache.length) return;
  const headers = [
    "Ürün ID",
    "Ürün Adı",
    "Marka",
    "Satış Fiyatı (TL)",
    "Maliyet (TL)",
    "Net Kâr (TL)",
    "Marj (%)",
    "ROI (%)",
    "Satıcı Sayısı",
    "Puan",
    "Yorum",
    "Not",
    "URL",
  ];
  const rows = watchlistCache.map((i) => [
    i.productId,
    i.productName,
    i.brand || "",
    i.salePrice ?? "",
    i.productCost ?? "",
    i.netProfit ?? "",
    i.marginPercent ?? "",
    i.roiPercent ?? "",
    i.sellerCount ?? "",
    i.rating ?? "",
    i.reviewCount ?? "",
    i.note || "",
    i.productUrl,
  ]);
  U.downloadCsv(`trendykar-adaylar-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
});

populateDesiSelect();
loadAccountView();
