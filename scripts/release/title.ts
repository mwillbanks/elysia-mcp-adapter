export function releaseTitle(version: string) {
  return 'Elysia MCP Adapter ' + (version.startsWith('ui-') ? 'UI ' + version.slice(3) : version)
}
