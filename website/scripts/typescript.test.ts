import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { createGenerator, createProject } from "fumadocs-typescript";

test("generates semantic API tables and closes repeated native compiler sessions", async () => {
  for (let session = 0; session < 3; session++) {
    const project = await createProject({ tsconfigPath: resolve("tsconfig.json") });
    try {
      const generator = createGenerator({ project, cache: false });
      const path = resolve("scripts/virtual-api-fixture.ts");
      const first = await generator.generateDocumentation(
        { path, content: "export interface Fixture { required: string; optional?: number }" },
        "Fixture",
      );
      assert.deepEqual(
        first[0]?.entries.map(({ name, required }) => ({ name, required })),
        [
          { name: "required", required: true },
          { name: "optional", required: false },
        ],
      );
      const updated = await generator.generateDocumentation(
        { path, content: "export interface Fixture { changed: boolean }" },
        "Fixture",
      );
      assert.deepEqual(
        updated[0]?.entries.map(({ name }) => name),
        ["changed"],
      );
    } finally {
      project.close();
      project.close();
    }
  }
});
