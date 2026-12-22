import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const websiteRoot = resolve(import.meta.dirname, "../..");
const repositoryRoot = resolve(websiteRoot, "..");
const extensionsRoot = resolve(websiteRoot, "content/docs/extensions");
const canonicalMatrix = "https://modelcontextprotocol.io/extensions/client-matrix";

function read(path: string): string {
  return readFileSync(resolve(extensionsRoot, path), "utf8");
}

describe("extension documentation", () => {
  test("provides a complete documentation tree for every implemented extension", () => {
    const standard = ["index", "quick-start", "configuration", "examples"];
    const pages = {
      tasks: standard,
      authorization: [
        "index",
        "quick-start",
        "configuration",
        "dpop",
        "structured-denials",
        "examples",
      ],
      apps: [...standard, "ui-package/index"],
    };
    for (const [extension, expected] of Object.entries(pages)) {
      // Folder sections are listed by folder name in meta.json but resolve
      // to their index page on disk.
      const metaExpected = expected.map((page) =>
        page.endsWith("/index") ? page.slice(0, -"/index".length) : page,
      );
      expect(JSON.parse(read(`${extension}/meta.json`)).pages).toEqual(metaExpected);
      for (const page of expected) {
        expect(existsSync(resolve(extensionsRoot, extension, `${page}.mdx`))).toBe(true);
      }
    }
    const navigation = JSON.parse(read("meta.json")).pages;
    expect(navigation).toContain("experimental/events");
    expect(navigation).toContain("files");
    expect(navigation.indexOf("experimental/events")).toBeLessThan(
      navigation.indexOf("experimental"),
    );
    expect(navigation.indexOf("files")).toBeLessThan(navigation.indexOf("experimental"));
    expect(existsSync(resolve(extensionsRoot, "files.mdx"))).toBe(true);
    const experiments = ["interceptors", "server-variants", "action-metadata", "trust-annotations"];
    const experimentalMeta = JSON.parse(read("experimental/meta.json"));
    expect(experimentalMeta.pages).toEqual([
      "index",
      ...experiments.slice(0, 3),
      "annotations",
      "trust-annotations",
    ]);
    for (const extension of ["events", ...experiments]) {
      expect(JSON.parse(read(`experimental/${extension}/meta.json`)).pages).toEqual(standard);
      for (const page of standard) {
        expect(existsSync(resolve(extensionsRoot, "experimental", extension, `${page}.mdx`))).toBe(
          true,
        );
      }
    }
    expect(read("experimental/annotations.mdx")).toContain("/action-metadata");
    expect(read("experimental/annotations.mdx")).toContain("/trust-annotations");
    expect(existsSync(resolve(extensionsRoot, "experimental/server-card.mdx"))).toBe(false);
  });

  test("uses the exported manifest table and only the canonical client matrix", () => {
    const overview = read("index.mdx");
    const focusedSurface = readFileSync(resolve(websiteRoot, "content/docs/index.mdx"), "utf8");
    expect(focusedSurface).toMatch(/\| Surface\s+\|/);
    expect(focusedSurface).toContain("Experimental Extension");
    expect(overview).toContain("<ExtensionSupportTable />");
    expect(overview).toContain("<Mermaid");

    const docs = [
      overview,
      read("security.mdx"),
      read("authorization/index.mdx"),
      read("apps/examples.mdx"),
    ].join("\n");
    expect(docs).toContain(canonicalMatrix);
    expect(docs).not.toMatch(/claude|cursor|chatgpt|visual studio code/i);
  });

  test("documents current revisions and undefined experiments without implementation claims", () => {
    expect(read("specification-inventory.mdx")).toContain("Reviewed on **2026-12-21**");
    expect(read("specification-inventory.mdx")).toContain(
      "File Uploads is implemented through explicit opt-in. Filesystems remains an undefined experiment.",
    );
    expect(read("experimental/interceptors/configuration.mdx")).toContain("interceptor-service.ts");
    expect(read("experimental/events/configuration.mdx")).toContain("-32027");
    expect(read("skills/configuration.mdx")).toContain("io.modelcontextprotocol.skills/");
    expect(read("tasks/configuration.mdx")).toContain("draft-b3d28ac");
    expect(read("server-card.mdx")).not.toContain("status: 'experimental'");
  });

  test("links every documented repository example to an implemented directory", () => {
    for (const path of [
      "examples/tasks/subprocess",
      "examples/tasks/bullmq",
      "examples/auth/oauth",
      "examples/auth/enterprise",
      "examples/apps-vanilla",
      "examples/apps-react",
      "examples/core",
      "examples/skills",
      "examples/experimental",
      "examples/events",
    ]) {
      expect(existsSync(resolve(repositoryRoot, path))).toBe(true);
    }
  });
});
