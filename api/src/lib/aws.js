import { S3Client } from '@aws-sdk/client-s3';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { HttpError } from './http.js';

// In Azure these settings are Key Vault references (@Microsoft.KeyVault(...)).
// If the platform could not resolve one, the raw reference string shows up.
const SETTINGS = ['AWS_REGION', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'PHOTOS_BUCKET', 'PHOTOS_TABLE'];

let cached;

export function awsSettings() {
  if (cached) return cached;
  for (const name of SETTINGS) {
    const value = process.env[name];
    if (!value || value.startsWith('@Microsoft.KeyVault')) {
      throw new HttpError(503, `Storage is not configured yet (${name} unresolved)`);
    }
  }
  cached = {
    region: process.env.AWS_REGION,
    bucket: process.env.PHOTOS_BUCKET,
    table: process.env.PHOTOS_TABLE,
    maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES) || 10 * 1024 * 1024,
  };
  return cached;
}

let s3;
let documentClient;

export function s3Client() {
  // Credentials come from AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY (Key Vault).
  // Checksums only when required: keeps presigned URLs usable from browsers.
  s3 ??= new S3Client({
    region: awsSettings().region,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  return s3;
}

export function dynamo() {
  documentClient ??= DynamoDBDocumentClient.from(new DynamoDBClient({ region: awsSettings().region }), {
    marshallOptions: { removeUndefinedValues: true },
  });
  return documentClient;
}
