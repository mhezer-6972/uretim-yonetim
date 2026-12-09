# WSL2 Ubuntu ve VS Code ile yerel çalıştırma

## Güvenlik

Bu yerel F5 profili Replit PostgreSQL veritabanına `DATABASE_URL` üzerinden
bağlanır. Canlı veriler `public`, Test verileri aynı veritabanındaki ayrı
`test` şemasında tutulur. Canlı seçiliyken yapılan kayıt, düzenleme ve silmeler
Canlı sistemi etkiler. Üretim e-postalarını otomatik alan Gmail arka plan
işlemi yerel profilde `NODE_ENV=development` nedeniyle başlamaz.

Veritabanı adreslerini, Clerk anahtarlarını ve `SESSION_SECRET` değerini
`.env.local` içinde tutun. Bu dosyayı Git'e, sohbetlere veya ZIP'lere eklemeyin.
Test şeması aynı veritabanının kapasite ve yedekleme kaynaklarını paylaşır;
uygulama sorguları şema sınırını aşmaz. Neon'daki eski Test kayıtları Replit
geliştirme veritabanının `test` şemasına bir kez kopyalandı; Neon kaynağı
değiştirilmedi. Replit Publish şemayı uygular, kayıtları kopyalamaz. Bu nedenle
yayımlanmış veritabanının Test şeması ve kayıtları ayrı olarak aktarılmalıdır;
Canlı `public` verileri bu aktarımın parçası değildir.

## İlk kurulum

1. Windows PowerShell'i Yönetici olarak açıp Ubuntu'yu kurun:

   ```powershell
   wsl --install -d Ubuntu
   ```

   İstenirse Windows'u yeniden başlatın, Ubuntu'yu açıp Linux kullanıcı adınızı
   belirleyin.

2. VS Code'da **WSL** uzantısını kurun. Projeyi Windows'un `/mnt/c` dizininden
   değil, Ubuntu'nun kendi dosya alanından çalıştırın. Örneğin arşivi
   `~/projects/uretim-yonetimi` içine açın; sonra Ubuntu terminalinde:

   ```bash
   cd ~/projects/uretim-yonetimi
   code .
   ```

   VS Code penceresinin WSL: Ubuntu'ya bağlı olduğuna dikkat edin.

3. VS Code terminalinde sürümleri kontrol edip bağımlılıkları kurun:

   ```bash
   node --version
   corepack enable
   corepack prepare pnpm@10.26.1 --activate
   pnpm --version
   pg_restore --version
   pnpm install --frozen-lockfile
   ```

   Node sürümü 24.x, PostgreSQL araçları 17.x olmalıdır.

## Test şeması

Geliştirme veritabanında Test şeması uygulamanın mevcut yapısından hazırlanır.
Yayımlanmış veritabanına aynı yapı Replit Publish üzerinden uygulanır. Test
şeması eksik veya gerideyse API Test erişimini kapatır; sorguları `public`
şemasına yönlendirmez.

## Özel yerel ayarlar

Proje kökünde `.env.local.example` dosyasını `.env.local` adıyla kopyalayın;
yalnızca kendi bilgisayarınızda düzenleyin:

```bash
cp .env.local.example .env.local
chmod 600 .env.local
```

`.env.local` içine:

- `DATABASE_URL`: hem `public` Canlı hem de yalıtılmış `test` şemasını içeren
  Replit PostgreSQL bağlantı adresi.
- Clerk değerleri: localhost'ta kullanımı ve Canlı şirket erişimi uygun olan
  anahtarlar.
- `LOCAL_DUAL_DATABASE=true` ve
  `LIVE_DB_WRITES_ACKNOWLEDGED=true`: Test ve Canlı şemalarının aynı veritabanı
  içinde ayrı olduğunu doğrulayıp Canlı veriye yazma riskini kabul ettiğinizde.

Bağlantı adreslerindeki parolaları komut geçmişine, ekran görüntüsüne veya
sohbete koymayın.

## F5 ile başlatma

`.env.local` ayarlandıktan ve bağımlılıklar kurulduktan sonra VS Code'da
**Run and Debug / Çalıştır ve Hata Ayıkla** bölümünden
**Üretim Yönetimi (Canlı + Test)** seçip F5'e basın. API ve Vite web sunucusu
ayrı terminallerde başlar. Tarayıcıda:

```text
http://localhost:5173
```

Durdurmak için VS Code'daki Stop düğmesini kullanın. İlk açılışta yerel uygulama
**Test** ortamını seçer. Gerçek Canlı veriye geçmek için uygulamadaki Veri
Tabanı seçiminden Canlı'yı ayrıca seçin.

## Dış hizmet sınırları

- Proje, her iki veritabanında da eşleşen şema bekler; `/api/settings/database`
  bağlantı durumunu doğrular.
- Clerk kullanıcı kimliği şirket yetkileri için kullanılır. Replit geliştirme
  ve Canlı Clerk tenant'ları farklı kimlikler verebilir. Aynı e-posta tek başına
  Canlı şirkete erişim sağlamaz; çalışan/şirket yetkisini aşmaya çalışmayın.
- Şirket logoları ve stok fotoğrafları Replit Object Storage sidecar'ına bağlıdır.
  Bu dosya işlemleri WSL'de ayrıca depolama uyarlaması olmadan çalışmayabilir.
