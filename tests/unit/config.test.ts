import { describe, expect, it } from 'vitest';
import { DEFAULT_BASE_URL, loadConfig } from '../../src/helpers/config.js';

describe('loadConfig', () => {
  it('allows missing CRAVEUP_API_KEY for onboarding-only sessions', () => {
    const config = loadConfig({});
    expect(config.apiKey).toBeUndefined();
    expect(config.baseUrl).toBe(DEFAULT_BASE_URL);
  });

  it('rejects keys that are not Crave merchant keys', () => {
    expect(() => loadConfig({ CRAVEUP_API_KEY: 'sk_test_stripe' })).toThrow(/crv_test_/);
  });

  it('defaults baseUrl to production and leaves location unset', () => {
    const config = loadConfig({ CRAVEUP_API_KEY: 'crv_test_abc' });
    expect(config.baseUrl).toBe(DEFAULT_BASE_URL);
    expect(config.defaultLocationId).toBeUndefined();
  });

  it('honors overrides and strips trailing slashes from baseUrl', () => {
    const config = loadConfig({
      CRAVEUP_API_KEY: 'crv_live_abc',
      CRAVEUP_BASE_URL: 'https://staging.craveup.com//',
      CRAVEUP_LOCATION_ID: 'loc123',
    });
    expect(config.baseUrl).toBe('https://staging.craveup.com');
    expect(config.defaultLocationId).toBe('loc123');
  });
});
