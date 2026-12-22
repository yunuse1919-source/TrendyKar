# 🧭 TrendyKâr

**TrendyKâr**, Trendyol satıcılarının inceledikleri ürünlerin satmaya değer olup olmadığını saniyeler içinde anlamalarını sağlayan bir **Chrome eklentisidir (Manifest V3)**.

Ürün sayfasında açılan yan panel üzerinden satış fiyatını, diğer satıcıları ve maliyet kalemlerini dikkate alarak tahmini net kâr, kâr marjı, rekabet özeti ve fiyat önerisi sunar.

---

## ✨ Özellikler

- **Anlık Ürün Okuma:** Trendyol ürün sayfalarındaki (`*-p-*`) fiyat, marka, kategori, puan, yorum sayısı ve diğer satıcı bilgilerini otomatik algılar.
- **Kâr / Maliyet Hesaplama:** Ürün maliyeti, komisyon oranı (%), kargo gideri, paketleme gideri, KDV oranı (%) ve diğer sabit/yüzdesel giderleri hesaba katar.
- **Varsayılan Maliyet Ayarları:** Eklenti popup'ı veya ürün paneli üzerinden kaydedilen maliyet ayarları tüm sonraki analizlerde otomatik kullanılır.
- **Rakip Satıcı Özeti:** Sayfadaki diğer satıcıların sayısını, en düşük fiyatı ve en ucuz satıcı listesini gösterir.
- **Fiyat Önerisi ve Skor:** Net kâr ve marja göre ürün skoru (0–100), kısa değerlendirme ve önerilen satış fiyatı sunar.
- **SPA Navigasyon Desteği:** Trendyol içinde sayfa yenilenmeden ürünler arası geçiş yapıldığında paneli otomatik günceller.
- **Hesap ve Abonelik Yönetimi:** Eklenti popup'ı üzerinden giriş/kayıt, ücretsiz deneme/abonelik durumu takibi ve güvenli çıkış.

---

## 🛠️ Kullanılan Teknolojiler

- **Chrome Extension Manifest V3**
- **JavaScript** (Content Script, Background Service Worker, Popup)
- **HTML5 / CSS3** (Shadow DOM ile izole arayüz)
- **Chrome Extension API** (`chrome.storage.local`, `chrome.runtime.sendMessage`, `chrome.tabs.create`)

---

## 📁 Proje Yapısı

```text
.
├── manifest.json            # Manifest V3 yapılandırması ve izinler
├── config.js                # API adresi ve ödeme bağlantısı yapılandırması
├── background.js            # Arka plan service worker (API istekleri & oturum yönetimi)
├── content.js               # Trendyol ürün sayfası veri okuma ve analiz paneli
├── content.css              # Sayfa içi panel stilleri (Shadow DOM)
├── popup.html               # Eklenti popup arayüzü
├── popup.css                # Popup stilleri
├── popup.js                 # Giriş, kayıt ve varsayılan maliyet ayarları mantığı
└── icons/
    ├── generate-icons.js    # PNG ikon üretici Node.js betiği
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## 📦 Kurulum (Geliştirici Modu)

1. Bu repoyu bilgisayarınıza klonlayın veya ZIP olarak indirip çıkartın:
   ```bash
   git clone https://github.com/yunuse1919-source/TrendyKar.git
   ```
2. Google Chrome'da adres çubuğuna `chrome://extensions/` yazıp Enter'a basın.
3. Sağ üst köşedeki **Geliştirici modu (Developer mode)** anahtarını açın.
4. Sol üstte beliren **Paketlenmemiş öğe yükle (Load unpacked)** butonuna tıklayın.
5. İndirdiğiniz `TrendyKar` klasörünü seçin.
6. Herhangi bir Trendyol ürün sayfasını (`https://www.trendyol.com/...-p-...`) açarak sağ üstteki **TrendyKâr** ikonundan giriş yapıp kullanmaya başlayabilirsiniz.

---

## 🌐 Chrome Web Store

- **Chrome Web Store:** [TrendyKâr - Chrome Web Store](https://chromewebstore.google.com/detail/trendyk%C3%A2r/pmfgbdofkgieahnochcgocdfmnjdfplo)

---

## ℹ️ Not

Bu repo yalnızca **TrendyKâr Chrome eklentisi (frontend)** kodlarını içerir. Eklenti, kullanıcı kimlik doğrulama ve kâr/skor analizi için harici bir backend API'sine bağlanır (`config.js`). Backend adresi değiştiğinde `config.js` içindeki `API_BASE_URL` ve `manifest.json` içindeki `host_permissions` alanlarının güncellenmesi gerekir.
