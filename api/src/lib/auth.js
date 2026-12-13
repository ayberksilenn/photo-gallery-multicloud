import { createRemoteJWKSet, jwtVerify } from 'jose';
import { HttpError } from './http.js';
import { isValidUserId } from './validation.js';

let remoteJwks;

function authSettings() {
  const tenantId = process.env.ENTRA_TENANT_ID;
  const clientId = process.env.ENTRA_API_CLIENT_ID;
  const requiredScope = process.env.ENTRA_REQUIRED_SCOPE || 'Photos.ReadWrite';
  if (!tenantId || !clientId) {
    throw new HttpError(500, 'Authentication is not configured');
  }
  return { tenantId, clientId, requiredScope };
}

/**
 * Verifies an Entra ID v2 access token issued for this API.
 * Checks signature (tenant JWKS), issuer, audience, expiry and the delegated scope.
 */
export async function verifyAccessToken(token, { getKey, tenantId, clientId, requiredScope }) {
  let payload;
  try {
    ({ payload } = await jwtVerify(token, getKey, {
      issuer: `https://login.microsoftonline.com/${tenantId}/v2.0`,
      audience: [clientId, `api://${clientId}`],
      algorithms: ['RS256'],
      clockTolerance: 60,
    }));
  } catch {
    throw new HttpError(401, 'Invalid or expired token');
  }

  const scopes = typeof payload.scp === 'string' ? payload.scp.split(' ') : [];
  if (!scopes.includes(requiredScope)) {
    throw new HttpError(403, `Token is missing the ${requiredScope} scope`);
  }
  if (!isValidUserId(payload.oid)) {
    throw new HttpError(401, 'Token does not identify a user');
  }

  return {
    userId: payload.oid.toLowerCase(),
    name: payload.name,
    username: payload.preferred_username,
  };
}

/** Reads `Authorization: Bearer <token>` and returns the signed-in user. */
export async function authenticate(request) {
  const settings = authSettings();
  const header = request.headers.get('authorization') ?? '';
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    throw new HttpError(401, 'Missing bearer token');
  }

  remoteJwks ??= createRemoteJWKSet(
    new URL(`https://login.microsoftonline.com/${settings.tenantId}/discovery/v2.0/keys`),
  );

  return verifyAccessToken(token, { getKey: remoteJwks, ...settings });
}
