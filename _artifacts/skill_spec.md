# Adapter skill scope

Use a single integration skill to route readers to one of five references.
The skill covers Elysia compatibility and migration, existing routes,
standalone primitives, transport and authorization, and extension version selection. The references combine public
configuration with checks consumers can perform against their mounted endpoint.

The README and website pages listed in the skill frontmatter are canonical.
Review the relevant reference when a mapped page changes. Update the
frontmatter and tree when a mapped page moves or when another page replaces it.
Run `bun run intent:validate` to validate skill files and their code examples.
Keep `@typescript/typescript6` available for Intent. The project compiler remains TypeScript 7.

Update `metadata.library_version` when you verify guidance for a new adapter version.
Use `node node_modules/@tanstack/intent/dist/cli.mjs stale skills` to inspect
version drift. Compare the mapped source and guidance before deciding whether
a release requires an update.

Keep application-specific identity policy, raw MCP protocol documentation,
and serving Skills over MCP in their respective documentation. Ship the
guidance and its references with the npm package. Keep these planning records in the repository.

- Registered `elysia-mcp-adapter-ui` in `packages/ui` (domain `ui-surfaces`), with assessed developer tasks recorded in `domain_map.yaml`.
