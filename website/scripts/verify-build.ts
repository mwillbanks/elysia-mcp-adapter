import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MCP_EXTENSION_SUPPORT } from "../../src/extensions/manifest";
import releaseNavigation from "../content/docs/releases/meta.json";
import { releaseTitle } from "../../scripts/release/title";

const publicRoot = resolve(import.meta.dirname, "../.output/public");
const configuredBase = process.env.VITE_BASE_PATH ?? "/";
const base = configuredBase === "/" ? "" : `/${configuredBase.replace(/^\/+|\/+$/g, "")}`;

const extensionPages = ["tasks", "authorization", "apps", "skills"].flatMap((extension) => {
  const children = ["quick-start", "configuration"];
  children.push(extension === "skills" ? "security" : "examples");
  return [extension, ...children.map((child) => `${extension}/${child}`)];
});
const experimentalExtensions = [
  "events",
  "interceptors",
  "server-variants",
  "action-metadata",
  "trust-annotations",
];
const experimentalPages = experimentalExtensions.flatMap((extension) => [
  `extensions/experimental/${extension}`,
  ...["quick-start", "configuration", "examples"].map(
    (page) => `extensions/experimental/${extension}/${page}`,
  ),
]);
const integrationPages = [
  "core-concepts/modern-core",
  "getting-started/migration-elysia-2",
  "api-reference/plugin",
  "api-reference/extensions",
  "extensions/specification-inventory",
  "extensions/server-card",
  "extensions/files",
  "getting-started/limitations",
  "extensions/experimental",
  "extensions/experimental/annotations",
  "releases",
  ...releaseNavigation.pages.slice(1).map((version) => `releases/${version}`),
  ...experimentalPages,
];

function required(path: string): string {
  const absolute = resolve(publicRoot, path);
  if (!existsSync(absolute)) throw new Error(`Missing generated documentation artifact: ${path}`);
  return readFileSync(absolute, "utf8");
}

for (const page of extensionPages) {
  required(`docs/extensions/${page}/index.html`);
  required(`docs/extensions/${page}.md`);
}
for (const page of integrationPages) {
  required(`docs/${page}/index.html`);
  required(`docs/${page}.md`);
}

const overviewHtml = required("docs/extensions/index.html");
const overviewMarkdown = required("docs/extensions.md");
const llms = required("llms.txt");
const llmsFull = required("llms-full.txt");
for (const version of releaseNavigation.pages.slice(1)) {
  const title = releaseTitle(version);
  if (!llms.includes(`${base}/docs/releases/${version}`) || !llmsFull.includes(title)) {
    throw new Error(`Generated LLM documentation is missing release notes for ${version}`);
  }
}

const migrationMarkdown = required("docs/getting-started/migration-elysia-2.md");
const quickStartMarkdown = required("docs/getting-started/quick-start.md");
for (const content of [migrationMarkdown, quickStartMarkdown, llmsFull]) {
  for (const label of ["#### Elysia 1", "#### Elysia 2"]) {
    if (!content.includes(label)) throw new Error(`Missing versioned export: ${label}`);
  }
  if (content.includes("<ElysiaVersions>") || content.includes("<ElysiaVersion ")) {
    throw new Error("Machine-readable exports must not contain version-tab components");
  }
}

for (const title of [
  "Tasks overview",
  "Authorization overview",
  "Apps overview",
  "Skills over MCP",
  "Server Cards",
  "File uploads and downloads",
  "Modern Core Protocol",
  "Experimental extensions",
  "Events",
  "Interceptors",
  "Server Variants",
  "Action Metadata",
  "Trust Annotations",
]) {
  if (!llms.includes(title) || !llmsFull.includes(title)) {
    throw new Error(`Generated LLM documentation is missing: ${title}`);
  }
}

const draftHash = MCP_EXTENSION_SUPPORT.apps.versions.draft.source.sha256;
if (!overviewHtml.includes(draftHash) || !overviewMarkdown.includes(draftHash)) {
  throw new Error("Rendered and machine-readable support tables must include manifest provenance");
}

if (
  existsSync(resolve(publicRoot, "docs/extensions/experimental/server-card/index.html")) ||
  existsSync(resolve(publicRoot, "docs/extensions/experimental/server-card.md"))
) {
  throw new Error("The duplicate Server Cards guide must not appear in generated documentation");
}

if (base) {
  for (const content of [overviewHtml, llms, llmsFull, overviewMarkdown]) {
    if (/(?:href|src)=["']\/(?:assets|docs)(?:\/|["'])/.test(content)) {
      throw new Error("Generated documentation contains a root-only internal link");
    }
  }
  if (!llms.includes(`${base}/docs/extensions/tasks`)) {
    throw new Error(`Generated LLM links do not include deployment base path ${base}`);
  }
}

console.log(
  `Verified ${extensionPages.length + integrationPages.length + 4} documentation artifacts for ${base || "/"}`,
);
