// Key layout shared with the API: originals/<userId>/<photoId>.<ext>
const ORIGINAL_KEY =
  /^originals\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpg|png|webp|gif)$/i;

/** Returns { userId, photoId, extension } or null for keys we do not own. */
export function parseOriginalKey(key) {
  const match = ORIGINAL_KEY.exec(key);
  if (!match) return null;
  return { userId: match[1], photoId: match[2], extension: match[3].toLowerCase() };
}

export function thumbnailKeyFor(userId, photoId) {
  return `thumbnails/${userId}/${photoId}.webp`;
}
