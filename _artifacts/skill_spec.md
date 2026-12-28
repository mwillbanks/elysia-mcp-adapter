# Adapter skill scope

Use a single integration skill to route readers to one of five references.
The skill covers Elysia compatibility and migration, existing routes,
standalone primitives, transport and authorization, and extension version selection. The references combine public
configuration with checks consumers can perform against their mounted endpoint.

The README and website pages listed in the skill frontmatter are canonical.
Review the relevant reference when a mapped page changes. Update the
frontmatter and tree when a mapped page moves or when another page replaces it.
When the existing guidance still applies, record the evidence and the reason
through Intent's maintainer review.

Use the installed Intent 0.5.7 CLI from the package root. Keep `@typescript/typescript6` available for Intent to check skill code blocks. The project compiler remains TypeScript 7. Run
`node node_modules/@tanstack/intent/dist/cli.mjs maintainer review --json`
and inspect the pending items. Keep the resolved outcomes in
`.intent/review-state.json` with the reviewed changes. CI runs
`bun run intent:check`.

Update `metadata.library_version` when you verify the guidance for a new adapter
version. Record the review after updating the skill. Release Please leaves the
reviewed skill files unchanged.
Use `node node_modules/@tanstack/intent/dist/cli.mjs stale skills` to inspect
version drift. Compare the mapped source and guidance before deciding whether
a release requires an update.

Keep application-specific identity policy, raw MCP protocol documentation,
and serving Skills over MCP in their respective documentation. Ship the
guidance and its references with the npm package. Keep these planning records
and source-review state in the repository.

- Registered `elysia-mcp-adapter-ui` in `packages/ui` (domain `ui-surfaces`), with assessed developer tasks recorded in `domain_map.yaml`.
