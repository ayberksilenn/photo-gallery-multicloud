import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { verifyAccessToken } from '../src/lib/auth.js';

const tenantId = '72f988bf-86f1-41af-91ab-2d7cd011db47';
const clientId = '11111111-2222-3333-4444-555555555555';
const oid = '0f8fad5b-d9cb-469f-a165-70867728950e';
const requiredScope = 'Photos.ReadWrite';

let privateKey;
let getKey;
let otherPrivateKey;

before(async () => {
  ({ privateKey, publicKey: getKey } = await generateKeyPair('RS256'));
  const jwk = { ...(await exportJWK(getKey)), kid: 'test', alg: 'RS256' };
  getKey = createLocalJWKSet({ keys: [jwk] });
  ({ privateKey: otherPrivateKey } = await generateKeyPair('RS256'));
});

function token(claims = {}, { key = privateKey, expiresIn = '10m' } = {}) {
  return new SignJWT({ scp: requiredScope, oid, name: 'Test User', ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setIssuer(`https://login.microsoftonline.com/${tenantId}/v2.0`)
    .setAudience(clientId)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key);
}

const options = () => ({ getKey, tenantId, clientId, requiredScope });

test('accepts a valid token and returns the user', async () => {
  const user = await verifyAccessToken(await token(), options());
  assert.equal(user.userId, oid);
  assert.equal(user.name, 'Test User');
});

test('rejects a token signed by another key', async () => {
  await assert.rejects(verifyAccessToken(await token({}, { key: otherPrivateKey }), options()), { status: 401 });
});

test('rejects an expired token', async () => {
  const expired = await token({}, { expiresIn: Math.floor(Date.now() / 1000) - 3600 });
  await assert.rejects(verifyAccessToken(expired, options()), { status: 401 });
});

test('rejects a token for another audience', async () => {
  await assert.rejects(verifyAccessToken(await token(), { ...options(), clientId: 'other' }), { status: 401 });
});

test('rejects a token without the required scope', async () => {
  await assert.rejects(verifyAccessToken(await token({ scp: 'User.Read' }), options()), { status: 403 });
});

test('rejects an app-only token without a user oid', async () => {
  await assert.rejects(verifyAccessToken(await token({ oid: undefined }), options()), { status: 401 });
});
