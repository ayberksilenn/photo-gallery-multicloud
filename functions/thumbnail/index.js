import * as functions from '@google-cloud/functions-framework';
import { FieldValue, Firestore } from '@google-cloud/firestore';
import { Storage } from '@google-cloud/storage';
import { parseOriginalKey, thumbnailKeyFor } from './lib/keys.js';
import { makeThumbnail } from './lib/thumbnail.js';

// Runs as the photo-gallery-thumb service account: credentials come from the
// Cloud Run metadata server, no keys.
const storage = new Storage();
const db = new Firestore({ ignoreUndefinedProperties: true });

const THUMBNAIL_SIZE = Number(process.env.THUMBNAIL_SIZE) || 400;
const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_BYTES) || 10 * 1024 * 1024;
const NOT_FOUND = 5; // gRPC status code

const log = (message, fields = {}) => console.log(JSON.stringify({ severity: 'INFO', message, ...fields }));
const warn = (message, fields = {}) => console.log(JSON.stringify({ severity: 'WARNING', message, ...fields }));

/**
 * Cloud Storage "object finalized" -> WebP thumbnail in thumbnails/ ->
 * Firestore record status READY (or FAILED).
 */
functions.cloudEvent('makeThumbnail', async (cloudEvent) => {
  const { bucket: bucketName, name, size } = cloudEvent.data ?? {};

  // The thumbnail we write also fires this event: ignore everything that is not an original.
  const parsed = parseOriginalKey(name ?? '');
  if (!parsed) return;
  const { userId, photoId } = parsed;
  const record = db.collection('users').doc(userId).collection('photos').doc(photoId);
  const bucket = storage.bucket(bucketName);

  // The signed POST policy already limits the size; this is defence in depth.
  if (Number(size) > MAX_UPLOAD_BYTES) {
    await bucket.file(name).delete({ ignoreNotFound: true });
    await markFailed(record, 'File too large');
    warn('rejected: too large', { photoId, size });
    return;
  }

  const [input] = await bucket.file(name).download();

  let thumbnail;
  try {
    thumbnail = await makeThumbnail(input, THUMBNAIL_SIZE);
  } catch (err) {
    await markFailed(record, 'Not a valid image');
    warn('rejected: not an image', { photoId, error: err.message });
    return;
  }

  await bucket.file(thumbnailKeyFor(userId, photoId)).save(thumbnail.data, {
    contentType: 'image/webp',
    metadata: { cacheControl: 'private, max-age=86400' },
    resumable: false,
  });

  try {
    await record.update({
      status: 'READY',
      width: thumbnail.width,
      height: thumbnail.height,
      processedAt: FieldValue.serverTimestamp(),
      // Removing expiresAt keeps the Firestore TTL policy from deleting a finished photo.
      expiresAt: FieldValue.delete(),
    });
  } catch (err) {
    if (err.code === NOT_FOUND) {
      warn('no record for photo (deleted or expired), skipping update', { photoId });
      return;
    }
    throw err;
  }

  log('thumbnail created', {
    photoId,
    width: thumbnail.width,
    height: thumbnail.height,
    thumbnail: `${thumbnail.thumbnailWidth}x${thumbnail.thumbnailHeight}`,
  });
});

async function markFailed(record, reason) {
  try {
    await record.update({ status: 'FAILED', error: reason });
  } catch (err) {
    if (err.code !== NOT_FOUND) throw err;
  }
}
