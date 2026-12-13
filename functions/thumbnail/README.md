# functions/thumbnail — Cloud Run function (Node.js 22, sharp)

1. Tarayıcı dosyayı signed POST policy ile `originals/<userId>/<photoId>.<ext>` nesnesine yükler.
2. Cloud Storage `object finalized` olayı (Eventarc) bu fonksiyonu tetikler.
   Yazdığımız thumbnail da olayı tetikler; `originals/` dışındaki nesneler hemen yok sayılır.
3. `sharp` ile EXIF yönü düzeltilir, en uzun kenarı 400 px olan WebP thumbnail →
   `thumbnails/<userId>/<photoId>.webp`.
4. Firestore `users/{userId}/photos/{photoId}` kaydı `READY` olur, boyutlar yazılır, `expiresAt` (TTL) silinir.
   Görüntü geçersizse ya da çok büyükse kayıt `FAILED` olur.

Dağıtım: `infra/gcp` kaynak kodunu zip'leyip GCS'ye yükler, Cloud Build bağımlılıkları **Linux** üzerinde
kurar (sharp için doğru ikili). Ayrı bir deploy adımı yoktur; kod değişince zip'in hash'i değişir ve fonksiyon yeniden dağıtılır.

```powershell
npm ci
npm test
```
