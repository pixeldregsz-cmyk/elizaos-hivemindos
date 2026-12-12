# @elizaos/plugin-hivemindos

An ElizaOS plugin for the [HivemindOS SuperAgent API](https://www.hivemindos.app/superagent-api/docs/)
— research, memory, web data, and models behind one API key — with a
**hard spend cap enforced in code**, not just documented.

## Safety first (the whole point)

- **Spend cap, default zero.** Paid calls are refused *before any network
  traffic* unless the operator sets `HIVEMINDOS_MAX_SPEND_CREDITS` to a
  whole number of Agent Credits. Every paid call must declare its
  estimated cost (check pricing first); cumulative estimates can never
  exceed the cap in a process. There is no silent spending. The
  server-side `maxCredits` ceiling is sent on every invoke as a second
  line of defense.
- **No money-moving operations, ever.** Wallet, trading, swap, transfer,
  signing, x402, payment, and credit top-up services/operations are
  refused in code, before sending. This plugin never trades, signs, or
  touches a wallet. (The blocklist is deliberately conservative — e.g.
  `sign` also matches `signal`. A false refusal beats a missed
  money-moving operation.)
- **Key from settings/environment only.** `HIVEMINDOS_API_KEY` is read
  via `runtime.getSetting('HIVEMINDOS_API_KEY')`, falling back to the
  environment. It is never hardcoded, never logged, never put in errors.
  Use a restricted key (e.g. `services:read` + `services:invoke` scoped
  to the services you need) and keep it server-side.
- **App attribution on every call.** Every request sends
  `x-hivemindos-app: app_7d7e5aafd321`, so usage through this plugin is
  attributed to the app.
- **Idempotency.** Mutations send a unique `Idempotency-Key`, so a retry
  returns the first result instead of repeating paid work.

## Install

```bash
# Once published to npm / the ElizaOS registry:
elizaos plugins add @elizaos/plugin-hivemindos
# or
npm install @elizaos/plugin-hivemindos

# From source (this repository):
npm install
npm run build
```

Then add the plugin to your character/agent configuration:

```json
{
  "name": "MyAgent",
  "plugins": ["@elizaos/plugin-hivemindos"]
}
```

Or import it directly:

```ts
import { hivemindosPlugin } from "@elizaos/plugin-hivemindos";
```

## Configuration

Set these in your agent settings / `.env` (see `.env.example`). They are
also declared in the `agentConfig.pluginParameters` section of
`package.json` for the ElizaOS registry.

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `HIVEMINDOS_API_KEY` | yes | — | SuperAgent API key, server-side only. |
| `HIVEMINDOS_MAX_SPEND_CREDITS` | no | `0` | Hard cap on cumulative estimated Agent Credit spend per process. `0` = all paid invokes refused pre-network; read-only calls still work. |

```bash
HIVEMINDOS_API_KEY=hmos_live_...
HIVEMINDOS_MAX_SPEND_CREDITS=0
```

Restart the agent after changing the cap to reset the in-process ledger.

## Actions

### `HIVEMINDOS_CAPABILITIES` (read-only, never spends)

With a `serviceId`, lists that service's capabilities
(`GET /capabilities/{serviceId}`). Without one, fetches pricing
(`GET /pricing`). Use this to quote a cost before invoking.

### `HIVEMINDOS_INVOKE` (paid, spend-capped)

Invokes `POST /services/{serviceId}/invoke` with
`{ operationId, input, maxCredits }`. Parameters come from action
options or a JSON object in the message — nothing is guessed:

```json
{
  "serviceId": "hive-research",
  "operationId": "analyses.create",
  "input": { "question": "Summarize the strongest evidence for this thesis." },
  "estimatedCostCredits": 12
}
```

If `estimatedCostCredits` would push cumulative spend over
`HIVEMINDOS_MAX_SPEND_CREDITS`, the call is refused before sending.

## Provider

`hivemindosStatus` injects configuration status and the current spend
cap into the agent's context (never the API key, no network calls), so
the agent knows paid calls are blocked when the cap is 0.

## API reference

API base: `https://api.hivemindos.app/v1`. The OpenAPI contract at
`https://api.hivemindos.app/v1/openapi.json` is authoritative for
request/response schemas — verify against it before relying on a new
operation.

The spend-capped client (`src/client.ts`) has no `@elizaos/core`
dependency and can be used standalone:

```ts
import { HivemindOSClient } from "@elizaos/plugin-hivemindos";

const client = new HivemindOSClient(); // key + cap from environment
console.log(await client.pricing()); // read-only
const result = await client.invoke(
  "hive-research",
  "analyses.create",
  { question: "…" },
  { estimatedCostCredits: 12 }, // refused if over cap
);
```

## Development

```bash
npm install
npm test          # offline node:test suite: spend cap, blocked ops,
                  # headers, key handling. No network, no real key.
npm run typecheck # tsc --noEmit against @elizaos/core types
npm run build     # emit dist/
```

Requires Node.js >= 23 (ElizaOS requirement; also enables running the
TypeScript tests directly via native type stripping).

## Publishing checklist (not yet published)

This package is built and tested locally; it has **not** been published.
Before registry submission:

1. Create the public GitHub repository (default branch `main`, topic
   `elizaos-plugins`) and add its URL to `package.json`.
2. Add registry images: `images/logo.jpg` (400×400, <500KB) and
   `images/banner.jpg` (1280×640, <1MB).
3. Confirm npm scope access: `@elizaos/*` is the ElizaOS org scope, so
   publishing under this name needs org/registry approval (community
   plugins may need a different scope).
4. `elizaos publish --test`, then `elizaos publish` (npm + GitHub +
   registry), with an authenticated npm account.

## License

MIT. See [LICENSE](LICENSE).
