import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError } from '../src/lib/http.js';
import {
  isValidPhotoId,
  isValidUserId,
  newPhotoId,
  originalKey,
  sanitizeFileName,
  thumbnailKey,
  validateUploadRequest,
} from '../src/lib/validation.js';

const USER = '0f8fad5b-d9cb-469f-a165-70867728950e';

test('accepts a valid upload request and maps the extension', () => {
  const result = validateUploadRequest({ fileName: 'cat.jpg', contentType: 'image/jpeg', size: 1234 });
  assert.deepEqual(result, { fileName: 'cat.jpg', contentType: 'image/jpeg', size: 1234, extension: 'jpg' });
});

test('rejects unsupported content types with 415', () => {
  assert.throws(
    () => validateUploadRequest({ fileName: 'x.svg', contentType: 'image/svg+xml', size: 10 }),
    (err) => err instanceof HttpError && err.status === 415,
  );
});

test('rejects missing, zero and oversized sizes', () => {
  for (const size of [undefined, 0, -1, 1.5, '10']) {
    assert.throws(
      () => validateUploadRequest({ fileName: 'a.png', contentType: 'image/png', size }),
      (err) => err.status === 400,
    );
  }
  assert.throws(
    () => validateUploadRequest({ fileName: 'a.png', contentType: 'image/png', size: 11 }, 10),
    (err) => err.status === 413,
  );
});

test('rejects a non-object body', () => {
  assert.throws(() => validateUploadRequest(null), (err) => err.status === 400);
});

test('sanitizeFileName strips paths and control characters', () => {
  assert.equal(sanitizeFileName('C:\\Users\\me\\tatil.jpg'), 'tatil.jpg');
  assert.equal(sanitizeFileName('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeFileName('a\u0000b\nc.png'), 'abc.png');
  assert.equal(sanitizeFileName(''), 'photo');
  assert.equal(sanitizeFileName('x'.repeat(300)).length, 200);
});

test('photo ids sort by time and validate', () => {
  const older = newPhotoId(1_700_000_000_000);
  const newer = newPhotoId(1_800_000_000_000);
  assert.ok(older < newer);
  assert.ok(isValidPhotoId(older));
  assert.equal(isValidPhotoId('../etc'), false);
  assert.equal(isValidPhotoId(undefined), false);
});

test('user ids must be GUIDs', () => {
  assert.ok(isValidUserId(USER));
  assert.equal(isValidUserId('not-a-guid'), false);
});

test('Object names follow the originals/ and thumbnails/ layout', () => {
  const id = newPhotoId(1_700_000_000_000, '11111111-2222-3333-4444-555555555555');
  assert.equal(originalKey(USER, id, 'png'), `originals/${USER}/${id}.png`);
  assert.equal(thumbnailKey(USER, id), `thumbnails/${USER}/${id}.webp`);
});
