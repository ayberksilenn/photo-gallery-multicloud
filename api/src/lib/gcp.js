import { ManagedIdentityCredential } from '@azure/identity';
import { Firestore } from '@google-cloud/firestore';
import { Storage } from '@google-cloud/storage';
import { IdentityPoolClient } from 'google-auth-library';
import { HttpError } from './http.js';

// In Azure the GCP_* settings are Key Vault references (@Microsoft.KeyVault(...)).
// If the platform could not resolve one, the raw reference string shows up.
const REQUIRED = ['GCP_PROJECT_ID', 'GCP_BUCKET', 'GCP_SERVICE_ACCOUNT', 'GCP_WIF_AUDIENCE', 'AZURE_FEDERATION_RESOURCE'];

export function gcpSettings(env = process.env) {
  for (const name of REQUIRED) {
    const value = env[name];
    if (!value || value.startsWith('@Microsoft.KeyVault')) {
      throw new HttpError(503, `Storage is not configured yet (${name} unresolved)`);
    }
  }
  return {
    projectId: env.GCP_PROJECT_ID,
    bucket: env.GCP_BUCKET,
    serviceAccount: env.GCP_SERVICE_ACCOUNT,
    wifAudience: env.GCP_WIF_AUDIENCE,
    federationResource: env.AZURE_FEDERATION_RESOURCE,
    maxUploadBytes: Number(env.MAX_UPLOAD_BYTES) || 10 * 1024 * 1024,
  };
}

/**
 * Keyless Azure -> GCP credentials (workload identity federation):
 *  1. the Function App's managed identity gets an Entra token for the
 *     federation audience (api://<federation app>),
 *  2. GCP STS exchanges it for a federated token (pool accepts only this identity),
 *  3. which impersonates the API service account.
 * Signed URLs are then signed through the IAM Credentials signBlob API.
 */
export function federatedAuthClient(settings, credential = new ManagedIdentityCredential()) {
  let cached;
  return new IdentityPoolClient({
    type: 'external_account',
    audience: settings.wifAudience,
    subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
    token_url: 'https://sts.googleapis.com/v1/token',
    service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${settings.serviceAccount}:generateAccessToken`,
    subject_token_supplier: {
      // The supplier result is not cached by the client, so cache it here.
      getSubjectToken: async () => {
        if (!cached || cached.expiresOnTimestamp - Date.now() < 5 * 60 * 1000) {
          cached = await credential.getToken(`${settings.federationResource}/.default`);
        }
        return cached.token;
      },
    },
  });
}

let clients;

/** Lazily created clients that share one federated credential. */
export function gcp() {
  if (clients) return clients;
  const settings = gcpSettings();
  const authClient = federatedAuthClient(settings);
  const storage = new Storage({ projectId: settings.projectId, authClient });
  clients = {
    settings,
    bucket: storage.bucket(settings.bucket),
    db: new Firestore({ projectId: settings.projectId, authClient, ignoreUndefinedProperties: true }),
  };
  return clients;
}
