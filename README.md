# Photo Gallery — Multi-Cloud (Azure + AWS)

Entra ID ile giriş yapılan, fotoğraf yükleme / listeleme / önizleme (thumbnail) sunan bir galeri uygulaması.
Ön yüz ve kimlik Azure'da, depolama ve görüntü işleme AWS'de çalışır. Tüm altyapı Terraform ile,
tüm dağıtım GitHub Actions (OIDC) ile yapılır; repoda hiçbir sır bulunmaz.

## Mimari

```
Tarayıcı (SPA, MSAL)  ──Entra ID girişi──▶  Microsoft Entra ID
   │  ▲
   │  └── statik dosyalar ◀── Azure Static Web Apps (Free)
   │
   ├── Bearer token ──▶ Azure Functions (Node.js, Consumption)
   │                      ├─ JWT doğrulama (Entra JWKS)
   │                      ├─ AWS bilgileri ◀── Azure Key Vault (Key Vault reference)
   │                      ├─ presigned POST / GET URL üretimi (S3)
   │                      └─ fotoğraf kayıtları ◀──▶ DynamoDB
   │
   └── doğrudan yükleme (presigned POST) ──▶ S3 (private) originals/
                                               │ ObjectCreated
                                               ▼
                                     Lambda (sharp) ──▶ S3 thumbnails/
                                               └──────▶ DynamoDB (status=READY)
```

## Repo yapısı

| Klasör | İçerik |
| --- | --- |
| `frontend/` | Vite + vanilla JS SPA (MSAL, GA4 `upload_photo` olayı) |
| `api/` | Azure Functions (Node.js v4 programlama modeli) |
| `lambda/thumbnail/` | S3 tetiklemeli thumbnail üreten AWS Lambda |
| `infra/bootstrap/` | Remote state + GitHub OIDC (bir kez, elle uygulanır) |
| `infra/azure/` | Static Web App, Function App, Key Vault, Entra app registration |
| `infra/aws/` | S3, Lambda, DynamoDB, API için IAM kullanıcısı |
| `.github/workflows/` | PR kontrolleri + `terraform plan`, main'e merge'de deploy |

## Kurulum

> Bu bölüm her adım tamamlandıkça doldurulacak.
