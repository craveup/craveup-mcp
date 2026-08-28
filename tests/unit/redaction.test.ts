import { describe, expect, it } from 'vitest';
import { redactMcpValue } from '../../src/results/redact.js';

describe('recursive MCP result redaction', () => {
  it('removes credentials and customer contacts at every nesting level', () => {
    const value = redactMcpValue({
      apiKey: 'crv_test_super_secret',
      nested: {
        email: 'guest@example.com',
        phone: '+14155550123',
        authorization: 'Bearer private-token',
        safe: 'kept',
      },
      rows: [{ webhookSecret: 'whsec_private' }, 'contact guest@example.com'],
    });

    expect(value).toEqual({
      apiKey: '[REDACTED]',
      nested: {
        email: '[REDACTED]',
        phone: '[REDACTED]',
        authorization: '[REDACTED]',
        safe: 'kept',
      },
      rows: [{ webhookSecret: '[REDACTED]' }, 'contact [REDACTED_EMAIL]'],
    });
    expect(JSON.stringify(value)).not.toContain('super_secret');
    expect(JSON.stringify(value)).not.toContain('guest@example.com');
  });

  it('keeps approved browser-auth URLs usable', () => {
    const value = redactMcpValue({
      authorizationUrl: 'https://clerk.craveup.com/oauth/authorize?state=one-time',
      callbackUrl: 'http://127.0.0.1:4321/callback',
    });

    expect(value).toEqual({
      authorizationUrl: 'https://clerk.craveup.com/oauth/authorize?state=one-time',
      callbackUrl: 'http://127.0.0.1:4321/callback',
    });
  });
});
