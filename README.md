# Photo Gallery — Multi-Cloud (Azure + Google Cloud)

Microsoft Entra ID ile giriş yapılan bir fotoğraf galerisi. Kullanıcı fotoğraf yükler, yüklediklerini listeler,
küçük resim (thumbnail) önizlemesini görür ve orijinali açar.
Ön yüz, API, kimlik ve yapılandırma **Azure**'da; depolama, veritabanı ve görüntü işleme **Google Cloud**'da çalışır.
Tüm altyapı Terraform ile (remote state), tüm dağıtım GitHub Actions ile yapılır. Bulutlara erişim
OIDC / workload identity federation ile olur: **repoda ve CI'da hiçbir sır, hiçbir bulut anahtarı yoktur.**

| | |
| --- | --- |
| **Canlı adres** | https://victorious-grass-07041e50f.5.azurestaticapps.net |
| **Demo video** | _[Demo video bağlantısı buraya eklenecek](#demo-video)_ |
| **Katkıda bulunan** | Ayberk Şilen (tek kişilik proje) |

## İçindekiler

- [Mimari](#mimari)
- [Hangi bileşen hangi bulutta ve neden](#hangi-bileşen-hangi-bulutta-ve-neden)
- [Bir yüklemenin yolculuğu](#bir-yüklemenin-yolculuğu)
- [Repo yapısı](#repo-yapısı)
- [Nasıl deploy edilir](#nasıl-deploy-edilir)
- [Elle yapılanlar](#elle-yapılanlar)
- [Güvenlik](#güvenlik)
- [Maliyet](#maliyet)
- [Katkılar](#katkılar)
- [Demo video](#demo-video)

## Mimari

```mermaid
flowchart LR
    user(["Kullanıcı<br/>(tarayıcı)"])

    subgraph azure["Microsoft Azure"]
        entra["Microsoft Entra ID<br/>app registration"]
        swa["Static Web Apps (Free)<br/>SPA: Vite + MSAL"]
        func["Azure Functions<br/>Node.js 22, Consumption<br/>managed identity"]
        kv["Key Vault<br/>GCP yapılandırması"]
        appi["Application Insights<br/>+ Log Analytics"]
    end

    subgraph gcp["Google Cloud"]
        sts["Security Token Service<br/>Workload Identity Federation"]
        gcs[("Cloud Storage (private)<br/>originals/ · thumbnails/")]
        fs[("Firestore (native)<br/>users/{id}/photos")]
        eventarc["Eventarc<br/>object finalized"]
        thumb["Cloud Run function<br/>Node.js 22 + sharp"]
    end

    ga["Google Analytics 4<br/>upload_photo olayı"]

    subgraph github["GitHub"]
        repo["Repo (public)"]
        actions["GitHub Actions<br/>PR: test + plan<br/>main: apply + deploy"]
    end

    user -- "(1) giriş (auth code + PKCE)" --> entra
    user -- "statik dosyalar" --> swa
    user -- "(2) REST + Bearer token" --> func
    func -. "Key Vault reference" .-> kv
    func -- "(3) MI token → federe token" --> sts
    func -- "imzalı POST / GET URL" --> gcs
    func -- "kayıtlar" --> fs
    user -- "(4) doğrudan yükleme (≤10 MB)" --> gcs
    gcs --> eventarc --> thumb
    thumb -- "(5) thumbnail yaz" --> gcs
    thumb -- "durum: READY" --> fs
    user -- "(6) olay" --> ga
    func -.-> appi

    repo --> actions
    actions -- "OIDC (federated credential)" --> azure
    actions -- "OIDC (WIF)" --> gcp
```

Kısaca:
1. Tarayıcı Entra ID'den token alır.
2. Azure Function token'ı doğrular ve GCP'ye **anahtarsız** erişir: kendi managed identity token'ını GCP STS'te
   federe bir token'a çevirir.
3. Fotoğrafın kendisi API'den geçmez. Tarayıcı onu imzalı bir POST politikasıyla doğrudan Cloud Storage'a yükler.
4. Yükleme bir olay üretir. Cloud Run function thumbnail'i yazar ve Firestore kaydını `READY` yapar.

## Hangi bileşen hangi bulutta ve neden

### Neden Google Cloud? (AWS'den geçiş)

Proje başta **Azure + AWS** olarak tasarlandı: S3, Lambda, DynamoDB ve S3 presigned URL'leri.
Yeni açılan AWS hesabı **hesap doğrulaması tamamlanana kadar kısıtlandı**: kuruluş politikası (SCP) gerekli
servis çağrılarını açıkça reddetti (`explicit deny`). Teslim süresi içinde doğrulamanın bitmesi garanti
olmadığından ikinci bulut **Google Cloud** oldu. Mimari aynı kaldı, servisler birebir karşılıklarıyla değişti:

| AWS (ilk tasarım) | Google Cloud (uygulanan) | Not |
| --- | --- | --- |
| S3 (private bucket) | Cloud Storage (private bucket, public access prevention) | |
| S3 presigned POST | GCS V4 signed POST policy | 10 MB ve dosya türü sınırı aynen korundu |
| Lambda (S3 event) | Cloud Run function (Eventarc `object.finalized`) | `sharp` ile thumbnail |
| DynamoDB | Firestore (native mode) | TTL ile yarım kalan yüklemeler silinir |
| Key Vault'ta AWS erişim anahtarı | **Anahtar yok:** Workload Identity Federation | Daha güvenli bir sonuç |

### Bileşenler

| Bileşen | Bulut | Ne yapar | Neden burada |
| --- | --- | --- | --- |
| **Entra ID app registration** | Azure | Kullanıcı girişi; API kapsamı `Photos.ReadWrite` | Ödevin kimlik gereksinimi; MSAL ile SPA'da PKCE akışı |
| **Static Web Apps** (Free) | Azure | SPA'yı yayınlar; CSP ve güvenlik başlıkları | Ücretsiz katman, global CDN, Actions'tan tek adımda deploy |
| **Azure Functions** (Y1 Consumption, Windows) | Azure | REST API; JWT doğrulama; imzalı URL üretimi; Firestore kayıtları | 0'a ölçeklenir; **managed identity** sayesinde GCP'ye anahtarsız erişim |
| **Key Vault** (RBAC) | Azure | GCP proje, bucket, servis hesabı ve WIF audience değerleri | Yapılandırma koddan ayrı; Function App'e *Key Vault reference* olarak verilir |
| **Application Insights + Log Analytics** | Azure | API logları ve hataları | Günlük 0,1 GB kota ile ücretsiz kotada kalır |
| **Cloud Storage** | Google Cloud | Orijinaller (`originals/`) ve thumbnail'ler (`thumbnails/`) | Private; imzalı POST politikası boyut ve türü **sunucu tarafında** zorlar; `us-central1` ücretsiz kotası |
| **Firestore** (native) | Google Cloud | `users/{oid}/photos/{id}` kayıtları, `PENDING → READY/FAILED` | Sunucusuz, ücretsiz günlük kota, TTL desteği |
| **Cloud Run function** (2nd gen) | Google Cloud | Yükleme olayında en fazla 400 px'lik WebP thumbnail üretir | Storage olayıyla yerel tetikleme; min 0 instance |
| **Workload Identity Federation** | Google Cloud | Azure managed identity ve GitHub OIDC token'larını kabul eder | Servis hesabı anahtarı gerekmez |
| **Google Analytics 4** | Google | `upload_photo` özel olayı (`file_type`, `file_size_kb`) | gtag.js ile, GTM yok |
| **GitHub Actions** | GitHub | PR kontrolleri + `terraform plan`; main'de apply + deploy | OIDC ile her iki buluta sırsız erişim |

**Bölgeler:**
- Azure: Static Web App **eastus2**; Function App, Key Vault ve storage **swedencentral**. Yeni abonelikte
  westeurope yeni müşteri kabul etmedi. Ayrıntı: [bootstrap README](infra/bootstrap/README.md#bölge-notu-azure).
- Google Cloud: **us-central1** (Cloud Storage ücretsiz kotası için); Firestore **nam5**.

## Bir yüklemenin yolculuğu

```mermaid
sequenceDiagram
    autonumber
    actor U as Tarayıcı
    participant E as Entra ID
    participant F as Azure Function
    participant S as GCP STS
    participant G as Cloud Storage
    participant D as Firestore
    participant T as Thumbnail function

    U->>E: Giriş (MSAL, PKCE)
    E-->>U: Access token (scp=Photos.ReadWrite)
    U->>F: POST /api/photos/uploads (ad, tür, boyut)
    F->>F: Token doğrula, tür ve boyutu kontrol et
    F->>S: Managed identity token → federe GCP token
    F->>D: Kayıt: PENDING (24 saat TTL)
    F-->>U: İmzalı POST politikası (≤10 MB, tam Content-Type)
    U->>G: Dosyayı doğrudan yükle
    G->>T: object.finalized olayı (Eventarc)
    T->>G: thumbnails/ altına WebP yaz
    T->>D: READY + boyutlar
    U->>F: GET /api/photos
    F-->>U: Liste + 15 dk geçerli imzalı thumbnail URL'leri
```

## Repo yapısı

| Klasör | İçerik |
| --- | --- |
| `frontend/` | Vite + vanilla JS SPA (MSAL, doğrudan GCS yükleme, GA4 `upload_photo` olayı) |
| `api/` | Azure Functions (Node.js v4 programlama modeli) + birim testleri |
| `functions/thumbnail/` | Cloud Storage olayıyla tetiklenen, thumbnail üreten Cloud Run function + birim testleri |
| `infra/bootstrap/` | Remote state + GitHub OIDC/WIF (bir kez, elle uygulanır) — [README](infra/bootstrap/README.md) |
| `infra/azure/` | Static Web App, Function App, Key Vault, Entra app registration'lar — [README](infra/azure/README.md) |
| `infra/gcp/` | Cloud Storage, Firestore, Cloud Run function, Azure→GCP federasyonu — [README](infra/gcp/README.md) |
| `.github/workflows/` | `pr.yml`: sır taraması, lint, test, build, `terraform plan` · `deploy.yml`: main'e merge'de apply + deploy |

Terraform state'leri:
- `infra/bootstrap`: **yerel**, çünkü remote backend'i kendisi oluşturur.
- `infra/azure`: Azure Storage'da (Entra ID ile erişim, erişim anahtarı kapalı).
- `infra/gcp`: Cloud Storage'da.

## Nasıl deploy edilir

### 1. Bir kez: ön koşullar ve bootstrap

Adım adım anlatım [infra/bootstrap/README.md](infra/bootstrap/README.md)'de. Özetle:

1. Azure, Google Cloud, GitHub ve GA4 hesapları; `terraform`, `az`, `gcloud`, `gh`, `node 22` araçları.
2. GCP projesini konsoldan açıp faturalandırmaya bağlayın.
3. `infra/bootstrap/azure` ve `infra/bootstrap/gcp` stack'lerini yerelde `terraform apply` ile uygulayın.
   Bunlar state depolarını, GitHub OIDC kimliklerini ve CI yetkilerini oluşturur.
4. Çıktıları GitHub *variables* olarak kaydedin (sır değildir):
   - `powershell -File infra/bootstrap/set-github-variables.ps1`
   - `gh variable set GA_MEASUREMENT_ID --body G-…`

### 2. Her değişiklik: PR'da plan, merge'de deploy

```mermaid
flowchart LR
    A["Dal + commit"] --> B["Pull request"]
    B --> C["pr.yml<br/>gitleaks · lint · test · build<br/>terraform fmt / validate / plan"]
    C --> D{"İnceleme"}
    D -- "merge (squash)" --> E["deploy.yml"]
    E --> F["infra/azure apply"] --> G["infra/gcp apply<br/>(thumbnail function dahil)"]
    G --> H["API deploy<br/>+ restart + health smoke test"]
    G --> I["Ön yüz build<br/>+ Static Web Apps deploy"]
```

- **PR açıldığında** (`pr.yml`):
  - Tüm git geçmişinde gitleaks sır taraması.
  - ESLint, API ve fonksiyon testleri (`node:test`), ön yüz build'i.
  - `terraform fmt -check`, dört stack için `validate`, `infra/azure` ve `infra/gcp` için `plan`.
- **main'e merge edildiğinde** (`deploy.yml`) sırasıyla:
  1. `infra/azure` apply.
  2. Azure çıktıları okunur, `infra/gcp` apply. GCP yapılandırması Key Vault'a yazılır; thumbnail fonksiyonu
     Cloud Build ile derlenir.
  3. Paralel iki iş:
     - **API:** Function App'e zip deploy, restart, `/api/health` testi.
     - **Ön yüz:** Terraform çıktılarıyla (client id, API adresi, GA ID) build, ardından Static Web Apps'e yükleme.
- Elle tetikleme: Actions → *Deploy* → *Run workflow* (`workflow_dispatch`).

### Yerelde çalıştırma ve test

```bash
npm ci && npm run lint                          # kök: ESLint
cd api && npm ci && npm test                    # API birim testleri
cd functions/thumbnail && npm ci && npm test    # thumbnail birim testleri
cd frontend && npm ci && npm run dev            # http://localhost:5173 (ayarlar: frontend/.env.example)
```

## Elle yapılanlar

Terraform ya da CI ile otomatikleştirilemeyen veya bilinçli olarak elle bırakılan adımlar:

| # | Adım | Neden elle |
| --- | --- | --- |
| 1 | Azure, Google Cloud, GitHub ve Google Analytics hesaplarının açılması | Hesap açma otomatikleştirilemez |
| 2 | Araçların kurulumu (`terraform`, `az`, `gcloud`, `gh`, `gitleaks`, `node`) | Geliştirici makinesi |
| 3 | `az login`, `gcloud auth login`, `gcloud auth application-default login`, `gh auth login` | Etkileşimli giriş |
| 4 | **GCP projesi `ayberk-photo-gallery-1213`** konsoldan oluşturuldu ve Free Trial faturalandırma hesabına bağlandı | Terraform ile proje oluşturmak kuruluş ya da faturalandırma düzeyinde ek yetki ister |
| 5 | GitHub reposunun (public) oluşturulması | Bootstrap'ın OIDC kimlikleri repo adına bağlıdır |
| 6 | GitHub'da **secret scanning** ve **push protection**'ın açılması | Repo güvenlik ayarı |
| 7 | `infra/bootstrap/azure` ve `infra/bootstrap/gcp` için yerelde `terraform apply` (state yerel ve gitignore'da) | Tavuk-yumurta: remote state ve CI kimlikleri bunlarla oluşur |
| 8 | Bootstrap tfvars'a GitHub owner ve repo **sayısal ID**'lerinin yazılması (`gh api …`) | GitHub bu repo için OIDC `sub` değerini ID'li biçimde gönderiyor |
| 9 | GitHub *variables* (`set-github-variables.ps1`) | Bootstrap çıktıları CI'a aktarılır; sır içermez |
| 10 | GA4 property + web data stream; Measurement ID `G-GBME727DHW` repo variable olarak | GA4 yönetimi Terraform'da yok |
| 11 | GitHub'da "Keep my email addresses private" | Public repoda commit e-postası gizliliği |
| 12 | İlk deploy'dan sonra bootstrap'ı `grant_me_key_vault_reader = true` ile yeniden uygulamak: operatöre Key Vault üzerinde **Key Vault Reader** (yalnızca secret adları) | Vault `infra/azure` ile oluşur; kişisel nesne ID'si public CI loglarına düşmesin diye atama yerelde yapılır |
| 13 | _Yapılacak:_ `main` için branch koruması (PR ve CI kontrolleri zorunlu) | Repo ayarı |

Ayrıntılı komutlar: [infra/bootstrap/README.md](infra/bootstrap/README.md).

## Güvenlik

- **Sırsız CI:** Azure'a OIDC federated credential, GCP'ye Workload Identity Federation ile erişilir. GitHub'da
  yalnızca *variables* var. SWA dağıtım token'ı çalışma anında `az` ile alınır ve loglarda maskelenir.
- **Anahtarsız uygulama:**
  - Azure Function → GCP erişimi managed identity + WIF ile; servis hesabı anahtarı yok.
  - GCP havuzu yalnızca bu Function App'in managed identity'sini kabul eder.
  - URL'ler IAM `signBlob` ile imzalanır.
- **API:**
  - Her istekte Entra token'ı doğrulanır (imza, issuer, audience, `scp`).
  - Veri kullanıcıya göre ayrıktır (`oid`).
  - CORS yalnızca SWA adresine ve yerel geliştirme adresine izin verir.
- **Yükleme kısıtları:**
  - İmzalı POST politikası türü (JPEG, PNG, WebP, GIF) ve 10 MB sınırını GCS tarafında zorlar.
  - Thumbnail fonksiyonu boyutu tekrar kontrol eder.
- **Gizlilik:** Bucket'lar private (public access prevention). Görüntüler 15 dakika geçerli imzalı URL ile açılır.
- **Ön yüz:** Static Web Apps üzerinde katı CSP ve güvenlik başlıkları.
- **Repo:**
  - gitignore'da state, tfvars, env ve anahtar kalıpları var.
  - Her PR'da tüm geçmişte gitleaks taraması çalışır.
  - GitHub secret scanning ve push protection açık.
- **En az yetki:** CI kimliklerinin yetkileri ve bilinen ödünleşimler
  [bootstrap README](infra/bootstrap/README.md#ci-kimliklerinin-yetkileri-en-az-yetki-notları)'de.

## Maliyet

### Tahmin

Tüm servisler ücretsiz katmanda ya da 0'a ölçeklenir. Varsayım: ödev ve demo kullanımı (aylık birkaç yüz
istek, 1 GB'tan az fotoğraf). Fiyatlar liste fiyatlarıdır, KDV hariç.

| Servis | Ücretsiz kota / fiyat | Beklenen aylık maliyet |
| --- | --- | --- |
| Static Web Apps | Free plan | 0 $ |
| Azure Functions (Consumption) | Aylık 1M çalıştırma + 400.000 GB-s ücretsiz | 0 $ |
| Function storage account (Standard LRS) | Depolama + işlem başına ücret | < 0,10 $ |
| Terraform state storage account | Birkaç KB | < 0,01 $ |
| Key Vault (Standard) | 10.000 işlem başına 0,03 $ | < 0,01 $ |
| Log Analytics + Application Insights | Aylık 5 GB ücretsiz; günlük 0,1 GB kota | 0 $ |
| Entra ID | Free | 0 $ |
| Cloud Storage (`us-central1`) | 5 GB-ay + işlem kotası Always Free | 0 $ |
| Firestore | 1 GiB, günde 50.000 okuma / 20.000 yazma ücretsiz | 0 $ |
| Cloud Run functions | Aylık 2M çağrı ücretsiz; min 0 instance | 0 $ |
| Eventarc / Pub/Sub | Pub/Sub aylık 10 GB ücretsiz | 0 $ |
| Cloud Build | Aylık 2.500 build-dakika ücretsiz | 0 $ |
| Artifact Registry (fonksiyon imajı) | 0,5 GB ücretsiz, sonrası 0,10 $/GB-ay | < 0,10 $ |
| IAM / STS / Workload Identity Federation | Ücretsiz | 0 $ |
| Google Analytics 4 | Ücretsiz | 0 $ |
| GitHub Actions | Public repoda ücretsiz | 0 $ |
| **Toplam** | | **≈ 0 $ (en kötü durumda < 1 $/ay)** |

Notlar:
- Google Cloud kullanımı Free Trial kredisinden düşer. Azure'da hiçbir kaynak sabit ücretli değildir.
- Function App, Cloud Run function ve Static Web App boştayken ücret almaz.
- İş bitince temizlik:
  - `terraform destroy` sırası: `infra/gcp` → `infra/azure` → bootstrap.
  - Ya da GCP projesini ve Azure resource group'larını silmek.

### Gerçek maliyet

**İki bulutta da gerçek harcama 0.**

> **Not:**
> - Ekran görüntüleri **13 Aralık 2026, 19:40**'ta alındı.
> - Bulut sağlayıcılarının maliyet verileri **8–24 saat gecikmeli** gelir; bu yüzden aynı günün kullanımı
>   görüntülere henüz yansımamış olabilir.
> - Beklenen tutar yine de yukarıdaki tahmine göre ≈ 0 $.

**Azure — Cost Management** (abonelik, Aralık 2026, birikimli): *No cost reported during this period.*

![Azure Cost Management: Aralık 2026 için raporlanan maliyet yok](docs/cost-azure.png)

**Google Cloud — Billing** (1–13 Aralık 2026): TRY 0,00; Free Trial kredisinin tamamı duruyor.

![Google Cloud Billing: 1–13 Aralık 2026 harcaması TRY 0,00](docs/cost-gcp.png)

## Katkılar

| Kişi | Katkı |
| --- | --- |
| **Ayberk Şilen** | Tek kişilik proje: mimari, ön yüz, API, thumbnail fonksiyonu, Terraform (bootstrap, Azure, GCP), GitHub Actions, güvenlik, dokümantasyon ve demo |

## Demo video

_[Demo video bağlantısı buraya eklenecek](#demo-video)_

Videoda gösterilenler:
- Giriş, yükleme, thumbnail ve önizleme.
- GA4 DebugView'da `upload_photo` olayı.
- Bir PR'da `terraform plan`, merge sonrasında otomatik deploy.
