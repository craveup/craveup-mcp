# Architecture

## Overview

`@craveup/mcp` is a local stdio MCP server built on `@modelcontextprotocol/sdk`. It runs as a subprocess of an MCP client (Claude Code, Cursor, …) and translates tool calls into Crave platform API requests. All input validation is Zod-based; every tool returns structured MCP results (`isError: true` on failure) instead of throwing.

## Layers

```
src/
├── cli.ts        stdio entry point (craveup-mcp bin)
├── index.ts      createServer(): assembles config, clients, and tool registration
├── governed-server.ts  one policy, preview/apply, and result boundary for every tool
├── auth/         scope/risk/idempotency policy registry and generated inventory digest
├── results/      versioned operation envelope and recursive transport redaction
├── clients/      HTTP clients — no MCP concerns
├── tools/        MCP tool definitions — schema + thin glue, no business logic
├── handlers/     business logic (readiness evaluation, onboarding flow, guides)
└── helpers/      Zod schemas, CLI session loading, env config
```

- **clients/** — `crave-client.ts` (merchant API, `CRAVEUP_API_KEY` auth), `admin-client.ts` (dashboard admin API, CLI-session auth), `eas-workflow-client.ts` (Expo/EAS workflow API, `EXPO_TOKEN` auth).
- **tools/** — one file per tool category; each exports a `register*Tools(server, …)` function called from `index.ts`. Tool definitions hold the Zod input schema and delegate to handlers/clients.
- **handlers/** — pure logic that is unit-testable without an MCP server: storefront/mobile-release readiness evaluation, onboarding checklist assembly, integration guides.
- **helpers/** — shared schemas, keychain/credentials-file session resolution, environment config with fail-fast validation.

## Operation governance

Every registration passes through `governed-server.ts`. The boundary refuses an
unclassified tool, publishes the tool's credential/scope/risk metadata, validates
one output schema, recursively redacts unsafe fields, and keeps text and
`structuredContent` identical. Review-required operations default to dry-run.
Apply requires the exact SHA-256 intent digest; destructive, paid, and release
operations additionally require the displayed confirmation phrase.

`docs/mutation-inventory.json` is generated from the runtime policy registry and
verified in tests. It records the current idempotency strategy honestly,
including `unverified` where the authoritative service does not yet expose a
durable operation identity. `unverified` policies fail closed before their
handler runs; visibility in the tool list is not permission to apply. The
current intent digest does not include target
pre-state. Handlers that read before writing still re-read during apply, while
full state-bound planning remains blocked on the relevant API and template
registry contracts.

`get_mcp_capabilities` is a public, read-only status surface. Missing API-range,
template-registry, bounded-job, or cursor evidence is returned as unavailable;
placeholder release metadata is never treated as compatibility proof.

## Authentication modes

| Mode | Env / source | Used by |
|------|--------------|---------|
| CLI session | Environment-namespaced macOS keychain or `~/.config/craveup/credentials.<environment>.json` (or `CRAVEUP_ACCESS_TOKEN`) | onboarding, go-live, location settings |
| Merchant API key | `CRAVEUP_API_KEY` | menu, discounts, readiness |
| Expo robot token | `EXPO_TOKEN` | mobile release tools |

## Design decisions

- **One explicit environment profile** — MCP startup requires
  `CRAVEUP_ENVIRONMENT=sandbox|production`. Dashboard, public/admin APIs, Clerk issuer/client,
  expected API-key prefix, and credential storage are resolved together; mismatches fail before a
  network request.
- **Idempotent writes** — `import_menu`, `create_order_discount`, and `seed_sandbox_analytics` are safe to re-run; re-invocation returns the existing resource instead of duplicating.
- **Guarded paid/destructive operations** — `start_mobile_release` requires an exact confirmation phrase; location deletion is a recoverable soft-archive; sandbox seeding refuses to run unless the active profile is `sandbox`.
- **Server-side heavy lifting** — geocoding, slug management, and Stripe Checkout session creation happen in the Crave API; the MCP layer stays thin.
