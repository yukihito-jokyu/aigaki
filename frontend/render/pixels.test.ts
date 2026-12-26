import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import { drawPixels } from "./pixels.ts";

const frontend = join(import.meta.dirname, "..");

test("メモリに描く面を作るのは render/pixels.ts だけ", () => {
  const files = globSync("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,html}", {
    cwd: frontend,
    exclude: ["node_modules/**", "dist/**", "bindings/**", "**/*.test.ts"],
  });
  const uses = files.flatMap((file) =>
    [...readFileSync(join(frontend, file), "utf8").matchAll(/\bMake(?:Surface|RasterDirectSurface|Canvas)\b/g)].map(([name]) => `${file} の ${name}`),
  );

  assert.deepEqual(
    uses,
    ["render/pixels.ts の MakeSurface"],
    `メモリに描く面を作っている所: ${uses.join("、")}。` +
      "この面を delete() で片付けると、画素のメモリが残る。直し方: 面を作らずに、frontend/render/pixels.ts の drawPixels に描く処理を渡し、返った画素を使う",
  );
});

async function leavesNoMemory(size: { width: number; height: number }, message: RegExp) {
  const CK = await CanvasKitInit();
  const memory = () => (CK as unknown as { HEAPU8: Uint8Array }).HEAPU8.length;
  const fail = () =>
    assert.throws(
      () =>
        drawPixels(CK, size, () => {
          throw new Error("描けない");
        }),
      message,
    );
  fail();
  const before = memory();
  for (let i = 0; i < 40; i++) fail();

  assert.equal(memory(), before);
}

test("描く途中で例外が出ても、面のメモリを残さない", () => leavesNoMemory({ width: 1000, height: 1000 }, /描けない/));

test("整数でない大きさは、面を作る前に断る", async () => {
  await leavesNoMemory({ width: 1000.5, height: 1000 }, /大きさが整数ではない: 1000.5 × 1000/);
  await leavesNoMemory({ width: 1000, height: 1000.5 }, /大きさが整数ではない: 1000 × 1000.5/);
});
