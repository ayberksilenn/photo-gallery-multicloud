import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { parseOriginalKey, thumbnailKeyFor } from '../lib/keys.js';
import { makeThumbnail } from '../lib/thumbnail.js';

const USER = '0f8fad5b-d9cb-469f-a165-70867728950e';
const PHOTO = '1765630000000-11111111-2222-3333-4444-555555555555';

test('parses keys written by the API', () => {
  assert.deepEqual(parseOriginalKey(`originals/${USER}/${PHOTO}.jpg`), {
    userId: USER,
    photoId: PHOTO,
    extension: 'jpg',
  });
});

test('ignores keys outside the expected layout', () => {
  assert.equal(parseOriginalKey(`thumbnails/${USER}/${PHOTO}.webp`), null);
  assert.equal(parseOriginalKey(`originals/${USER}/${PHOTO}.svg`), null);
  assert.equal(parseOriginalKey(`originals/../${PHOTO}.jpg`), null);
});

test('thumbnail key mirrors the original', () => {
  assert.equal(thumbnailKeyFor(USER, PHOTO), `thumbnails/${USER}/${PHOTO}.webp`);
});

test('makes a WebP thumbnail that fits in the box and keeps the aspect ratio', async () => {
  const input = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#3366cc' } })
    .jpeg()
    .toBuffer();

  const result = await makeThumbnail(input, 400);
  assert.equal(result.width, 1200);
  assert.equal(result.height, 800);
  assert.equal(result.thumbnailWidth, 400);
  assert.equal(result.thumbnailHeight, 267);

  const meta = await sharp(result.data).metadata();
  assert.equal(meta.format, 'webp');
});

test('does not enlarge small images', async () => {
  const input = await sharp({ create: { width: 100, height: 50, channels: 4, background: '#00000000' } })
    .png()
    .toBuffer();
  const result = await makeThumbnail(input, 400);
  assert.equal(result.thumbnailWidth, 100);
  assert.equal(result.thumbnailHeight, 50);
});

test('rejects data that is not an image', async () => {
  await assert.rejects(makeThumbnail(Buffer.from('definitely not an image'), 400));
});
