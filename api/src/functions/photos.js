import { app } from '@azure/functions';
import { authenticate } from '../lib/auth.js';
import { HttpError, json, readJson, withErrorHandling } from '../lib/http.js';
import { createUpload, deletePhoto, getPhoto, listPhotos } from '../lib/photos.js';
import { isValidPhotoId } from '../lib/validation.js';

// All endpoints are "anonymous" at the Functions level: authorization is done
// in code by validating the caller's Entra ID access token (see lib/auth.js).

app.http('listPhotos', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'photos',
  handler: withErrorHandling(async (request) => {
    const user = await authenticate(request);
    return json(200, { items: await listPhotos(user) });
  }),
});

app.http('createUpload', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'photos/uploads',
  handler: withErrorHandling(async (request, context) => {
    const user = await authenticate(request);
    const result = await createUpload(user, await readJson(request));
    context.log(`upload url issued photoId=${result.photoId}`);
    return json(201, result);
  }),
});

app.http('getPhoto', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'photos/{photoId}',
  handler: withErrorHandling(async (request) => {
    const user = await authenticate(request);
    const { photoId } = request.params;
    if (!isValidPhotoId(photoId)) {
      throw new HttpError(400, 'Invalid photo id');
    }
    return json(200, await getPhoto(user, photoId));
  }),
});

app.http('deletePhoto', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'photos/{photoId}',
  handler: withErrorHandling(async (request, context) => {
    const user = await authenticate(request);
    const { photoId } = request.params;
    if (!isValidPhotoId(photoId)) {
      throw new HttpError(400, 'Invalid photo id');
    }
    await deletePhoto(user, photoId);
    context.log(`photo deleted photoId=${photoId}`);
    return { status: 204 };
  }),
});

app.http('health', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'health',
  handler: async () => json(200, { status: 'ok' }),
});
