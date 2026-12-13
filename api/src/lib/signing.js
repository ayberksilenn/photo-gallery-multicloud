export const UPLOAD_POLICY_TTL_MS = 5 * 60 * 1000;
export const VIEW_URL_TTL_MS = 15 * 60 * 1000;

/**
 * V4 signed POST policy for exactly one object. GCS itself enforces the
 * declared Content-Type and the size range, so the browser cannot upload
 * anything else or anything bigger with it.
 */
export async function createUploadPolicy(file, contentType, maxBytes, now = Date.now()) {
  const [policy] = await file.generateSignedPostPolicyV4({
    expires: now + UPLOAD_POLICY_TTL_MS,
    conditions: [
      ['content-length-range', 1, maxBytes],
      ['eq', '$Content-Type', contentType],
    ],
    fields: { 'Content-Type': contentType },
  });
  return { url: policy.url, fields: policy.fields };
}

/** Short-lived V4 signed GET URL for one object. */
export async function createViewUrl(file, now = Date.now()) {
  const [url] = await file.getSignedUrl({
    version: 'v4',
    action: 'read',
    expires: now + VIEW_URL_TTL_MS,
  });
  return url;
}
