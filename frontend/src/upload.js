/**
 * Uploads a file straight to S3 with a presigned POST.
 * Uses XMLHttpRequest because fetch() cannot report upload progress.
 */
export function uploadToS3({ url, fields }, file, onProgress) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) {
      form.append(name, value);
    }
    form.append('file', file); // S3 requires the file to be the last field

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(s3ErrorMessage(xhr.responseText) ?? `S3 yükleme hatası (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Yükleme sırasında ağ hatası'));
    xhr.send(form);
  });
}

function s3ErrorMessage(xml) {
  if (!xml) return null;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const code = doc.querySelector('Code')?.textContent;
  if (code === 'EntityTooLarge') return 'Dosya boyut sınırını aşıyor';
  if (code === 'AccessDenied') return 'Yükleme izni reddedildi (bağlantının süresi dolmuş olabilir)';
  return code ? `S3: ${code}` : null;
}
