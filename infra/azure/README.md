# infra/azure

| Kaynak | Not |
| --- | --- |
| Static Web App (Free) | Ön yüz; dağıtım token'ı CI'da `az` ile anlık alınır, repoda saklanmaz |
| Function App (Windows, Consumption `Y1`) | Node.js API; system-assigned managed identity; CORS yalnızca SWA + localhost |
| Key Vault (RBAC) | GCP bilgileri (`gcp-*` sırları: proje, bucket, servis hesabı, WIF audience). Function App bunları **Key Vault reference** ile okur |
| Application Insights + Log Analytics | Günlük 0.1 GB kota ile ücretsiz sınır içinde |
| Entra app `photo-gallery-web` | SPA + API tek uygulama: SPA redirect URI'leri, `Photos.ReadWrite` scope'u, v2 token |
| Entra app `photo-gallery-gcp-federation` | Yalnızca bir *audience*: Function'ın managed identity'si bu kaynak için token alır, GCP bu token'ı kabul eder |

## Azure → GCP anahtarsız erişim

```
Function App (managed identity)
  └─ Entra token (aud = api://<federation-app>, sub = Function'ın principal ID'si)
       └─ GCP STS (workload identity pool, yalnızca bu tenant + bu sub)
            └─ photo-gallery-api servis hesabını taklit (impersonation) → GCS + Firestore
```

Hiçbir GCP servis hesabı anahtarı oluşturulmaz; Key Vault'ta yalnızca hangi proje/bucket/servis hesabı/WIF
sağlayıcısının kullanılacağı bilgisi durur.

State: `azurerm` backend (Entra ID kimliği, anahtarsız), anahtar `azure.tfstate`.

```powershell
az login
$env:ARM_SUBSCRIPTION_ID = "<subscription-id>"
terraform init -backend-config="resource_group_name=<TFSTATE_RESOURCE_GROUP>" -backend-config="storage_account_name=<TFSTATE_STORAGE_ACCOUNT>"
terraform plan
```

Uygulama sırası: **önce `infra/azure`, sonra `infra/gcp`** (GCP stack'i CORS için SWA adresini, federasyon
için Function kimliğini ve sırları yazacağı Key Vault'u bu stack'in state'inden okur).
