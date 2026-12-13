# infra/gcp

| Kaynak | Not |
| --- | --- |
| Cloud Storage `<proje>-photos` | Private (uniform access, public access prevention). `originals/` ve `thumbnails/` önekleri. CORS yalnızca SWA + localhost |
| Firestore (native, `(default)`, `nam5`) | `users/{userId}/photos/{photoId}`; `expiresAt` TTL politikası tamamlanmayan yüklemeleri siler |
| Cloud Run function `photo-gallery-thumbnail` | Node.js 22 + sharp; `google.cloud.storage.object.v1.finalized` olayıyla tetiklenir, 0'a ölçeklenir. Kaynak kodu Terraform yükler, Cloud Build Linux üzerinde derler |
| Servis hesapları | `photo-gallery-api` (API), `photo-gallery-thumb` (fonksiyon + tetikleyici), `photo-gallery-build` (Cloud Build) |
| Workload identity pool `azure-functions` | Azure Function'ın managed identity token'ını kabul eder → `photo-gallery-api` servis hesabını taklit eder. **Anahtar yok** |

Key Vault'a yazılan sırlar (kimlik bilgisi değil, yapılandırma): `gcp-project-id`, `gcp-photos-bucket`,
`gcp-api-service-account`, `gcp-wif-audience`.

Notlar:
- Bölge `us-central1`: Cloud Storage'ın her zaman ücretsiz 5 GB'ı yalnızca bazı ABD bölgelerinde geçerli.
- Tek bucket kullanıldığı için thumbnail yazımı da fonksiyonu tetikler; fonksiyon `originals/` dışını hemen yok sayar.
- Firestore `(default)` veritabanını konsoldan elle **oluşturmayın**, bu stack oluşturur.

State: `gcs` backend, önek `gcp/`. Bu stack `infra/azure` state'ini okur, bu yüzden **Azure'dan sonra** uygulanır.

```powershell
gcloud auth application-default login
az login; $env:ARM_SUBSCRIPTION_ID = "<subscription-id>"
terraform init -backend-config="bucket=<GCP_TFSTATE_BUCKET>"
terraform plan -var="project_id=<GCP_PROJECT_ID>" -var="tfstate_resource_group=<TFSTATE_RESOURCE_GROUP>" -var="tfstate_storage_account=<TFSTATE_STORAGE_ACCOUNT>"
```
