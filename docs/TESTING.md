# Testing

## Running

```bash
pnpm --filter @craveup/mcp test          # vitest run
pnpm --filter @craveup/mcp check-types   # tsc --noEmit (includes tests/)
pnpm --filter @craveup/mcp lint
```

## Layout

```
tests/
└── unit/
    ├── tools.test.ts              # end-to-end tool registration + invocation
    ├── client.test.ts             # merchant API client behavior
    ├── config.test.ts             # env config validation
    ├── readiness.test.ts          # storefront readiness evaluation
    └── location-settings.test.ts  # store-hours/settings logic
```

## Patterns

- **In-memory MCP transport** — `tools.test.ts` spins up the real server via `createServer()` and connects an MCP client over `InMemoryTransport` from the SDK, so tool schemas, registration, and result shapes are exercised exactly as a real client would see them.
- **Fetch mocking** — HTTP calls are stubbed with `vi` mocks; no network access in tests.
- **Handlers are pure** — readiness/onboarding logic lives in `src/handlers/` and is tested directly without a server instance.

## Conventions

- Every new tool gets coverage in `tests/unit/` (registration + at least one success and one error path).
- `prepublishOnly` runs build + tests; publishing with a red suite is impossible.
