import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const frontend = join(import.meta.dirname, "..");
const outside = ["node_modules/**", "dist/**", "bindings/**", "vite.config.ts"];
const wails = /["'`](?:@wailsio\/|\/wails\/|[^"'`\s]*\/bindings(?=["'`/]))/;

test("Wails を import するのは sync/documents.ts だけ", () => {
  const files = globSync("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,html,css}", {
    cwd: frontend,
    exclude: outside,
  });
  const importing = files.filter((file) => wails.test(readFileSync(join(frontend, file), "utf8")));

  assert.deepEqual(
    importing,
    ["sync/documents.ts"],
    `Wails の実行時（@wailsio/runtime）か生成された bindings を import しているファイル: ${importing.join("、") || "なし"}。` +
      "import してよいのは frontend/sync/documents.ts だけである。直し方: Wails を呼ぶ処理を frontend/sync/documents.ts に移し、ほかのファイルはそこから import する",
  );
});
