# Changelog

## Unreleased

- Checkout and onboarding guidance now reflects the direct-charge activation lock. While it is
  present, ordinary Stripe admission fails with `STRIPE_DIRECT_CHARGE_CUTOVER_INCOMPLETE` in both
  sandbox and production; readiness continues to describe configuration, not payment proof.

## 0.6.1

- Storefront readiness uses the side-effect-free public `GET /ordering-readiness` endpoint without
  creating a cart.
- Readiness reports whether checkout and payments are configured; it does not create a
  PaymentIntent or execute a charge.
- The private API transport rejects redirects instead of forwarding API-key or session
  authorization headers to a redirect target.
- Every agent-controlled API resource identifier is encoded as one path segment, and dot-segment
  traversal is rejected before authenticated fetches.
- Concurrent tools share one in-flight CLI OAuth refresh so rotating refresh tokens are not raced
  inside one MCP server process.
- Refreshed runtime and build dependencies together with their security regression coverage.
- Expanded the Vitest suite across tools, clients, configuration, authentication, CLI behavior,
  and readiness behavior.

## 0.6.0

- **Explicit environment boundary**: MCP startup now requires
  `CRAVEUP_ENVIRONMENT=sandbox|production` and derives the dashboard, public/admin APIs, Clerk
  issuer/client, expected API-key prefix, and credential namespace as one profile.
- Rejects test/live key and endpoint mismatches before the first network request. Intentional custom
  deployments require `CRAVEUP_ALLOW_CUSTOM_ENDPOINTS=true`.
- Sandbox and production browser sessions use separate keychain accounts and fallback files.
- Sandbox storefront readiness uses Crave's platform Stripe test account, so
  merchant Connect KYC and subscriptions are deferred until production
  go-live. Production subscription tools fail closed when called from a
  sandbox MCP process.
- `whoami` reports the selected environment, resolved endpoints, and server-side organization,
  merchant, and location context when available.
- Mutating tool responses include the environment they acted on.

## 0.5.0

- **Agent-driven browser auth**: `start_crave_auth` returns a hosted Crave Up sign-in/sign-up URL, `complete_crave_auth` finishes the exchange, and `cancel_crave_auth` abandons a pending attempt — so an agent can get a session from chat instead of asking the user to run `craveup login`. The session is stored in the macOS keychain (or `~/.config/craveup/credentials.json`) and shared with the CLI.
- Session handling now delegates to the shared CLI auth service (`@craveup/cli/auth`), which makes `@craveup/cli@1.2.0` a hard runtime dependency — publish the CLI before this package.
- The CLI moved from the unscoped `craveup` package to **`@craveup/cli`**. The unscoped package is unmaintained at 1.0.3. The installed binary is still `craveup`, so no command changes.
- Updated onboarding for the build-first account flow.

## 0.4.0

- **Guarded Expo/EAS mobile releases**: `check_mobile_release_readiness` (read-only local preflight), `start_mobile_release` (internal TestFlight workflow dispatch, requires a scoped `EXPO_TOKEN` plus an exact confirmation phrase), `get_mobile_release_status` (workflow run + build/submission jobs). Public App Store release remains human-controlled; Google Play internal publishing stays in the CLI (`craveup apps publish play-internal`) so its local track setting can be verified immediately before submission.
- **Discount tools**: `list_discounts`, `create_order_discount` (idempotent order-level promo codes).
- Restructured source into `clients/` / `tools/` / `handlers/` / `helpers/` with tests in `tests/unit/`.

## 0.3.1

- **Multi-location ops**: `create_location`, `delete_location` (soft-archive), `set_menu_active`, plus read tools `list_locations`, `get_location_orders`, `list_customers`.

## 0.3.0

- **Full go-live onboarding**: `get_onboarding_status` mirrors the dashboard's 6-step checklist, plus `set_location_address` (server-side geocoding), `set_fulfillment_methods`, and subscription tools (`list_subscription_plans`, `start_subscription_checkout`). The same flow is available interactively as `craveup onboard` in the CLI.

## 0.2.2

- `check_storefront_readiness` for the hybrid wizard (menu + ordering + Stripe `chargesEnabled`).

## 0.2.1

- **Location settings tools** (store hours, scheduled orders, takeout) for fixing closed-restaurant errors via MCP after `craveup login`, including the one-shot `open_location_for_orders`.

## 0.2.0

- **Org provisioning**: natural-language onboarding — _"hook up this repo for Demo Bistro"_ → login → create org → wire `.env` → import menu → run iOS. Adds `get_onboarding_flow`, `whoami`, `create_organization`, `connect_project`.

## 0.1.x

- Initial release: menu & storefront tools (`import_menu`, `list_menus`, product CRUD, `get_integration_guide`) authenticated with a Crave merchant API key.
