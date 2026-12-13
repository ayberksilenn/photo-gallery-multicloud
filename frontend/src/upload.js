/**
 * Uploads a file straight to Cloud Storage with a signed POST policy.
 * Uses XMLHttpRequest because fetch() cannot report upload progress.
 */
export function uploadToStorage({ url, fields }, file, onProgress) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) {
      form.append(name, value);
    }
    form.append('file', file); // the file must be the last form field

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(storageErrorMessage(xhr.responseText) ?? `Yükleme hatası (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Yükleme sırasında ağ hatası'));
    xhr.send(form);
  });
}

function storageErrorMessage(xml) {
  if (!xml) return null;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const code = doc.querySelector('Code')?.textContent;
  if (code === 'EntityTooLarge') return 'Dosya boyut sınırını aşıyor';
  if (code === 'AccessDenied' || code === 'ExpiredToken') {
    return 'Yükleme izni reddedildi (bağlantının süresi dolmuş olabilir)';
  }
  return code ? `Depolama hatası: ${code}` : null;
}
