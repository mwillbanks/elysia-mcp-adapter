<p align="center">
  <img src="./logo.svg" alt="Elysia MCP Adapter logo" width="164" />
</p>

<h1 align="center">Elysia MCP Adapter</h1>

<p align="center">
  Expose Elysia routes and MCP-native primitives through one secure Model Context Protocol endpoint.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@mwillbanks/elysia-mcp-adapter"><img alt="npm" src="https://img.shields.io/npm/v/@mwillbanks/elysia-mcp-adapter?style=flat-square&color=8b5cf6" /></a>
  <a href="./LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-ec4899?style=flat-square" /></a>
  <a href="https://mwillbanks.github.io/elysia-mcp-adapter/"><img alt="Documentation" src="https://img.shields.io/badge/docs-live-06b6d4?style=flat-square" /></a>
</p>

`@mwillbanks/elysia-mcp-adapter` turns eligible Elysia HTTP routes into MCP tools while preserving the request lifecycle you already rely on: parsing, validation, hooks, guards, authentication, error handling, and response mapping. It also provides thin APIs for standalone tools, resources, resource templates, and prompts.

## Why this adapter?

- **Keep Elysia in charge.** Route-backed calls run through `app.handle(new Request(...))`; handlers are never invoked out of band.
- **Reuse schemas.** Existing TypeBox and route schemas are normalized to JSON Schema for MCP clients.
- **Secure by default.** Origin checks are enabled, model-controlled headers are denied, credential-bearing response headers are redacted, and binary responses are disabled.
- **Stay protocol-focused.** The package is ESM-only and does not introduce a second application framework or translate TypeBox to Zod.

## Install

```bash
bun add @mwillbanks/elysia-mcp-adapter elysia
```

Node.js `>=22.18` is required for both versions. The package declares Bun `>=1.1`; Bun `1.5.0` is the development baseline for the Elysia 2 examples. TypeScript `>=5.8` is supported.
Elysia peer versions are `^1.4.0 || ^2.0.0-rc.5`.
The Node.js floor increases from 20.11 for both Elysia versions.
One package and import preserve all existing MCP APIs and extension options.

Pin `elysia@1.4.34` for Elysia 1, or `elysia@2.0.0-rc.13` for the qualified Elysia 2 RC.
Elysia 2 routes use `.get(path, options, handler)`; Elysia 1 uses `.get(path, handler, options)`.
See the [migration guide](https://mwillbanks.github.io/elysia-mcp-adapter/docs/getting-started/migration-elysia-2/) for versioned examples, companion plugin pins, and verification.

## Agent guidance

The npm package includes an Agent Skill for integrating the adapter. Install TanStack Intent as
a local development dependency in the consuming project. Intent 0.5.7 requires Node.js 20.12
or later.

```bash
bun add --dev --exact @tanstack/intent@0.5.7
```

Set an explicit allowlist in the consuming project's `package.json`:

```json
{
  "intent": {
    "skills": ["@mwillbanks/elysia-mcp-adapter#elysia-mcp-adapter"],
    "exclude": []
  }
}
```

Use exact `package#skill` entries. Every dependency needs its own permission.
Exclusions override permissions. To revoke a skill, remove its entry or add its
exact reference to `intent.exclude`. Use `"skills": []` to disable all sources.

Run the installed CLI from the consuming project:

```bash
./node_modules/.bin/intent list
./node_modules/.bin/intent load '@mwillbanks/elysia-mcp-adapter#elysia-mcp-adapter'
```

Load the matching skill only when it applies to the current task. Open the reference
for that task. Use a project-local `node_modules` install for file-only discovery.
Intent reads installed package metadata and guidance without running dependency code.
When Yarn Plug'n'Play has no usable `node_modules`, Intent loads Yarn's `.pnp.cjs` resolver
to locate the files. Editor hooks are optional convenience. Keep the trust policy in
`package.json` and review guidance when dependencies change.

See the [Intent trust model](https://tanstack.com/intent/latest/docs/concepts/trust-model).

## UI package

`@mwillbanks/elysia-mcp-adapter-ui` adds schema-driven CRUD apps, tool-linked
widgets, and standalone admin surfaces on top of this adapter: one builder
definition drives an iframe MCP App, a standalone app served by Elysia, and
widgets. See the [UI package guide](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/apps/ui-package/)
and the `examples/ui-admin` / `examples/ui-widget` runnable examples.

## Quick start (Elysia 1)

This example uses Elysia 1 route argument order and Bun's native listener. For the Elysia 2 hooks-first route variant, see the [Elysia 2 Core server](./examples/elysia-2/core/server.ts). For Node.js, use the [version-matched Node adapter setup](https://mwillbanks.github.io/elysia-mcp-adapter/docs/getting-started/migration-elysia-2/#node-adapter).

```ts
import { mcp } from '@mwillbanks/elysia-mcp-adapter'
import { Elysia, t } from 'elysia'

const app = new Elysia()
  .use(
    mcp({
      server: {
        name: 'users-api',
        version: '1.0.0'
      }
    })
  )
  .get('/users/:id', ({ params }) => ({ id: params.id }), {
    params: t.Object({ id: t.String() }),
    detail: {
      operationId: 'users.get',
      summary: 'Get a user'
    }
  })
  .listen(3000)
```

The adapter exposes `GET /users/:id` as the `users.get` MCP tool at `POST /mcp`. The default protocol is `2026-07-28`. Modern clients send the required protocol, method, target, and Accept headers. Tool calls are converted to internal HTTP requests and sent back through Elysia:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "users.get",
    "arguments": {
      "params": { "id": "user_123" }
    },
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { "name": "example-client", "version": "1.0.0" },
      "io.modelcontextprotocol/clientCapabilities": {}
    }
  }
}
```

## Explicit MCP primitives

Install the plugin, then register MCP-only behavior alongside your HTTP routes:

```ts
const app = new Elysia()
  .use(mcp({ allowedRoutes: [] }))
  .mcpTool('math.add', ({ a, b }: { a: number; b: number }) => ({ sum: a + b }), {
    inputSchema: {
      type: 'object',
      properties: {
        a: { type: 'number' },
        b: { type: 'number' }
      },
      required: ['a', 'b'],
      additionalProperties: false
    }
  })
  .mcpResource('config://runtime', () => ({ environment: 'production' }))
  .mcpPrompt('review-error', ({ message }: { message: string }) => `Review this error: ${message}`)
