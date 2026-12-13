// Google Analytics 4 (gtag.js). Loaded only when a Measurement ID is configured.
let enabled = false;

export function initAnalytics(measurementId) {
  if (!measurementId) return;

  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    // gtag.js expects the `arguments` object itself, not an array.
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer.push(arguments);
  };
  window.gtag('js', new Date());
  // Add ?debug_ga=1 to the URL to see events live in GA4 DebugView.
  const debug = new URLSearchParams(window.location.search).has('debug_ga');
  window.gtag('config', measurementId, debug ? { debug_mode: true } : {});

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  document.head.appendChild(script);
  enabled = true;
}

/** Custom GA4 event sent after a photo reached S3 successfully. No personal data. */
export function trackUploadPhoto(file) {
  if (!enabled) return;
  window.gtag('event', 'upload_photo', {
    file_type: file.type,
    file_size_kb: Math.round(file.size / 1024),
  });
}
