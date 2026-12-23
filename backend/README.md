# TrendyKâr Backend API

**TrendyKâr** Chrome eklentisi için geliştirilmiş; kimlik doğrulama, abonelik kontrolü, HMAC imzalı Shopier webhook, gerçekçi KDV-net kâr/ROI/başabaş motoru, fiyat geçmişi ve aday ürün listesi (Watchlist) sunan **TypeScript + Express 5 + SQLite (`node:sqlite`)** REST API'si.

## Öne Çıkan Mühendislik Özellikleri
- **Sıfır Native Bağımlılık:** Node.js 22 yerleşik `node:sqlite` (`WAL` modu, foreign key, parametreli sorgular) ve `node:crypto` (`scrypt` şifre hashleme, `timingSafeEqual` ile sıkı `HS256` JWT doğrulama).
- **Tam Güvenlik & Doğrulama:** `Zod` ile hem ortam değişkenleri hem tüm istek gövdeleri doğrulanır; `helmet`, sıkı CORS (`chrome-extension://*` + izinli origin'ler) ve rate limiting aktiftir.
- **Abonelik & Webhook Mimarisi:** Yeni kullanıcıya otomatik 3 günlük `TRIAL`; süresi dolduğunda `/api/analyze` ucu `402 Payment Required` döner. `POST /api/webhooks/shopier` ucu **HMAC-SHA256 imza doğrulamalı** ve **atomik transaction + idempotency** (`webhook_events`) korumalıdır.
- **Kâr & Skor Motoru:** Net KDV (satış KDV − indirilecek KDV), ROI, binary search tabanlı başabaş/hedef marj çözücü, rakip satıcı özeti ve opsiyonel OpenAI entegrasyonu (API anahtarı yoksa deterministik Türkçe analiz motoruna otomatik düşer).
- **OpenAPI & Dağıtım:** `/api/openapi.json`, `/health`, `/ready` uçları; çok aşamalı non-root `Dockerfile` ve Railway config (`railway.json`).

## Hızlı Başlangıç

```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

### Komutlar
- `npm run dev` — Hot-reload geliştirme sunucusu (`tsx watch`)
- `npm run typecheck` — Katı TypeScript tip kontrolü
- `npm run build` — Production derlemesi (`dist/`)
- `npm start` — Derlenmiş sunucuyu başlat
- `npm test` — Birim ve Supertest entegrasyon testleri (`vitest`)

## Başlıca Endpointler

| Method | Endpoint | Yetki | Açıklama |
|---|---|---|---|
| `GET` | `/health` | Public | Servis sağlık kontrolü |
| `GET` | `/ready` | Public | Veritabanı bağlantı kontrolü |
| `GET` | `/api/openapi.json` | Public | OpenAPI 3.0 şeması |
| `POST` | `/api/auth/signup` | Public | Kayıt + 3 günlük deneme başlatma |
| `POST` | `/api/auth/login` | Public | Giriş + JWT üretimi |
| `GET` | `/api/me` | Bearer | Profil, abonelik durumu, varsayılan maliyetler |
| `PATCH` | `/api/me` | Bearer | Varsayılan maliyetleri güncelle |
| `POST` | `/api/analyze` | Bearer + Aktif Abonelik | Kâr/ROI/başabaş, rekabet, skor ve yorum |
| `GET` | `/api/analyses` | Bearer | Sayfalı analiz geçmişi |
| `GET` | `/api/products/:productId/history` | Bearer | Fiyat/satıcı/yorum zaman serisi |
| `GET/POST` | `/api/watchlist` | Bearer | Aday ürün listesi getir / ekle-güncelle |
| `PATCH/DELETE` | `/api/watchlist/:productId` | Bearer | Not/maliyet güncelle veya sil |
| `POST` | `/api/webhooks/shopier` | HMAC-SHA256 | Idempotent ödeme webhook'u |

## Docker / Railway

```bash
docker build -t trendykar-backend ./backend
docker run -p 3001:3001 \
  -e JWT_SECRET="$(node -e 'console.log(require("crypto").randomBytes(48).toString("hex"))')" \
  -e SHOPIER_WEBHOOK_SECRET="your-shopier-secret" \
  trendykar-backend
```
