importScripts("config.js");

async function getToken() {
  const { token } = await chrome.storage.local.get("token");
  return token ?? null;
}

async function apiFetch(path, options = {}) {
  const token = await getToken();
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE_URL}${path}`, { ...options, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, status: res.status, error: body.error || "Bilinmeyen bir hata oluştu.", code: body.code };
  }
  return { ok: true, data: body };
}

async function handleAuth(path, email, password) {
  const result = await apiFetch(path, { method: "POST", body: JSON.stringify({ email, password }) });
  if (result.ok) {
    await chrome.storage.local.set({ token: result.data.token, user: result.data.user });
  }
  return result;
}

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
          // lastCost de temizlenir: paylaşımlı bilgisayarda sonraki kullanıcının
          // panelinde önceki kullanıcının girdiği ürün maliyeti kalmasın diye.
          await chrome.storage.local.remove(["token", "user", "lastCost"]);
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
      sendResponse({ ok: false, error: "Sunucuya ulaşılamadı. Backend çalışıyor mu kontrol edin." });
    }
  })();
  return true; // async response
});
