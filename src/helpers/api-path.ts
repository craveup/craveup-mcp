const DOT_SEGMENTS = new Set(['.', '..']);

/** Encode one caller-controlled value for use as exactly one URL path segment. */
export function encodeApiPathSegment(value: string): string {
  if (!value || DOT_SEGMENTS.has(value)) {
    throw new Error('API path identifiers must be non-empty and cannot be dot segments.');
  }
  return encodeURIComponent(value);
}

/** Defense in depth for authenticated clients if a call site misses segment encoding. */
export function assertSafeApiPath(path: string): void {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\') || path.includes('#')) {
    throw new Error('API requests require a safe relative path.');
  }

  const pathname = path.split('?', 1)[0]!;
  for (const rawSegment of pathname.split('/')) {
    let segment = rawSegment;
    try {
      segment = decodeURIComponent(rawSegment);
    } catch {
      throw new Error('API request path contains invalid percent encoding.');
    }
    if (DOT_SEGMENTS.has(segment)) {
      throw new Error('API request path cannot contain dot segments.');
    }
  }
}
