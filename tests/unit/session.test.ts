import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getValidAccessToken } = vi.hoisted(() => ({
  getValidAccessToken: vi.fn<() => Promise<string | null>>(),
}));

vi.mock('@craveup/cli/auth', () => ({ getValidAccessToken }));

import { loadCliAccessToken, resolveAccessToken } from '../../src/helpers/session.js';

beforeEach(() => {
  getValidAccessToken.mockReset();
});

describe('MCP session resolution', () => {
  it('shares one in-flight CLI token refresh across concurrent tools', async () => {
    let release!: (token: string | null) => void;
    getValidAccessToken.mockReturnValue(
      new Promise<string | null>((resolve) => {
        release = resolve;
      }),
    );

    const first = loadCliAccessToken();
    const second = loadCliAccessToken();
    expect(getValidAccessToken).toHaveBeenCalledTimes(1);

    release('customer-jwt');
    await expect(Promise.all([first, second])).resolves.toEqual([
      'customer-jwt',
      'customer-jwt',
    ]);

    getValidAccessToken.mockResolvedValueOnce('refreshed-jwt');
    await expect(loadCliAccessToken()).resolves.toBe('refreshed-jwt');
    expect(getValidAccessToken).toHaveBeenCalledTimes(2);
  });

  it('prefers an explicit process token without loading CLI credentials', async () => {
    await expect(
      resolveAccessToken({ CRAVEUP_ACCESS_TOKEN: ' process-jwt ' }),
    ).resolves.toBe('process-jwt');
    expect(getValidAccessToken).not.toHaveBeenCalled();
  });
});
