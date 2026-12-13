# infra/azure

| Kaynak | Not |
| --- | --- |
| Static Web App (Free) | Ön yüz; dağıtım token'ı CI'da `az` ile anlık alınır, repoda saklanmaz |
| Function App (Windows, Consumption `Y1`) | Node.js API; system-assigned managed identity; CORS yalnızca SWA + localhost |
| Key Vault (RBAC) | AWS bilgileri (`aws-*` sırları). Function App bunları **Key Vault reference** ile okur |
| Application Insights + Log Analytics | Günlük 0.1 GB kota ile ücretsiz sınır içinde |
| Entra app registration | SPA + API tek uygulama: SPA redirect URI'leri, `Photos.ReadWrite` scope'u, v2 token |

State: `azurerm` backend (Entra ID kimliği, anahtarsız), anahtar `azure.tfstate`.

Yerelde çalıştırmak için:

```powershell
az login
$env:ARM_SUBSCRIPTION_ID = "<subscription-id>"
terraform init -backend-config="resource_group_name=<TFSTATE_RESOURCE_GROUP>" -backend-config="storage_account_name=<TFSTATE_STORAGE_ACCOUNT>"
terraform plan
```

Uygulama sırası: **önce `infra/azure`, sonra `infra/aws`** (AWS stack'i, S3 CORS için SWA adresini ve
sırları yazacağı Key Vault'u bu stack'in state'inden okur).
