# frontend — Vite + vanilla JS SPA

- **Giriş:** `@azure/msal-browser` (v5), yönlendirme akışı (auth code + PKCE), token `sessionStorage`'da.
  İstenen scope: `api://<client-id>/Photos.ReadWrite`.
- **Yükleme:** API'den imzalı POST politikası (signed POST policy) alınır, dosya tarayıcıdan **doğrudan Cloud Storage'a** gönderilir (ilerleme çubuğu ile).
- **GA4:** Yükleme başarılı olunca özel olay `upload_photo` (`file_type`, `file_size_kb`) gönderilir.
  Adrese `?debug_ga=1` eklenirse olaylar GA4 **DebugView**'da anlık görünür.
- **Önizleme:** Cloud Run function'ın ürettiği thumbnail'ler ızgarada; tıklayınca orijinal (istek anında imzalanan URL ile) büyük görünür, silinebilir.
- `public/staticwebapp.config.json`: SPA fallback, CSP ve güvenlik başlıkları.

```powershell
npm ci
copy .env.example .env.local   # değerleri infra/azure çıktılarından doldurun
npm run dev                    # http://localhost:5173 (Entra'da redirect URI olarak kayıtlı)
npm run build
```
