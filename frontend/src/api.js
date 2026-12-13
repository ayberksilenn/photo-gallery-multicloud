import { getAccessToken } from './auth.js';
import { config } from './config.js';

async function request(path, { method = 'GET', body } = {}) {
  const token = await getAccessToken();
  const headers = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(`${config.apiBaseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `API hatası (${response.status})`);
  }
  return data;
}

export async function listPhotos() {
  const { items } = await request('/photos');
  return items;
}

/** One photo including a short-lived signed URL of the original. */
export function getPhoto(photoId) {
  return request(`/photos/${encodeURIComponent(photoId)}`);
}

/** Returns { photoId, upload: { url, fields }, maxBytes } for a signed Cloud Storage POST. */
export function requestUpload(file) {
  return request('/photos/uploads', {
    method: 'POST',
    body: { fileName: file.name, contentType: file.type, size: file.size },
  });
}

export function deletePhoto(photoId) {
  return request(`/photos/${encodeURIComponent(photoId)}`, { method: 'DELETE' });
}
