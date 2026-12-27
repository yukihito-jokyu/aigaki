import assert from "node:assert/strict";
import { test } from "node:test";
import { scrollStep } from "./scroll.ts";

test("ドラッグ中は、一覧の端に近いほど速く、端の向きへ動かす。離れていれば動かさない", () => {
  const list = { top: 100, bottom: 500 };
  assert.deepEqual(
    [-50, 100, 130, 132, 300, 468, 470, 500, 900].map((y) => scrollStep(list, y)),
    [-8, -8, -1, 0, 0, 0, 1, 8, 8],
  );
});
