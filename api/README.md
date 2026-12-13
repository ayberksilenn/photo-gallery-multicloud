# api — Azure Functions (Node.js 22, v4 programlama modeli)

| Uç nokta | Açıklama |
| --- | --- |
| `GET /api/photos` | Kullanıcının fotoğrafları (yeniden eskiye), 15 dk geçerli presigned GET URL'leriyle |
| `POST /api/photos/uploads` | `{ fileName, contentType, size }` → DynamoDB'de `PENDING` kayıt + S3 presigned POST (tür ve 10 MB sınırı S3 politikasında zorlanır) |
| `DELETE /api/photos/{id}` | Kaydı, orijinali ve thumbnail'i siler |
| `GET /api/health` | Kimlik doğrulamasız sağlık kontrolü |

Kimlik doğrulama: `Authorization: Bearer <Entra v2 access token>`. İmza (tenant JWKS), `iss`, `aud`,
süre ve `scp` içinde `Photos.ReadWrite` kontrol edilir; kullanıcı kimliği `oid` claim'idir.

AWS bilgileri (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `PHOTOS_BUCKET`, `PHOTOS_TABLE`)
Function App'e Key Vault reference olarak gelir; kodda hiçbir sır yoktur.

```powershell
npm ci
npm test
copy local.settings.example.json local.settings.json   # yerel deneme için (gitignore'da)
func start
```