```

Routes become tools by default. Resources and prompts require explicit route metadata or the standalone methods above. Add a `prompt` option to an explicit or route-backed tool to register an associated prompt that guides the host to call that tool; use `.mcpPrompt()` for standalone prompts.

## MCP extensions

Tasks, OAuth resource-server enforcement, enterprise authorization profiles, Apps, and Skills are opt-in:

```ts
app.use(
  mcp({
    transport: {
      protocolVersions: ['2026-07-28', '2025-11-25']
    },
    extensions: {
      dataLabels: { schemes: ['basic.v1'] },
      primitiveAnnotations: {
        schemes: ['com.example.v1'],
        tools: { lookup: { 'com.example.v1': true } }
      },
      tasks: {
        version: 'current',
        provider
      },
      auth: {
        version: 'current',
        resource: 'https://api.example.com/mcp',
        authorizationServers: ['https://auth.example.com'],
        verifyAccessToken
      },
      apps: {
        version: 'current'
      },
      skills: {
        version: 'current',
        directoryRead: true
      }
    }
  })
)
```

Omitting an extension version selects `current`; supported dated and draft selectors resolve through the exported `MCP_EXTENSION_SUPPORT` manifest. Tasks provides the approved `current` revision and the explicit draft `draft-b3d28ac`. Update retired draft selectors using the migration guidance in the configuration error. Modern MCP `2026-07-28` uses per-request protocol metadata and `server/discover`, while legacy `2025-11-25` initialization remains supported. Tasks require modern MCP and a durable provider.

Workers can create a `McpTaskExecutionContext` with `createMcpTaskExecutionContext(options)`. Pass `McpTaskExecutionContextOptions` with the task ID, the original provider context, and the provider's persistence callbacks. Use `execution.notify.status()` for updates and `execution.input.request()` for client input. Rebuild the context from durable data after a restart. See the [Tasks worker example](./examples/tasks/) for the full flow.

See the [specification inventory](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/specification-inventory/) for exact revisions and draft compatibility.
Configure [specification notices](https://mwillbanks.github.io/elysia-mcp-adapter/docs/core-concepts/specification-notices/) to receive deprecation and pre-release notices in application logs or through your OpenTelemetry Logs provider.

### Modern core behavior

The `core` option configures published `2026-07-28` utilities:

```ts
mcp({
  core: {
    maxToolInputElements: 10_000,
    continuation: { signingKey: process.env.MCP_CONTINUATION_KEY! },
    pagination: { pageSize: 100, signingKey: process.env.MCP_CURSOR_KEY! },
    cache: { default: { cacheScope: 'private', ttlMs: 0 } },
    subscriptions: { provider, toolsListChanged: true, resources: true }
  }
})
```

Tools, resource reads, and prompts can return `McpInputRequiredResult`. Invocation contexts expose `notify.progress()`, opt-in `notify.message()`, and typed `input` helpers alongside the existing `reportProgress()`, `inputResponses`, and `requestState` APIs. Route handlers read the same request-scoped values with `getMcpInvocationContext(request)`. Prompt and resource-template registrations accept completion callbacks. Pagination and subscriptions remain disabled until configured. Signing keys must contain at least 32 bytes. Single-use continuations require an application provider.

Use [request language preferences](https://mwillbanks.github.io/elysia-mcp-adapter/docs/core-concepts/language-preference/) to provide localized display text from your application.

See the [messaging guide](https://mwillbanks.github.io/elysia-mcp-adapter/docs/core-concepts/messaging/) for live and durable updates, input, subscriptions, and tool-linked prompts. Set `prompt` on a tool to add a companion prompt without duplicating its registration.

`core.maxToolInputElements` optionally rejects oversized nested tool inputs before route handlers or task providers run. It counts object members and array elements and leaves input unlimited when omitted. `transport.allowedOrigins` accepts exact serialized origins and explicit non-HTTP scheme patterns such as `chrome-extension://*`. HTTP, HTTPS, and global wildcards remain forbidden.

