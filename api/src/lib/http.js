/** Error that maps to an HTTP status and a message that is safe to show. */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

export function json(status, body) {
  return {
    status,
    jsonBody: body,
    headers: { 'Cache-Control': 'no-store' },
  };
}

/** Wraps a handler so thrown errors become JSON responses without leaking details. */
export function withErrorHandling(handler) {
  return async (request, context) => {
    try {
      return await handler(request, context);
    } catch (err) {
      if (err instanceof HttpError) {
        if (err.status >= 500) context.error(err);
        return json(err.status, { error: err.message });
      }
      context.error(err);
      return json(500, { error: 'Internal server error' });
    }
  };
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, 'Request body must be JSON');
  }
}
