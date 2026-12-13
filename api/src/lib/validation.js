import { randomUUID } from 'node:crypto';
import { HttpError } from './http.js';

/** Accepted upload types and the file extension used for the object name in Cloud Storage. */
export const ALLOWED_TYPES = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
});

export const DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHOTO_ID = /^\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUserId(value) {
  return typeof value === 'string' && GUID.test(value);
}

export function isValidPhotoId(value) {
  return typeof value === 'string' && PHOTO_ID.test(value);
}

/** Time-ordered id: sorts by upload time, so a descending query lists newest first. */
export function newPhotoId(now = Date.now(), uuid = randomUUID()) {
  return `${String(now).padStart(13, '0')}-${uuid}`;
}

/** Keeps only the base name, drops control characters, limits the length. */
export function sanitizeFileName(name) {
  const base = String(name ?? '')
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  return (base || 'photo').slice(0, 200);
}

export function originalKey(userId, photoId, extension) {
  return `originals/${userId}/${photoId}.${extension}`;
}

export function thumbnailKey(userId, photoId) {
  return `thumbnails/${userId}/${photoId}.webp`;
}

/** Validates the POST /photos/uploads body. */
export function validateUploadRequest(body, maxBytes = DEFAULT_MAX_UPLOAD_BYTES) {
  if (!body || typeof body !== 'object') {
    throw new HttpError(400, 'Body must be an object with fileName, contentType and size');
  }
  const { fileName, contentType, size } = body;

  const extension = ALLOWED_TYPES[contentType];
  if (!extension) {
    throw new HttpError(415, `Unsupported type. Allowed: ${Object.keys(ALLOWED_TYPES).join(', ')}`);
  }
  if (!Number.isInteger(size) || size <= 0) {
    throw new HttpError(400, 'size must be a positive integer (bytes)');
  }
  if (size > maxBytes) {
    throw new HttpError(413, `File is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`);
  }

  return {
    fileName: sanitizeFileName(fileName),
    contentType,
    size,
    extension,
  };
}
