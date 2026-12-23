export function buildOpenApiSpec() {
  return {
    openapi: "3.0.3",
    info: {
      title: "TrendyKâr API",
      version: "1.0.0",
      description:
        "TrendyKâr Chrome eklentisi için kimlik doğrulama, abonelik yönetimi, Shopier webhook, kâr/skor analizi, fiyat geçmişi ve aday ürün listesi REST API'si.",
    },
    servers: [{ url: "/" }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
    },
    paths: {
      "/health": { get: { summary: "Servis sağlık kontrolü", responses: { "200": { description: "OK" } } } },
      "/ready": { get: { summary: "Veritabanı hazırlık kontrolü", responses: { "200": { description: "Ready" } } } },
      "/api/auth/signup": { post: { summary: "Yeni hesap oluştur (3 gün ücretsiz deneme)", responses: { "201": { description: "Created" }, "409": { description: "Email exists" } } } },
      "/api/auth/login": { post: { summary: "Giriş yap ve JWT al", responses: { "200": { description: "OK" }, "401": { description: "Invalid credentials" } } } },
      "/api/me": {
        get: { summary: "Kullanıcı profili, abonelik erişim durumu ve varsayılan maliyetler", security: [{ bearerAuth: [] }], responses: { "200": { description: "OK" } } },
        patch: { summary: "Varsayılan maliyet kalemlerini güncelle", security: [{ bearerAuth: [] }], responses: { "200": { description: "OK" } } },
      },
      "/api/analyze": {
        post: {
          summary: "Ürün kâr/marj/ROI/başabaş, rekabet özeti, fiyat önerisi ve skor analizi (aktif abonelik gerektirir)",
          security: [{ bearerAuth: [] }],
          responses: { "200": { description: "OK" }, "402": { description: "Subscription required" } },
        },
      },
      "/api/analyses": { get: { summary: "Geçmiş analizleri sayfalı getir", security: [{ bearerAuth: [] }], responses: { "200": { description: "OK" } } } },
      "/api/products/{productId}/history": { get: { summary: "Ürünün fiyat/satıcı/yorum geçmişi", security: [{ bearerAuth: [] }], responses: { "200": { description: "OK" } } } },
      "/api/watchlist": {
        get: { summary: "Aday ürün listesini getir", security: [{ bearerAuth: [] }], responses: { "200": { description: "OK" } } },
        post: { summary: "Aday ürün ekle veya güncelle", security: [{ bearerAuth: [] }], responses: { "201": { description: "Created" } } },
      },
      "/api/watchlist/{productId}": {
        patch: { summary: "Aday ürün notunu/maliyetini güncelle", security: [{ bearerAuth: [] }], responses: { "200": { description: "OK" } } },
        delete: { summary: "Aday ürünü sil", security: [{ bearerAuth: [] }], responses: { "200": { description: "OK" } } },
      },
      "/api/webhooks/shopier": {
        post: {
          summary: "Shopier abonelik webhook (HMAC-SHA256 imza doğrulamalı ve idempotent)",
          responses: { "200": { description: "Processed" }, "401": { description: "Invalid signature" } },
        },
      },
    },
  };
}
