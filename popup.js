function sendMessage(message) {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, resolve));
}

const authView = document.getElementById("auth-view");
const accountView = document.getElementById("account-view");

function showAuthView() {
  authView.classList.remove("hidden");
  accountView.classList.add("hidden");
}

function showAccountView() {
  authView.classList.add("hidden");
  accountView.classList.remove("hidden");
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.tab;
    document.getElementById("login-form").classList.toggle("hidden", tab !== "login");
    document.getElementById("signup-form").classList.toggle("hidden", tab !== "signup");
  });
});

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("login-email").value;
  const password = document.getElementById("login-password").value;
  const errorEl = document.getElementById("login-error");
  errorEl.textContent = "";

  const result = await sendMessage({ type: "LOGIN", email, password });
  if (!result.ok) {
    errorEl.textContent = result.error;
    return;
  }
  await loadAccountView();
});

document.getElementById("signup-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("signup-email").value;
  const password = document.getElementById("signup-password").value;
  const errorEl = document.getElementById("signup-error");
  errorEl.textContent = "";

  const result = await sendMessage({ type: "SIGNUP", email, password });
  if (!result.ok) {
    errorEl.textContent = result.error;
    return;
  }
  await loadAccountView();
});

document.getElementById("logout-btn").addEventListener("click", async () => {
  await sendMessage({ type: "LOGOUT" });
  showAuthView();
});

document.getElementById("renew-btn").addEventListener("click", () => {
  chrome.tabs.create({ url: SHOPIER_PRODUCT_URL });
});

function daysLeft(dateStr) {
  const diffMs = new Date(dateStr).getTime() - Date.now();
  return Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
}

function formatDate(dateStr) {
  return new Date(dateStr).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
}

async function loadAccountView() {
  const result = await sendMessage({ type: "GET_ME" });
  if (!result.ok) {
    showAuthView();
    return;
  }

  const { user, access, costDefaults } = result.data;
  const statusEl = document.getElementById("account-status");

  if (user.subscriptionStatus === "TRIAL") {
    const days = daysLeft(user.trialEndsAt);
    statusEl.innerHTML = access.allowed
      ? `<strong>${user.email}</strong><br/>Ücretsiz deneme: <strong>${days} gün</strong> kaldı.`
      : `<strong>${user.email}</strong><br/><span class="warn">Deneme süreniz doldu.</span>`;
  } else if (user.subscriptionStatus === "ACTIVE") {
    if (user.subscriptionRenewsAt) {
      const days = daysLeft(user.subscriptionRenewsAt);
      statusEl.innerHTML = access.allowed
        ? `<strong>${user.email}</strong><br/>Abonelik aktif ✓<br/>Bitiş tarihi: <strong>${formatDate(user.subscriptionRenewsAt)}</strong> (${days} gün kaldı)`
        : `<strong>${user.email}</strong><br/><span class="warn">Aboneliğinizin süresi doldu.</span>`;
    } else {
      statusEl.innerHTML = `<strong>${user.email}</strong><br/>Abonelik aktif ✓`;
    }
  } else {
    statusEl.innerHTML = `<strong>${user.email}</strong><br/><span class="warn">Aktif abonelik yok.</span>`;
  }

  if (costDefaults) {
    document.getElementById("cost-commission").value = costDefaults.commissionRatePercent;
    document.getElementById("cost-shipping").value = costDefaults.shippingCost;
    document.getElementById("cost-packaging").value = costDefaults.packagingCost;
    document.getElementById("cost-vat").value = costDefaults.vatRatePercent;
    document.getElementById("cost-other-fixed").value = costDefaults.otherCostFixed;
    document.getElementById("cost-other-percent").value = costDefaults.otherCostPercent;
  }

  showAccountView();
}

document.getElementById("cost-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const costDefaults = {
    commissionRatePercent: parseFloat(document.getElementById("cost-commission").value) || 0,
    shippingCost: parseFloat(document.getElementById("cost-shipping").value) || 0,
    packagingCost: parseFloat(document.getElementById("cost-packaging").value) || 0,
    vatRatePercent: parseFloat(document.getElementById("cost-vat").value) || 0,
    otherCostFixed: parseFloat(document.getElementById("cost-other-fixed").value) || 0,
    otherCostPercent: parseFloat(document.getElementById("cost-other-percent").value) || 0,
  };
  await sendMessage({ type: "SAVE_COST_DEFAULTS", costDefaults });
  const saved = document.getElementById("cost-saved");
  saved.classList.add("visible");
  setTimeout(() => saved.classList.remove("visible"), 1500);
});

loadAccountView();
