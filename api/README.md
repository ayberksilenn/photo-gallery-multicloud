# api — Azure Functions (Node.js 22, v4 programlama modeli)

| Uç nokta | Açıklama |
| --- | --- |
| `GET /api/photos` | Kullanıcının fotoğrafları (yeniden eskiye), thumbnail'ler için 15 dk geçerli signed URL ile |
| `GET /api/photos/{id}` | Tek fotoğraf + orijinal için signed URL (önizleme) |
| `POST /api/photos/uploads` | `{ fileName, contentType, size }` → Firestore'da `PENDING` kayıt + GCS **V4 signed POST policy** (tür ve 10 MB sınırı GCS tarafından zorlanır) |
| `DELETE /api/photos/{id}` | Kaydı, orijinali ve thumbnail'i siler |
| `GET /api/health` | Kimlik doğrulamasız sağlık kontrolü |

**Kimlik doğrulama:** `Authorization: Bearer <Entra v2 access token>`. İmza (tenant JWKS), `iss`, `aud`,
süre ve `scp` içinde `Photos.ReadWrite` kontrol edilir; kullanıcı kimliği `oid` claim'idir.

**GCP erişimi (anahtarsız):** Function App'in managed identity'si `AZURE_FEDERATION_RESOURCE` için Entra
token'ı alır → GCP STS bunu workload identity pool üzerinden federated token'a çevirir → `photo-gallery-api`
servis hesabı taklit edilir. Signed URL'ler IAM Credentials `signBlob` ile imzalanır. Proje, bucket,
servis hesabı ve WIF audience Function App'e Key Vault reference olarak gelir; hiçbir anahtar yoktur.

```powershell
npm ci
npm test
```
