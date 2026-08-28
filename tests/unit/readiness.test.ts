import { describe, expect, it } from "vitest";
import {
  checkMenu,
  checkOrdering,
  checkPayments,
  countMenuProducts,
} from "../../src/handlers/readiness.js";

describe("readiness helpers", () => {
  it("counts products across menus", () => {
    expect(
      countMenuProducts({
        menus: [{ categories: [{ products: [{ id: "a" }, { id: "b" }] }] }],
      }),
    ).toBe(2);
  });

  it("flags empty menu", () => {
    const result = checkMenu({ menus: [] });
    expect(result.ok).toBe(false);
    expect(result.hint).toContain("import_menu");
  });

  it("accepts successful ordering session", () => {
    expect(
      checkOrdering({ ready: true, fulfillmentMethod: "takeout" }).ok,
    ).toBe(true);
  });

  it("surfaces ordering session errors", () => {
    const result = checkOrdering({
      ready: false,
      fulfillmentMethod: "takeout",
      reason: "Restaurant is closed. Scheduled orders are not allowed.",
    });
    expect(result.ok).toBe(false);
    expect(result.hint).toContain("open_location_for_orders");
  });

  it("reports configured Stripe as ready for online checkout", () => {
    const ready = checkPayments({
      restaurantOrderProcessor: "STRIPE",
      stripe: {
        connected: true,
        chargesEnabled: true,
        detailsSubmitted: true,
        mode: "live",
      },
    });
    expect(ready.ok).toBe(true);
    expect(ready.checkoutReady).toBe(true);
    expect(ready.detail).toContain("Stripe");
    expect(ready.hint).toBeUndefined();

    const pending = checkPayments({
      restaurantOrderProcessor: "STRIPE",
      stripe: {
        connected: true,
        chargesEnabled: false,
        detailsSubmitted: false,
        mode: "live",
      },
    });
    expect(pending.ok).toBe(false);
    expect(pending.hint).toContain("integrations add stripe");
  });

  it("accepts platform test payments when Stripe reports checkout ready", () => {
    const ready = checkPayments({
      restaurantOrderProcessor: "STRIPE",
      stripe: {
        connected: false,
        chargesEnabled: false,
        detailsSubmitted: false,
        mode: "test",
        checkoutReady: true,
        usesPlatformTestPayments: true,
      },
    });

    expect(ready.ok).toBe(true);
    expect(ready.checkoutReady).toBe(true);
    expect(ready.processor).toBe("STRIPE");
    expect(ready.detail).toContain("test payments");
  });

  it("never treats a Square POS connection as browser checkout readiness", () => {
    const ready = checkPayments({
      restaurantOrderProcessor: "SQUARE",
      square: { connected: true, checkoutReady: true },
      stripe: { connected: false, checkoutReady: false },
    });

    expect(ready.ok).toBe(false);
    expect(ready.processor).toBeNull();
    expect(ready.detail).toContain("Stripe Connect not set up");
  });
});
