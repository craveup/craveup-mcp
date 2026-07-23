import { describe, expect, it } from 'vitest';
import { checkMenu, checkOrdering, checkPayments, countMenuProducts } from '../../src/handlers/readiness.js';

describe('readiness helpers', () => {
  it('counts products across menus', () => {
    expect(
      countMenuProducts({
        menus: [{ categories: [{ products: [{ id: 'a' }, { id: 'b' }] }] }],
      }),
    ).toBe(2);
  });

  it('flags empty menu', () => {
    const result = checkMenu({ menus: [] });
    expect(result.ok).toBe(false);
    expect(result.hint).toContain('import_menu');
  });

  it('accepts successful ordering session', () => {
    expect(checkOrdering({ cartId: 'cart-1', errorMessage: '' }).ok).toBe(true);
  });

  it('surfaces ordering session errors', () => {
    const result = checkOrdering({
      errorMessage: 'Restaurant is closed. Scheduled orders are not allowed.',
    });
    expect(result.ok).toBe(false);
    expect(result.hint).toContain('open_location_for_orders');
  });

  it('requires chargesEnabled for payments', () => {
    const ready = checkPayments({
      connected: true,
      chargesEnabled: true,
      detailsSubmitted: true,
    });
    expect(ready.ok).toBe(true);

    const pending = checkPayments({
      connected: true,
      chargesEnabled: false,
      detailsSubmitted: false,
    });
    expect(pending.ok).toBe(false);
    expect(pending.hint).toContain('integrations add stripe');
  });
});
