# AGENTS.md

This repository contains `@mwillbanks/elysia-mcp-adapter`, an Elysia plugin that exposes Elysia HTTP routes and standalone MCP primitives through a Model Context Protocol HTTP endpoint.

## Operating principles

- Treat the adapter as production infrastructure.
- Preserve Elysia semantics. Route-backed MCP calls must invoke `app.handle(new Request(...))` rather than calling route handlers directly.
- Avoid introducing a second application framework inside the plugin.
- Keep MCP-specific abstractions thin and protocol-oriented.
- Prefer explicit opt-in for resources and prompts. HTTP routes become tools by default.
- Avoid model-controlled access to headers, cookies, credentials, or filesystem data unless explicitly configured.
- Keep route discovery isolated in `src/route-inspector.ts` because Elysia internals may change.

## Development workflow

This project uses Bun as its package manager and test runner. Run these checks before
considering a change complete:

```bash
bun run lint       # bun fmt --check and bun lint
bun run typecheck  # bun check
bun test           # bun:test suites in test/
bun run fallow     # dead code + duplication gate
bun run build      # bun build --library ESM + d.ts output
```

Keep CI on one Ubuntu runner with the default Bun toolchain. Do not add OS, runtime,
compiler, or Elysia-version matrices. Run the Elysia 2 examples and alternate packed
peer checks on demand. The process timeout regression is local-only
(`bun scripts/check-run-bun-timeout.ts`).

Install hooks with `hk install`. hk validates commits: `commit-msg` runs commitlint (Conventional Commits) and
`pre-commit` checks staged formatting and scans for secrets. `pre-push` checks that ordinary branches add a new changeset against the target merge base.

## Source map

- `src/plugin.ts`: Elysia plugin entrypoint and macro registration.
- `src/methods/install.ts`: Runtime installation of `.mcpTool()`, `.mcpResource()`, and `.mcpPrompt()`.
- `src/registry.ts`: Registry builder for explicit and route-backed tools/resources/prompts.
- `src/route-inspector.ts`: Elysia route discovery adapter.
- `src/route-filters.ts`: `allowedRoutes` / `excludedRoutes` behavior.
- `src/schema/*`: JSON Schema normalization, composition, and validation.
- `src/invoke/*`: Internal Elysia request construction and response marshaling.
- `src/transport/json-rpc.ts`: MCP JSON-RPC over HTTP transport.

## Compatibility targets

- Node.js `>=22.18`.
- Elysia `^1.4.0` or `^2.0.0-rc.5`.
- TypeScript `>=5.8`.
- Native ESM package output.

## Design constraints

### Route-backed tools

Route-backed tools must preserve:

- Elysia validation.
- Elysia parsing.
- Local hooks.
- Guards.
- Auth plugins.
- Error handling.
- Response mapping.

Do not bypass those layers by invoking the route handler directly.

### Schema handling

- Keep the registry schema format as JSON Schema.
- Do not translate TypeBox to Zod.
- Sanitize TypeBox runtime symbols/functions when exposing MCP schemas.
- Let route-level `mcp.inputSchema` and `mcp.outputSchema` override inferred route schemas.

### Security

- Keep `Origin` validation default-enabled.
- Keep model-controlled headers default-denied.
- Redact credential-bearing response headers.
- Keep binary output disabled unless explicitly enabled.
- Avoid silently exposing hidden/docs/admin routes.

## Release checklist

- Include one changeset per ordinary PR. Summarize the net user-facing change against the target branch. Update that same file during review, not one entry per commit or fix.
- List each affected package and its bump in the same frontmatter. Use an empty changeset for non-release work.
- Write one concise paragraph for the changelog. Add an optional `## Details` section for expanded release notes.
- Automation consumes pending changesets and generates the version PR. Never add a changeset for that release PR or edit generated files by hand.
- Review the generated version PR against current main. Confirm independent package bumps, the Bun lockfile, attribution, changelogs, release pages and navigation. Review its required checks before merging.
- Review UI peer compatibility before expanding its core range. Preserve existing supported ranges and require packed tests against the proposed core. Include at least a UI patch when the new core is outside the current range. If compatibility fails, do not merge the version PR.
- Validate Agent Skills and their code examples with `bun run intent:validate`. Keep version preparation and candidate qualification on trusted main separate from npm publication.

- Update `README.md` when changing public APIs.
- Keep package name as `@mwillbanks/elysia-mcp-adapter`.
- Keep the package ESM-only unless there is a specific compatibility requirement.
- Do not add a dependency on a full MCP framework unless it remains a thin transport adapter.
