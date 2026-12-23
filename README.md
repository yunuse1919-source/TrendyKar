# 🧭 TrendyKâr

**TrendyKâr**, Trendyol satıcılarının inceledikleri ürünlerin satmaya değer olup olmadığını saniyeler içinde anlamalarını sağlayan bir **Chrome eklentisidir (Manifest V3)**.

Ürün sayfasında açılan sürüklenebilir/küçültülebilir panel üzerinden AI skor, canlı **What-If** kâr simülatörü, rakip satıcı kıyaslaması, yerel fiyat geçmişi takibi ve aday ürün listesi sunar. Arama ve kategori sayfalarında ise tüm ürünleri tarayıp filtreleme ve Excel uyumlu CSV dışa aktarma sağlar.

---

## ✨ Özellikler (v0.2.0)

### Ürün Sayfası (`*-p-*`)
- **Modern, Sürüklenebilir & Küçültülebilir Panel:** Shadow DOM ile izole arayüz; konumu ve küçültme durumu hatırlanır (`🧭` yüzen rozet).
- **AI Skor & Detaylı Analiz (Analiz Sekmesi):** Backend üzerinden ürün skoru (0–100 SVG gösterge), net kâr, kâr marjı, **ROI**, **başabaş (break-even) fiyatı**, önerilen fiyat ve AI yorumu.
- **Canlı What-If Simülatörü (Simülatör Sekmesi):**
  - Satış fiyatı slider'ı ve hızlı hedef butonları (`Başabaş`, `%15 Marj`, `%25 Marj`, `En Ucuz -1 TL`).
  - **Hızlı şablonlar:** Desi bazlı kargo ve kategori bazlı komisyon presetleri (otomatik kategori önerisi ile; tahmini/düzenlenebilir).
  - **İleri e-ticaret giderleri:** İade oranı (%), Reklam/ACOS (%), E-ticaret stopajı (%), Kampanya indirimi (%) ve **Net KDV / Basit KDV** hesaplama modu.
  - **"Sadece Bu Ürün"** vs **"Varsayılan Kaydet"** ayrımı (varsayılan ayarlar yanlışlıkla ezilmez).
- **Rakip Satıcı İstihbaratı (Satıcılar Sekmesi):** Buybox satıcısı, diğer satıcılar, en düşük / ortalama / max fiyat aralığı, ücretsiz kargo ve hızlı teslimat rozetleri, tek tıkla `-1 TL simüle et`.
- **Yerel Fiyat Geçmişi (Sparkline):** Ziyaret ettiğiniz ürünlerin fiyat, satıcı ve yorum sayısı değişimlerini yerelde kaydedip mini grafik ve fark rozetleriyle gösterir.
- **Ürün Bazlı Maliyet Hafızası:** Her üründe girdiğiniz maliyet ayrı hatırlanır (çıkış yapıldığında gizlilik için temizlenir).

### Arama & Kategori Sayfaları
- **Sayfa Tarayıcı Dock:** Açık sayfadaki tüm ürünleri otomatik tarar (infinite scroll dahil).
- **Kart Üstü Mini Rozetler:** Talep skoru (0–100) ve tek tıkla aday listesine ekleme (`☆ / ★`). İstenirse tek tıkla açılıp kapatılabilir.
- **Tablo & Filtre Modalı:** Metin arama, minimum yorum/puan filtreleme, talep/fiyat/yorum/puan sıralama.
- **Excel Uyumlu CSV Export:** Türkçe karakter destekli (UTF-8 BOM + `;` ayraçlı) dışa aktarma.

### Popup (`Hesap` · `Maliyet` · `Adaylar`)
- **Aday Ürünler (Watchlist):** Kaydedilen ürünlerde arama, tedarikçi/alış notu ekleme, Trendyol'da açma, silme ve CSV export.
- **Eklenti İkonunda Sayaç:** Kayıtlı aday ürün sayısı ikon rozetinde görünür.
- **Güvenli Çıktı & Dayanıklılık:** Tüm dinamik metinlerde HTML escape, API isteklerinde zaman aşımı koruması, `alert()` yerine satır içi bildirimler.

---

## 🛠️ Proje Yapısı (Build Gerektirmez)

```text
.
├── manifest.json            # Manifest V3 yapılandırması (ekstra izin gerektirmez)
├── config.js                # Backend API adresi ve Shopier ödeme linki
├── background.js            # Service worker (API, timeout, rozet sayacı, oturum)
├── utils.js                 # Ortak yardımcılar (escapeHtml, TL/%, CSV, mesajlaşma)
├── calculator.js            # Canlı kâr/ROI/başabaş motoru ve Türkiye şablonları
├── scraper.js               # JSON-LD (@graph) + DOM fallback ürün & liste okuyucu
├── content.js               # Ürün paneli (Analiz/Simülatör/Satıcılar) & liste tarayıcı
├── content.css              # Shadow DOM stilleri
├── popup.html / .css / .js  # 3 sekmeli popup (Hesap, Maliyet, Adaylar)
├── icons/                   # Eklenti ikonları ve generate-icons.js
├── backend/                 # TypeScript + Express 5 + SQLite REST API
│   ├── src/                 # Auth, Abonelik, Shopier Webhook, Kâr/Skor Motoru, Watchlist
│   ├── tests/               # Vitest + Supertest birim ve entegrasyon testleri
│   ├── Dockerfile           # Çok aşamalı production container
│   └── railway.json         # Railway deploy yapılandırması
└── .github/workflows/ci.yml # Otomatik frontend + backend CI kontrolleri
```

---

## 📦 Kurulum (Geliştirici Modu)

### Chrome Eklentisi
1. Repoyu klonlayın veya ZIP olarak indirip çıkartın:
   ```bash
   git clone https://github.com/yunuse1919-source/TrendyKar.git
   ```
2. Chrome'da `chrome://extensions/` adresine gidin.
3. Sağ üstten **Geliştirici modu (Developer mode)** anahtarını açın.
4. **Paketlenmemiş öğe yükle (Load unpacked)** ile `TrendyKar` klasörünü seçin.
5. Herhangi bir Trendyol ürün veya arama sayfasını açıp sağ üstteki **TrendyKâr** ikonundan giriş yapın.

### Backend API
Detaylı kurulum ve endpoint dokümantasyonu için [backend/README.md](backend/README.md) dosyasına bakın:
```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

---

## 🌐 Chrome Web Store

- **Chrome Web Store:** [TrendyKâr - Chrome Web Store](https://chromewebstore.google.com/detail/trendyk%C3%A2r/pmfgbdofkgieahnochcgocdfmnjdfplo)

---

## ℹ️ Not

Bu repo artık hem **TrendyKâr Chrome eklentisini (frontend)** hem de **TypeScript/Express 5 tabanlı production-ready backend API'sini (`backend/`)** içerir. Backend adresi değiştiğinde `config.js` içindeki `API_BASE_URL` ve `manifest.json` içindeki `host_permissions` alanlarını güncelleyebilirsiniz.
