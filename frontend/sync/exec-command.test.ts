import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const frontend = join(import.meta.dirname, "..");

test("execCommand を使うのは sync/commands.ts だけ", () => {
  const files = globSync("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,html}", {
    cwd: frontend,
    exclude: ["node_modules/**", "dist/**", "bindings/**", "**/*.test.ts"],
  });
  const using = files.filter((file) => readFileSync(join(frontend, file), "utf8").includes("execCommand"));

  assert.deepEqual(
    using,
    ["sync/commands.ts"],
    `execCommand を使っているファイル: ${using.join("、") || "なし"}。使ってよいのは frontend/sync/commands.ts だけである。` +
      "WebKit の文字の取り消しの履歴はページに 1 つなので、直接呼ぶと、別の欄で確定した値が黙って戻る。" +
      "直し方: 入力欄の取り消しとやり直しは、frontend/sync/commands.ts の undoInField(command, document) を呼ぶ",
  );
});
