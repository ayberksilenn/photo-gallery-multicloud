import { Timestamp } from '@google-cloud/firestore';
import { gcp } from './gcp.js';
import { HttpError } from './http.js';
import { createUploadPolicy, createViewUrl } from './signing.js';
import { newPhotoId, originalKey, thumbnailKey, validateUploadRequest } from './validation.js';

const PENDING_RECORD_TTL_MS = 24 * 60 * 60 * 1000;
const HIDE_PENDING_AFTER_MS = 15 * 60 * 1000;

// Firestore layout: users/{userId}/photos/{photoId}
function photos(db, userId) {
  return db.collection('users').doc(userId).collection('photos');
}

/**
 * Creates a PENDING record and a signed POST policy that lets the browser
 * upload exactly one object, of the declared type, up to the size limit,
 * straight to Cloud Storage.
 */
export async function createUpload(user, body) {
  const { db, bucket, settings } = gcp();
  const input = validateUploadRequest(body, settings.maxUploadBytes);

  const photoId = newPhotoId();
  const key = originalKey(user.userId, photoId, input.extension);
  const now = Date.now();

  await photos(db, user.userId)
    .doc(photoId)
    .create({
      fileName: input.fileName,
      contentType: input.contentType,
      size: input.size,
      status: 'PENDING',
      originalKey: key,
      thumbnailKey: thumbnailKey(user.userId, photoId),
      createdAt: Timestamp.fromMillis(now),
      // Firestore TTL deletes the record if the upload never completes;
      // the thumbnail function removes this field once processing succeeds.
      expiresAt: Timestamp.fromMillis(now + PENDING_RECORD_TTL_MS),
    });

  const upload = await createUploadPolicy(bucket.file(key), input.contentType, settings.maxUploadBytes, now);
  return { photoId, upload, maxBytes: settings.maxUploadBytes };
}

function toDto(id, data) {
  return {
    id,
    fileName: data.fileName,
    contentType: data.contentType,
    size: data.size,
    width: data.width ?? null,
    height: data.height ?? null,
    status: data.status,
    error: data.error ?? null,
    createdAt: data.createdAt?.toDate().toISOString() ?? null,
  };
}

/** Lists the user's photos, newest first, with short-lived thumbnail URLs. */
export async function listPhotos(user) {
  const { db, bucket } = gcp();
  const snapshot = await photos(db, user.userId).orderBy('createdAt', 'desc').limit(200).get();

  const cutoff = Date.now() - HIDE_PENDING_AFTER_MS;
  const docs = snapshot.docs.filter((doc) => {
    const data = doc.data();
    return data.status !== 'PENDING' || data.createdAt.toMillis() > cutoff;
  });

  return Promise.all(
    docs.map(async (doc) => {
      const data = doc.data();
      const ready = data.status === 'READY';
      return {
        ...toDto(doc.id, data),
        thumbnailUrl: ready ? await createViewUrl(bucket.file(data.thumbnailKey)) : null,
      };
    }),
  );
}

/** One photo with a signed URL for the original (used by the preview). */
export async function getPhoto(user, photoId) {
  const { db, bucket } = gcp();
  const doc = await photos(db, user.userId).doc(photoId).get();
  if (!doc.exists) {
    throw new HttpError(404, 'Photo not found');
  }
  const data = doc.data();
  const ready = data.status === 'READY';
  return {
    ...toDto(doc.id, data),
    originalUrl: ready ? await createViewUrl(bucket.file(data.originalKey)) : null,
  };
}

/** Deletes the record and both objects. Paths contain the user id, so only own photos match. */
export async function deletePhoto(user, photoId) {
  const { db, bucket } = gcp();
  const ref = photos(db, user.userId).doc(photoId);
  const doc = await ref.get();
  if (!doc.exists) {
    throw new HttpError(404, 'Photo not found');
  }
  const data = doc.data();

  await Promise.all(
    [data.originalKey, data.thumbnailKey]
      .filter(Boolean)
      .map((key) => bucket.file(key).delete({ ignoreNotFound: true })),
  );
  await ref.delete();
}
