# Photo Gallery — Multi-Cloud (Azure + Google Cloud)

Entra ID ile giriş yapılan, fotoğraf yükleme / listeleme / önizleme (thumbnail) sunan bir galeri uygulaması.
Ön yüz, API, kimlik ve sırlar Azure'da; depolama, veritabanı ve görüntü işleme Google Cloud'da çalışır.
Tüm altyapı Terraform ile (remote state), tüm dağıtım GitHub Actions ile yapılır. Bulutlara erişim
OIDC / workload identity federation ile olur: **repoda ve CI'da hiçbir sır, hiçbir bulut anahtarı yoktur.**

## Mimari

```
Tarayıcı (SPA, MSAL) ── Entra ID girişi (auth code + PKCE) ──▶ Microsoft Entra ID
  │  ▲
  │  └── statik dosyalar ◀── Azure Static Web Apps (Free)
  │
  ├── Bearer token ──▶ Azure Functions (Node.js 22, Windows Consumption, scale-to-zero)
  │                     ├─ JWT doğrulama (Entra JWKS, aud, scp=Photos.ReadWrite)
  │                     ├─ GCP ayarları ◀── Azure Key Vault (Key Vault reference)
  │                     ├─ managed identity ─▶ GCP STS (workload identity federation, anahtarsız)
  │                     ├─ signed POST policy / signed GET URL (IAM signBlob)
  │                     └─ fotoğraf kayıtları ◀──▶ Firestore (native)
  │
  ├── doğrudan yükleme (signed POST, ≤10 MB, yalnızca görsel) ──▶ Cloud Storage (private) originals/
  │                                                                │ object finalized (Eventarc)
  │                                                                ▼
  │                                      Cloud Run function (sharp) ──▶ thumbnails/  + Firestore READY
  │
  └── upload_photo olayı ──▶ Google Analytics 4
```

## Repo yapısı

| Klasör | İçerik |
| --- | --- |
| `frontend/` | Vite + vanilla JS SPA (MSAL, doğrudan GCS yükleme, GA4 `upload_photo` olayı) |
| `api/` | Azure Functions (Node.js v4 programlama modeli) |
| `functions/thumbnail/` | Cloud Storage olayıyla tetiklenen, thumbnail üreten Cloud Run function |
| `infra/bootstrap/` | Remote state + GitHub OIDC/WIF (bir kez, elle uygulanır) — [README](infra/bootstrap/README.md) |
| `infra/azure/` | Static Web App, Function App, Key Vault, Entra app registration'lar — [README](infra/azure/README.md) |
| `infra/gcp/` | Cloud Storage, Firestore, Cloud Run function, Azure→GCP federasyonu — [README](infra/gcp/README.md) |
| `.github/workflows/` | `pr.yml`: sır taraması, lint, test, build, `terraform plan` · `deploy.yml`: main'e merge'de apply + deploy |

## Kurulum

1. Elle yapılan adımlar ve bootstrap: [infra/bootstrap/README.md](infra/bootstrap/README.md)
2. GitHub variables (sır değil): `AZURE_*`, `TFSTATE_*`, `GCP_*`, `GA_MEASUREMENT_ID`
3. PR aç → kontroller ve plan çalışır → `main`'e merge → `deploy.yml` sırasıyla:
   `infra/azure` apply → `infra/gcp` apply (thumbnail fonksiyonu dahil) → API deploy + restart + smoke test → ön yüz build + deploy

## Güvenlik özeti

- **Sırsız CI:** Azure'a OIDC federated credential, GCP'ye Workload Identity Federation; GitHub'da yalnızca *variables*.
  SWA dağıtım token'ı çalışma anında `az` ile alınır ve maskelenir.
- **Anahtarsız uygulama:** Azure Function → GCP erişimi managed identity + WIF ile; servis hesabı anahtarı yok.
  Key Vault yalnızca GCP yapılandırmasını tutar ve Function App'e Key Vault reference olarak verir.
- **Yükleme kısıtları:** İmzalı POST politikası türü ve 10 MB sınırını GCS tarafında zorlar; fonksiyon boyutu tekrar kontrol eder.
- **Gizlilik:** Bucket'lar private (public access prevention), görüntüler kısa ömürlü signed URL ile; veri kullanıcıya göre ayrık (`oid`).
- **Repo:** gitignore'da state/tfvars/env/anahtar kalıpları; PR'da tüm geçmişte gitleaks taraması; GitHub secret scanning + push protection.

## Maliyet

Ücretsiz katmanlar ve 0'a ölçeklenen servisler: SWA Free, Functions Consumption (aylık 1M istek), Key Vault (işlem başı, kuruşlar),
Log Analytics (günlük 0.1 GB kota), Cloud Storage `us-central1` (5 GB ücretsiz), Firestore ücretsiz kota, Cloud Run functions
(min 0 instance, aylık ücretsiz kota), Cloud Build ücretsiz dakikalar. Ücret çıkarabilecek tek kalem state/fonksiyon
storage hesaplarının kuruşluk depolama ücretidir.
