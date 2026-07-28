import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/helpers/config.js';

describe('loadConfig', () => {
  it('allows missing CRAVEUP_API_KEY for onboarding-only sessions', () => {
    const config = loadConfig({ CRAVEUP_ENVIRONMENT: 'sandbox' });
    expect(config.apiKey).toBeUndefined();
    expect(config.baseUrl).toBe('https://dev-api-43233223.craveup.com');
  });

  it('rejects keys that are not Crave merchant keys', () => {
    expect(() =>
      loadConfig({
        CRAVEUP_ENVIRONMENT: 'sandbox',
        CRAVEUP_API_KEY: 'sk_test_stripe',
      }),
    ).toThrow(/crv_test_/);
  });

  it('requires an explicit environment', () => {
    expect(() => loadConfig({})).toThrow(/CRAVEUP_ENVIRONMENT is required/);
  });

  it('resolves production atomically and leaves location unset', () => {
    const config = loadConfig({
      CRAVEUP_ENVIRONMENT: 'production',
      CRAVEUP_API_KEY: 'crv_live_abc',
    });
    expect(config.baseUrl).toBe('https://api.craveup.com');
    expect(config.adminBaseUrl).toBe('https://api.craveup.com');
    expect(config.dashboardBaseUrl).toBe('https://dashboard.craveup.com');
    expect(config.oauthIssuer).toBe('https://clerk.craveup.com');
    expect(config.defaultLocationId).toBeUndefined();
  });

  it('honors same-environment overrides and strips trailing slashes', () => {
    const config = loadConfig({
      CRAVEUP_ENVIRONMENT: 'sandbox',
      CRAVEUP_API_KEY: 'crv_test_abc',
      CRAVEUP_BASE_URL: 'http://127.0.0.1:4708//',
      CRAVEUP_ADMIN_BASE_URL: 'http://localhost:4708/',
      CRAVEUP_LOCATION_ID: 'loc123',
    });
    expect(config.baseUrl).toBe('http://127.0.0.1:4708');
    expect(config.adminBaseUrl).toBe('http://localhost:4708');
    expect(config.defaultLocationId).toBe('loc123');
  });

  it('rejects key and host environment mismatches before a request', () => {
    expect(() =>
      loadConfig({
        CRAVEUP_ENVIRONMENT: 'production',
        CRAVEUP_API_KEY: 'crv_test_abc',
      }),
    ).toThrow(/Credential\/environment mismatch/);

    expect(() =>
      loadConfig({
        CRAVEUP_ENVIRONMENT: 'sandbox',
        CRAVEUP_BASE_URL: 'https://api.craveup.com',
      }),
    ).toThrow(/targets production/);
  });
});
