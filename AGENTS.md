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
`pre-commit` checks staged formatting and scans for secrets. Release Please proposes releases from Conventional Commit history. Follow the release checklist below.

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

- Record user-facing changes in `CHANGELOG.md` under `[Unreleased]` as part of the change.
- On the release PR, curate those entries under the proposed version and date. Release Please leaves the candidate branch in place while the PR is open. Merge `main` into the candidate when it needs newer changes.
- Add a versioned page under `website/content/docs/releases/`. After the frontmatter, start with `Published <Month D, YYYY>.` Copy the version's changelog body, changing `###` headings to `##`. Link the page in `index.mdx` and list it in `meta.json` in changelog order.
- Run `bun scripts/release-notes.ts check` on the release candidate. Keep the exact Intent review gate and do not configure Release Please to rewrite reviewed sources.
- Release Please opens the version PR and creates the tag and draft GitHub release. CI publishes the reviewed notes from the tag before publishing the npm package.

- Update `README.md` when changing public APIs.
- Keep package name as `@mwillbanks/elysia-mcp-adapter`.
- Keep the package ESM-only unless there is a specific compatibility requirement.
- Do not add a dependency on a full MCP framework unless it remains a thin transport adapter.
