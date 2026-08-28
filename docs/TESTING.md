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
- `prepublishOnly` runs lint, type, test, build, publint, and package-type gates; publishing with a red gate is impossible.

## Public mirror release boundary

From the private monorepo root, stage the exact standalone public tree into a new or empty directory:

```bash
node packages/mcp/scripts/create-mirror-snapshot.mjs --output /tmp/craveup-mcp-snapshot
```

The sync workflow validates that tree from a frozen clean install before it can reach the protected
mirror-push job. A successful public mirror commit uses subject
`sync: craveup-turborepo@<first-8-core-SHA>` and trailer `Craveup-Core-SHA: <full-40-core-SHA>`;
the annotated `v<package-version>` tag and public `main` must both resolve to that exact commit.
