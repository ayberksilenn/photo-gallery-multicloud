# frontend — Vite + vanilla JS SPA

- **Giriş:** `@azure/msal-browser` (v5), yönlendirme akışı (auth code + PKCE), token `sessionStorage`'da.
  İstenen scope: `api://<client-id>/Photos.ReadWrite`.
- **Yükleme:** API'den presigned POST alınır, dosya tarayıcıdan **doğrudan S3'e** gönderilir (ilerleme çubuğu ile).
- **GA4:** S3 yüklemesi başarılı olunca özel olay `upload_photo` (`file_type`, `file_size_kb`) gönderilir.
  Adrese `?debug_ga=1` eklenirse olaylar GA4 **DebugView**'da anlık görünür.
- **Önizleme:** Lambda'nın ürettiği thumbnail'ler ızgarada; tıklayınca orijinal büyük görünür, silinebilir.
- `public/staticwebapp.config.json`: SPA fallback, CSP ve güvenlik başlıkları.

```powershell
npm ci
copy .env.example .env.local   # değerleri infra/azure çıktılarından doldurun
npm run dev                    # http://localhost:5173 (Entra'da redirect URI olarak kayıtlı)
npm run build
```
