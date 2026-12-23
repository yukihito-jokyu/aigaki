import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const frontend = join(import.meta.dirname, "..");

test("例外を投げるか CPU 描画に替わる関数で、描画先を作らない", () => {
  const files = globSync("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,html}", {
    cwd: frontend,
    exclude: ["node_modules/**", "dist/**", "bindings/**"],
  });
  const uses = files.flatMap((file) =>
    [...readFileSync(join(frontend, file), "utf8").matchAll(/Make(?:WebGL|SW)?CanvasSurface/g)].map(([name]) => `${file} の ${name}`),
  );

  assert.deepEqual(
    uses,
    [],
    `例外を投げるか CPU 描画に替わる関数を使っている: ${uses.join("、")}。` +
      "直し方: 描画先は frontend/render/webgl.ts の createScreen で作り、draw が false を返したら、キャンバスを表示できないことを伝える",
  );
});
