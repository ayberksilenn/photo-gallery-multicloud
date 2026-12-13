import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import { Storage } from '@google-cloud/storage';
import { createUploadPolicy, createViewUrl } from '../src/lib/signing.js';
import { gcpSettings } from '../src/lib/gcp.js';

// A throwaway local key so signing works offline (production signs via IAM signBlob).
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const storage = new Storage({
  projectId: 'test-project',
  credentials: {
    client_email: 'api@test-project.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  },
});
const file = storage.bucket('test-photos').file('originals/u/p.jpg');

test('upload policy pins content type and size range', async () => {
  const { url, fields } = await createUploadPolicy(file, 'image/jpeg', 10 * 1024 * 1024);
  assert.equal(url, 'https://storage.googleapis.com/test-photos/');
  assert.equal(fields.key, 'originals/u/p.jpg');
  assert.equal(fields['Content-Type'], 'image/jpeg');
  assert.ok(fields['x-goog-signature']);

  const policy = JSON.parse(Buffer.from(fields.policy, 'base64').toString('utf8'));
  assert.deepEqual(
    policy.conditions.find((c) => Array.isArray(c) && c[0] === 'content-length-range'),
    ['content-length-range', 1, 10 * 1024 * 1024],
  );
  assert.ok(policy.conditions.some((c) => Array.isArray(c) && c[0] === 'eq' && c[2] === 'image/jpeg'));
});

test('view URL is a V4 signed GET for the object', async () => {
  const url = new URL(await createViewUrl(file));
  assert.equal(url.pathname, '/test-photos/originals/u/p.jpg');
  assert.equal(url.searchParams.get('X-Goog-Algorithm'), 'GOOG4-RSA-SHA256');
  assert.equal(url.searchParams.get('X-Goog-Expires'), '900');
});

test('unresolved Key Vault references are reported as 503', () => {
  assert.throws(
    () =>
      gcpSettings({
        GCP_PROJECT_ID: 'p',
        GCP_BUCKET: '@Microsoft.KeyVault(VaultName=kv;SecretName=gcp-photos-bucket)',
        GCP_SERVICE_ACCOUNT: 'sa',
        GCP_WIF_AUDIENCE: 'aud',
        AZURE_FEDERATION_RESOURCE: 'api://x',
      }),
    (err) => err.status === 503,
  );
});
