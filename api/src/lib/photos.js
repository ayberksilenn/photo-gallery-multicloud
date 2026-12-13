import { DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { DeleteCommand, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { awsSettings, dynamo, s3Client } from './aws.js';
import { HttpError } from './http.js';
import { newPhotoId, originalKey, thumbnailKey, validateUploadRequest } from './validation.js';

const UPLOAD_URL_TTL_SECONDS = 300;
const VIEW_URL_TTL_SECONDS = 900;
const PENDING_RECORD_TTL_SECONDS = 24 * 60 * 60;
const HIDE_PENDING_AFTER_MS = 15 * 60 * 1000;

/**
 * Creates a PENDING record and a presigned POST that lets the browser upload
 * exactly one object, of the declared type, up to the size limit, straight to S3.
 */
export async function createUpload(user, body) {
  const { bucket, table, maxUploadBytes } = awsSettings();
  const input = validateUploadRequest(body, maxUploadBytes);

  const photoId = newPhotoId();
  const key = originalKey(user.userId, photoId, input.extension);
  const now = new Date();

  await dynamo().send(
    new PutCommand({
      TableName: table,
      Item: {
        userId: user.userId,
        photoId,
        fileName: input.fileName,
        contentType: input.contentType,
        size: input.size,
        status: 'PENDING',
        originalKey: key,
        thumbnailKey: thumbnailKey(user.userId, photoId),
        createdAt: now.toISOString(),
        // DynamoDB TTL deletes the record if the upload never completes;
        // the thumbnail Lambda removes this attribute once processing succeeds.
        expiresAt: Math.floor(now.getTime() / 1000) + PENDING_RECORD_TTL_SECONDS,
      },
      ConditionExpression: 'attribute_not_exists(photoId)',
    }),
  );

  const { url, fields } = await createPresignedPost(s3Client(), {
    Bucket: bucket,
    Key: key,
    Conditions: [
      ['content-length-range', 1, maxUploadBytes],
      ['eq', '$Content-Type', input.contentType],
    ],
    Fields: { 'Content-Type': input.contentType },
    Expires: UPLOAD_URL_TTL_SECONDS,
  });

  return { photoId, upload: { url, fields }, maxBytes: maxUploadBytes };
}

function signedGet(bucket, key) {
  return getSignedUrl(s3Client(), new GetObjectCommand({ Bucket: bucket, Key: key }), {
    expiresIn: VIEW_URL_TTL_SECONDS,
  });
}

/** Lists the user's photos, newest first, with short-lived view URLs. */
export async function listPhotos(user) {
  const { bucket, table } = awsSettings();

  const result = await dynamo().send(
    new QueryCommand({
      TableName: table,
      KeyConditionExpression: 'userId = :u',
      ExpressionAttributeValues: { ':u': user.userId },
      ScanIndexForward: false,
      Limit: 200,
    }),
  );

  const cutoff = Date.now() - HIDE_PENDING_AFTER_MS;
  const items = (result.Items ?? []).filter(
    (item) => item.status !== 'PENDING' || Date.parse(item.createdAt) > cutoff,
  );

  return Promise.all(
    items.map(async (item) => {
      const ready = item.status === 'READY';
      return {
        id: item.photoId,
        fileName: item.fileName,
        contentType: item.contentType,
        size: item.size,
        width: item.width ?? null,
        height: item.height ?? null,
        status: item.status,
        error: item.error ?? null,
        createdAt: item.createdAt,
        thumbnailUrl: ready ? await signedGet(bucket, item.thumbnailKey) : null,
        originalUrl: ready ? await signedGet(bucket, item.originalKey) : null,
      };
    }),
  );
}

/** Deletes the record and both objects. Keys contain the user id, so only own photos match. */
export async function deletePhoto(user, photoId) {
  const { bucket, table } = awsSettings();
  const key = { userId: user.userId, photoId };

  const { Item: item } = await dynamo().send(new GetCommand({ TableName: table, Key: key }));
  if (!item) {
    throw new HttpError(404, 'Photo not found');
  }

  await Promise.all(
    [item.originalKey, item.thumbnailKey]
      .filter(Boolean)
      .map((objectKey) => s3Client().send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey }))),
  );
  await dynamo().send(new DeleteCommand({ TableName: table, Key: key }));
}
