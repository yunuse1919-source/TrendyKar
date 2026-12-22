importScripts("config.js");

const REQUEST_TIMEOUT_MS = 12000;

async function getToken() {
  const { token } = await chrome.storage.local.get("token");
  return token ?? null;
}

async function syncWatchlistBadge() {
  try {
    const { watchlist = [] } = await chrome.storage.local.get("watchlist");
    const count = Array.isArray(watchlist) ? watchlist.length : 0;
    await chrome.action.setBadgeText({ text: count > 0 ? String(count > 99 ? "99+" : count) : "" });
    await chrome.action.setBadgeBackgroundColor({ color: "#f27a1a" });
  } catch {
    // Ignore badge errors in restricted contexts
  }
}

async function apiFetch(path, options = {}) {
  const token = await getToken();
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(`${API_BASE_URL}${path}`, { ...options, headers, signal: controller.signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, status: res.status, error: body.error || "Bilinmeyen bir hata oluştu.", code: body.code };
    }
    return { ok: true, data: body };
  } catch (err) {
    if (err?.name === "AbortError") {
      return { ok: false, error: "Sunucu yanıt vermedi (zaman aşımı). Lütfen tekrar deneyin." };
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function handleAuth(path, email, password) {
  const result = await apiFetch(path, { method: "POST", body: JSON.stringify({ email, password }) });
  if (result.ok) {
    await chrome.storage.local.set({ token: result.data.token, user: result.data.user });
  }
  return result;
}

chrome.runtime.onInstalled.addListener(syncWatchlistBadge);
chrome.runtime.onStartup.addListener(syncWatchlistBadge);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && "watchlist" in changes) {
    syncWatchlistBadge();
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message.type) {
        case "SIGNUP":
          sendResponse(await handleAuth("/api/auth/signup", message.email, message.password));
          break;
        case "LOGIN":
          sendResponse(await handleAuth("/api/auth/login", message.email, message.password));
          break;
        case "LOGOUT":
          // Paylaşımlı bilgisayarda sonraki kullanıcının panelinde önceki maliyetler kalmasın diye temizlenir.
          await chrome.storage.local.remove(["token", "user", "lastCost", "productCosts"]);
          sendResponse({ ok: true });
          break;
        case "GET_ME":
          sendResponse(await apiFetch("/api/me"));
          break;
        case "SAVE_COST_DEFAULTS":
          sendResponse(await apiFetch("/api/me", { method: "PATCH", body: JSON.stringify(message.costDefaults) }));
          break;
        case "ANALYZE":
          sendResponse(await apiFetch("/api/analyze", { method: "POST", body: JSON.stringify(message.payload) }));
          break;
        case "GET_TOKEN":
          sendResponse({ token: await getToken() });
          break;
        default:
          sendResponse({ ok: false, error: "Bilinmeyen mesaj türü." });
      }
    } catch {
      sendResponse({ ok: false, error: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edin." });
    }
  })();
  return true; // async response
});
