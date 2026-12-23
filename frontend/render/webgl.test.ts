import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import { createScreen } from "./webgl.ts";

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

test("大きさを変えて描画先を作り直せなくても、次に描くときは作り直せる", async () => {
  const CK = await CanvasKitInit();
  let lost = false;
  const made = {
    GetWebGLContext: () => 1,
    deleteContext() {},
    MakeWebGLContext: () => ({ releaseResourcesAndAbandonContext() {}, delete() {} }),
    MakeOnScreenGLSurface: (_: unknown, width: number, height: number) => {
      if (lost) throw new TypeError("null is not an object");
      return CK.MakeSurface(width, height);
    },
  };
  const screen = createScreen(Object.assign(Object.create(CK), made), { width: 0, height: 0 } as HTMLCanvasElement);
  const draw = (width: number) => screen.draw({ width, height: 8 }, () => {});

  const first = draw(8);
  lost = true;
  const resized = draw(16);
  lost = false;

  assert.deepEqual([first, resized, draw(16)], [true, false, true]);
});
