// Build-time configuration (Vite injects VITE_* variables). None of these are
// secrets: they end up in the public JavaScript bundle by design.
const env = import.meta.env;

export const config = {
  clientId: env.VITE_ENTRA_CLIENT_ID ?? '',
  tenantId: env.VITE_ENTRA_TENANT_ID ?? '',
  apiBaseUrl: (env.VITE_API_BASE_URL ?? '').replace(/\/+$/, ''),
  apiScope: env.VITE_API_SCOPE || `api://${env.VITE_ENTRA_CLIENT_ID}/Photos.ReadWrite`,
  gaMeasurementId: env.VITE_GA_MEASUREMENT_ID ?? '',
  maxUploadBytes: 10 * 1024 * 1024,
  allowedTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
};

export const missingConfig = [
  ['VITE_ENTRA_CLIENT_ID', config.clientId],
  ['VITE_ENTRA_TENANT_ID', config.tenantId],
  ['VITE_API_BASE_URL', config.apiBaseUrl],
]
  .filter(([, value]) => !value)
  .map(([name]) => name);
