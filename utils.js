(function (global) {
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatTl(value, decimals = 2) {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
    return `${Number(value).toLocaleString("tr-TR", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })} TL`;
  }

  function formatPercent(value, decimals = 1) {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
    return `%${Number(value).toFixed(decimals)}`;
  }

  function formatSignedTl(value) {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
    const num = Number(value);
    const prefix = num > 0 ? "+" : "";
    return `${prefix}${formatTl(num)}`;
  }

  function parseTlNumber(text) {
    if (typeof text === "number") return Number.isFinite(text) ? text : null;
    if (!text) return null;
    const cleaned = String(text)
      .replace(/[^\d.,-]/g, "")
      .replace(/\./g, "")
      .replace(",", ".");
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? num : null;
  }

  function extractProductId(url) {
    if (!url) return null;
    const match = String(url).match(/-p-(\d+)/);
    return match ? match[1] : null;
  }

  function normalizeProductUrl(url) {
    if (!url) return "";
    return String(url).split("?")[0].split("#")[0];
  }

  function scoreTier(score) {
    if (score >= 70) return "good";
    if (score >= 45) return "mid";
    return "bad";
  }

  function marginTier(marginPercent) {
    if (marginPercent >= 20) return "good";
    if (marginPercent >= 10) return "mid";
    return "bad";
  }

  function sendMessage(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: "Eklenti bağlantısı yenilendi, sayfayı yenileyin." });
            return;
          }
          resolve(response ?? { ok: false, error: "Sunucudan yanıt alınamadı." });
        });
      } catch {
        resolve({ ok: false, error: "Eklenti bağlantısı kurulamadı." });
      }
    });
  }

  function csvCell(value) {
    const str = String(value ?? "").replace(/"/g, '""');
    return `"${str}"`;
  }

  function buildCsv(headers, rows, delimiter = ";") {
    const lines = [headers.map(csvCell).join(delimiter)];
    for (const row of rows) {
      lines.push(row.map(csvCell).join(delimiter));
    }
    // UTF-8 BOM so Turkish characters open cleanly in Microsoft Excel.
    return `\uFEFF${lines.join("\r\n")}`;
  }

  function downloadCsv(filename, headers, rows) {
    const csv = buildCsv(headers, rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function formatRelativeDate(timestamp) {
    if (!timestamp) return "—";
    const diffMs = Date.now() - timestamp;
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return "Az önce";
    if (mins < 60) return `${mins} dk önce`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} sa önce`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} gün önce`;
    return new Date(timestamp).toLocaleDateString("tr-TR");
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function debounce(fn, ms = 150) {
    let timer = null;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  global.TrendyKarUtils = {
    escapeHtml,
    formatTl,
    formatPercent,
    formatSignedTl,
    parseTlNumber,
    extractProductId,
    normalizeProductUrl,
    scoreTier,
    marginTier,
    sendMessage,
    csvCell,
    buildCsv,
    downloadCsv,
    formatRelativeDate,
    clamp,
    debounce,
  };
})(typeof window !== "undefined" ? window : globalThis);