### Client compatibility

Reviewed on November 30, 2026. Modern clients use `2026-07-28` and send protocol metadata on each request. Classic clients can use `2025-11-25` when the endpoint enables it. Classic clients send the negotiated `MCP-Protocol-Version` after initialization.

The repository's TypeScript SDK `2.6.0` tests cover modern discovery, progress SSE, prompts, and task reads and cancellation. The SDK rejects `resultType: 'task'` after the server creates the task. Use the minimal Tasks clients for creation. A decoder error can leave a running task, so check its status before trying again.

The MCP project publishes host-reported extension coverage. It lists ChatGPT as webhook-only for Events and OpenCode as push-only. Many entries describe draft-era implementations, so confirm protocol and delivery support for the host version you use. [MCP Extension Support Matrix](https://modelcontextprotocol.io/extensions/client-matrix)

[Files](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/files/) is an opt-in modern draft for inline uploads, staged uploads, and download targets.

The exported `MCP_EXTENSION_LATEST_REVIEWED` manifest records reviewed upstream sources for planning. It does not advertise adapter support.

Run the existing projects for Elysia 1. Run `bun run examples:elysia2` for every Elysia 2 project,
or `bun run examples:elysia2 -- core` for one project. The runner stages an isolated workspace,
applies [version-specific sources](./examples/elysia-2/), and uses the packed adapter with Elysia `2.0.0-rc.13`.
Clients, providers, UI assets, and tests remain shared. The Tasks subprocess worker is version-specific and uses the Elysia 2 overlay.

The repository includes tested, package-root examples for every extension:

- [Tasks](./examples/tasks/) uses SQLite subprocess workers and BullMQ 6 with real Redis.
- [Authorization](./examples/auth/) uses Better Auth, Bun SQLite, OAuth Provider, and SAML SSO.
- [Apps vanilla](./examples/apps-vanilla/) and [Apps React](./examples/apps-react/) use the MCP Apps v2 SDK and build one self-contained HTML document with Bun.
- [Modern core](./examples/core/) includes a minimal client for MRTR, completion, pagination, progress, cancellation, and subscriptions.
- [Skills](./examples/skills/) registers exact skill bytes and verifies paginated manifests, direct lookup, and resource integrity.
- [Experimental extensions](./examples/experimental/) exercises server cards, interceptors, server variants, resource subscriptions, action metadata, and trust annotations.
- [Events](./examples/events/) demonstrates replay polling, event-only SSE, durable Bun SQLite subscriptions, and verified webhooks.

### Server Cards

Server Cards are a finalized MCP extension. They publish advisory discovery metadata at `GET /mcp/server-card`. They use `application/mcp-server-card+json`, CORS, ETags, and conditional caching. Use HTTPS in production. Loopback HTTP is development-only. Cards must not contain credentials, private topology, or primitive catalogs. Clients decide whether and when to fetch them.

`MCP_EXTENSION_SUPPORT` reports Beta maturity for Events, Tasks, Skills over MCP, and Server Cards. The approved Server Cards wire revision still reports `status: 'stable'` under Final SEP-2127.

### Experimental extension policy

Experimental extensions are off by default. Enable each feature explicitly and pin its exported revision constant. Revision selectors are immutable reviewed commits, not semver ranges. Server variants require legacy `2025-11-25`; modern protocol configuration rejects them. Other experiments use modern transport methods where the draft defines them.

Use `interceptors/list` to discover interceptors and singular `interceptor/invoke` to call one directly. For a local chain, call `executeInterceptorChain()` with `sending` to mutate before validation or `receiving` to validate before mutation. Validators run in parallel against isolated payload clones. Mutators run sequentially by phase-specific `priorityHint`, with name order breaking ties. A validation result blocks only when `valid` is `false` and severity is `error`. Active validator and mutator failures close the chain by default unless `failOpen` permits continuation. Audit mode does not block. Timeouts abort the local handler. Every wire result includes its interceptor, type, and phase. The adapter never contacts external interceptor services.

Legacy server variants bind discovery, selection, cursors, registries, subscriptions, and requests to the authenticated `MCP-Session-Id`. Metadata key `io.modelcontextprotocol/server-variant` takes precedence over `MCP-Server-Variant`. The first visible, ranked variant must be stable unless the client requests experimental results. Unsubscribe and session deletion close subscription iterators.

Action metadata describes destinations, sources, sensitivity, outcome, and review needs. Trust result metadata distinguishes an absent boolean from `false`. Evidence references are bounded descriptors; the adapter does not fetch them. Hosts own approval, union-strengthening, consent, evidence retrieval, and unavailable functionality. Behavioral annotations never grant authorization.

Events require MCP `2026-07-28`. The accepted SEP-3415 is retained at [f77a5fe](https://github.com/pja-ant/modelcontextprotocol/blob/f77a5fe31b91c052dbfc2a37add98b9e84662b34/seps/3415-events-extension.md); the `current` selector uses the published [Beta Events specification](https://github.com/modelcontextprotocol/ext-events/blob/537c03d0815f422ce2b347651185164d53abbd32/specification/beta/events/events.mdx). The adapter supports authorized discovery, replay polling, event-only SSE with negotiated idle heartbeats, and durable webhook subscriptions. Clients own replay cursors. Webhook providers atomically preserve ownership, verification, secrets, expiry, and status, then reauthorize every delivery. The runnable example performs real signed TLS subscription, rotation, restart recovery, and unsubscribe operations through the adapter.

Client support changes independently of this package. Consult the canonical [MCP Extension Support Matrix](https://modelcontextprotocol.io/extensions/client-matrix).

The experimental Filesystems repository currently defines no wire contract. The adapter exposes no filesystem methods and monitors its pinned README for future normative changes.

## Documentation

The full guides and API reference live at **[mwillbanks.github.io/elysia-mcp-adapter](https://mwillbanks.github.io/elysia-mcp-adapter/)**:

- [Installation and quick start](https://mwillbanks.github.io/elysia-mcp-adapter/docs/getting-started/quick-start/)
- [Route-backed tools](https://mwillbanks.github.io/elysia-mcp-adapter/docs/core-concepts/route-backed-tools/)
- [Resources and prompts](https://mwillbanks.github.io/elysia-mcp-adapter/docs/core-concepts/resources-and-prompts/)
- [Configuration reference](https://mwillbanks.github.io/elysia-mcp-adapter/docs/getting-started/configuration/)
- [Security model](https://mwillbanks.github.io/elysia-mcp-adapter/docs/core-concepts/security/)
- [MCP extensions](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/)
- [MCP specification inventory](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/specification-inventory/)
- [Tasks guide](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/tasks/)
- [Authorization guide](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/authorization/)
- [Structured authorization denials](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/authorization/structured-denials/) explains the opt-in SEP-2643 tool policy and remediation.
- [Apps guide](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/apps/)
- [Skills guide](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/skills/)

## Development

```bash
bun link
bun ci
bun ci --cwd website
bun run lint
bun run typecheck
bun --bun run --cwd website typecheck
bun test
bun test --coverage --coverage-reporter=lcov
bun run fallow
bun run build
```

After the dependency setup above, start the docs with `bun run --cwd website dev`. The site uses the locked root dependencies to generate API tables from workspace source.

`bun run fallow` checks dependencies, duplication, and health for the adapter and website independently.
Every finding fails the gate under the default thresholds. CI records measured Bun coverage separately
from Fallow's estimated coverage. Installation, builds, tests, and packed-consumer checks use Bun;
the declared Node.js compatibility floor is checked statically.

## Release operations

### Author and review

Each ordinary PR adds a new file under `.changeset/`. Run `bun run release:add` and select
the affected packages and release types. Write notes for users, not commit summaries.
Use `bun run release:add --empty` when no package needs a release. A pending changeset
already on main does not satisfy the check.

Changesets generates a version PR from main. Review versions, package changelogs,
the lockfile, release pages and navigation together. Check UI peer compatibility before
expanding its supported adapter range. Preserve the existing ranges and qualify the
proposed core and UI packages together. If compatibility fails, resolve it before merging.

### Try a canary

An ordinary main push builds both packages. Qualifying and publishing canaries leaves
`latest` unchanged. The UI canary peers on the exact adapter canary from the same run.
After its verification job succeeds, install both together:

```bash
bun add @mwillbanks/elysia-mcp-adapter@canary @mwillbanks/elysia-mcp-adapter-ui@canary
```

If the tags change between lookups, use the exact versions from one submission receipt
instead. A verified version PR merge publishes only its planned packages to `latest`
and creates the corresponding GitHub releases after npm verification. Stable tags use
`vX.Y.Z` for the adapter and `ui-vX.Y.Z` for UI.

### Recover a release

Run the **Release** workflow on **main**. Use inputs from the original workflow run;
never substitute the current main SHA for the original release SHA.

| Purpose                            | `channel`            | `source_sha`                              | `run_id`                                       | `release_tag`                                      |
| ---------------------------------- | -------------------- | ----------------------------------------- | ---------------------------------------------- | -------------------------------------------------- |
| Validate only                      | `validate` (default) | Leave blank                               | Leave blank                                    | Leave blank                                        |
| Recover a canary                   | `canary`             | Full SHA of the original main push        | Original release workflow run ID               | Leave blank                                        |
| Recover stable                     | `stable`             | Full SHA of the verified version PR merge | Original release workflow run ID, if available | Leave blank                                        |
| Recover historical adapter release | Leave at `validate`  | Leave blank                               | Leave blank                                    | Existing published `elysia-mcp-adapter-vX.Y.Z` tag |

For delayed npm registry visibility, retry the failed verification job after propagation.
For an interrupted upload, recover the same candidate; the workflow skips matching
accepted archives and rejects conflicts. Consult the submission receipt for versions,
digests and tags. A superseded candidate must not move `canary` or `latest` backward.
Do not delete tags or republish immutable versions to recover a release.

### Changesets cutover prerequisites

Complete these steps before merging the migration:

1. Close the superseded [Release Please candidate #28](https://github.com/mwillbanks/elysia-mcp-adapter/pull/28)
   without merging it. Both package minor intents are in pending changesets.
   Verify npm baselines against `0.7.1` for the adapter and `0.1.0` for UI.
2. Confirm that each npm package trusts `.github/workflows/release.yml` in
   `mwillbanks/elysia-mcp-adapter`, with no npm environment restriction.
   Update the UI publisher from `publish-ui.yml` if necessary. An unauthenticated
   trust query cannot confirm these mappings.
3. Configure the GitHub `npm-registry-visibility` deployment environment with a
   two-minute wait timer and a main-only branch policy. It gates verification,
   not the OIDC publishing job.
4. Confirm GitHub Actions can create and update the generated version PR and
   dispatch its read-only CI checks. Keep the prior main workflow available until
   these prerequisites are confirmed.

After cutover, verify paired canary installation, npm provenance, unchanged `latest`
tags and version PR checks. On the next authorized stable release, verify npm
artifacts, GitHub tags and releases, and the deployed release pages.

## Extension revisions and toolchain

Use Bun 1.5.0. `bun run lint` checks formatting with `bun fmt`; `bun run typecheck`
uses `bun check`. Fallow remains the static analysis gate. No standalone lint package is required.

Skills preserves optional JSON `_meta` on registrations and provider sources. Extension-owned keys
use `io.modelcontextprotocol.skills/`. Resource digests still cover exact published bytes.
See [interceptor configuration](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/experimental/interceptors/configuration/) for sink dispatch, audit mode, and failure handling.

Replace the superseded `07c89a24` pin with `current`. Interceptors use the `5ce90487` proposal, including timestamped invocation context,
optional span/session identifiers, and per-call configuration validation. See the separate HTTP
service in `examples/experimental`; local chain helpers remain local utilities.
Events retains accepted SEP-3415 revision `f77a5fe` and implements the published Beta contract at `537c03d`. The `current` selector uses the Beta pin, which includes errors `-32023` through `-32027`. Migrate older Events pins to `current` and discover Events on `server/discover`. Server Variants still uses legacy transport.

Apps, Client Credentials, and Enterprise-Managed Authorization have approved profiles.
Server Cards follows Final SEP-2127. Tasks exposes approved and pinned draft selections.
File Uploads has an eligible working-group draft and is implemented as an opt-in extension. Filesystems remains inventory-only while the group develops its specification.
See the website specification inventory for immutable sources, hashes, limitations, and all selectors.

## License

[MIT](./LICENSE) © Mike Willbanks
