const REDACTED = '[REDACTED]';

const SENSITIVE_KEYS = new Set([
  'apikey',
  'authorization',
  'cardnumber',
  'cookie',
  'cvc',
  'cvv',
  'password',
  'pan',
  'refreshtoken',
  'secret',
  'setcookie',
  'token',
  'accesstoken',
  'webhooksecret',
]);

const CONTACT_KEY_SUFFIXES = ['email', 'phone', 'phonenumber'] as const;

function normalizedKey(key: string): string {
  return key.replace(/[^a-z0-9]/gi, '').toLowerCase();
}

function isSensitiveKey(key: string): boolean {
  const normalized = normalizedKey(key);
  return (
    SENSITIVE_KEYS.has(normalized) ||
    CONTACT_KEY_SUFFIXES.some((suffix) => normalized.endsWith(suffix))
  );
}

function redactString(value: string): string {
  return value
    .replace(/\bcrv_(?:test|live)_[A-Za-z0-9._-]+\b/g, REDACTED)
    .replace(/\b(?:sk|rk)_(?:test|live)_[A-Za-z0-9._-]+\b/g, REDACTED)
    .replace(/\bwhsec_[A-Za-z0-9._-]+\b/g, REDACTED)
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, `Bearer ${REDACTED}`)
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    .replace(/\+[1-9]\d{7,14}\b/g, '[REDACTED_PHONE]');
}

export function redactMcpValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string') return redactString(value);
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[REDACTED_CIRCULAR]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactMcpValue(item, seen));
  }

  const redacted: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    redacted[key] = isSensitiveKey(key) && item !== null ? REDACTED : redactMcpValue(item, seen);
  }
  return redacted;
}

export function contactFreeCustomerProjection(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(contactFreeCustomerProjection);

  const projected: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    const normalized = normalizedKey(key);
    if (
      CONTACT_KEY_SUFFIXES.some((suffix) => normalized.endsWith(suffix)) ||
      normalized === 'authsubject' ||
      normalized === 'stripeCustomerId'.toLowerCase()
    ) {
      continue;
    }
    projected[key] = contactFreeCustomerProjection(item);
  }
  return projected;
}
