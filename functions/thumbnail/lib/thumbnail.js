import sharp from 'sharp';

/**
 * Builds a WebP thumbnail whose longest edge is at most `size` pixels.
 * EXIF orientation is applied, so phone photos are not sideways.
 * Returns the thumbnail bytes and the original's display dimensions.
 */
export async function makeThumbnail(input, size) {
  const meta = await sharp(input).metadata();
  if (!meta.width || !meta.height) {
    throw new Error('Not an image');
  }

  const { data, info } = await sharp(input)
    .rotate()
    .resize(size, size, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer({ resolveWithObject: true });

  // EXIF orientations 5-8 swap width and height when displayed.
  const swapped = (meta.orientation ?? 1) >= 5;
  return {
    data,
    width: swapped ? meta.height : meta.width,
    height: swapped ? meta.width : meta.height,
    thumbnailWidth: info.width,
    thumbnailHeight: info.height,
  };
}
