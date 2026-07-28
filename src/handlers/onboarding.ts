export const ONBOARDING_FLOW = `# Crave Up agent onboarding (natural language → development app)

Goal: a user says "hook up this repo for Demo Bistro" and the agent launches a
branded ordering app in one chat session.

## Hybrid wizard

| Phase | Who handles it | What |
| --- | --- | --- |
| Operational setup | **MCP + CLI** | Org, API key, .env, menu, store hours, address, ordering methods |
| Sandbox checkout | **Crave platform test Stripe account** | Test cards and order webhooks; no merchant KYC or subscription |
| Production readiness | **MCP** | \`check_storefront_readiness\` before declaring "live" |
| Production KYC / banking | **Stripe-hosted** | \`craveup integrations add stripe\` — never automate in MCP |
| Production subscription | **Stripe Checkout** | \`start_subscription_checkout\` — user pays in the browser |
| Dashboard checklist | **MCP** | \`get_onboarding_status\` — all 6 steps completable from MCP/CLI |

## Prerequisites

1. Agent calls \`start_crave_auth\`, opens the returned Crave Up URL, then calls
   \`complete_crave_auth\`. The user can sign in or create a free account there.
2. An app repo exists (e.g. demo-bistro Expo template) or \`craveup init\` scaffolds one.

## Agent sequence

| Step | Tool | What it does |
| --- | --- | --- |
| 1 | \`get_onboarding_flow\` | Read this checklist |
| 2 | \`whoami\` | Confirm the shared CLI/MCP session |
| 3 | \`create_organization\` | Merchant + location + optional API key |
| 4 | \`connect_project\` | Write EXPO_PUBLIC_CRAVEUP_* into the app's .env |
| 5 | \`get_onboarding_status\` | See which of the 6 go-live steps are pending |
| 6 | \`import_menu\` | Bulk store menu from website/PDF/JSON |
| 7 | \`set_location_address\` | Street address (server geocodes; no lat/lng needed) |
| 8 | \`update_store_hours\` | Hours preset or custom 7-day schedule |
| 9 | \`set_fulfillment_methods\` | Pickup / table / delivery / room service |
| 10 | In sandbox | Place test orders immediately with Stripe test cards; no Connect onboarding |
| 11 | When the merchant chooses production go-live: \`list_subscription_plans\` + \`start_subscription_checkout\` | User pays in the browser |
| 12 | If production payments are pending | \`craveup integrations add stripe\` → Stripe-hosted KYC |
| 13 | \`check_storefront_readiness\` | Re-run until \`ready: true\` for the selected environment |
| 14 | (coding agent) | \`npx expo start --ios\` / deploy |

Tip: the whole flow is also available interactively as \`craveup onboard\` in the CLI.

## Readiness gates (storefront)

- **Menu** — at least one product on the live menu API
- **Ordering** — POST ordering-sessions succeeds (hours, takeout, scheduled orders)
- **Sandbox payments** — platform test PaymentIntent succeeds; no connected account
- **Production payments** — merchant Stripe \`chargesEnabled: true\` (KYC via Stripe Connect)

\`isOnboardingCompleted\` in the dashboard is **not** checked here.

## Example user message

> "This demo-bistro repo — hook it up to Crave for Demo Bistro. Login if you
> need to, create the org, import the real menu, fix any closed-restaurant errors,
> finish Stripe if needed, and run it on the iOS simulator."

## Notes

- Organization creation requires a signed-in Clerk user (not an API key).
- \`mintApiKey: true\` returns a storefront key immediately — no dashboard visit.
- Menu import is idempotent; re-runs update by product name.
- Loyalty (LIP) is separate — use the \`lip\` MCP + sakura BFF for points.
`;
